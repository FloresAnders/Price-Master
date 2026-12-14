import {
  isCreditNotePaymentRoundUpEligible,
  roundCreditNotePaymentAmount,
} from "../helpers";
import { calculateTotalRoundingSummary } from "./totalRounding";

export type MovementQueueScope = {
  databaseId: string;
  userId: string;
  ownerId: string;
  companyId: string;
  accountId: string;
  namespace: string;
};

export type FondoMovementQueueItem<TDraft = unknown> = {
  id: string;
  scopeKey: string;
  providerCode: string;
  providerName: string;
  invoiceNumbers: string[];
  displayTotal: number;
  currency: "CRC" | "USD";
  draft: TDraft;
  createdAt: number;
  updatedAt: number;
};

export type UpsertMovementQueueItemInput<TDraft> = Omit<
  FondoMovementQueueItem<TDraft>,
  "id" | "createdAt" | "updatedAt"
> & {
  existingId?: string | null;
};

type MovementQueueSummaryInput = {
  invoiceNumber: string;
  extraInvoices: Array<{
    invoiceNumber: string;
    amount: string;
    creditNotes?: Array<{ amount: number | string }>;
    roundUpToThousand?: boolean;
  }>;
  mainAmountBeforeRounding: number;
  mainAmountPayment: number;
  isEgreso: boolean;
  isIngreso: boolean;
  invoiceDocType: "FCO" | "FCR";
  roundUpToThousand: boolean;
  roundUpTotalToThousand: boolean;
  currency: "CRC" | "USD";
  accountKey?: string;
};

export type MovementQueueSummary = {
  invoiceNumbers: string[];
  displayTotal: number;
};

const money2 = (value: unknown): number => {
  const parsed = Number(value) || 0;
  return Math.max(0, Math.round(parsed * 100) / 100);
};

export function buildMovementQueueSummary({
  invoiceNumber,
  extraInvoices,
  mainAmountBeforeRounding,
  mainAmountPayment,
  isEgreso,
  isIngreso,
  invoiceDocType,
  roundUpToThousand,
  roundUpTotalToThousand,
  currency,
  accountKey,
}: MovementQueueSummaryInput): MovementQueueSummary {
  const amountsBeforeRounding = [money2(mainAmountBeforeRounding)];
  const individualRoundedAmounts = [money2(mainAmountPayment)];

  extraInvoices.forEach((invoice) => {
    const amount = money2(invoice.amount);
    const requestedCreditNotes = isEgreso
      ? (invoice.creditNotes ?? []).reduce(
          (sum, note) => sum + money2(note.amount),
          0,
        )
      : 0;
    const amountAfterCreditNotes = Math.max(
      0,
      amount - Math.min(amount, requestedCreditNotes),
    );
    const shouldRoundUp =
      (isEgreso || isIngreso) &&
      invoiceDocType === "FCO" &&
      roundUpToThousand &&
      invoice.roundUpToThousand !== false &&
      isCreditNotePaymentRoundUpEligible(
        amountAfterCreditNotes,
        currency,
        accountKey,
      );
    const payment =
      (isEgreso || isIngreso) && invoiceDocType === "FCO"
        ? roundCreditNotePaymentAmount(
            amountAfterCreditNotes,
            currency,
            accountKey,
            shouldRoundUp,
          )
        : amountAfterCreditNotes;
    amountsBeforeRounding.push(amountAfterCreditNotes);
    individualRoundedAmounts.push(payment);
  });

  const totalBeforeRounding = amountsBeforeRounding.reduce(
    (sum, amount) => sum + amount,
    0,
  );
  const canChooseTotalRoundUp =
    (isEgreso || isIngreso) &&
    invoiceDocType === "FCO" &&
    currency === "CRC" &&
    (!accountKey || accountKey === "FondoGeneral") &&
    extraInvoices.length > 0 &&
    isCreditNotePaymentRoundUpEligible(
      totalBeforeRounding,
      currency,
      accountKey,
    );
  const totalSummary = calculateTotalRoundingSummary({
    amountsBeforeRounding,
    individualRoundedAmounts,
    roundTotalUp: roundUpTotalToThousand && canChooseTotalRoundUp,
    currency,
    accountKey,
  });

  return {
    invoiceNumbers: [invoiceNumber, ...extraInvoices.map((item) => item.invoiceNumber)]
      .map((value) => String(value || "").trim())
      .filter(Boolean),
    displayTotal: totalSummary.finalTotal,
  };
}

export function resolveQueueItemIdToDelete(
  movementSaved: boolean,
  activeQueueItemId: string | null | undefined,
): string | null {
  if (!movementSaved) return null;
  const normalizedId = String(activeQueueItemId || "").trim();
  return normalizedId || null;
}

export function isMovementQueueLoadCurrent(
  requestId: number,
  latestRequestId: number,
  requestScopeKey: string,
  activeScopeKey: string,
): boolean {
  return (
    requestId === latestRequestId &&
    Boolean(requestScopeKey) &&
    requestScopeKey === activeScopeKey
  );
}

const DB_NAME = "timemaster-fondo-movement-queue";
const DB_VERSION = 1;
const STORE_NAME = "movements";
const SCOPE_INDEX_NAME = "scopeKey";

let dbPromise: Promise<IDBDatabase> | null = null;

const normalizeScopePart = (value: string): string =>
  String(value || "").trim().toLocaleLowerCase("es");

export function buildMovementQueueScopeKey(scope: MovementQueueScope): string {
  const parts = [
    scope.databaseId,
    scope.userId,
    scope.ownerId,
    scope.companyId,
    scope.accountId,
    scope.namespace,
  ].map(normalizeScopePart);
  if (parts.some((part) => !part)) {
    throw new Error("El alcance de pendientes de movimientos está incompleto.");
  }
  return JSON.stringify(parts);
}

function openOnce(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const database = request.result;
      if (!database.objectStoreNames.contains(STORE_NAME)) {
        const store = database.createObjectStore(STORE_NAME, { keyPath: "id" });
        store.createIndex(SCOPE_INDEX_NAME, "scopeKey", { unique: false });
      }
    };
    request.onsuccess = () => {
      const database = request.result;
      database.onversionchange = () => {
        database.close();
        dbPromise = null;
      };
      database.onclose = () => {
        dbPromise = null;
      };
      resolve(database);
    };
    request.onerror = () =>
      reject(request.error ?? new Error("No se pudo abrir la cola de movimientos."));
    request.onblocked = () => {
      // Las conexiones anteriores se liberan mediante onversionchange.
    };
  });
}

async function openMovementQueueDb(): Promise<IDBDatabase> {
  if (typeof indexedDB === "undefined") {
    throw new Error("IndexedDB no está disponible en este dispositivo.");
  }
  if (!dbPromise) {
    dbPromise = openOnce().catch((error) => {
      dbPromise = null;
      throw error;
    });
  }
  return dbPromise;
}

function requestToPromise<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () =>
      reject(request.error ?? new Error("Falló la operación en IndexedDB."));
  });
}

function transactionDone(transaction: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    transaction.oncomplete = () => resolve();
    transaction.onerror = () =>
      reject(transaction.error ?? new Error("Falló la transacción en IndexedDB."));
    transaction.onabort = () =>
      reject(transaction.error ?? new Error("Se canceló la transacción en IndexedDB."));
  });
}

function createId(now: number): string {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) {
    return crypto.randomUUID();
  }
  return `movement-${now}-${Math.random().toString(36).slice(2)}`;
}

export async function listMovementQueueItems<TDraft = unknown>(
  scopeKey: string,
): Promise<FondoMovementQueueItem<TDraft>[]> {
  if (!scopeKey) return [];
  const database = await openMovementQueueDb();
  const transaction = database.transaction(STORE_NAME, "readonly");
  const request = transaction
    .objectStore(STORE_NAME)
    .index(SCOPE_INDEX_NAME)
    .getAll(scopeKey) as IDBRequest<FondoMovementQueueItem<TDraft>[]>;
  const items = await requestToPromise(request);
  await transactionDone(transaction);
  return items.sort(
    (first, second) =>
      second.updatedAt - first.updatedAt || second.createdAt - first.createdAt,
  );
}

export async function upsertMovementQueueItem<TDraft>(
  input: UpsertMovementQueueItemInput<TDraft>,
): Promise<FondoMovementQueueItem<TDraft>> {
  if (!input.scopeKey) {
    throw new Error("El alcance del movimiento pendiente es obligatorio.");
  }
  const database = await openMovementQueueDb();
  const transaction = database.transaction(STORE_NAME, "readwrite");
  const store = transaction.objectStore(STORE_NAME);
  const existingId = String(input.existingId || "").trim();
  const existing = existingId
    ? await requestToPromise(
        store.get(existingId) as IDBRequest<FondoMovementQueueItem<TDraft> | undefined>,
      )
    : undefined;
  if (existing && existing.scopeKey !== input.scopeKey) {
    throw new Error("El movimiento pendiente pertenece a otro alcance.");
  }

  const now = Date.now();
  const item: FondoMovementQueueItem<TDraft> = {
    id: existing?.id || createId(now),
    scopeKey: input.scopeKey,
    providerCode: String(input.providerCode || "").trim(),
    providerName: String(input.providerName || input.providerCode || "").trim(),
    invoiceNumbers: input.invoiceNumbers
      .map((value) => String(value || "").trim())
      .filter(Boolean),
    displayTotal: Number.isFinite(input.displayTotal)
      ? Math.max(0, input.displayTotal)
      : 0,
    currency: input.currency === "USD" ? "USD" : "CRC",
    draft: input.draft,
    createdAt: existing?.createdAt ?? now,
    updatedAt: now,
  };
  store.put(item);
  await transactionDone(transaction);
  return item;
}

export async function deleteMovementQueueItem(
  id: string,
  scopeKey: string,
): Promise<boolean> {
  if (!id || !scopeKey) return false;
  const database = await openMovementQueueDb();
  const transaction = database.transaction(STORE_NAME, "readwrite");
  const store = transaction.objectStore(STORE_NAME);
  const existing = await requestToPromise(
    store.get(id) as IDBRequest<FondoMovementQueueItem | undefined>,
  );
  if (!existing || existing.scopeKey !== scopeKey) {
    await transactionDone(transaction);
    return false;
  }
  store.delete(id);
  await transactionDone(transaction);
  return true;
}
