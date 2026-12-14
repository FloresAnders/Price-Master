import { FacturasService } from "../../../../services/facturas";
import {
  MovimientosFondosService,
  type LedgerExtraWrites,
  type MovementAccountKey,
  type MovementStorage,
} from "../../../../services/movimientos-fondos";
import type { FondoEntry } from "../../types";
import {
  getCanonicalClosingPaymentType,
  shouldDeleteFacturasMirror,
} from "../helpers";
import { buildV2MovementsCacheKey } from "../v2movements";
import { getAuthoritativeNowISO } from "@/utils/serverTime";
import { invalidateFondoCache } from "@/services/fondo-cache";
import {
  applyLedgerMovementMutation,
  type LedgerBalanceSnapshot,
} from "./ledgerState";
import { acceptLedgerSnapshot } from "../../hooks/fondo/ledgerSnapshotGuard";
import { serverTimestamp } from "firebase/firestore";

type V2MovementsCacheEntry = {
  loaded: boolean;
  movements: FondoEntry[];
  cursor: unknown;
  exhausted: boolean;
  loading: boolean;
  queryKey?: string;
  startIso?: string;
  endIsoExclusive?: string;
  revision?: number;
};

export interface PersistMovementDeps {
  company: string | null | undefined;
  accountKey: MovementAccountKey;
  bypassPendingNightDailyClosing: boolean;
  storageSnapshotRef: { current: MovementStorage<FondoEntry> | null };
  v2MovementsCacheRef: { current: Record<string, V2MovementsCacheEntry> };
  registerLocalMutation?: (clientMutationId: string) => void;
  applyCommittedLedger?: (docKey: string, ledger: MovementStorage<FondoEntry>) => boolean;
}

export type CriticalMovementDeletionAuditInput = {
  deletionKind: "cash-opening" | "sales-fund-closing";
  reason: string;
  requestedBy: {
    id: string;
    name: string;
    source: "user" | "control-horario";
    employeeIndex?: number;
  };
};

export type PersistMovementChange = {
  upsert?: FondoEntry;
  deleteId?: string;
  before?: FondoEntry | null;
  deletionAudit?: CriticalMovementDeletionAuditInput;
};

export async function persistMovementToFirestore(
  updatedEntries: FondoEntry[],
  operationType: "create" | "edit" | "delete",
  change: PersistMovementChange | undefined,
  extraWrites: LedgerExtraWrites<FondoEntry> | undefined,
  deps: PersistMovementDeps,
): Promise<{
  ok: boolean;
  confirmed: boolean;
  ledgerSnapshot?: LedgerBalanceSnapshot;
  revision?: number;
  clientMutationId?: string;
  errorReason?: string;
  deletedAtISO?: string;
}> {
  const { company, accountKey, storageSnapshotRef, v2MovementsCacheRef } = deps;
  const normalizedCompany = (company || "").trim();
  if (!normalizedCompany) {
    console.error("[PERSIST-IMMEDIATE] No company specified");
    return {
      ok: false,
      confirmed: false,
      errorReason: "PERSIST_MOVEMENT_COMPANY_REQUIRED",
    };
  }

  const companyKey = MovimientosFondosService.buildCompanyMovementsKey(normalizedCompany);
  try {
    const nowISO = await getAuthoritativeNowISO();
    const clientMutationId = crypto.randomUUID();
    deps.registerLocalMutation?.(clientMutationId);
    const movementId = change?.upsert?.id ?? change?.deleteId ?? "";
    if (!movementId) throw new Error("MOVEMENT_ID_REQUIRED");

    const deletionAudit =
      operationType === "delete" ? change?.deletionAudit : undefined;
    const deletionReason = String(deletionAudit?.reason || "").trim();
    const requesterId = String(deletionAudit?.requestedBy?.id || "").trim();
    const requesterName = String(deletionAudit?.requestedBy?.name || "").trim();
    const requesterSource = deletionAudit?.requestedBy?.source;
    const requesterEmployeeIndex = deletionAudit?.requestedBy?.employeeIndex;
    if (
      deletionAudit &&
      (!deletionReason ||
        !requesterId ||
        !requesterName ||
        !requesterSource ||
        (requesterSource === "control-horario" &&
          !Number.isInteger(requesterEmployeeIndex)))
    ) {
      throw new Error("CRITICAL_DELETION_AUDIT_REQUIRED");
    }
    const deletionAuditRef = deletionAudit
      ? MovimientosFondosService.buildMovementDeletionAuditRef(
          companyKey,
          movementId,
        )
      : null;

    let storedMovement: FondoEntry | undefined;
    if (operationType !== "delete") {
      const movement = change?.upsert;
      if (!movement) throw new Error("MOVEMENT_ID_REQUIRED");
      storedMovement = {
        ...movement,
        paymentType: getCanonicalClosingPaymentType(movement),
        accountId: accountKey,
        currency: movement.currency === "USD" ? "USD" : "CRC",
        empresa: normalizedCompany,
      };
    }

    if (process.env.NODE_ENV !== "production") {
      console.log(`[PERSIST-IMMEDIATE] Guardando ${operationType} a Firestore...`, {
        company: normalizedCompany,
        accountKey,
        entriesCount: updatedEntries.length,
      });
    }

    let committedSnapshot: LedgerBalanceSnapshot | null = null;
    const committed = await MovimientosFondosService.commitLedgerTransaction<FondoEntry, FondoEntry>({
      docId: companyKey,
      company: normalizedCompany,
      operation: operationType,
      movementId,
      accountId: accountKey,
      after: storedMovement,
      prepareExtraWrites: async (reader, context) => {
        const preparedExternalWrites = typeof extraWrites === "function"
          ? undefined
          : await extraWrites?.prepare(reader, context);
        const facturaMirrorRefs: ReturnType<typeof FacturasService.buildMovementRef>[] = [];
        const before = context.before;
        // Cash openings and sales closings are not mirrored invoice documents.
        if (operationType === "delete" && !deletionAudit && before && shouldDeleteFacturasMirror(before)) {
          const deletedId = before.id;
          facturaMirrorRefs.push(
            FacturasService.buildMovementRef(normalizedCompany, deletedId),
            FacturasService.buildMovementRef(normalizedCompany, `${deletedId}-NC`),
          );
          const manualCreditNotes = Array.isArray(before.appliedCreditNotes)
            ? before.appliedCreditNotes.filter((note) =>
                String(note?.id || "").startsWith(`manual-nc-${deletedId}-`),
              )
            : [];
          manualCreditNotes.forEach((_, index) => {
            facturaMirrorRefs.push(FacturasService.buildMovementRef(
              normalizedCompany,
              `${deletedId}-NC-${index + 1}`,
            ));
          });
        }

        const existingFacturaMirrorRefs: typeof facturaMirrorRefs = [];
        for (const facturaMirrorRef of facturaMirrorRefs) {
          const snapshot = await reader.get(facturaMirrorRef);
          if (snapshot.exists()) existingFacturaMirrorRefs.push(facturaMirrorRef);
        }

        if (!preparedExternalWrites && existingFacturaMirrorRefs.length === 0) return;
        return (writer) => {
          preparedExternalWrites?.(writer);
          existingFacturaMirrorRefs.forEach((facturaMirrorRef) => {
            writer.delete(facturaMirrorRef);
          });
        };
      },
      mutateLedger: ({ ledger, before }) => {
        const result = applyLedgerMovementMutation({
          storage: MovimientosFondosService.ensureMovementStorageShape<FondoEntry>(
            ledger,
            normalizedCompany,
          ),
          operation: operationType,
          before,
          after: storedMovement,
          nowISO,
          bypassPendingNightDailyClosing: deps.bypassPendingNightDailyClosing,
          clientMutationId,
        });
        // V2 movement documents live in the subcollection, never in the ledger.
        result.storage.operations = { movements: [] };
        committedSnapshot = result.ledgerSnapshot;
        return { ledger: result.storage, storedMovement };
      },
      extraWrites: (writer, { before }) => {
        if (typeof extraWrites === "function") extraWrites(writer);
        if (deletionAudit && deletionAuditRef && before) {
          const originalMovement: Record<string, unknown> = { ...before };
          delete originalMovement.id;
          writer.set(
            deletionAuditRef,
            {
              kind: "FondoCriticalMovementDeletionAudit",
              version: 1,
              company: normalizedCompany,
              accountId: accountKey,
              originalMovementId: movementId,
              deletionKind: deletionAudit.deletionKind,
              reason: deletionReason,
              requestedBy: {
                id: requesterId,
                name: requesterName,
                source: requesterSource,
                ...(requesterSource === "control-horario"
                  ? { employeeIndex: requesterEmployeeIndex }
                  : {}),
              },
              deletedAt: nowISO,
              deletedAtServer: serverTimestamp(),
              originalMovement,
            },
          );
        }
      },
    });

    const applied = deps.applyCommittedLedger
      ? deps.applyCommittedLedger(companyKey, committed.ledger)
      : acceptLedgerSnapshot(storageSnapshotRef, committed.ledger, normalizedCompany);
    if (applied) {
      const cacheKey = buildV2MovementsCacheKey(companyKey, accountKey);
      try {
        const cached = v2MovementsCacheRef.current[cacheKey];
        const movements = operationType === "delete"
          ? (cached?.movements ?? []).filter((entry) => entry.id !== movementId)
          : [storedMovement!, ...(cached?.movements ?? []).filter((entry) => entry.id !== movementId)];
        v2MovementsCacheRef.current[cacheKey] = {
          ...(cached ?? {
            loaded: true,
            movements: [],
            cursor: null,
            exhausted: false,
            loading: false,
          }),
          loaded: true,
          loading: false,
          revision: (cached?.revision ?? 0) + 1,
          movements,
        };
      } catch (cacheErr) {
        console.warn("[PERSIST-IMMEDIATE] cache update failed after commit:", cacheErr);
      }
      try {
        if (typeof localStorage !== "undefined") {
          localStorage.setItem(companyKey, JSON.stringify(committed.ledger));
        }
      } catch (storageError) {
        console.warn("[PERSIST-IMMEDIATE] localStorage write failed:", storageError);
      }
      try {
        await invalidateFondoCache({
          companyId: normalizedCompany,
          accountId: accountKey,
          resource: "movements",
        });
      } catch (cacheErr) {
        console.warn("[PERSIST-IMMEDIATE] cache invalidation failed after commit:", cacheErr);
      }
    }
    if (process.env.NODE_ENV !== "production") {
      console.log(`[PERSIST-IMMEDIATE] ${operationType} guardado (confirmed=true)`);
    }
    return {
      ok: true,
      confirmed: true,
      ledgerSnapshot: applied ? committedSnapshot ?? undefined : undefined,
      revision: committed.ledger.state.revision ?? 0,
      clientMutationId,
      ...(operationType === "delete" ? { deletedAtISO: nowISO } : {}),
    };
  } catch (err) {
    console.error(`[PERSIST-IMMEDIATE] Error guardando ${operationType} a Firestore:`, err);
    const errorReason =
      err instanceof Error
        ? err.message
        : typeof err === "string"
          ? err
          : (() => {
              try {
                return JSON.stringify(err);
              } catch {
                return String(err);
              }
            })();
    return { ok: false, confirmed: false, errorReason };
  }
}
