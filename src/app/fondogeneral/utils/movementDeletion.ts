import type { LedgerExtraWrites } from "../../../services/movimientos-fondos";
import {
  FacturasService,
  withFacturaPendingForClosing,
  type FacturaMovement,
} from "../../../services/facturas";
import {
  CIERRE_FONDO_VENTAS_PROVIDER_NAME,
} from "../constants";
import type { FondoEntry } from "../types";
import {
  forceClearClosingGuards,
} from "./closing/closingGuards";
import {
  getFcrPaymentInvoiceId,
  getEffectiveLastCreatedAtMs,
  isAutoAdjustmentProvider,
  isPaidFcrMovement,
  parseLastCreatedCooldown,
  roundMoney2,
  stripUndefinedDeep,
} from "../utils/helpers";
import { getAuthoritativeNowISO } from "@/utils/serverTime";
import { resolveFcrRollbackAmounts } from "./invoicePayment/fcrRollbackAmounts";
import {
  queueFondoDeletionEmail,
  resolveFondoDeletionKind,
} from "./fondo/deletionNotification";
import type { DeletionRequesterOption } from "./fondo/deletionRequesters";
import type { CriticalMovementDeletionAuditInput } from "./fondo/persistence";

type LedgerSnapshot = {
  initialCRC: number;
  currentCRC: number;
  initialUSD: number;
  currentUSD: number;
};

type ToastType = "success" | "error" | "warning" | "info";

type MovementSnapshotRef = {
  current: { state?: { lockedUntil?: string } | null } | null;
};

type DeleteEntryState = {
  open: boolean;
  entry: FondoEntry | null;
};

type PersistMovementToFirestore = (
  updatedEntries: FondoEntry[],
  operationType: "create" | "edit" | "delete",
  change?: {
    upsert?: FondoEntry;
    deleteId?: string;
    before?: FondoEntry | null;
    deletionAudit?: CriticalMovementDeletionAuditInput;
  },
  extraWrites?: LedgerExtraWrites<FondoEntry>,
) => Promise<{
  ok: boolean;
  confirmed: boolean;
  ledgerSnapshot?: LedgerSnapshot;
  deletedAtISO?: string;
}>;

export interface MovementDeletionDeps {
  accountKey: string;
  company: string;
  providers: Array<{ code: string; name?: string | null }>;
  cierreFondoVentasProviderCode: string | null;
  latestCierreFondoVentasMovementId: string | null;
  isPrincipalAdmin: boolean;
  isSuperAdminUser: boolean;
  isSaving?: boolean;
  showToast: (message: string, type: ToastType, durationMs?: number) => void;
  setConfirmDeleteEntry: (value: DeleteEntryState) => void;
  confirmDeleteEntry?: DeleteEntryState;
  setIsSaving?: (value: boolean) => void;
  fondoEntries?: FondoEntry[];
  setFondoEntries?: (value: FondoEntry[]) => void;
  setLedgerSnapshot?: (value: LedgerSnapshot) => void;
  persistMovementToFirestore?: PersistMovementToFirestore;
  ownerAdminEmail?: string | null;
  user?: { email?: string | null; id?: string | null } | null;
  storageSnapshotRef: MovementSnapshotRef;
  lastDailyClosingSavedAtRef?: { current: number };
  lastMovementCreatedAtRef?: { current: number };
  lastMovementDedupeRef?: { current: { at: number; fingerprint: string } | null };
}

export function isMovementLocked(
  entry: FondoEntry,
  deps: Pick<MovementDeletionDeps, "accountKey" | "storageSnapshotRef">,
): boolean {
  if (isAutoAdjustmentProvider(entry.providerCode)) {
    return true;
  }

  if (deps.accountKey !== "FondoGeneral") {
    return false;
  }

  const lockedUntil = deps.storageSnapshotRef.current?.state?.lockedUntil;
  if (!lockedUntil) {
    return false;
  }

  try {
    const movementTime = new Date(entry.createdAt).getTime();
    const lockTime = new Date(lockedUntil).getTime();
    return movementTime <= lockTime;
  } catch {
    return false;
  }
}

export function isCierreFondoVentasMovement(
  entry: FondoEntry,
  deps: Pick<
    MovementDeletionDeps,
    "providers" | "cierreFondoVentasProviderCode"
  >,
): boolean {
  try {
    if (deps.cierreFondoVentasProviderCode) {
      return entry.providerCode === deps.cierreFondoVentasProviderCode;
    }
    const providerName = deps.providers
      .find((p) => p.code === entry.providerCode)
      ?.name?.toUpperCase();
    return providerName === CIERRE_FONDO_VENTAS_PROVIDER_NAME;
  } catch {
    return false;
  }
}

export async function handleDeleteMovement(
  entry: FondoEntry,
  deps: MovementDeletionDeps,
): Promise<void> {
  if (isCierreFondoVentasMovement(entry, deps)) {
    if (
      !deps.latestCierreFondoVentasMovementId ||
      entry.id !== deps.latestCierreFondoVentasMovementId
    ) {
      deps.showToast(
        "Solo se permite eliminar el último cierre de Fondo Ventas.",
        "warning",
        6000,
      );
      return;
    }
  }

  if (!deps.isPrincipalAdmin && !deps.isSuperAdminUser) {
    deps.showToast(
      "Solo un admin duenio o un superadmin puede eliminar movimientos",
      "error",
    );
    return;
  }

  if (isMovementLocked(entry, deps)) {
    deps.showToast(
      "Este movimiento está bloqueado (anterior al último cierre) y no puede eliminarse.",
      "error",
    );
    return;
  }

  if (isAutoAdjustmentProvider(entry.providerCode)) {
    deps.showToast("Los ajustes automáticos no se pueden eliminar.", "error");
    return;
  }

  deps.setConfirmDeleteEntry({ open: true, entry });
}

export async function confirmDeleteMovement(
  deps: MovementDeletionDeps,
  reason?: string,
  requester?: DeletionRequesterOption | null,
): Promise<void> {
  const entry = deps.confirmDeleteEntry?.entry;
  if (!entry) return;

  const deletionKind =
    resolveFondoDeletionKind(entry, deps.providers) ??
    (isCierreFondoVentasMovement(entry, deps)
      ? "sales-fund-closing"
      : null);
  const normalizedReason = String(reason || "").trim();
  if (
    deletionKind &&
    (!normalizedReason ||
      !requester?.id ||
      !requester.name ||
      !requester.source ||
      (requester.source === "control-horario" &&
        !Number.isInteger(requester.employeeIndex)))
  ) {
    deps.showToast(
      "Debe indicar el motivo y seleccionar quién solicitó el borrado.",
      "warning",
      5000,
    );
    return;
  }

  if (deps.isSaving) return;
  deps.setIsSaving?.(true);

  try {
    if (isCierreFondoVentasMovement(entry, deps)) {
      if (
        !deps.latestCierreFondoVentasMovementId ||
        entry.id !== deps.latestCierreFondoVentasMovementId
      ) {
        deps.showToast(
          "Solo se permite eliminar el último cierre de Fondo Ventas.",
          "warning",
          6000,
        );
        deps.setConfirmDeleteEntry({ open: false, entry: null });
        return;
      }
    }

    if (!deps.isPrincipalAdmin && !deps.isSuperAdminUser) {
      deps.showToast("No autorizado para eliminar este movimiento", "error", 5000);
      deps.setConfirmDeleteEntry({ open: false, entry: null });
      return;
    }

    const normalizedCompany = String(deps.company || "").trim();
    const rollbackAt = normalizedCompany ? await getAuthoritativeNowISO() : "";
    let linkedInvoiceMissing = false;
    const facturaRollbackWrites: LedgerExtraWrites<FondoEntry> | undefined =
      normalizedCompany
        ? {
            prepare: async (reader, { before }) => {
              if (!before || !isPaidFcrMovement(before)) return;
              const invoiceId = getFcrPaymentInvoiceId(before);
              if (!invoiceId) return;

              const invoiceRef = FacturasService.buildMovementRef(normalizedCompany, invoiceId);
              const invoiceSnap = await reader.get(invoiceRef);
              if (!invoiceSnap.exists()) {
                linkedInvoiceMissing = true;
                throw new Error("FCR_INVOICE_NOT_FOUND");
              }
              const invoiceData = invoiceSnap.data() as FacturaMovement;
              const rollback = resolveFcrRollbackAmounts(before);
              const totalAmount = Math.max(0, roundMoney2(invoiceData.originalAmount ?? invoiceData.amount));
              const currentPaid = Math.max(0, roundMoney2(invoiceData.paidAmount));
              const nextPaid = Math.max(0, Math.min(totalAmount, roundMoney2(currentPaid - rollback.invoiceReduction)));
              const nextBalance = Math.max(0, roundMoney2(totalAmount - nextPaid));
              const nextStatus = nextBalance === 0 ? "PAGADA" : nextPaid > 0 ? "PARCIAL" : "PENDIENTE";

              const appliedCreditNotes = rollback.creditNotesToRelease;
              const remainingAppliedNotes = [...(invoiceData.appliedCreditNotes ?? [])];
              for (const note of appliedCreditNotes) {
                const index = remainingAppliedNotes.findIndex((existing) =>
                  existing.id === note.id && roundMoney2(existing.appliedAmount) === roundMoney2(note.appliedAmount));
                if (index >= 0) remainingAppliedNotes.splice(index, 1);
              }
              const noteWrites = await Promise.all(
                appliedCreditNotes.map(async (note) => {
                  const noteId = String(note?.id || "").trim();
                  const appliedAmount = Math.max(0, roundMoney2(note?.appliedAmount));
                  if (!noteId || appliedAmount <= 0) return null;

                  const noteRef = FacturasService.buildMovementRef(normalizedCompany, noteId);
                  const noteSnap = await reader.get(noteRef);
                  if (!noteSnap.exists()) return null;
                  const noteData = noteSnap.data() as FacturaMovement;
                  const noteTotal = Math.max(0, roundMoney2(noteData.originalAmount ?? noteData.amount));
                  const currentNotePaid = Math.max(0, roundMoney2(noteData.paidAmount));
                  const nextNotePaid = Math.max(0, Math.min(noteTotal, roundMoney2(currentNotePaid - appliedAmount)));
                  const nextNoteBalance = Math.max(0, roundMoney2(noteTotal - nextNotePaid));
                  const nextNoteStatus = nextNotePaid <= 0
                    ? "PENDIENTE"
                    : nextNoteBalance === 0 ? "REBAJADA" : "PARCIAL";
                  return {
                    noteRef,
                    payload: {
                      ...noteData,
                      id: noteId,
                      empresa: normalizedCompany,
                      paidAmount: nextNotePaid,
                      balanceDue: nextNoteBalance,
                      amountDue: nextNoteBalance,
                      paymentStatus: nextNoteStatus,
                      updateAt: rollbackAt,
                    } as FacturaMovement,
                  };
                }),
              );

              return (writer) => {
                writer.set(invoiceRef, stripUndefinedDeep(withFacturaPendingForClosing({
                  ...invoiceData,
                  id: invoiceId,
                  empresa: normalizedCompany,
                  paidAmount: nextPaid,
                  balanceDue: nextBalance,
                  amountDue: nextBalance,
                  paymentStatus: nextStatus,
                  appliedCreditNotes: remainingAppliedNotes,
                  updateAt: rollbackAt,
                })), { merge: true });
                noteWrites.forEach((noteWrite) => {
                  if (!noteWrite) return;
                  writer.set(
                    noteWrite.noteRef,
                    stripUndefinedDeep(withFacturaPendingForClosing(noteWrite.payload)),
                    { merge: true },
                  );
                });
              };
            },
          }
        : undefined;

    const updatedEntries = (deps.fondoEntries || []).filter((e) => e.id !== entry.id);
    const saved = await deps.persistMovementToFirestore?.(
      updatedEntries,
      "delete",
      {
        deleteId: entry.id,
        before: entry,
        deletionAudit:
          deletionKind && requester
            ? {
                deletionKind,
                reason: normalizedReason,
                requestedBy: {
                  id: requester.id,
                  name: requester.name,
                  source: requester.source,
                  ...(requester.employeeIndex === undefined
                    ? {}
                    : { employeeIndex: requester.employeeIndex }),
                },
              }
            : undefined,
      },
      facturaRollbackWrites,
    );

    if (!saved?.ok) {
      deps.showToast(
        linkedInvoiceMissing
          ? "No se encontró la factura asociada al pago eliminado."
          : "Error al eliminar el movimiento. Por favor, intente de nuevo.",
        "error",
        5000,
      );
      return;
    }

    try {
      const isCierreVentas = isCierreFondoVentasMovement(entry, deps);
      if (normalizedCompany.length > 0 && isCierreVentas) {
        await forceClearClosingGuards(
          normalizedCompany,
          "delete_cierre_fondo_ventas",
          deps.user ?? null,
        );

        if (deps.lastDailyClosingSavedAtRef) deps.lastDailyClosingSavedAtRef.current = 0;
        if (deps.lastMovementDedupeRef) deps.lastMovementDedupeRef.current = null;
        if (typeof window !== "undefined") {
          const dailyKey = `fondogeneral-lastDailyClosingSavedAt:${normalizedCompany}`;
          const createdKey = `fondogeneral-lastMovementCreatedAt:${normalizedCompany}:${deps.accountKey}`;
          const dedupeKey = `fondogeneral-lastMovementDedupe:${normalizedCompany}:${deps.accountKey}`;
          const previousCooldownAt = getEffectiveLastCreatedAtMs(
            parseLastCreatedCooldown(localStorage.getItem(createdKey)),
          );
          localStorage.removeItem(dailyKey);
          if (previousCooldownAt > 0) {
            localStorage.setItem(createdKey, JSON.stringify({ at: previousCooldownAt }));
            if (deps.lastMovementCreatedAtRef)
              deps.lastMovementCreatedAtRef.current = previousCooldownAt;
          } else {
            localStorage.removeItem(createdKey);
            if (deps.lastMovementCreatedAtRef) deps.lastMovementCreatedAtRef.current = 0;
          }
          localStorage.removeItem(dedupeKey);
        }
      }
    } catch {
      // ignore
    }

    deps.setFondoEntries?.(updatedEntries);
    if (saved.ledgerSnapshot) {
      deps.setLedgerSnapshot?.(saved.ledgerSnapshot);
    }

    deps.setConfirmDeleteEntry({ open: false, entry: null });

    if (deletionKind && requester) {
      const delivery = await queueFondoDeletionEmail({
        to: deps.ownerAdminEmail,
        company: normalizedCompany,
        deletionKind,
        originalDateISO: entry.createdAt,
        deletedAtISO: saved.deletedAtISO ?? "",
        originalManager: entry.manager,
        requesterName: requester.name,
        reason: normalizedReason,
      });
      if (delivery.status !== "sent") {
        deps.showToast(
          delivery.status === "skipped"
            ? "Movimiento eliminado, pero la empresa no tiene correo de administrador disponible."
            : "Movimiento eliminado, pero no se pudo enviar el correo al administrador.",
          "warning",
          6000,
        );
      }
    }

    if (saved.confirmed) {
      deps.showToast("Movimiento eliminado exitosamente", "success");
    } else {
      deps.showToast(
        "Eliminación guardada localmente; pendiente de sincronización (revisa tu conexión).",
        "warning",
        6000,
      );
    }
  } finally {
    deps.setIsSaving?.(false);
  }
}

export async function cancelDeleteMovement(
  deps: Pick<MovementDeletionDeps, "setConfirmDeleteEntry">,
): Promise<void> {
  deps.setConfirmDeleteEntry({ open: false, entry: null });
}
