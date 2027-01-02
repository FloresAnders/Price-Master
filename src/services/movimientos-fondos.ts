import {
  collection,
  deleteDoc,
  doc,
  getDocs,
  getDocFromServer,
  getDocsFromServer,
  onSnapshot,
  getCountFromServer,
  limit,
  orderBy,
  query,
  runTransaction,
  setDoc,
  updateDoc,
  serverTimestamp,
  startAfter,
  where,
  writeBatch,
  type Query,
  type QueryConstraint,
  type QuerySnapshot,
  type QueryDocumentSnapshot,
  type DocumentData,
  type DocumentReference,
  type DocumentSnapshot,
  type Transaction,
} from "firebase/firestore";
import { db } from "@/config/firebase";
import { FirestoreService } from "./firestore";
import movimientosFondosDocs from "@/data/movimientosFondosDocs.json";
import type { FacturaMovement } from "./facturas";

export type MovementCurrencyKey = "CRC" | "USD";
export type MovementAccountKey =
  | "FondoGeneral"
  | "BCR"
  | "BN"
  | "BAC"
  | "CajaNegra"
  | "Tucan"
  | "Tiempos";

export type PendingNightDailyClosing = {
  version: 1;
  movementId: string;
  /** Apertura nocturna que seguía vigente al registrar las ventas a la mañana siguiente. */
  recoveredOpeningId?: string;
  turno: "N";
  createdAt: string;
  dueAt: string;
  operationalDateKey: string;
  manager: string;
  minutesAfterEnd: number;
};

export type MovementRecordBase = {
  id: string;
  createdAt: string;
  accountId: MovementAccountKey;
  currency: MovementCurrencyKey;
  amount?: number;
  amountEgreso?: number;
  amountIngreso?: number;
  amountPayment?: number;
  roundingAdjustment?: number;
  totalRoundingAdjustment?: number;
  appliedCreditNotes?: unknown[];
  manager2?: string;
  updateAt?: string;
  pendingNightDailyClosing?: PendingNightDailyClosing;
};

const ACCOUNT_KEYS: MovementAccountKey[] = [
  "FondoGeneral",
  "BCR",
  "BN",
  "BAC",
  "CajaNegra",
  "Tucan",
  "Tiempos",
];
const CURRENCY_KEYS: MovementCurrencyKey[] = ["CRC", "USD"];

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (!value || typeof value !== "object") return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

/**
 * Firestore does not accept `undefined` anywhere in the payload.
 * This removes `undefined` keys deeply while preserving non-plain objects
 * (Timestamp, Date, GeoPoint, DocumentReference, FieldValue, etc.).
 */
function stripUndefinedDeep<T>(value: T): T {
  if (value === undefined) return value;

  if (Array.isArray(value)) {
    return (
      value
        .map((v) => stripUndefinedDeep(v))
        // Firestore doesn't support `undefined` items either.
        .filter((v) => v !== undefined) as any
    );
  }

  if (isPlainObject(value)) {
    const out: Record<string, unknown> = {};
    Object.entries(value).forEach(([k, v]) => {
      const cleaned = stripUndefinedDeep(v as any);
      if (cleaned !== undefined) out[k] = cleaned;
    });
    return out as any;
  }

  return value;
}

type LegacyMovementBucket<T = unknown> = {
  movements?: T[];
};

type LegacyMovementAccount<T = unknown> = Partial<
  Record<MovementCurrencyKey, LegacyMovementBucket<T>>
>;
type LegacyMovementAccounts<T = unknown> = Partial<
  Record<MovementAccountKey, LegacyMovementAccount<T>>
>;

export type MovementCurrencySettings = {
  enabled: boolean;
  initialBalance: number;
  currentBalance: number;
};

export type MovementConfigurationAccount = {
  id: MovementAccountKey;
  label: string;
  supportedCurrencies: MovementCurrencyKey[];
};

export type MovementConfigurationCurrency = {
  code: MovementCurrencyKey;
  enabled: boolean;
};

export type MovementConfiguration = {
  accounts: MovementConfigurationAccount[];
  currencies: MovementConfigurationCurrency[];
};

export type MovementOperations<T = unknown> = {
  movements: T[];
};

export type MovementAccountBalance = MovementCurrencySettings & {
  accountId: MovementAccountKey;
  currency: MovementCurrencyKey;
};

export type LedgerMovementChange = {
  kind: "movement";
  revision: number;
  movementId: string;
  operation: "create" | "edit" | "delete";
  accountId: MovementAccountKey;
  currency: MovementCurrencyKey;
  updatedAt: string;
  clientMutationId?: string;
};

export type LedgerInvoicePaymentChange = {
  kind: "invoice-payment";
  revision: number;
  invoiceId: string;
  accountId: MovementAccountKey;
  currency: MovementCurrencyKey;
  updatedAt: string;
  clientMutationId?: string;
};

export type LedgerFundTransferChange = {
  kind: "fund-transfer";
  revision: number;
  sourceMovementId: string;
  sourceAccountId: MovementAccountKey;
  destinationMovementId: string;
  destinationAccountId: MovementAccountKey;
  currency: MovementCurrencyKey;
  updatedAt: string;
  clientMutationId?: string;
};

export type LedgerLastChange =
  | LedgerMovementChange
  | LedgerInvoicePaymentChange
  | LedgerFundTransferChange;

export type MovementStorageState = {
  balancesByAccount: MovementAccountBalance[];
  updatedAt: string;
  lockedUntil?: string; // ISO timestamp del último cierre registrado
  revision?: number;
  lastChange?: LedgerLastChange;
  pendingNightDailyClosing?: PendingNightDailyClosing;
};

type LegacyMovementMetadata = {
  accounts?: Record<
    MovementAccountKey,
    Record<MovementCurrencyKey, MovementCurrencySettings>
  >;
  currencies?: Record<MovementCurrencyKey, MovementCurrencySettings>;
  updatedAt?: string;
};

export type MovementStorage<T = unknown> = {
  company: string;
  configuration: MovementConfiguration;
  operations: MovementOperations<T>;
  state: MovementStorageState;
};

export type LedgerAtomicWriter = Pick<Transaction, "set" | "update" | "delete">;
export type LedgerTransactionReader = Pick<Transaction, "get">;
export type LedgerPreparedWrites<TMovement extends Partial<MovementRecordBase>> = {
  prepare: (
    reader: LedgerTransactionReader,
    context: { before: (TMovement & { id: string }) | null },
  ) => Promise<((writer: LedgerAtomicWriter) => void) | void>;
};
export type LedgerExtraWrites<TMovement extends Partial<MovementRecordBase>> =
  | ((writer: LedgerAtomicWriter) => void)
  | LedgerPreparedWrites<TMovement>;

export type LedgerTransactionRequest<
  TMovement extends Partial<MovementRecordBase>,
  TStorage,
> = {
  docId: string;
  company: string;
  operation: "create" | "edit" | "delete";
  movementId: string;
  accountId: MovementAccountKey;
  after?: TMovement & { id: string };
  mutateLedger: (context: {
    ledger: MovementStorage<TStorage>;
    before: (TMovement & { id: string }) | null;
  }) => {
    ledger: MovementStorage<TStorage>;
    storedMovement?: TMovement & { id: string };
  };
  extraWrites?: (
    writer: LedgerAtomicWriter,
    context: { before: (TMovement & { id: string }) | null },
  ) => void;
  prepareExtraWrites?: LedgerPreparedWrites<TMovement>["prepare"];
};

export type LedgerTransactionResult<
  TMovement extends Partial<MovementRecordBase>,
  TStorage,
> = {
  ledger: MovementStorage<TStorage>;
  before: (TMovement & { id: string }) | null;
};

export type MovimientosFondosExportBundle<
  TMovement = unknown,
  TLedgerMovement = unknown,
> = {
  kind: "MovimientosFondosExportBundle";
  version: 1;
  exportedAt: string;
  docId: string;
  ledger: MovementStorage<TLedgerMovement>;
  movements: Array<TMovement & { id: string }>;
};

const MOVEMENT_STORAGE_PREFIX = "movements";
const DEFAULT_ACCOUNT_LABELS: Record<MovementAccountKey, string> = {
  FondoGeneral: "Fondo General",
  BCR: "BCR",
  BN: "BN",
  BAC: "BAC",
  CajaNegra: "Caja Negra",
  Tucan: "Tucan",
  Tiempos: "Tiempos",
};

export class MovimientosFondosService {
  static readonly COLLECTION_NAME = "MovimientosFondos";
  static readonly MOVEMENTS_SUBCOLLECTION = "movements";
  static readonly CAJA_NEGRA_SUBCOLLECTION = "cajanegra";
  static readonly TUCAN_SUBCOLLECTION = "tucan";
  static readonly TIEMPOS_SUBCOLLECTION = "tiempos";

  private static isStandaloneSubcollectionAccount(
    accountId?: MovementAccountKey,
  ): boolean {
    return (
      accountId === "CajaNegra" ||
      accountId === "Tucan" ||
      accountId === "Tiempos"
    );
  }

  private static resolveMovementsSubcollection(
    accountId?: MovementAccountKey,
  ): string {
    if (accountId === "CajaNegra") return this.CAJA_NEGRA_SUBCOLLECTION;
    if (accountId === "Tucan") return this.TUCAN_SUBCOLLECTION;
    if (accountId === "Tiempos") return this.TIEMPOS_SUBCOLLECTION;
    return this.MOVEMENTS_SUBCOLLECTION;
  }

  static buildMovementStorageKey(identifier: string): string {
    return `${MOVEMENT_STORAGE_PREFIX}_${identifier && identifier.length > 0 ? identifier : "global"}`;
  }

  static buildCompanyMovementsKey(companyName: string): string {
    const resolved = this.resolveCompanyMovementsDocId(companyName);
    return resolved ?? this.buildMovementStorageKey((companyName || "").trim());
  }

  static buildMovementRef(
    docId: string,
    movementId: string,
    accountId?: MovementAccountKey,
  ) {
    return doc(
      this.movementsCollectionRef(docId, accountId),
      movementId,
    );
  }

  static buildMovementDeletionAuditRef(docId: string, auditId: string) {
    return doc(
      db,
      this.COLLECTION_NAME,
      docId,
      "deletions",
      auditId,
    );
  }

  static subscribeToLedger<T = unknown>(
    docId: string,
    onNext: (snapshot: {
      storage: MovementStorage<T>;
      hasPendingWrites: boolean;
      fromCache: boolean;
    }) => void,
    onError: (error: Error) => void,
  ): () => void {
    return onSnapshot(
      doc(db, this.COLLECTION_NAME, docId),
      { includeMetadataChanges: true },
      (snapshot) => onNext({
        storage: this.ensureMovementStorageShape<T>(snapshot.data(), ""),
        hasPendingWrites: snapshot.metadata.hasPendingWrites,
        fromCache: snapshot.metadata.fromCache,
      }),
      onError,
    );
  }

  static async getMovementById<T = unknown>(
    docId: string,
    movementId: string,
    accountId: MovementAccountKey,
  ): Promise<(T & { id: string; accountId: MovementAccountKey; currency: MovementCurrencyKey }) | null> {
    const snapshot = await getDocFromServer(this.buildMovementRef(docId, movementId, accountId));
    if (!snapshot.exists()) return null;
    const data = snapshot.data();
    return {
      ...data,
      id: snapshot.id,
      accountId: this.isMovementAccountKey(data.accountId) ? data.accountId : accountId,
      currency: this.isMovementCurrencyKey(data.currency) ? data.currency : "CRC",
    } as T & { id: string; accountId: MovementAccountKey; currency: MovementCurrencyKey };
  }

  static buildInvoicePaymentMovement(input: {
    company: string;
    invoice: FacturaMovement;
    paymentAmount: number;
    updateAt: string;
    manager2?: string;
    /** Diferencia absorbida como redondeo entre el monto aplicado y el debitado. */
    roundingAbsorbed?: number;
  }): Record<string, unknown> & { id: string } {
    const invoice = input.invoice;
    const paymentAmount = Math.max(
      0,
      Math.round((Number(input.paymentAmount) || 0) * 100) / 100,
    );
    const roundingAbsorbed = Math.max(
      0,
      Math.round((Number(input.roundingAbsorbed) || 0) * 100) / 100,
    );
    const updateAt = String(input.updateAt || new Date().toISOString());
    const invoiceCreatedAt = String(invoice.createdAt || "");
    const paymentKey = updateAt.replace(/[:.]/g, "-");
    const originalAmount = Math.max(
      0,
      Math.round((Number(invoice.originalAmount ?? invoice.amount) || 0) * 100) / 100,
    );
    const amountDue = Math.max(
      0,
      Math.round((Number(invoice.amountDue ?? invoice.balanceDue) || 0) * 100) / 100,
    );
    return {
      id: `fcr-pago-${invoice.id}-${paymentKey}`,
      empresa: String(input.company || invoice.empresa || "").trim(),
      accountId: invoice.accountId,
      providerCode: invoice.providerCode,
      invoiceNumber: invoice.invoiceNumber,
      invoiceDocType: "FCR",
      paymentType: invoice.paymentType,
      originalAmount,
      amountDue,
      amountEgreso: paymentAmount,
      amountIngreso: 0,
      amount: paymentAmount,
      ...(roundingAbsorbed > 0 ? { roundingAbsorbed } : {}),
      manager: invoice.manager,
      ...(Array.isArray(invoice.appliedCreditNotes) &&
      invoice.appliedCreditNotes.length > 0
        ? { appliedCreditNotes: invoice.appliedCreditNotes }
        : {}),
      ...(String(input.manager2 || "").trim()
        ? { manager2: String(input.manager2 || "").trim() }
        : {}),
      notes: invoice.notes,
      createdAt: updateAt,
      ...(invoiceCreatedAt ? { invoiceCreatedAt } : {}),
      updateAt,
      currency: invoice.currency,
    };
  }

  /**
   * Resolve the MovimientosFondos document id for a given empresa/company.
   * Uses a JSON mapping for easy future updates.
   */
  static resolveCompanyMovementsDocId(companyName: string): string | null {
    const raw = String(companyName || "");
    const base = raw.replace(/\s+/g, " ").trim();
    if (!base) return null;

    const normalizeKey = (value: string) =>
      value.replace(/\s+/g, " ").trim().toUpperCase();
    const stripParens = (value: string) =>
      value
        .replace(/\s*\([^)]*\)\s*/g, " ")
        .replace(/\s+/g, " ")
        .trim();

    const candidates = [
      normalizeKey(base),
      normalizeKey(stripParens(base)),
    ].filter((v, idx, arr) => Boolean(v) && arr.indexOf(v) === idx);

    const map = movimientosFondosDocs as unknown as Record<string, string>;

    const docId = candidates.reduce<string>((acc, key) => {
      if (acc) return acc;
      return typeof map[key] === "string" ? map[key].trim() : "";
    }, "");
    if (!docId) return null;
    // Defensive: ensure the stored docId follows the expected prefix.
    if (!docId.startsWith(`${MOVEMENT_STORAGE_PREFIX}_`)) return null;
    return docId;
  }

  static buildLegacyOwnerMovementsKey(ownerId: string): string {
    return this.buildMovementStorageKey((ownerId || "").trim());
  }

  static createEmptyMovementStorage<T = unknown>(
    company: string,
  ): MovementStorage<T> {
    return {
      company,
      configuration: this.defaultConfiguration(),
      operations: { movements: [] },
      state: this.defaultState(),
    };
  }

  static ensureMovementStorageShape<T = unknown>(
    raw: unknown,
    company: string,
  ): MovementStorage<T> {
    const normalizedCompany = company || "";
    if (!raw || typeof raw !== "object") {
      return this.createEmptyMovementStorage<T>(normalizedCompany);
    }

    const candidate = raw as Partial<MovementStorage<T>> & {
      ownerId?: string;
      accounts?: LegacyMovementAccounts<T>;
      metadata?: LegacyMovementMetadata;
    };

    const storage = this.createEmptyMovementStorage<T>(normalizedCompany);
    storage.company = this.resolveCompany(
      candidate.company,
      candidate.ownerId,
      normalizedCompany,
    );
    storage.configuration = this.sanitizeConfiguration(candidate.configuration);
    storage.operations = this.sanitizeOperations(
      candidate.operations,
      candidate.accounts,
    );
    storage.state = this.sanitizeState(candidate.state, candidate.metadata);

    return storage;
  }

  private static resolveCompany(
    candidateCompany?: unknown,
    fallbackOwner?: unknown,
    defaultCompany?: string,
  ): string {
    if (
      typeof candidateCompany === "string" &&
      candidateCompany.trim().length > 0
    ) {
      return candidateCompany.trim();
    }
    if (typeof fallbackOwner === "string" && fallbackOwner.trim().length > 0) {
      return fallbackOwner.trim();
    }
    return defaultCompany || "";
  }

  private static defaultConfiguration(): MovementConfiguration {
    return {
      accounts: ACCOUNT_KEYS.map((id) => ({
        id,
        label: DEFAULT_ACCOUNT_LABELS[id],
        supportedCurrencies: [...CURRENCY_KEYS],
      })),
      currencies: CURRENCY_KEYS.map((code) => ({ code, enabled: true })),
    };
  }

  private static defaultState(): MovementStorageState {
    return {
      balancesByAccount: this.defaultAccountBalances(),
      updatedAt: new Date().toISOString(),
    };
  }

  private static defaultAccountBalances(): MovementAccountBalance[] {
    return ACCOUNT_KEYS.flatMap((accountId) =>
      CURRENCY_KEYS.map((currency) => ({
        accountId,
        currency,
        enabled: true,
        initialBalance: 0,
        currentBalance: 0,
      })),
    );
  }

  private static sanitizeConfiguration(
    config?: Partial<MovementConfiguration>,
  ): MovementConfiguration {
    const defaults = this.defaultConfiguration();
    if (!config) return defaults;

    const accountsSource = Array.isArray(config.accounts)
      ? config.accounts
      : [];
    const sanitizedAccounts: MovementConfigurationAccount[] = [];
    const seenAccounts = new Set<MovementAccountKey>();
    accountsSource.forEach((account) => {
      if (!this.isMovementAccountKey(account?.id)) return;
      const id = account!.id as MovementAccountKey;
      if (seenAccounts.has(id)) return;
      seenAccounts.add(id);
      sanitizedAccounts.push({
        id,
        label: this.resolveAccountLabel(account?.label, id),
        supportedCurrencies: this.sanitizeSupportedCurrencies(
          account?.supportedCurrencies,
        ),
      });
    });

    const currencySource = Array.isArray(config.currencies)
      ? config.currencies
      : [];
    const seenCurrencies = new Set<MovementCurrencyKey>();
    const sanitizedCurrencies: MovementConfigurationCurrency[] = [];
    currencySource.forEach((currency) => {
      if (!this.isMovementCurrencyKey(currency?.code)) return;
      const code = currency!.code as MovementCurrencyKey;
      if (seenCurrencies.has(code)) return;
      seenCurrencies.add(code);
      sanitizedCurrencies.push({
        code,
        enabled:
          currency?.enabled === undefined ? true : Boolean(currency.enabled),
      });
    });

    return {
      accounts:
        sanitizedAccounts.length > 0 ? sanitizedAccounts : defaults.accounts,
      currencies:
        sanitizedCurrencies.length > 0
          ? sanitizedCurrencies
          : defaults.currencies,
    };
  }

  private static sanitizeSupportedCurrencies(
    input?: unknown,
  ): MovementCurrencyKey[] {
    const list = Array.isArray(input) ? input : CURRENCY_KEYS;
    const seen = new Set<MovementCurrencyKey>();
    const sanitized: MovementCurrencyKey[] = [];
    list.forEach((item) => {
      if (!this.isMovementCurrencyKey(item)) return;
      const code = item as MovementCurrencyKey;
      if (seen.has(code)) return;
      seen.add(code);
      sanitized.push(code);
    });
    return sanitized.length > 0 ? sanitized : [...CURRENCY_KEYS];
  }

  private static resolveAccountLabel(
    label: unknown,
    accountId: MovementAccountKey,
  ): string {
    if (typeof label === "string" && label.trim().length > 0) {
      return label.trim();
    }
    return DEFAULT_ACCOUNT_LABELS[accountId] ?? accountId;
  }

  private static sanitizeOperations<T>(
    operations?: Partial<MovementOperations<T>>,
    legacyAccounts?: LegacyMovementAccounts<T>,
  ): MovementOperations<T> {
    if (operations && Array.isArray(operations.movements)) {
      return {
        movements: operations.movements.map((movement) =>
          this.ensureMovementEnvelope<T>(movement),
        ),
      };
    }

    if (legacyAccounts) {
      const flattened: T[] = [];
      ACCOUNT_KEYS.forEach((accountId) => {
        const account = legacyAccounts[accountId];
        if (!account) return;
        CURRENCY_KEYS.forEach((currency) => {
          const bucket = account[currency];
          if (!bucket?.movements || !Array.isArray(bucket.movements)) return;
          bucket.movements.forEach((movement) => {
            flattened.push(
              this.ensureMovementEnvelope<T>(movement, accountId, currency),
            );
          });
        });
      });
      return { movements: flattened };
    }

    return { movements: [] };
  }

  private static sanitizeState(
    state?: Partial<MovementStorageState> | null,
    legacyMetadata?: LegacyMovementMetadata,
  ): MovementStorageState {
    const defaults = this.defaultState();
    if (!state && !legacyMetadata) {
      return defaults;
    }

    const balancesByAccount = this.sanitizeAccountBalances(
      state?.balancesByAccount,
      legacyMetadata?.accounts,
      legacyMetadata?.currencies,
    );
    const updatedAt = this.resolveTimestamp(
      state?.updatedAt ?? legacyMetadata?.updatedAt ?? defaults.updatedAt,
    );

    const result: MovementStorageState = {
      balancesByAccount,
      updatedAt,
    };

    // Preservar lockedUntil si existe
    if (state?.lockedUntil) {
      result.lockedUntil = state.lockedUntil;
    }

    const pending = state?.pendingNightDailyClosing;
    if (
      pending?.version === 1 &&
      pending.turno === "N" &&
      typeof pending.movementId === "string" &&
      pending.movementId.trim().length > 0 &&
      typeof pending.createdAt === "string" &&
      Number.isFinite(Date.parse(pending.createdAt)) &&
      typeof pending.dueAt === "string" &&
      Number.isFinite(Date.parse(pending.dueAt)) &&
      typeof pending.operationalDateKey === "string" &&
      /^\d{4}-\d{2}-\d{2}$/.test(pending.operationalDateKey) &&
      typeof pending.manager === "string" &&
      typeof pending.minutesAfterEnd === "number" &&
      Number.isFinite(pending.minutesAfterEnd) &&
      pending.minutesAfterEnd >= 0
    ) {
      result.pendingNightDailyClosing = {
        ...pending,
        movementId: pending.movementId.trim(),
        createdAt: new Date(pending.createdAt).toISOString(),
        dueAt: new Date(pending.dueAt).toISOString(),
        manager: pending.manager.trim(),
        minutesAfterEnd: Math.trunc(pending.minutesAfterEnd),
      };
    }

    const revision = state?.revision;
    if (typeof revision === "number" && Number.isFinite(revision) && revision >= 0) {
      result.revision = Math.trunc(revision);
    }

    const change = state?.lastChange;
    if (
      change?.kind === "movement" &&
      typeof change.revision === "number" &&
      Number.isFinite(change.revision) &&
      change.revision >= 0 &&
      typeof change.movementId === "string" &&
      change.movementId.length > 0 &&
      (change.operation === "create" || change.operation === "edit" || change.operation === "delete") &&
      this.isMovementAccountKey(change.accountId) &&
      this.isMovementCurrencyKey(change.currency) &&
      typeof change.updatedAt === "string" &&
      change.updatedAt.length > 0 &&
      (change.clientMutationId === undefined || typeof change.clientMutationId === "string")
    ) {
      result.lastChange = { ...change, revision: Math.trunc(change.revision) };
    } else if (
      change?.kind === "invoice-payment" &&
      typeof change.revision === "number" && Number.isFinite(change.revision) && change.revision >= 0 &&
      typeof change.invoiceId === "string" && change.invoiceId.length > 0 &&
      this.isMovementAccountKey(change.accountId) &&
      this.isMovementCurrencyKey(change.currency) &&
      typeof change.updatedAt === "string" && change.updatedAt.length > 0
    ) {
      result.lastChange = { ...change, revision: Math.trunc(change.revision) };
    } else if (
      change?.kind === "fund-transfer" &&
      typeof change.revision === "number" && Number.isFinite(change.revision) && change.revision >= 0 &&
      typeof change.sourceMovementId === "string" && change.sourceMovementId.length > 0 &&
      this.isMovementAccountKey(change.sourceAccountId) &&
      typeof change.destinationMovementId === "string" && change.destinationMovementId.length > 0 &&
      this.isMovementAccountKey(change.destinationAccountId) &&
      change.sourceAccountId !== change.destinationAccountId &&
      this.isMovementCurrencyKey(change.currency) &&
      typeof change.updatedAt === "string" && change.updatedAt.length > 0 &&
      (change.clientMutationId === undefined || typeof change.clientMutationId === "string")
    ) {
      result.lastChange = { ...change, revision: Math.trunc(change.revision) };
    }

    return result;
  }

  private static sanitizeAccountBalances(
    balances?: MovementAccountBalance[] | null,
    legacyAccounts?: Record<
      MovementAccountKey,
      Record<MovementCurrencyKey, MovementCurrencySettings>
    >,
    legacyCurrencies?: Record<MovementCurrencyKey, MovementCurrencySettings>,
  ): MovementAccountBalance[] {
    const defaults = this.defaultAccountBalances();
    const map = new Map<string, MovementAccountBalance>();

    if (Array.isArray(balances)) {
      balances.forEach((balance) => {
        if (
          !this.isMovementAccountKey(balance?.accountId) ||
          !this.isMovementCurrencyKey(balance?.currency)
        )
          return;
        const key = this.buildAccountBalanceKey(
          balance.accountId as MovementAccountKey,
          balance.currency as MovementCurrencyKey,
        );
        map.set(key, {
          accountId: balance.accountId as MovementAccountKey,
          currency: balance.currency as MovementCurrencyKey,
          enabled:
            balance.enabled === undefined ? true : Boolean(balance.enabled),
          initialBalance: this.sanitizeBalance(
            balance.initialBalance,
            balance.accountId as MovementAccountKey,
          ),
          currentBalance: this.sanitizeBalance(
            balance.currentBalance,
            balance.accountId as MovementAccountKey,
          ),
        });
      });
    }

    if (map.size === 0 && legacyAccounts) {
      ACCOUNT_KEYS.forEach((accountId) => {
        const account = legacyAccounts[accountId];
        if (!account) return;
        CURRENCY_KEYS.forEach((currency) => {
          const settings = account[currency];
          if (!settings) return;
          const key = this.buildAccountBalanceKey(accountId, currency);
          map.set(key, {
            accountId,
            currency,
            enabled:
              settings.enabled === undefined ? true : Boolean(settings.enabled),
            initialBalance: this.sanitizeBalance(
              settings.initialBalance,
              accountId,
            ),
            currentBalance: this.sanitizeBalance(
              settings.currentBalance,
              accountId,
            ),
          });
        });
      });
    }

    if (map.size === 0 && legacyCurrencies) {
      ACCOUNT_KEYS.forEach((accountId) => {
        CURRENCY_KEYS.forEach((currency) => {
          const settings = legacyCurrencies[currency];
          if (!settings) return;
          const key = this.buildAccountBalanceKey(accountId, currency);
          if (map.has(key)) return;
          map.set(key, {
            accountId,
            currency,
            enabled:
              settings.enabled === undefined ? true : Boolean(settings.enabled),
            initialBalance: this.sanitizeBalance(
              settings.initialBalance,
              accountId,
            ),
            currentBalance: this.sanitizeBalance(
              settings.currentBalance,
              accountId,
            ),
          });
        });
      });
    }

    return defaults.map(
      (defaultBalance) =>
        map.get(
          this.buildAccountBalanceKey(
            defaultBalance.accountId,
            defaultBalance.currency,
          ),
        ) ?? defaultBalance,
    );
  }

  private static ensureMovementEnvelope<T>(
    movement: unknown,
    fallbackAccount?: MovementAccountKey,
    fallbackCurrency?: MovementCurrencyKey,
  ): T {
    const base =
      movement && typeof movement === "object"
        ? { ...(movement as Record<string, unknown>) }
        : {};
    const accountId = this.isMovementAccountKey(
      (base as { accountId?: unknown }).accountId,
    )
      ? ((base as { accountId?: MovementAccountKey })
          .accountId as MovementAccountKey)
      : (fallbackAccount ?? "FondoGeneral");
    const currency = this.isMovementCurrencyKey(
      (base as { currency?: unknown }).currency,
    )
      ? ((base as { currency?: MovementCurrencyKey })
          .currency as MovementCurrencyKey)
      : (fallbackCurrency ?? "CRC");
    return {
      ...base,
      accountId,
      currency,
    } as T;
  }

  private static sanitizeBalance(
    value: unknown,
    _accountId: MovementAccountKey = "FondoGeneral",
  ): number {
    const parsed = typeof value === "number" ? value : Number(value);
    if (Number.isFinite(parsed)) {
      return Math.round(parsed * 100) / 100;
    }
    return 0;
  }

  private static resolveMovementAmount(record: Record<string, unknown>): number {
    const accountId = this.isMovementAccountKey(record.accountId)
      ? (record.accountId as MovementAccountKey)
      : "FondoGeneral";
    const ingreso = this.sanitizeBalance(record.amountIngreso, accountId);
    const egreso = this.sanitizeBalance(record.amountEgreso, accountId);
    const payment = this.sanitizeBalance(record.amountPayment, accountId);
    if (record.amountPayment !== undefined && egreso > 0) {
      return Math.max(0, Math.abs(payment));
    }
    return Math.max(Math.abs(ingreso), Math.abs(egreso));
  }

  private static normalizeMovementRecord<T extends Record<string, unknown>>(
    movement: T,
  ): T & { amount: number } {
    const normalized = { ...movement } as Record<string, unknown>;
    normalized.amount = this.resolveMovementAmount(normalized);
    return normalized as T & { amount: number };
  }

  private static buildAccountBalanceKey(
    accountId: MovementAccountKey,
    currency: MovementCurrencyKey,
  ): string {
    return `${accountId}_${currency}`;
  }

  private static resolveTimestamp(value: unknown): string {
    if (typeof value === "string" && value.trim().length > 0) {
      return value;
    }
    return new Date().toISOString();
  }

  private static isMovementAccountKey(
    value: unknown,
  ): value is MovementAccountKey {
    return (
      typeof value === "string" &&
      ACCOUNT_KEYS.includes(value as MovementAccountKey)
    );
  }

  private static isMovementCurrencyKey(
    value: unknown,
  ): value is MovementCurrencyKey {
    return (
      typeof value === "string" &&
      CURRENCY_KEYS.includes(value as MovementCurrencyKey)
    );
  }

  static async getDocument<T = unknown>(
    docId: string,
  ): Promise<MovementStorage<T> | null> {
    if (!docId) return null;
    const doc = await FirestoreService.getById(this.COLLECTION_NAME, docId);
    if (!doc) return null;
    const company =
      typeof (doc as MovementStorage<T>).company === "string"
        ? (doc as MovementStorage<T>).company
        : "";
    return this.ensureMovementStorageShape<T>(doc, company);
  }

  static async getDocumentFromServer<T = unknown>(
    docId: string,
  ): Promise<MovementStorage<T> | null> {
    if (!docId) throw new Error("LEDGER_DOCUMENT_REQUIRED");
    const snapshot = await getDocFromServer(doc(db, this.COLLECTION_NAME, docId));
    if (!snapshot.exists()) return null;
    const data = snapshot.data();
    const ledger = this.ensureMovementStorageShape<T>(data, data.company ?? "");
    // Never invent a fresh timestamp when comparing legacy server snapshots.
    ledger.state.updatedAt = typeof data.state?.updatedAt === "string" ? data.state.updatedAt : "";
    return ledger;
  }

  static async exportBundle<TMovement = unknown, TLedgerMovement = unknown>(
    docId: string,
  ): Promise<MovimientosFondosExportBundle<TMovement, TLedgerMovement> | null> {
    if (!docId) return null;
    const ledger = await this.getDocument<TLedgerMovement>(docId);
    if (!ledger) return null;
    const movements = await this.listAllMovements<TMovement>(docId);
    return {
      kind: "MovimientosFondosExportBundle",
      version: 1,
      exportedAt: new Date().toISOString(),
      docId,
      ledger,
      movements,
    };
  }

  static async importBundle<
    TMovement extends { id: string },
    TLedgerMovement = unknown,
  >(
    bundle: MovimientosFondosExportBundle<TMovement, TLedgerMovement>,
  ): Promise<{ upsertedMovements: number }> {
    if (!bundle?.docId) {
      throw new Error(
        "[MovimientosFondosService.importBundle] bundle.docId is required",
      );
    }
    if (!bundle.ledger) {
      throw new Error(
        "[MovimientosFondosService.importBundle] bundle.ledger is required",
      );
    }

    // Save ledger first
    await this.saveDocument(bundle.docId, bundle.ledger);

    const movements = Array.isArray(bundle.movements) ? bundle.movements : [];
    if (movements.length === 0) {
      return { upsertedMovements: 0 };
    }

    const migrated = await this.bulkUpsertMovements(bundle.docId, movements);
    return { upsertedMovements: migrated.upserted };
  }

  static async getAllDocuments<T = unknown>(): Promise<
    Array<MovementStorage<T> & { id: string }>
  > {
    const documents = await FirestoreService.getAll(this.COLLECTION_NAME);
    return documents.map((rawDoc) => {
      const { id, ...data } = rawDoc as MovementStorage<T> & { id: string };
      const company = typeof data.company === "string" ? data.company : "";
      const storage = this.ensureMovementStorageShape<T>(data, company);
      return {
        ...storage,
        id,
      };
    });
  }

  static async saveDocument<T = unknown>(
    docId: string,
    data: MovementStorage<T>,
  ): Promise<void> {
    if (!docId) return;
    await FirestoreService.addWithId(this.COLLECTION_NAME, docId, data);
  }

  static async updateLedgerLockTransaction<TMovement>(input: {
    docId: string;
    company: string;
    lockedUntil: string | null;
    nowISO: string;
  }): Promise<MovementStorage<TMovement>> {
    const ledgerRef = doc(db, this.COLLECTION_NAME, input.docId);
    return runTransaction(db, async (transaction) => {
      const snapshot = await transaction.get(ledgerRef);
      const ledger = snapshot.exists()
        ? this.ensureMovementStorageShape<TMovement>(snapshot.data(), input.company)
        : this.createEmptyMovementStorage<TMovement>(input.company);
      if (input.lockedUntil === null) {
        delete ledger.state.lockedUntil;
      } else {
        ledger.state.lockedUntil = input.lockedUntil;
      }
      ledger.state.updatedAt = input.nowISO;
      transaction.set(ledgerRef, stripUndefinedDeep(ledger) as DocumentData);
      return ledger;
    });
  }

  static async clearLegacyMovements(docId: string): Promise<void> {
    await updateDoc(doc(db, this.COLLECTION_NAME, docId), {
      "operations.movements": [],
    });
  }

  static async deleteDocument(docId: string): Promise<void> {
    if (!docId) return;
    await FirestoreService.delete(this.COLLECTION_NAME, docId);
  }

  private static movementsCollectionRef(docId: string, accountId?: MovementAccountKey) {
    return collection(
      db,
      this.COLLECTION_NAME,
      docId,
      this.resolveMovementsSubcollection(accountId),
    );
  }

  static async countMovements(
    docId: string,
    options?: { accountId?: MovementAccountKey },
  ): Promise<number> {
    if (!docId) return 0;
    const snapshot = await getCountFromServer(
      this.movementsCollectionRef(docId, options?.accountId),
    );
    return snapshot.data().count;
  }

  static async upsertMovement<T extends Partial<MovementRecordBase>>(
    docId: string,
    movement: T & { id: string },
    options?: { accountId?: MovementAccountKey },
  ): Promise<void> {
    if (!docId) return;
    if (!movement?.id) return;
    const resolvedAccountId =
      (movement as any)?.accountId &&
      this.isMovementAccountKey((movement as any).accountId)
        ? ((movement as any).accountId as MovementAccountKey)
        : options?.accountId;
    const movementRef = doc(
      this.movementsCollectionRef(docId, resolvedAccountId),
      movement.id,
    );
    // Do not duplicate id (docId already contains it). Keep the stored document clean.
    const record = this.normalizeMovementRecord({
      ...(movement as Record<string, unknown>),
    });
    delete (record as any).id;
    await setDoc(movementRef, stripUndefinedDeep(record) as any);
  }

  static async deleteMovement(
    docId: string,
    movementId: string,
    options?: { accountId?: MovementAccountKey },
  ): Promise<void> {
    if (!docId) return;
    if (!movementId) return;
    const movementRef = doc(
      this.movementsCollectionRef(docId, options?.accountId),
      movementId,
    );
    await deleteDoc(movementRef);
  }

  static async commitLedgerTransaction<
    TMovement extends Partial<MovementRecordBase>,
    TStorage,
  >(
    request: LedgerTransactionRequest<TMovement, TStorage>,
  ): Promise<LedgerTransactionResult<TMovement, TStorage>> {
    const mainRef: DocumentReference = doc(db, this.COLLECTION_NAME, request.docId);
    const movementRef: DocumentReference = this.buildMovementRef(
      request.docId,
      request.movementId,
      request.accountId,
    );
    return runTransaction(db, async (transaction) => {
      const ledgerSnapshot: DocumentSnapshot = await transaction.get(mainRef);
      const beforeSnapshot: DocumentSnapshot | null = request.operation === "create"
        ? null
        : await transaction.get(movementRef);
      if (beforeSnapshot && !beforeSnapshot.exists()) {
        throw new Error("MOVEMENT_NOT_FOUND");
      }
      const before = beforeSnapshot
        ? { ...(beforeSnapshot.data() as TMovement), id: request.movementId }
        : null;
      const ledger = ledgerSnapshot.exists()
        ? this.ensureMovementStorageShape<TStorage>(ledgerSnapshot.data(), request.company)
        : this.createEmptyMovementStorage<TStorage>(request.company);
      const preparedWrites = await request.prepareExtraWrites?.(transaction, { before });
      const mutation = request.mutateLedger({ ledger, before });

      transaction.set(mainRef, stripUndefinedDeep(mutation.ledger) as DocumentData);
      if (request.operation === "delete") {
        transaction.delete(movementRef);
      } else {
        const movement = mutation.storedMovement ?? request.after;
        if (!movement?.id) throw new Error("MOVEMENT_ID_REQUIRED");
        const record = this.normalizeMovementRecord({
          ...(movement as Record<string, unknown>),
        });
        delete (record as { id?: string }).id;
        record.serverCreatedAt = serverTimestamp();
        transaction.set(movementRef, stripUndefinedDeep(record));
      }
      request.extraWrites?.(transaction, { before });
      preparedWrites?.(transaction);
      return { ledger: mutation.ledger, before };
    });
  }

  static async commitFundTransfer<TMovement extends Partial<MovementRecordBase>>(
    input: {
      docId: string;
      company: string;
      sourceAccountId: MovementAccountKey;
      destinationAccountId: MovementAccountKey;
      sourceMovement: TMovement & { id: string; amountEgreso: number };
      destinationMovement: TMovement & { id: string; amountIngreso: number };
      nowISO: string;
    },
  ): Promise<MovementStorage<TMovement>> {
    const ledgerRef = doc(db, this.COLLECTION_NAME, input.docId);
    const sourceRef = this.buildMovementRef(
      input.docId,
      input.sourceMovement.id,
      input.sourceAccountId,
    );
    const destinationRef = this.buildMovementRef(
      input.docId,
      input.destinationMovement.id,
      input.destinationAccountId,
    );
    return runTransaction(db, async (transaction) => {
      const ledgerSnapshot = await transaction.get(ledgerRef);
      const sourceSnapshot = await transaction.get(sourceRef);
      const destinationSnapshot = await transaction.get(destinationRef);
      if (sourceSnapshot.exists() || destinationSnapshot.exists()) {
        throw new Error("FUND_TRANSFER_ALREADY_EXISTS");
      }

      const ledger = ledgerSnapshot.exists()
        ? this.ensureMovementStorageShape<TMovement>(
            ledgerSnapshot.data(),
            input.company,
          )
        : this.createEmptyMovementStorage<TMovement>(input.company);
      const sourceBalance = ledger.state.balancesByAccount.find(
        (balance) =>
          balance.accountId === input.sourceAccountId &&
          balance.currency === "CRC",
      );
      const destinationBalance = ledger.state.balancesByAccount.find(
        (balance) =>
          balance.accountId === input.destinationAccountId &&
          balance.currency === "CRC",
      );
      if (!sourceBalance || !destinationBalance) {
        throw new Error("FUND_TRANSFER_BALANCE_UNAVAILABLE");
      }
      if (sourceBalance.currentBalance < input.sourceMovement.amountEgreso) {
        throw new Error("FUND_TRANSFER_INSUFFICIENT_BALANCE");
      }
      sourceBalance.currentBalance -= input.sourceMovement.amountEgreso;
      destinationBalance.currentBalance += input.destinationMovement.amountIngreso;
      ledger.state.updatedAt = input.nowISO;
      const revision = (ledger.state.revision ?? 0) + 1;
      ledger.state.revision = revision;
      ledger.state.lastChange = {
        kind: "fund-transfer",
        revision,
        sourceMovementId: input.sourceMovement.id,
        sourceAccountId: input.sourceAccountId,
        destinationMovementId: input.destinationMovement.id,
        destinationAccountId: input.destinationAccountId,
        currency: "CRC",
        updatedAt: input.nowISO,
      };
      transaction.set(ledgerRef, stripUndefinedDeep(ledger) as DocumentData);

      for (const [ref, movement] of [
        [sourceRef, input.sourceMovement],
        [destinationRef, input.destinationMovement],
      ] as const) {
        const record = this.normalizeMovementRecord({
          ...(movement as Record<string, unknown>),
        });
        delete (record as { id?: string }).id;
        record.serverCreatedAt = serverTimestamp();
        transaction.set(ref, stripUndefinedDeep(record));
      }
      return ledger;
    });
  }

  static async hasAnyV2Movements(docId: string): Promise<boolean> {
    if (!docId) return false;
    const snap = await getDocs(
      query(this.movementsCollectionRef(docId), limit(1)),
    );
    return !snap.empty;
  }

  static async listMovementsPage<T = unknown>(
    docId: string,
    options?: {
      pageSize?: number;
      cursor?: QueryDocumentSnapshot<DocumentData> | null;
      accountId?: MovementAccountKey;
    },
  ): Promise<{
    items: Array<T & { id: string }>;
    cursor: QueryDocumentSnapshot<DocumentData> | null;
    exhausted: boolean;
  }> {
    if (!docId) return { items: [], cursor: null, exhausted: true };

    // Keep reads bounded by default. Export flows should use listAllMovements explicitly.
    const pageSize = Math.max(1, Math.min(options?.pageSize ?? 100, 100));
    const cursor = options?.cursor ?? null;

    const constraints: QueryConstraint[] = [
      ...(options?.accountId &&
      !this.isStandaloneSubcollectionAccount(options.accountId)
        ? [where("accountId", "==", options.accountId)]
        : []),
      orderBy("createdAt", "desc"),
      limit(pageSize),
    ];
    const q: Query<DocumentData> = cursor
      ? query(
          this.movementsCollectionRef(docId, options?.accountId),
          ...constraints,
          startAfter(cursor),
        )
      : query(this.movementsCollectionRef(docId, options?.accountId), ...constraints);

    const snap: QuerySnapshot<DocumentData> = await getDocs(q);
    if (snap.empty) {
      return { items: [], cursor, exhausted: true };
    }

    const items: Array<T & { id: string }> = snap.docs.map((d) => ({
      id: d.id,
      ...(d.data() as any),
    }));

    const nextCursor = snap.docs[snap.docs.length - 1] ?? cursor;
    const exhausted = snap.size < pageSize;

    return { items, cursor: nextCursor, exhausted };
  }

  static async getLatestMovementByProvider(
    docId: string,
    providerCode: string,
  ): Promise<{ createdAt?: string; updateAt?: string } | null> {
    if (!docId || !providerCode) return null;
    const q = query(
      this.movementsCollectionRef(docId),
      where("providerCode", "==", providerCode),
      orderBy("createdAt", "desc"),
      limit(1),
    );
    const snapshot = await getDocs(q);
    return snapshot.empty ? null : snapshot.docs[0].data();
  }

  static async listMovementsPageByCreatedAtRange<T = unknown>(
    docId: string,
    options: {
      startIso: string;
      endIsoExclusive: string;
      pageSize?: number;
      cursor?: QueryDocumentSnapshot<DocumentData> | null;
      accountId?: MovementAccountKey;
      providerCode?: string;
      paymentType?: string;
      invoiceNumber?: string;
      source?: "server";
    },
  ): Promise<{
    items: Array<T & { id: string }>;
    cursor: QueryDocumentSnapshot<DocumentData> | null;
    exhausted: boolean;
  }> {
    if (!docId) return { items: [], cursor: null, exhausted: true };

    const startIso = String(options.startIso || "").trim();
    const endIsoExclusive = String(options.endIsoExclusive || "").trim();
    if (!startIso || !endIsoExclusive) {
      return { items: [], cursor: options.cursor ?? null, exhausted: true };
    }

    // Cap range reads. UI should paginate; "daily" mode is hard-capped at 100.
    const pageSize = Math.max(1, Math.min(options.pageSize ?? 100, 100));
    const cursor = options.cursor ?? null;
    const providerCode = String(options.providerCode || "").trim();
    const paymentType = String(options.paymentType || "").trim();
    const invoiceNumber = String(options.invoiceNumber || "").trim();

    const constraints: QueryConstraint[] = [
      ...(options.accountId &&
      !this.isStandaloneSubcollectionAccount(options.accountId)
        ? [where("accountId", "==", options.accountId)]
        : []),
      ...(providerCode ? [where("providerCode", "==", providerCode)] : []),
      ...(paymentType ? [where("paymentType", "==", paymentType)] : []),
      ...(invoiceNumber
        ? [where("invoiceNumber", "==", invoiceNumber)]
        : []),
      where("createdAt", ">=", startIso),
      where("createdAt", "<", endIsoExclusive),
      orderBy("createdAt", "desc"),
      limit(pageSize),
    ];

    const q: Query<DocumentData> = cursor
      ? query(
          this.movementsCollectionRef(docId, options.accountId),
          ...constraints,
          startAfter(cursor),
        )
      : query(this.movementsCollectionRef(docId, options.accountId), ...constraints);

    const snap: QuerySnapshot<DocumentData> = options.source === "server"
      ? await getDocsFromServer(q)
      : await getDocs(q);
    if (snap.empty) {
      return { items: [], cursor, exhausted: true };
    }

    const items: Array<T & { id: string }> = snap.docs.map((d) => ({
      id: d.id,
      ...(d.data() as any),
    }));

    const nextCursor = snap.docs[snap.docs.length - 1] ?? cursor;
    const exhausted = snap.size < pageSize;

    return { items, cursor: nextCursor, exhausted };
  }

  static async listAllMovementsByCreatedAtRange<T = unknown>(
    docId: string,
    options: { startIso: string; endIsoExclusive: string; accountId: "FondoGeneral" },
  ): Promise<Array<T & { id: string }>> {
    const start = Date.parse(options.startIso);
    const end = Date.parse(options.endIsoExclusive);
    if (!docId || !Number.isFinite(start) || !Number.isFinite(end) || start >= end) {
      throw new Error("INVALID_LEDGER_INTEGRITY_RANGE");
    }
    const items: Array<T & { id: string }> = [];
    let cursor: QueryDocumentSnapshot<DocumentData> | null = null;
    for (;;) {
      const page: {
        items: Array<T & { id: string }>;
        cursor: QueryDocumentSnapshot<DocumentData> | null;
        exhausted: boolean;
      } = await this.listMovementsPageByCreatedAtRange<T>(docId, {
        ...options, pageSize: 100, cursor, source: "server",
      });
      items.push(...page.items);
      if (page.exhausted) return items;
      cursor = page.cursor;
    }
  }

  static async listAllMovements<T = unknown>(
    docId: string,
    options?: {
      pageSize?: number;
      maxPages?: number;
      accountId?: MovementAccountKey;
    },
  ): Promise<Array<T & { id: string }>> {
    if (!docId) return [];

    const pageSize = Math.max(1, Math.min(options?.pageSize ?? 500, 500));
    const maxPages = Math.max(1, options?.maxPages ?? 50); // 50 * 500 = 25k safety cap

    const out: Array<T & { id: string }> = [];
    let cursor: QueryDocumentSnapshot<DocumentData> | null = null;

    for (let page = 0; page < maxPages; page += 1) {
      const constraints: QueryConstraint[] = [
        ...(options?.accountId &&
        !this.isStandaloneSubcollectionAccount(options.accountId)
          ? [where("accountId", "==", options.accountId)]
          : []),
        orderBy("createdAt", "desc"),
        limit(pageSize),
      ];
      const q: Query<DocumentData> = cursor
        ? query(
            this.movementsCollectionRef(docId, options?.accountId),
            ...constraints,
            startAfter(cursor),
          )
        : query(this.movementsCollectionRef(docId, options?.accountId), ...constraints);
      const snap: QuerySnapshot<DocumentData> = await getDocs(q);
      if (snap.empty) break;

      snap.docs.forEach((d) => {
        out.push({ id: d.id, ...(d.data() as any) });
      });

      cursor = snap.docs[snap.docs.length - 1] ?? null;
      if (snap.size < pageSize) break;
    }

    return out;
  }

  static async listMovementsByOriginalEntryId<T = unknown>(
    docId: string,
    originalEntryId: string,
    options?: { limitCount?: number; accountId?: MovementAccountKey },
  ): Promise<Array<T & { id: string }>> {
    if (!docId) return [];
    const key = String(originalEntryId || "").trim();
    if (!key) return [];

    const limitCount = Math.max(1, Math.min(options?.limitCount ?? 25, 200));
    const q: Query<DocumentData> = query(
      this.movementsCollectionRef(docId, options?.accountId),
      where("originalEntryId", "==", key),
      limit(limitCount),
    );

    const snap: QuerySnapshot<DocumentData> = await getDocs(q);
    if (snap.empty) return [];

    return snap.docs.map((d) => ({ id: d.id, ...(d.data() as any) }));
  }

  private static buildLegacyMovementId(
    candidate: unknown,
    index: number,
  ): string {
    const base =
      candidate && typeof candidate === "object"
        ? (candidate as Record<string, unknown>)
        : {};
    const createdAt = typeof base.createdAt === "string" ? base.createdAt : "";
    const providerCode =
      typeof base.providerCode === "string" ? base.providerCode : "";
    const invoiceNumber =
      typeof base.invoiceNumber === "string" ? base.invoiceNumber : "";
    const amountEgreso =
      typeof base.amountEgreso === "number"
        ? base.amountEgreso
        : Number(base.amountEgreso ?? 0);
    const amountIngreso =
      typeof base.amountIngreso === "number"
        ? base.amountIngreso
        : Number(base.amountIngreso ?? 0);
    const raw = `${createdAt}_${providerCode}_${invoiceNumber}_${amountEgreso}_${amountIngreso}_${index}`;
    return `legacy_${raw.replace(/[^A-Za-z0-9_-]/g, "-")}`;
  }

  static async migrateLegacyMovementsToV2<T = unknown>(
    docId: string,
    legacyMovements: T[],
  ): Promise<{ migrated: number }> {
    if (!docId) return { migrated: 0 };
    if (!Array.isArray(legacyMovements) || legacyMovements.length === 0)
      return { migrated: 0 };

    // Batch writes (<=500 ops). Use 450 to stay safe.
    const chunkSize = 450;
    let migrated = 0;

    for (let offset = 0; offset < legacyMovements.length; offset += chunkSize) {
      const chunk = legacyMovements.slice(offset, offset + chunkSize);
      const batch = writeBatch(db);
      chunk.forEach((raw, idx) => {
        const record =
          raw && typeof raw === "object"
            ? { ...(raw as Record<string, unknown>) }
            : {};
        const id =
          typeof record.id === "string" && record.id.trim().length > 0
            ? record.id.trim()
            : this.buildLegacyMovementId(record, offset + idx);
        // Do not duplicate id inside the document.
        record.amount = this.resolveMovementAmount(record);
        delete (record as any).id;
        const ref = doc(this.movementsCollectionRef(docId), id);
        batch.set(ref, stripUndefinedDeep(record) as any);
      });
      await batch.commit();
      migrated += chunk.length;
    }

    return { migrated };
  }

  static async bulkUpsertMovements<T extends { id: string }>(
    docId: string,
    movements: T[],
    options?: { chunkSize?: number },
  ): Promise<{ upserted: number }> {
    if (!docId) return { upserted: 0 };
    if (!Array.isArray(movements) || movements.length === 0)
      return { upserted: 0 };

    // Batch writes (<=500 ops). Use 450 to stay safe.
    const chunkSize = Math.max(1, Math.min(options?.chunkSize ?? 450, 450));
    let upserted = 0;

    for (let offset = 0; offset < movements.length; offset += chunkSize) {
      const chunk = movements.slice(offset, offset + chunkSize);
      const batch = writeBatch(db);
      chunk.forEach((movement) => {
        const id = typeof movement?.id === "string" ? movement.id.trim() : "";
        if (!id) return;
        const record =
          movement && typeof movement === "object"
            ? { ...(movement as Record<string, unknown>) }
            : {};
        record.amount = this.resolveMovementAmount(record);
        delete (record as any).id;
        const ref = doc(this.movementsCollectionRef(docId), id);
        batch.set(ref, stripUndefinedDeep(record) as any);
      });
      await batch.commit();
      upserted += chunk.length;
    }

    return { upserted };
  }
}
