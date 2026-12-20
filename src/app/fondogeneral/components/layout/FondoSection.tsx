"use client";

import React, {
  useState,
  useEffect,
  useMemo,
  useCallback,
  useRef,
} from "react";
import dynamic from "next/dynamic";
import {
  Pencil,
  Banknote,
  Clock,
  Layers,
  Tag,
  FileText,
  UserCircle,
  ArrowUpDown,
  ArrowUpRight,
  ArrowDownRight,
  Lock,
  ChevronDown,
  CheckCircle,
  RotateCcw,
  Loader2,
} from "lucide-react";
import { useAuth } from "../../../../hooks/useAuth";
import { useProviders } from "../../../../hooks/useProviders";
import { firestoreDatabaseId } from "../../../../config/firebase";
import type { FondoCacheIdentity } from "../../../../services/fondo-cache";
import useToast from "../../../../hooks/useToast";
import { usePermissions } from "../../../../hooks/usePermissions";
import type { Empresas } from "../../../../types/firestore";
import { getDefaultPermissions } from "../../../../utils/permissions";
import ConfirmModal from "../../../../components/ui/ConfirmModal";

const DailyClosingHistoryModal = dynamic(
  () => import("../../../../components/modals/DailyClosingHistoryModal"),
  { ssr: false },
);
const ManualCreditNoteDrawer = dynamic(
  () =>
    import("../drawers/ManualCreditNoteDrawer").then((mod) => ({
      default: mod.ManualCreditNoteDrawer,
    })),
  { ssr: false },
);
const FondoConfirmModals = dynamic(
  () =>
    import("../FondoConfirmModals").then((mod) => ({
      default: mod.FondoConfirmModals,
    })),
  { ssr: false },
);
import {
  getControlHorarioShiftTiming,
  getCashOpeningAvailabilityAfterDailyClosing,
  getCostaRicaDateKeyAndMinute,
  getCostaRicaOperationalDateKey,
  getOccupiedClosingShifts,
  isFondoVentasPostCloseGraceOnNextDay,
  isWithinFondoVentasNightClosingWindow,
  resolveFondoVentasClosingTimeRequestKind,
  resolveFondoVentasClosingShift,
  type ShiftCode,
} from "@/utils/controlHorarioManager";
import { getConfiguredShiftHours } from "@/utils/companyShiftHours";
import {
  getFondoMovementCooldownMs,
  getFondoMovementCooldownRemainingMs,
  normalizeFondoMovementIntervalSeconds,
} from "@/utils/companyMovementCooldown";
import { getAuthoritativeNowISO } from "@/utils/serverTime";
import { EmpresasService } from "@/services/empresas";
import {
  DailyClosingsService,
  type DailyClosingRecord,
} from "@/services/daily-closings";
import {
  ClosingTimeExtensionsService,
  getEffectiveMinutesAfterEnd,
} from "@/services/closing-time-extensions";
const AuditHistoryModal = dynamic(
  () =>
    import("../audit-history-modal").then((mod) => ({
      default: mod.AuditHistoryModal,
    })),
  { ssr: false },
);
import {
  MovimientosFondosService,
  MovementAccountKey,
  MovementCurrencyKey,
  MovementStorage,
  MovementStorageState,
} from "../../../../services/movimientos-fondos";
import {
  calculateFondoGeneralDailyRounding,
  resolveIndividualMovementRoundingAdjustment,
  resolveTotalMovementRoundingAdjustment,
} from "../../utils/fondo/dailyRounding";


import type { DailyClosingFormValues } from "../modals/DailyClosingModal";
import { clearDailyClosingModalDraft } from "../modals/dailyClosingModalDraft";
import type { CashOpeningFormValues } from "../modals/CashOpeningModal";

const DailyClosingModal = dynamic(
  () => import("../modals/DailyClosingModal"),
  { ssr: false },
);
const DailyClosingSummaryModal = dynamic(
  () => import("../modals/DailyClosingSummaryModal"),
  { ssr: false },
);
const CashOpeningModal = dynamic(
  () => import("../modals/CashOpeningModal"),
  { ssr: false },
);
const FacturaPaymentModal = dynamic(
  () => import("../modals/FacturaPaymentModal"),
  { ssr: false },
);
const PendingMovementQueueModal = dynamic(
  () =>
    import("../modals/PendingMovementQueueModal").then((mod) => ({
      default: mod.PendingMovementQueueModal,
    })),
  { ssr: false },
) as unknown as typeof import("../modals/PendingMovementQueueModal").PendingMovementQueueModal;
import { FondoTotalsSummary } from "../FondoTotalsSummary";
import { FondoCurrentBalanceCard } from "../FondoCurrentBalanceCard";
import { ClosingBalanceDisplay } from "../ClosingBalanceDisplay";
import { LedgerSyncStatus } from "../LedgerSyncStatus";
import { PendingCreditInvoicesSection } from "../invoices/PendingCreditInvoicesSection";
import { FondoMovementsSkeleton } from "../FondoMovementsSkeleton";
import { MovementActionsCell } from "../MovementActionsCell";
import { AppliedCreditNotesDetails } from "../AppliedCreditNotesDetails";
import { PaidFcrInfoRow } from "../PaidFcrInfoRow";
import { FondoMovementMobileCard } from "../FondoMovementMobileCard";
import { CompanySelectorContent } from "../CompanySelectorContent";
import { FondoFiltersToolbar } from "../FondoFiltersToolbar";
const MovementDrawer = dynamic(
  () =>
    import("../drawers/MovementDrawer").then((mod) => ({
      default: mod.MovementDrawer,
    })),
  { ssr: false },
);
import { MovementNotesBlock } from "../MovementNotesBlock";
import { ResizableMovementsViewport } from "../ResizableMovementsViewport";
import { ResponsiveMovementViews } from "../ResponsiveMovementViews";
import {
  areExtraInvoicesComplete,
  type ExtraInvoice,
} from "../../hooks/movements/useMovementForm";
import {
  buildMovementQueueScopeKey,
  buildMovementQueueSummary,
  deleteMovementQueueItem,
  isMovementQueueLoadCurrent,
  listMovementQueueItems,
  resolveQueueItemIdToDelete,
  upsertMovementQueueItem,
  type FondoMovementQueueItem,
} from "../../utils/fondo/movementQueueDb";
import { handleSaveManualCreditNote as handleSaveManualCreditNoteFn } from "../../utils/fondo/manualCreditNote";
import { shouldKeepPendingCreditNotesLoaded } from "../../utils/invoicePayment/creditNotes";
import {
  isManualCreditNoteDraftId,
  type ManualCreditNoteDraft,
} from "../../utils/fondo/manualCreditNoteDrafts";
import { handleSubmitFondo as handleSubmitFondoFn } from "../../utils/submitFondo";
import {
  shouldValidateOpeningBeforeDailyClosing,
  validateFondoGeneralOpeningRequirement,
} from "../../utils/fondo/openingRequirement";
import { useActorOwnership } from "../../../../hooks/useActorOwnership";
import type { FondoEntry, FondoMovementType } from "../../types";
import {
  persistMovementToFirestore as persistMovementToFirestoreFn,
  type PersistMovementChange,
} from "../../utils/fondo/persistence";
import {
  enqueueDailyClosingFailureAlert,
  handleConfirmDailyClosing as handleConfirmDailyClosingFn,
  type DailyClosingFailureReport,
} from "../../utils/closing/dailyClosing";
import {
  getPendingNightDailyClosingStatus,
  shouldBypassPendingNightDailyClosing,
} from "../../utils/closing/pendingNightDailyClosing";
import type { FcrPaymentRecovery } from "../../utils/invoicePayment/fcrPartialSaveRecovery";
import {
  getSingleClosingReasonFromNotes,
  resolveAutomaticDailyClosingPolicy,
  selectClosingMovementForDailyTurno,
  SINGLE_CLOSING_REASON_INVALID_MESSAGE,
  validateSingleClosingReason,
} from "../../utils/closing/singleClosingReason";
import { handleConfirmCashOpening as handleConfirmCashOpeningFn } from "../../utils/fondo/cashOpening";
import {
  isOpeningRequirementEligibleForEnforcement,
  resolveCashOpeningEnforcementWindow,
  resolveCashOpeningDayShiftHours,
  type CashOpeningEnforcementDecision,
  type RequiredCashOpeningWindow,
} from "../../utils/fondo/cashOpeningEnforcement";
import { resetStateForCompanyChange } from "../../utils/companyReset";
import { useMovementsLoadingState } from "../../hooks/movements/useMovementsLoadingState";
import { useShiftScheduleResolver } from "../../hooks/useShiftScheduleResolver";
import {
  FONDO_INGRESO_TYPES,
  FONDO_GASTO_TYPES,
  FONDO_EGRESO_TYPES,
  AUTO_ADJUSTMENT_PROVIDER_CODE,
  AUTO_ADJUSTMENT_PROVIDER_CODE_LEGACY,
  CIERRE_FONDO_VENTAS_PROVIDER_NAME,
  CIERRE_FONDO_VENTAS_MINUTES_BEFORE_END,
  CIERRE_FONDO_VENTAS_MINUTES_AFTER_END,
  SINGLE_CLOSING_REASON_PREFIX,
  AUTO_ADJUSTMENT_OPENING_TYPE,
  APERTURA_FONDO_PROVIDER_CODE,
  FONDO_KEY_SUFFIX,
  SHARED_COMPANY_STORAGE_KEY,
  NAMESPACE_PERMISSIONS,
  NAMESPACE_DESCRIPTIONS,
} from "../../constants";

import { useV2MovementsHydration } from "../../hooks/fondo/useV2MovementsHydration";
import type { LedgerExtraWrites } from "@/services/movimientos-fondos";

import {
  isAutoAdjustmentProvider,
  isFondoMovementType,
  isIngresoType,
  isGastoType,
  isEgresoType,
  formatMovementType,
  hasGeneralClosingAdjustmentNotes,
  hasGeneralClosingNoDiffNotes,
  isInventoryPurchaseProviderType,
  normalizeInvoiceDocType,
  resolveEffectiveEgresoAmount,
  isPaidFcrMovement,
  getPrimaryMovementDateISO,
  getPrimaryMovementTime,
  getPrimaryMovementManager,
  getEffectiveLastCreatedAtMs,
  isIngresoDesdeFondoVentasMovement,
  isCierreFondoVentasMovement as isCierreFondoVentasMovementWithProvider,
  parseLastCreatedCooldown,

  isCreditNotePaymentRoundUpEligible,
  roundCreditNotePaymentAmount,
  roundMoney2,
  buildBalanceAfterById,

  buildStorageKey,

  isMovementAccountKey,
  getAccountKeyFromNamespace,
  sanitizeFondoEntries,
  formatToastWaitTime,
  type PendingCreditNoteOption,
} from "../../utils/helpers";
import {
  buildV2MovementsCacheKey,
  resolveV2DocKey,
  shouldApplyAutomaticMovementRange,
  shouldShowMovementSearchButton,
  shouldUseServerMovementFiltering,
} from "../../utils/v2movements";
import { useFondoMovementTypes } from "../../hooks/fondo/useFondoMovementTypes";
import { useSuperAdminUsers } from "../../hooks/movements/useSuperAdminUsers";
import { useFondoFilters } from "../../hooks/fondo/useFondoFilters";
import {
  COLUMN_MAX_WIDTH,
  COLUMN_MIN_WIDTH,
  ColumnResizeHandle,
} from "../ColumnResizeHandle";
import { useDailyClosingState } from "../../hooks/closing/useDailyClosingState";
import { useMovementForm } from "../../hooks/movements/useMovementForm";
import { useClosingInvoicePayment } from "../../hooks/closing/useClosingInvoicePayment";
import { usePendingClosingCreditInvoices } from "../../hooks/usePendingClosingCreditInvoices";
import { useFondoCompanyResolution } from "../../hooks/company/useFondoCompanyResolution";
import { useFondoCompanyMetadata } from "../../hooks/company/useFondoCompanyMetadata";
import { usePendingCierreDeCajaStatus } from "../../hooks/closing/usePendingCierreDeCajaStatus";
import {
  isMovementLocked as isMovementLockedFn,
  isCierreFondoVentasMovement as isCierreFondoVentasMovementFn,
  handleDeleteMovement as handleDeleteMovementFn,
  confirmDeleteMovement as confirmDeleteMovementFn,
  cancelDeleteMovement as cancelDeleteMovementFn,
} from "../../utils/movementDeletion";
import { resolveFondoDeletionKind } from "../../utils/fondo/deletionNotification";
import {
  buildDeletionRequesterOptions,
  type DeletionRequesterOption,
} from "../../utils/fondo/deletionRequesters";

export const calculateFondoTotalsByCurrency = (
  entries: ReadonlyArray<
    Pick<
      FondoEntry,
      "currency" | "amountIngreso" | "amountEgreso" | "amountPayment"
    >
  >,
) => {
  const totals: Record<
    "CRC" | "USD",
    { ingreso: number; egreso: number }
  > = {
    CRC: { ingreso: 0, egreso: 0 },
    USD: { ingreso: 0, egreso: 0 },
  };

  for (const entry of entries) {
    const currency = entry.currency === "USD" ? "USD" : "CRC";
    const ingreso = Math.trunc(entry.amountIngreso || 0);
    const egreso = Math.trunc(resolveEffectiveEgresoAmount(entry));
    if (ingreso > 0) totals[currency].ingreso += ingreso;
    if (egreso > 0) totals[currency].egreso += egreso;
  }

  return totals;
};

import { handleCancelPhysicalCount as handleCancelPhysicalCountFn } from "../../utils/physicalCount";
import { handleDeleteLatestDailyClosing as deleteLatestDailyClosingFn, persistCreatedMovement as persistCreatedMovementFn } from "../../utils/fondo/mutations";

const AccessRestrictedMessage = ({ description }: { description: string }) => (
  <div className="flex flex-col items-center justify-center p-8 bg-[var(--card-bg)] rounded-lg border border-[var(--input-border)] text-center">
    <Lock className="w-10 h-10 text-[var(--muted-foreground)] mb-4" />
    <h3 className="text-lg font-semibold text-[var(--foreground)] mb-2">
      Acceso restringido
    </h3>
    <p className="text-[var(--muted-foreground)]">{description}</p>
    <p className="text-sm text-[var(--muted-foreground)] mt-2">
      Contacta a un administrador para obtener acceso.
    </p>
  </div>
);

const inferDailyClosingTurno = (
  target: DailyClosingRecord,
  closings: DailyClosingRecord[],
  horarioApertura?: string | null,
): "D" | "N" | undefined => {
  if (target.sinTurno) return undefined;
  if (target.turno === "D" || target.turno === "N") return target.turno;
  const operationalDateKey = getCostaRicaOperationalDateKey(
    target.closingDate,
    horarioApertura,
  );
  const sameDay = closings.filter(
    (closing) =>
      getCostaRicaOperationalDateKey(closing.closingDate, horarioApertura) ===
      operationalDateKey,
  );
  const occupied = new Set<"D" | "N">();
  sameDay.forEach((closing) => {
    if (closing.turno === "D" || closing.turno === "N") {
      occupied.add(closing.turno);
    }
  });
  const legacy = sameDay
    .filter((closing) => !closing.sinTurno && !closing.turno)
    .slice()
    .sort(
      (a, b) =>
        Date.parse(a.closingDate) - Date.parse(b.closingDate),
    );
  for (const closing of legacy) {
    const inferred = !occupied.has("D") ? "D" : "N";
    if (closing.id === target.id) return inferred;
    occupied.add(inferred);
  }
  return undefined;
};

// SHARED_COMPANY_STORAGE_KEY moved to constants.ts

type ClosingTimeRequestState = {
  turno: "D" | "N";
  kind: "anticipado" | "extra";
  operationalDateKey: string;
  extraMinutes: number;
  reason: string;
} | null;

type MovementDraftState = {
  queueItemId: string | null;
  selectedProvider: string;
  invoiceNumber: string;
  extraInvoices: ExtraInvoice[];
  invoiceDocType: "FCO" | "FCR";
  paymentType: FondoEntry["paymentType"];
  roundUpInvoicePayment: boolean;
  roundUpMainInvoicePayment: boolean;
  roundUpTotalToThousand: boolean;
  egreso: string;
  ingreso: string;
  manager: string;
  manager2: string;
  notes: string;
  movementCurrency: MovementCurrencyKey;
  selectedAppliedCreditNoteIds: string[];
  selectedPendingCreditInvoiceIds: string[];
  manualCreditNoteDrafts: ManualCreditNoteDraft[];
};

export function FondoSection({
  id,
  mode = "all",
  namespace = "fg",
  companySelectorPlacement = "content",
  onCompanySelectorChange,
}: {
  id?: string;
  mode?: "all" | "ingreso" | "egreso";
  namespace?: string;
  companySelectorPlacement?: "content" | "external";
  onCompanySelectorChange?: (node: React.ReactNode | null) => void;
}) {
  const [quickRange, setQuickRange] = React.useState<string | null>(null);
  const { user, loading: authLoading, firebaseAuthReady } = useAuth();
  const assignedCompany = user?.ownercompanie?.trim() ?? "";
  const { ownerIds: actorOwnerIds, primaryOwnerId } = useActorOwnership(user);
  const isAdminUser = user?.role === "admin";
  const isSuperAdminUser = user?.role === "superadmin";
  const canBypassClosingWindows = isAdminUser || isSuperAdminUser;
  const isRegularUser = user?.role === "user";
  const [superAdminTotalsOpen, setSuperAdminTotalsOpen] = useState(false);
  const [cashOpeningModalOpen, setCashOpeningModalOpen] = useState(false);
  const [cashOpeningLoading, setCashOpeningLoading] = useState(false);
  const [cashOpeningInitialValues, setCashOpeningInitialValues] =
    useState<CashOpeningFormValues | null>(null);
  const [cashOpeningEditingEntry, setCashOpeningEditingEntry] =
    useState<FondoEntry | null>(null);
  const [requiredCashOpeningWindow, setRequiredCashOpeningWindow] =
    useState<RequiredCashOpeningWindow | null>(null);
  const requiredCashOpeningWindowRef =
    useRef<RequiredCashOpeningWindow | null>(null);
  const openingSubmitInProgressRef = useRef(false);
  const canSelectCompany = isAdminUser || isSuperAdminUser;
  const [resolvedCompany, setResolvedCompany] = useState(() => assignedCompany);
  const [adminCompany, setAdminCompany] = useState(() => {
    if (typeof window === "undefined") return assignedCompany;
    try {
      const stored = localStorage.getItem(SHARED_COMPANY_STORAGE_KEY);
      return stored || assignedCompany;
    } catch {
      return assignedCompany;
    }
  });
  const company = canSelectCompany
    ? adminCompany
    : resolvedCompany || assignedCompany;
  const { showToast } = useToast();
  const { copyToClipboard } = usePermissions();
  const {
    ownerAdminEmail,
    ownerCompaniesLoading,
    ownerCompaniesError,
    sortedOwnerCompanies,
    activeOwnerId,
    activeEmpresaForCompany,
    resolvedOwnerId,
  } = useFondoCompanyResolution({
    user,
    authLoading,
    actorOwnerIds,
    primaryOwnerId,
    assignedCompany,
    canSelectCompany,
    isAdminUser,
    company,
    adminCompany,
    setResolvedCompany,
    setAdminCompany,
  });
  const fondoCacheIdentity = useMemo<FondoCacheIdentity | undefined>(() => {
    const userId = String(user?.id || user?.email || "").trim();
    const ownerId = String(activeOwnerId || resolvedOwnerId || "").trim();
    if (!userId || !ownerId) return undefined;
    return { databaseId: firestoreDatabaseId, userId, ownerId };
  }, [activeOwnerId, resolvedOwnerId, user?.email, user?.id]);
  const {
    providers,
    loading: providersLoading,
    error: providersError,
    refetch: refetchProviders,
  } = useProviders(company, fondoCacheIdentity);
  // La primera carga puede consultar Firestore antes de que el puente de
  // sesión de Firebase Auth termine; en ese caso las reglas responden
  // permission-denied y la lista queda vacía. Reintentamos una vez al estar
  // listo el puente para recuperar los proveedores sin recargar la página.
  const providersAuthRetryRef = useRef(false);
  useEffect(() => {
    if (!firebaseAuthReady) {
      providersAuthRetryRef.current = false;
      return;
    }
    if (providersAuthRetryRef.current) return;
    if (
      !providersError ||
      !/false for '|missing or insufficient permissions/i.test(providersError)
    ) {
      return;
    }
    providersAuthRetryRef.current = true;
    void refetchProviders({ skipCache: true });
  }, [firebaseAuthReady, providersError, refetchProviders]);
  const permissions =
    user?.permissions || getDefaultPermissions(user?.role || "user");
  const hasGeneralAccess = Boolean(permissions.fondogeneral);
  const requiredPermissionKey =
    NAMESPACE_PERMISSIONS[namespace] || "fondogeneral";
  const hasSpecificAccess = Boolean(permissions[requiredPermissionKey]);
  const canAccessSection =
    namespace === "fg"
      ? hasGeneralAccess
      : hasGeneralAccess && hasSpecificAccess;
  const namespaceDescription =
    NAMESPACE_DESCRIPTIONS[namespace] || "esta sección del Fondo General";
  const accountKey = useMemo(
    () => getAccountKeyFromNamespace(namespace),
    [namespace],
  );
  const isCollaboratorAlternativeFund =
    user?.accountType === "collaborator" &&
    accountKey !== "FondoGeneral";
  const isSessionLockedAlternativeFund = isCollaboratorAlternativeFund;
  const isPrincipalAlternativeFund =
    accountKey !== "FondoGeneral" && !isCollaboratorAlternativeFund;
  const sessionManager =
    String(
      user?.fullName ||
      user?.name ||
      user?.email ||
      user?.id ||
      "",
    ).trim();
  const serverMovementFilteringEnabled =
    shouldUseServerMovementFiltering(accountKey);

  const isCajaNegra =
    accountKey === "CajaNegra" ||
    accountKey === "Tucan" ||
    accountKey === "Tiempos";
  const isTiemposAccount = accountKey === "Tiempos";
  const accountScopedProviders = useMemo(
    () =>
      (
        providers as Array<{
          code: string;
          name: string;
          accountId?: MovementAccountKey;
          active?: boolean;
          type?: FondoMovementType;
          category?: "Ingreso" | "Gasto" | "Egreso";
          correonotifi?: string;
        }>
      )      .filter((provider) => {
        if (provider.active === false) return false;
        if (
          accountKey === "CajaNegra" ||
          accountKey === "Tucan" ||
          accountKey === "Tiempos"
        ) {
          return provider.accountId === accountKey;
        }
        return !provider.accountId || provider.accountId === accountKey;
      }),
    [accountKey, providers],
  );

  const movementProviders: Array<{
      code: string;
      name: string;
      accountId?: MovementAccountKey;
      type?: FondoMovementType;
      category?: "Ingreso" | "Gasto" | "Egreso";
      correonotifi?: string;
  }> = useMemo(
    () => accountScopedProviders,
    [accountScopedProviders],
  );
  const movementProvidersLoading = providersLoading;

  const [missingShiftModalOpen, setMissingShiftModalOpen] = useState(false);
  const [missingShiftExpectedShift, setMissingShiftExpectedShift] =
    useState<ShiftCode>("D");
  const [missingShiftDateKey, setMissingShiftDateKey] = useState("");
  const [configuredShiftEmployees, setConfiguredShiftEmployees] = useState<
    string[]
  >([]);
  const [configuredShiftEmployeesLoading, setConfiguredShiftEmployeesLoading] =
    useState(false);
  const createMovementValidationIdRef = useRef(0);
  const [createMovementOpening, setCreateMovementOpening] = useState(false);
  const [dailyClosingOpening, setDailyClosingOpening] = useState(false);
  const [dailyClosingSingleReasonRequired, setDailyClosingSingleReasonRequired] =
    useState(false);

  useEffect(() => {
    createMovementValidationIdRef.current += 1;
  }, [accountKey, company, namespace, user?.email]);

  const {
    fondoTypesLoaded,
    fondoTypesError,
    retryFondoTypes,
    ingresoTypes,
    gastoTypes,
    egresoTypes,
  } = useFondoMovementTypes(activeOwnerId, fondoCacheIdentity, company);

  const [fondoEntries, setFondoEntries] = useState<FondoEntry[]>([]);
  const [latestMovementOverall, setLatestMovementOverall] = useState<FondoEntry | null>(null);
  const [latestMovementOverallLoaded, setLatestMovementOverallLoaded] = useState(false);
  const { companyEmployees, employeesLoading, companyData } =
    useFondoCompanyMetadata({
      company,
      namespace,
      resolvedEmpresa: activeEmpresaForCompany,
    });
  const empresaForShiftResolution = useMemo<Empresas | null>(() => {
    let resolved: Empresas | null = null;
    if (!activeEmpresaForCompany && !companyData) return null;
    if (!activeEmpresaForCompany) resolved = companyData;
    else if (!companyData) resolved = activeEmpresaForCompany;
    else {
      const activeEmployees = Array.isArray(activeEmpresaForCompany.empleados)
        ? activeEmpresaForCompany.empleados
        : [];
      const metadataEmployees = Array.isArray(companyData.empleados)
        ? companyData.empleados
        : [];

      resolved = {
        ...activeEmpresaForCompany,
        ...companyData,
        empleados:
          metadataEmployees.length >= activeEmployees.length
            ? metadataEmployees
            : activeEmployees,
      };
    }

    return resolved;
  }, [activeEmpresaForCompany, companyData]);
  const usesConfiguredShiftHours =
    getConfiguredShiftHours(empresaForShiftResolution) !== null;
  const empresaUsesSingleClosing =
    empresaForShiftResolution?.unicoCierre === true;
  const cierreFondoVentasMinutesBeforeEnd =
    empresaForShiftResolution?.cierreFondoVentasMinutesBeforeEnd ??
    CIERRE_FONDO_VENTAS_MINUTES_BEFORE_END;
  const cierreFondoVentasMinutesAfterEnd =
    empresaForShiftResolution?.cierreFondoVentasMinutesAfterEnd ??
    CIERRE_FONDO_VENTAS_MINUTES_AFTER_END;
  const empresaSolicitaApertura =
    empresaForShiftResolution?.solicitarApertura !== false;
  const fondoMovementIntervalSeconds =
    normalizeFondoMovementIntervalSeconds(
      empresaForShiftResolution?.fondoMovementIntervalSeconds,
    );
  const fondoMovementCooldownMs = getFondoMovementCooldownMs(
    fondoMovementIntervalSeconds,
  );
  const bypassPendingNightDailyClosing = shouldBypassPendingNightDailyClosing({
    isAdminOrSuperAdmin: canBypassClosingWindows,
    bloquearCierre: empresaForShiftResolution?.bloquearCierre,
  });

  const {
    getFGMonthlySchedulesCached,
    resolveShiftManagerForNow,
    resolveShiftTimingForNow,
    resolveShiftEmployeesForNow,
  } = useShiftScheduleResolver({
    company,
    empresa: empresaForShiftResolution,
    closingMovements: fondoEntries,
    providers,
    cierreFondoVentasMinutesAfterEnd,
  });

  const resolveEffectiveClosingMinutesAfterEnd = useCallback(
    async (
      nowISO: string,
      turno: "D" | "N",
      operationalDateKey?: string | null,
    ) => {
      const key =
        operationalDateKey ??
        getCostaRicaOperationalDateKey(
          nowISO,
          empresaForShiftResolution?.horarioApertura,
        );
      if (!company || !key) return cierreFondoVentasMinutesAfterEnd;
      try {
        const extension =
          await ClosingTimeExtensionsService.getApprovedExtensionForClosingWindow({
            company,
            operationalDateKey: key,
            turno,
            nowISO,
          });
        return getEffectiveMinutesAfterEnd(
          cierreFondoVentasMinutesAfterEnd,
          extension,
          nowISO,
        );
      } catch (err) {
        console.error("[FG] Error loading cierre fondo ventas extension:", err);
        return cierreFondoVentasMinutesAfterEnd;
      }
    },
    [
      cierreFondoVentasMinutesAfterEnd,
      company,
      empresaForShiftResolution?.horarioApertura,
    ],
  );

  const resolveFreshCashOpeningContext = useCallback(
    async (nowISO: string) => {
      const idsToTry = Array.from(
        new Set(
          [empresaForShiftResolution?.id, company]
            .map((value) => String(value || "").trim())
            .filter(Boolean),
        ),
      );
      let freshEmpresa: Empresas | null = null;
      for (const empresaId of idsToTry) {
        freshEmpresa = await EmpresasService.getEmpresaByIdFromServer(empresaId);
        if (freshEmpresa) break;
      }
      if (!freshEmpresa) {
        throw new Error("CASH_OPENING_COMPANY_CONFIG_UNAVAILABLE");
      }

      const operationalDateKey = getCostaRicaOperationalDateKey(
        nowISO,
        freshEmpresa.horarioApertura,
      );
      const openMatch = String(freshEmpresa.horarioApertura || "")
        .trim()
        .match(/^(\d{1,2}):(\d{2})$/);
      if (!operationalDateKey || !openMatch) {
        throw new Error("CASH_OPENING_SCHEDULE_UNAVAILABLE");
      }
      const normalizedOpen = `${String(Number(openMatch[1])).padStart(2, "0")}:${openMatch[2]}`;
      const referenceISO = new Date(
        `${operationalDateKey}T${normalizedOpen}:00.000-06:00`,
      ).toISOString();
      const [year, month1] = operationalDateKey.split("-").map(Number);
      if (!Number.isFinite(year) || !Number.isFinite(month1)) {
        throw new Error("CASH_OPENING_SCHEDULE_UNAVAILABLE");
      }

      const companyKeys = Array.from(
        new Set(
          [company, freshEmpresa.id, freshEmpresa.name, freshEmpresa.ubicacion]
            .map((value) => String(value || "").trim())
            .filter(Boolean),
        ),
      );
      const schedules = (
        await Promise.all(
          companyKeys.map((key) =>
            getFGMonthlySchedulesCached(key, year, month1 - 1),
          ),
        )
      ).flat();
      const timing = getControlHorarioShiftTiming({
        nowISO: referenceISO,
        empresa: freshEmpresa,
        monthSchedules: schedules,
        closingMovements: fondoEntries,
        providers: movementProviders,
      });
      if (!timing.withinHorario) {
        throw new Error("CASH_OPENING_SHIFT_TIMING_UNAVAILABLE");
      }
      const dayShiftHours = resolveCashOpeningDayShiftHours({
        empresa: freshEmpresa,
        entryD: timing.entryD,
        entryN: timing.entryN,
      });
      if (dayShiftHours === null) {
        throw new Error("CASH_OPENING_SHIFT_HOURS_UNAVAILABLE");
      }

      const decision = resolveCashOpeningEnforcementWindow({
        nowISO,
        horarioApertura: freshEmpresa.horarioApertura,
        horarioCierre: freshEmpresa.horarioCierre,
        dayShiftHours,
        minutesBeforeEnd:
          freshEmpresa.cierreFondoVentasMinutesBeforeEnd ??
          CIERRE_FONDO_VENTAS_MINUTES_BEFORE_END,
        minutesAfterEnd:
          freshEmpresa.cierreFondoVentasMinutesAfterEnd ??
          CIERRE_FONDO_VENTAS_MINUTES_AFTER_END,
      });

      return { decision, empresa: freshEmpresa, timing };
    },
    [
      company,
      empresaForShiftResolution?.id,
      fondoEntries,
      getFGMonthlySchedulesCached,
      movementProviders,
    ],
  );

  const resolveRequiredCashOpeningWindow = useCallback(
    async (
      nowISO: string,
      evaluatedDecision?: CashOpeningEnforcementDecision,
    ): Promise<RequiredCashOpeningWindow | null> => {
      const decision =
        evaluatedDecision ??
        (await resolveFreshCashOpeningContext(nowISO)).decision;
      if (decision.status === "unavailable") {
        throw new Error("CASH_OPENING_WINDOW_UNAVAILABLE");
      }
      if (decision.status !== "required") return null;

      const validation = await validateFondoGeneralOpeningRequirement({
        company,
        accountKey,
        solicitarApertura: empresaSolicitaApertura,
      });
      if (validation.allowed || validation.reason !== "opening_required") {
        return null;
      }
      const latestClosingISO = validation.latestClosing
        ? String(
            validation.latestClosing.createdAt ||
              validation.latestClosing.closingDate ||
              "",
          )
        : null;
      return isOpeningRequirementEligibleForEnforcement({
        window: decision,
        latestClosingISO,
      })
        ? decision
        : null;
    },
    [
      accountKey,
      company,
      empresaSolicitaApertura,
      resolveFreshCashOpeningContext,
    ],
  );

  const [
    selectedProviderPendingCreditNotes,
    setSelectedProviderPendingCreditNotes,
  ] = useState<PendingCreditNoteOption[]>([]);
  const [selectedAppliedCreditNoteIds, setSelectedAppliedCreditNoteIds] =
    useState<string[]>([]);
  const [selectedPendingCreditInvoiceIds, setSelectedPendingCreditInvoiceIds] =
    useState<string[]>([]);

  // Snapshot de balances persistidos. NO depende de `fondoEntries` para evitar
  // que filtros (rango de fecha) alteren el currentBalance.
  const [ledgerSnapshot, setLedgerSnapshot] = useState<{
    initialCRC: number;
    currentCRC: number;
    initialUSD: number;
    currentUSD: number;
  }>(() => ({
    initialCRC: 0,
    currentCRC: 0,
    initialUSD: 0,
    currentUSD: 0,
  }));
  const [fcrPaymentRecovery, setFcrPaymentRecovery] = useState<FcrPaymentRecovery | null>(null);

  const [
    showPendingClosingCreditInvoices,
    setShowPendingClosingCreditInvoices,
  ] = useState(false);
  const [expandedClosings, setExpandedClosings] = useState<Set<string>>(
    new Set(),
  );
  const [expandedOpeningBalances, setExpandedOpeningBalances] = useState<Set<string>>(
    new Set(),
  );
  const [expandedFcrInfoRows, setExpandedFcrInfoRows] = useState<Set<string>>(
    new Set(),
  );
  const [expandedAppliedCreditNotesRows, setExpandedAppliedCreditNotesRows] =
    useState<Set<string>>(new Set());
  const [manualCreditNoteOpen, setManualCreditNoteOpen] = useState(false);
  const [manualCreditNoteTarget, setManualCreditNoteTarget] =
    useState<FondoEntry | null>(null);
  const [manualCreditNoteExtraInvoiceIndex, setManualCreditNoteExtraInvoiceIndex] =
    useState<number | null>(null);
  const [manualCreditNoteInvoiceNumber, setManualCreditNoteInvoiceNumber] =
    useState("");
  const [manualCreditNoteAmount, setManualCreditNoteAmount] = useState("");
  const [manualCreditNoteObservation, setManualCreditNoteObservation] =
    useState("");
  const [manualCreditNoteSaving, setManualCreditNoteSaving] = useState(false);
  const [manualCreditNoteError, setManualCreditNoteError] = useState("");
  const [manualCreditNoteContext, setManualCreditNoteContext] = useState<
    "movement" | "closing"
  >("movement");
  const [manualCreditNoteDrafts, setManualCreditNoteDrafts] = useState<
    ManualCreditNoteDraft[]
  >([]);
  const [pendingCierreModalOpen, setPendingCierreModalOpen] = useState(false);
  const [
    pendingZeroAmountCreditNoteModalOpen,
    setPendingZeroAmountCreditNoteModalOpen,
  ] = useState(false);
  const [negativeBalanceModal, setNegativeBalanceModal] = useState<{
    open: boolean;
    amount: number;
    currency: "CRC" | "USD";
    resultingNegativeAmount: number;
  }>({ open: false, amount: 0, currency: "CRC", resultingNegativeAmount: 0 });

  const isComponentMountedRef = useRef(true);
  const dailyClosingSubmitInProgressRef = useRef<boolean>(false);
  const lastDailyClosingSavedAtRef = useRef<number>(0);
  const deleteLatestClosingInProgressRef = useRef<boolean>(false);

  // SAVE_COOLDOWN_MS → SAVE_COOLDOWN_MS
  // buildClosingGuardDocId, acquireClosingGuard, touchClosingGuard,
  // releaseClosingGuard, forceClearClosingGuards moved to utils/closingGuards.ts

  const fondoFilters = useFondoFilters({
    fondoEntries,
    movementProviders,
    mode,
    serverFilteringEnabled: serverMovementFilteringEnabled,
  });
  const {
    pageSize,
    setPageSize,
    pageIndex,
    setPageIndex,
    currentDailyKey,
    todayKey,
    providersMap,
    sortAsc,
    setSortAsc,
    fromFilter,
    setFromFilter,
    toFilter,
    setToFilter,
    calendarFromOpen,
    setCalendarFromOpen,
    calendarToOpen,
    setCalendarToOpen,
    calendarFromMonth,
    setCalendarFromMonth,
    calendarToMonth,
    setCalendarToMonth,
    filterProviderCode,
    setFilterProviderCode,
    setProviderFilter,
    isProviderDropdownOpen,
    setIsProviderDropdownOpen,
    providerSearchInput,
    setProviderSearchInput,
    filteredProvidersForFilter,
    filterPaymentType,
    setFilterPaymentType,
    setTypeFilter,
    isTypeDropdownOpen,
    setIsTypeDropdownOpen,
    typeSearchInput,
    setTypeSearchInput,
    filterEditedOnly,
    setFilterEditedOnly,
    filtersDropdownOpen,
    setFiltersDropdownOpen,
    searchQuery,
    setSearchQuery,
    notesSearchQuery,
    setNotesSearchQuery,
    appliedProviderCode,
    appliedPaymentType,
    appliedInvoiceNumber,
    effectiveFromFilter,
    effectiveToFilter,
    hasFirestoreFilterDraft,
    applyServerSearchFilters,
    applyAutomaticDateRange,
    resetAppliedSearchFilters,
    rememberFilters,
    setRememberFilters,
    keepFiltersAcrossCompanies,
    setKeepFiltersAcrossCompanies,
    columnWidths,
    setColumnWidths,
    resizingRef,
    startResizing,
    filtersDropdownRef,
    fromCalendarRef,
    toCalendarRef,
    fromButtonRef,
    toButtonRef,
    filteredEntries,
    totalPages,
    isDailyMode,
    disablePrevButton,
    disableNextButton,
    pageRange,
    handlePrevPage,
    handleNextPage,
    groupedByDay,
    formatGroupLabel,
    formatKeyToDisplay,
    isSingleDayFilter,
  } = fondoFilters;

  const {
    dailyClosingModalOpen,
    setDailyClosingModalOpen,
    editingDailyClosingId,
    setEditingDailyClosingId,
    dailyClosingInitialValues,
    setDailyClosingInitialValues,
    dailyClosings,
    setDailyClosings,
    dailyClosingsHydrated,
    setDailyClosingsHydrated,
    dailyClosingsRefreshing,
    setDailyClosingsRefreshing,
    dailyClosingHistoryOpen,
    setDailyClosingHistoryOpen,
    dailyClosingHistoryRange,
    setDailyClosingHistoryRange,
    beginDailyClosingsRequest,
    finishDailyClosingsRequest,
    latestDailyClosingLabel,
    dailyClosingDateFormatter,
    dailyClosingsRequestCountRef,
    loadedDailyClosingKeysRef,
    loadingDailyClosingKeysRef,
  } = useDailyClosingState({ company, accountKey });

  const currentTurno: "D" | "N" = "D";
  const [dailyClosingTurno, setDailyClosingTurno] =
    useState<"D" | "N" | undefined>(currentTurno);
  const [dailyClosingSummaryRecord, setDailyClosingSummaryRecord] =
    useState<DailyClosingRecord | null>(null);
  const [dailyClosingOperationalDateKey, setDailyClosingOperationalDateKey] =
    useState("");
  const [, setCierreDRealStatus] = useState<{
    operationalDateKey: string;
    hasCierreD: boolean;
  } | null>(null);
  const dailyClosingDayD = useMemo(() => {
    if (!dailyClosingOperationalDateKey) return null;
    return dailyClosings.find(
      (closing) =>
        getCostaRicaOperationalDateKey(
          closing.closingDate,
          empresaForShiftResolution?.horarioApertura,
        ) === dailyClosingOperationalDateKey &&
        inferDailyClosingTurno(
          closing,
          dailyClosings,
          empresaForShiftResolution?.horarioApertura,
        ) === "D",
    ) ?? null;
  }, [
    dailyClosingOperationalDateKey,
    dailyClosings,
    empresaForShiftResolution?.horarioApertura,
  ]);

  const {
    selectedProvider,
    setSelectedProvider,
    invoiceNumber,
    setInvoiceNumber,
    extraInvoices,
    setExtraInvoices,
    paymentType,
    setPaymentType,
    egreso,
    setEgreso,
    ingreso,
    setIngreso,
    manager,
    setManager,
    manager2,
    setManager2,
    notes,
    setNotes,
    editingEntryId,
    setEditingEntryId,
    initialAmount,
    setInitialAmount,
    initialAmountUSD,
    setInitialAmountUSD,
    movementModalOpen,
    setMovementModalOpen,
    movementAutoCloseLocked,
    setMovementAutoCloseLocked,
    movementCurrency,
    setMovementCurrency,
    invoiceDocType,
    setInvoiceDocType,
    providerError,
    setProviderError,
    invoiceError,
    setInvoiceError,
    amountError,
    setAmountError,
    managerError,
    setManagerError,
    manager2Error,
    setManager2Error,
    managerLockedByShift,
    setManagerLockedByShift,
    isSaving,
    setIsSaving,
    confirmOpenCreateMovement,
    setConfirmOpenCreateMovement,
    confirmPhysicalCountOpen,
    setConfirmPhysicalCountOpen,
    confirmDeleteEntry,
    setConfirmDeleteEntry,
    lastEditSaveTimestampRef,
    editingInProgressRef,
    movementSubmitInProgressRef,
    lastMovementDedupeRef,
    lastMovementCreatedAtRef,
    editingEntry,
    editingProviderCode,
    isEditingPaidFcrMovement,
    roundUpInvoicePayment,
    setRoundUpInvoicePayment,
    roundUpMainInvoicePayment,
    setRoundUpMainInvoicePayment,
    handleEgresoChange,
    handleIngresoChange,
    handleNotesChange,
    handleManagerChange,
    handleManager2Change,
    cancelOpenCreateMovement,
  } = useMovementForm({ mode, fondoEntries });
  const [roundUpTotalToThousand, setRoundUpTotalToThousand] = useState(false);
  const {
    pendingClosingCreditInvoices,
    setPendingClosingCreditInvoices,
    pendingCreditNotes,
    setPendingCreditNotes,
    pendingZeroAmountCreditNotes,
    pendingInvoicesLoading,
    pendingInvoicesError,
    hasMorePendingInvoices,
    loadMorePendingInvoices,
    reloadPendingInvoices,
  } = usePendingClosingCreditInvoices({
    company,
    enabled:
      Boolean(company) &&
      shouldKeepPendingCreditNotesLoaded({
        movementModalOpen,
        pendingSectionOpen: showPendingClosingCreditInvoices,
        paymentProviderCode: selectedProvider,
      }),
  });
  const [cierreFondoVentasTurnoSelection, setCierreFondoVentasTurnoSelection] =
    useState<"" | "D" | "N" | "none">("");

  const [activeMovementQueueItemId, setActiveMovementQueueItemId] =
    useState<string | null>(null);
  const [movementQueueItems, setMovementQueueItems] = useState<
    FondoMovementQueueItem<MovementDraftState>[]
  >([]);
  const [movementQueueModalOpen, setMovementQueueModalOpen] = useState(false);
  const [movementQueueLoading, setMovementQueueLoading] = useState(false);
  const [movementQueueSaving, setMovementQueueSaving] = useState(false);
  const [movementQueueDeletingId, setMovementQueueDeletingId] = useState<
    string | null
  >(null);
  const movementQueueScopeKey = useMemo(() => {
    const userId = String(user?.id || user?.email || "").trim();
    const ownerId = String(activeOwnerId || resolvedOwnerId || "").trim();
    const companyId = String(company || "").trim();
    if (!userId || !ownerId || !companyId) return "";
    try {
      return buildMovementQueueScopeKey({
        databaseId: firestoreDatabaseId || "(default)",
        userId,
        ownerId,
        companyId,
        accountId: accountKey,
        namespace,
      });
    } catch {
      return "";
    }
  }, [
    accountKey,
    activeOwnerId,
    company,
    namespace,
    resolvedOwnerId,
    user?.email,
    user?.id,
  ]);
  const movementQueueLoadRequestRef = useRef(0);
  const movementQueueScopeRef = useRef(movementQueueScopeKey);
  movementQueueScopeRef.current = movementQueueScopeKey;
  const refreshMovementQueue = useCallback(async () => {
    const requestId = ++movementQueueLoadRequestRef.current;
    const requestScopeKey = movementQueueScopeKey;
    setMovementQueueItems([]);
    if (!movementQueueScopeKey) {
      setMovementQueueLoading(false);
      return [] as FondoMovementQueueItem<MovementDraftState>[];
    }
    setMovementQueueLoading(true);
    try {
      const items = await listMovementQueueItems<MovementDraftState>(
        requestScopeKey,
      );
      if (
        !isMovementQueueLoadCurrent(
          requestId,
          movementQueueLoadRequestRef.current,
          requestScopeKey,
          movementQueueScopeRef.current,
        )
      ) {
        return [] as FondoMovementQueueItem<MovementDraftState>[];
      }
      setMovementQueueItems(items);
      return items;
    } catch (error) {
      if (
        !isMovementQueueLoadCurrent(
          requestId,
          movementQueueLoadRequestRef.current,
          requestScopeKey,
          movementQueueScopeRef.current,
        )
      ) {
        return [] as FondoMovementQueueItem<MovementDraftState>[];
      }
      console.error("[FG] No se pudo cargar la cola de movimientos:", error);
      showToast(
        "No se pudieron cargar los movimientos pendientes de este dispositivo.",
        "error",
        5000,
      );
      return [] as FondoMovementQueueItem<MovementDraftState>[];
    } finally {
      if (
        isMovementQueueLoadCurrent(
          requestId,
          movementQueueLoadRequestRef.current,
          requestScopeKey,
          movementQueueScopeRef.current,
        )
      ) {
        setMovementQueueLoading(false);
      }
    }
  }, [movementQueueScopeKey, showToast]);

  useEffect(() => {
    void refreshMovementQueue();
  }, [refreshMovementQueue]);

  const movementDraftWriteSuppressedRef = useRef(false);
  const restoringMovementDraftRef = useRef(false);
  const movementDraftStorageKey = useMemo(() => {
    const draftCompany = (company || "").trim();
    const draftUserKey = String(user?.id || user?.email || "anon").trim();
    if (!draftCompany) return "";
    return `fondogeneral-movement-draft:${draftCompany}:${accountKey}:${namespace}:${draftUserKey}`;
  }, [accountKey, company, namespace, user?.email, user?.id]);

  const buildMovementDraft = useCallback(
    (): MovementDraftState => ({
      queueItemId: activeMovementQueueItemId,
      selectedProvider,
      invoiceNumber,
      extraInvoices,
      invoiceDocType,
      paymentType,
      roundUpInvoicePayment,
      roundUpMainInvoicePayment,
      roundUpTotalToThousand,
      egreso,
      ingreso,
      manager,
      manager2,
      notes,
      movementCurrency,
      selectedAppliedCreditNoteIds,
      selectedPendingCreditInvoiceIds,
      manualCreditNoteDrafts,
    }),
    [
      activeMovementQueueItemId,
      selectedProvider,
      invoiceNumber,
      extraInvoices,
      invoiceDocType,
      paymentType,
      roundUpInvoicePayment,
      roundUpMainInvoicePayment,
      roundUpTotalToThousand,
      egreso,
      ingreso,
      manager,
      manager2,
      notes,
      movementCurrency,
      selectedAppliedCreditNoteIds,
      selectedPendingCreditInvoiceIds,
      manualCreditNoteDrafts,
    ],
  );

  const hasMovementDraftValue = useCallback((draft: MovementDraftState) => {
    return (
      draft.selectedProvider.trim().length > 0 ||
      draft.invoiceNumber.trim().length > 0 ||
      draft.extraInvoices.length > 0 ||
      draft.egreso.trim().length > 0 ||
      draft.ingreso.trim().length > 0 ||
      draft.manager.trim().length > 0 ||
      draft.manager2.trim().length > 0 ||
      draft.notes.trim().length > 0 ||
      draft.selectedAppliedCreditNoteIds.length > 0 ||
      draft.selectedPendingCreditInvoiceIds.length > 0 ||
      draft.manualCreditNoteDrafts.length > 0
    );
  }, []);

  const clearMovementDraft = useCallback(() => {
    movementDraftWriteSuppressedRef.current = true;
    if (!movementDraftStorageKey || typeof window === "undefined") return;
    try {
      localStorage.removeItem(movementDraftStorageKey);
    } catch {
      // ignore draft cleanup failures
    }
  }, [movementDraftStorageKey]);

  const persistMovementDraft = useCallback(() => {
    if (
      editingEntryId ||
      !movementDraftStorageKey ||
      typeof window === "undefined"
    ) {
      return;
    }
    try {
      localStorage.setItem(
        movementDraftStorageKey,
        JSON.stringify({ ...buildMovementDraft(), savedAt: Date.now() }),
      );
    } catch {
      // ignore draft persistence failures
    }
  }, [buildMovementDraft, editingEntryId, movementDraftStorageKey]);

  const applyMovementDraft = useCallback(
    (
      draft: Partial<MovementDraftState>,
      queueItemId = draft.queueItemId ?? null,
    ) => {
      restoringMovementDraftRef.current = true;
      setActiveMovementQueueItemId(queueItemId);
      setSelectedProvider(String(draft.selectedProvider || ""));
      setInvoiceNumber(String(draft.invoiceNumber || ""));
      setExtraInvoices(
        Array.isArray(draft.extraInvoices) ? draft.extraInvoices : [],
      );
      setInvoiceDocType(draft.invoiceDocType === "FCR" ? "FCR" : "FCO");
      setPaymentType(
        (draft.paymentType || "COMPRA INVENTARIO") as FondoEntry["paymentType"],
      );
      setRoundUpInvoicePayment(Boolean(draft.roundUpInvoicePayment));
      setRoundUpMainInvoicePayment(draft.roundUpMainInvoicePayment !== false);
      setRoundUpTotalToThousand(Boolean(draft.roundUpTotalToThousand));
      setEgreso(String(draft.egreso || ""));
      setIngreso(String(draft.ingreso || ""));
      setManager(String(draft.manager || ""));
      setManager2(String(draft.manager2 || ""));
      setNotes(String(draft.notes || ""));
      setMovementCurrency(draft.movementCurrency === "USD" ? "USD" : "CRC");
      setSelectedAppliedCreditNoteIds(
        Array.isArray(draft.selectedAppliedCreditNoteIds)
          ? draft.selectedAppliedCreditNoteIds.filter(
              (id): id is string => typeof id === "string",
            )
          : [],
      );
      setSelectedPendingCreditInvoiceIds(
        Array.isArray(draft.selectedPendingCreditInvoiceIds)
          ? draft.selectedPendingCreditInvoiceIds.filter(
              (id): id is string => typeof id === "string",
            )
          : [],
      );
      setManualCreditNoteDrafts(
        Array.isArray(draft.manualCreditNoteDrafts)
          ? (draft.manualCreditNoteDrafts as ManualCreditNoteDraft[])
          : [],
      );
      movementDraftWriteSuppressedRef.current = false;
    },
    [
      setSelectedProvider,
      setInvoiceNumber,
      setExtraInvoices,
      setInvoiceDocType,
      setPaymentType,
      setRoundUpInvoicePayment,
      setRoundUpMainInvoicePayment,
      setEgreso,
      setIngreso,
      setManager,
      setManager2,
      setNotes,
      setMovementCurrency,
      setSelectedAppliedCreditNoteIds,
      setSelectedPendingCreditInvoiceIds,
      setManualCreditNoteDrafts,
    ],
  );

  const restoreMovementDraft = useCallback(() => {
    if (!movementDraftStorageKey || typeof window === "undefined") return false;
    try {
      const raw = localStorage.getItem(movementDraftStorageKey);
      if (!raw) return false;
      applyMovementDraft(JSON.parse(raw) as Partial<MovementDraftState>);
      return true;
    } catch {
      return false;
    }
  }, [
    movementDraftStorageKey,
    applyMovementDraft,
  ]);

  useEffect(() => {
    if (!movementModalOpen || editingEntryId || !movementDraftStorageKey) return;
    if (typeof window === "undefined") return;
    const draft = buildMovementDraft();
    if (movementDraftWriteSuppressedRef.current) {
      if (!hasMovementDraftValue(draft)) return;
      movementDraftWriteSuppressedRef.current = false;
    }
    const timeoutId = window.setTimeout(() => {
      persistMovementDraft();
    }, 250);
    return () => window.clearTimeout(timeoutId);
  }, [
    movementModalOpen,
    editingEntryId,
    movementDraftStorageKey,
    buildMovementDraft,
    hasMovementDraftValue,
    persistMovementDraft,
  ]);

  const movementDeletionKind = useMemo(
    () =>
      confirmDeleteEntry.entry
        ? resolveFondoDeletionKind(confirmDeleteEntry.entry, providers)
        : null,
    [confirmDeleteEntry.entry, providers],
  );
  const shouldLoadDeletionRequesterUsers =
    (confirmDeleteEntry.open && Boolean(movementDeletionKind)) ||
    (dailyClosingHistoryOpen && Boolean(isSuperAdminUser));
  const { superAdminUsers, superAdminUsersLoading } = useSuperAdminUsers(
    Boolean(isSuperAdminUser || shouldLoadDeletionRequesterUsers),
    (Boolean(isSuperAdminUser) &&
      (movementModalOpen || Boolean(editingEntryId))) ||
      shouldLoadDeletionRequesterUsers,
  );
  const deletionRequesterOptions = useMemo(
    () =>
      buildDeletionRequesterOptions(
        superAdminUsers,
        empresaForShiftResolution?.empleados ?? [],
        {
          company,
          ownerId: activeOwnerId,
        },
      ),
    [activeOwnerId, company, empresaForShiftResolution?.empleados, superAdminUsers],
  );
  const deletionRequestersLoading =
    superAdminUsersLoading || employeesLoading;

  const [entriesHydrated, setEntriesHydrated] = useState(false);
  const [closingTimeRequest, setClosingTimeRequest] =
    useState<ClosingTimeRequestState>(null);
  const [closingTimeRequestSaving, setClosingTimeRequestSaving] =
    useState(false);
  const [, setHydratedCompany] = useState("");
  const [, setHydratedAccountKey] =
    useState<MovementAccountKey>(accountKey);
  const { pendingCierreDeCaja, setPendingCierreDeCaja } =
    usePendingCierreDeCajaStatus({
      entriesHydrated,
      providers,
      fondoEntries,
      dailyClosings,
      getPrimaryMovementTime,
      isAutoAdjustmentProvider,
      cierreFondoVentasProviderName: CIERRE_FONDO_VENTAS_PROVIDER_NAME,
    });
  const {
    movementsLoading,
    beginMovementsLoading,
    endMovementsLoading,
  } = useMovementsLoadingState({ isComponentMountedRef });
  const [currencyEnabled, setCurrencyEnabled] = useState<
    Record<MovementCurrencyKey, boolean>
  >({
    CRC: true,
    USD: true,
  });
  const enabledBalanceCurrencies = useMemo(
    () =>
      (["CRC", "USD"] as MovementCurrencyKey[]).filter(
        (currency) => currencyEnabled[currency],
      ),
    [currencyEnabled],
  );

  // Audit modal state: show full before/after history when an edited entry is clicked
  const [auditModalOpen, setAuditModalOpen] = useState(false);
  const [auditModalData, setAuditModalData] = useState<{
    history?: any[];
  } | null>(null);
  // Keep latest accountKey without re-triggering full remote reloads on tab switch.
  const accountKeyRef = useRef<MovementAccountKey>(accountKey);
  useEffect(() => {
    accountKeyRef.current = accountKey;
  }, [accountKey]);
  const {
    storageSnapshotRef,
    v2MovementsCacheRef,
    applyLedgerStateFromStorage,
    applyConfirmedLedger,
    isCurrentLedgerContext,
    rebuildEntriesFromV2Cache,
    ensureV2MovementsLoaded,
    movementLoadError,
    ledgerSyncStatus,
    pendingNightDailyClosing,
    retryMovements,
    refreshMovements,
    applyExternalMovements,
    registerLocalMutation,
  } = useV2MovementsHydration({
    company,
    resolvedOwnerId,
    accountKey,
    pageSize,
    pageIndex,
    entriesHydrated,
    movementCurrency,
    currencyEnabled,
    currentDailyKey,
    todayKey,
    fromFilter: effectiveFromFilter,
    toFilter: effectiveToFilter,
    providerCode:
      serverMovementFilteringEnabled && appliedProviderCode !== "all"
        ? appliedProviderCode
        : null,
    paymentType:
      serverMovementFilteringEnabled && appliedPaymentType !== "all"
        ? appliedPaymentType
        : null,
    invoiceNumber: serverMovementFilteringEnabled
      ? appliedInvoiceNumber
      : null,
    fondoEntriesLength: fondoEntries.length,
    beginMovementsLoading,
    endMovementsLoading,
    setFondoEntries,
    setCurrencyEnabled,
    setInitialAmount,
    setInitialAmountUSD,
    setLedgerSnapshot,
    setMovementCurrency,
    cacheIdentity: fondoCacheIdentity,
  });
  const [pendingNightClosingDeadlineReached, setPendingNightClosingDeadlineReached] =
    useState(false);

  useEffect(() => {
    let cancelled = false;
    let timerId: number | null = null;

    const clearTimer = () => {
      if (timerId !== null) window.clearTimeout(timerId);
      timerId = null;
    };

    if (accountKey !== "FondoGeneral" || !pendingNightDailyClosing) {
      setPendingNightClosingDeadlineReached(false);
      return clearTimer;
    }

    const checkDeadline = async () => {
      clearTimer();
      try {
        const nowISO = await getAuthoritativeNowISO();
        if (cancelled) return;
        const status = getPendingNightDailyClosingStatus(
          pendingNightDailyClosing,
          nowISO,
        );
        if (status === "due") {
          setPendingNightClosingDeadlineReached(true);
          return;
        }
        setPendingNightClosingDeadlineReached(false);
        const remainingMs =
          Date.parse(pendingNightDailyClosing.dueAt) - Date.parse(nowISO);
        timerId = window.setTimeout(
          () => void checkDeadline(),
          Math.max(250, Math.min(60_000, remainingMs + 50)),
        );
      } catch (error) {
        if (cancelled) return;
        console.error(
          "[FG] Error validating pending night closing deadline:",
          error,
        );
        const locallyDue =
          getPendingNightDailyClosingStatus(
            pendingNightDailyClosing,
            new Date().toISOString(),
          ) === "due";
        setPendingNightClosingDeadlineReached(locallyDue);
        if (!locallyDue) {
          timerId = window.setTimeout(() => void checkDeadline(), 30_000);
        }
      }
    };

    const handleVisibilityChange = () => {
      if (document.visibilityState === "visible") void checkDeadline();
    };
    document.addEventListener("visibilitychange", handleVisibilityChange);
    void checkDeadline();

    return () => {
      cancelled = true;
      clearTimer();
      document.removeEventListener("visibilitychange", handleVisibilityChange);
    };
  }, [
    accountKey,
    pendingNightDailyClosing,
  ]);

  const requiredNightDailyClosingActive = Boolean(
    accountKey === "FondoGeneral" &&
      !bypassPendingNightDailyClosing &&
      pendingNightDailyClosing &&
      pendingNightClosingDeadlineReached,
  );
  const [movementsRefreshing, setMovementsRefreshing] = useState(false);
  const handleRefreshMovements = useCallback(async () => {
    if (movementsRefreshing) return;
    setMovementsRefreshing(true);
    try {
      await refreshMovements();
      showToast("Movimientos actualizados correctamente.", "success", 3000);
    } catch (error) {
      console.error("[FG] Error refreshing movements manually:", error);
      showToast(
        "No se pudieron actualizar los movimientos. Se conservaron los datos anteriores.",
        "error",
        5000,
      );
    } finally {
      setMovementsRefreshing(false);
    }
  }, [movementsRefreshing, refreshMovements, showToast]);

  useEffect(() => {
    const handleTransferCommitted = (event: Event) => {
      const {
        docId,
        sourceAccountId,
        destinationAccountId,
        sourceMovement,
        destinationMovement,
        ledger,
      } = (
        event as CustomEvent<{
          docId?: string;
          sourceAccountId?: MovementAccountKey;
          destinationAccountId?: MovementAccountKey;
          sourceMovement?: FondoEntry;
          destinationMovement?: FondoEntry;
          ledger?: MovementStorage<FondoEntry>;
        }>
      ).detail ?? {};
      const activeAccountAffected =
        sourceAccountId === accountKey || destinationAccountId === accountKey;
      if (docId && ledger) applyConfirmedLedger(docId, ledger);
      const locallyUpdated = Boolean(
        docId &&
        sourceMovement &&
        destinationMovement &&
        applyExternalMovements(docId, [sourceMovement, destinationMovement]),
      );
      if (activeAccountAffected && !locallyUpdated) {
        void refreshMovements().catch((error) => {
          console.error("[FG] Error refreshing movements after fund transfer:", error);
        });
      }
    };

    window.addEventListener(
      "fondo-transfer-committed",
      handleTransferCommitted,
    );
    return () =>
      window.removeEventListener(
        "fondo-transfer-committed",
        handleTransferCommitted,
      );
  }, [
    accountKey,
    applyConfirmedLedger,
    applyExternalMovements,
    refreshMovements,
  ]);

  const handleApplyMovementSearch = useCallback(() => {
    if (!fromFilter || !toFilter) return;
    applyServerSearchFilters();
    setPageSize("all");
    setPageIndex(0);
  }, [
    applyServerSearchFilters,
    fromFilter,
    setPageIndex,
    setPageSize,
    toFilter,
  ]);

  const handleQuickMovementRangeResolved = useCallback(
    ({ from, to }: { quickRange: string; from: string; to: string }) => {
      if (
        !shouldApplyAutomaticMovementRange({
          accountKey,
          hasFirestoreFilterDraft,
        })
      )
        return;
      applyAutomaticDateRange(from, to);
    },
    [accountKey, applyAutomaticDateRange, hasFirestoreFilterDraft],
  );

  const showMovementSearchButton = shouldShowMovementSearchButton({
    accountKey,
    entriesHydrated,
    fromFilter,
    toFilter,
    quickRange,
    hasFirestoreFilterDraft,
  });

  const shouldPromptPhysicalCount = useCallback(
    (): boolean => {
      if (accountKey !== "FondoGeneral") return false;
      if (!empresaSolicitaApertura) return false;
      if (!latestMovementOverallLoaded) return true;
      return latestMovementOverall?.requiresOpening === true && latestMovementOverall?.accountId === "FondoGeneral";
    },
    [
      accountKey,
      empresaSolicitaApertura,
      latestMovementOverall,
      latestMovementOverallLoaded,
    ],
  );

  const loadLatestDailyClosing =
    useCallback(async (): Promise<DailyClosingRecord | null> => {
      const normalizedCompany = (company || "").trim();
      if (accountKey !== "FondoGeneral" || !normalizedCompany) return null;

      const document = await DailyClosingsService.getDocument(normalizedCompany);
      if (document) {
        return DailyClosingsService.extractAllClosings(document)[0] ?? null;
      }

      return (
        dailyClosings
          .slice()
          .sort(
            (a, b) =>
              Date.parse(b.createdAt || b.closingDate || "") -
              Date.parse(a.createdAt || a.closingDate || ""),
          )[0] ?? null
      );
    }, [accountKey, company, dailyClosings]);

  const validateCashOpeningShiftWindow = useCallback(
    async (nowISO: string): Promise<boolean> => {
      try {
        const freshContext = await resolveFreshCashOpeningContext(nowISO);
        const timing = freshContext.timing;
        const freshEmpresa = freshContext.empresa;
        const latestClosing = await loadLatestDailyClosing();
        const latestClosingTurno =
          latestClosing?.turno === "D" || latestClosing?.turno === "N"
            ? latestClosing.turno
            : null;
        const latestClosingISO = String(
          latestClosing?.closingDate || latestClosing?.createdAt || nowISO,
        );
        const latestClosingOperationalDateKey = getCostaRicaOperationalDateKey(
          latestClosingISO,
          freshEmpresa.horarioApertura,
        );
        const effectiveMinutesAfterEnd = latestClosingTurno
          ? await resolveEffectiveClosingMinutesAfterEnd(
              nowISO,
              latestClosingTurno,
              latestClosingOperationalDateKey,
            )
          : cierreFondoVentasMinutesAfterEnd;
        const availability = getCashOpeningAvailabilityAfterDailyClosing({
          nowISO,
          horarioApertura: freshEmpresa.horarioApertura,
          horarioCierre: freshEmpresa.horarioCierre,
          unicoCierre: freshEmpresa.unicoCierre === true,
          latestDailyClosing: latestClosing,
          shiftChangeMin: timing.shiftChangeMin,
          cierreFondoVentasMinutesBeforeEnd:
            freshEmpresa.cierreFondoVentasMinutesBeforeEnd ??
            CIERRE_FONDO_VENTAS_MINUTES_BEFORE_END,
          cierreFondoVentasMinutesAfterEnd: effectiveMinutesAfterEnd,
        });
        if (availability.allowed) return true;

        showToast(
          availability.closingTurno === "D"
            ? `Apertura bloqueada. El cierre del turno D ya fue realizado; puede abrir a partir de las ${availability.waitUntilLabel}.`
            : `Apertura bloqueada. El cierre del turno N ya fue realizado; puede abrir a partir de las ${availability.waitUntilLabel}.`,
          "warning",
          7000,
        );
      } catch (err) {
        console.error("[CASH_OPENING] Error validating shift window:", err);
        showToast(
          "No se pudo validar la hora del servidor. Apertura bloqueada.",
          "error",
          6000,
        );
      }
      return false;
    },
    [
      cierreFondoVentasMinutesAfterEnd,
      loadLatestDailyClosing,
      resolveFreshCashOpeningContext,
      resolveEffectiveClosingMinutesAfterEnd,
      showToast,
    ],
  );

  const toggleExpandedOpeningBalance = useCallback((key: string) => {
    setExpandedOpeningBalances((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  }, []);

  useEffect(() => {
    const onMove = (e: PointerEvent) => {
      const r = resizingRef.current;
      if (!r) return;
      const delta = e.clientX - r.startX;
      const newW = Math.min(
        COLUMN_MAX_WIDTH,
        Math.max(COLUMN_MIN_WIDTH, r.startWidth + delta),
      );
      setColumnWidths((prev) => ({ ...prev, [r.key]: `${newW}px` }));
    };
    const onUp = () => {
      resizingRef.current = null;
      document.body.style.cursor = "";
      document.body.style.userSelect = "";
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onUp);
    return () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onUp);
      document.body.style.cursor = "";
      document.body.style.userSelect = "";
    };
  }, [resizingRef, setColumnWidths]);

  // Close calendars when clicking outside them (but don't close when clicking the toggle buttons)
  useEffect(() => {
    if (!calendarFromOpen && !calendarToOpen) return;

    const handler = (e: MouseEvent) => {
      const target = e.target as Node | null;
      if (calendarFromOpen) {
        if (
          fromCalendarRef.current &&
          target &&
          fromCalendarRef.current.contains(target)
        )
          return;
        if (
          fromButtonRef.current &&
          target &&
          fromButtonRef.current.contains(target)
        )
          return;
        setCalendarFromOpen(false);
      }
      if (calendarToOpen) {
        if (
          toCalendarRef.current &&
          target &&
          toCalendarRef.current.contains(target)
        )
          return;
        if (
          toButtonRef.current &&
          target &&
          toButtonRef.current.contains(target)
        )
          return;
        setCalendarToOpen(false);
      }
    };

    document.addEventListener("mousedown", handler);
    return () => document.removeEventListener("mousedown", handler);
  }, [calendarFromOpen, calendarToOpen]);

  useEffect(() => {
    if (!filtersDropdownOpen) return;

    const handler = (e: MouseEvent) => {
      const target = e.target as Node | null;
      if (!target) return;
      if (
        filtersDropdownRef.current &&
        filtersDropdownRef.current.contains(target)
      )
        return;
      setFiltersDropdownOpen(false);
    };

    document.addEventListener("mousedown", handler);
    return () => document.removeEventListener("mousedown", handler);
  }, [filtersDropdownOpen]);

  const isIngreso = isIngresoType(paymentType);
  const isEgreso = isEgresoType(paymentType) || isGastoType(paymentType);

  useEffect(() => {
    if (!isSessionLockedAlternativeFund) return;
    if (!movementModalOpen) return;
    if (!sessionManager) return;
    if (manager === sessionManager) return;
    setManager(sessionManager);
    setManagerError("");
  }, [
    sessionManager,
    isSessionLockedAlternativeFund,
    manager,
    movementModalOpen,
  ]);

  // Superadmin: when creating a movement, auto-assign the manager to themselves.
  useEffect(() => {
    if (!isSuperAdminUser) return;
    if (!movementModalOpen) return;
    if (editingEntryId) return;
    if (manager.trim()) return;

    const fallback = (user?.email || "").trim();
    const name = (user?.name || "").trim() || fallback;
    if (!name) return;

    setManager(name);
    setManagerError("");
  }, [
    isSuperAdminUser,
    movementModalOpen,
    editingEntryId,
    user?.name,
    user?.email,
    manager,
  ]);

  const baseEmployeeOptions = useMemo(() => {
    // Superadmin: allow selecting any user while keeping self/current value visible.
    if (isSuperAdminUser) {
      const unique = new Set<string>();
      const push = (value: unknown) => {
        const name = String(value || "").trim();
        if (name) unique.add(name);
      };

      superAdminUsers.forEach((u) => push(u?.name));
      companyEmployees.forEach(push);
      // Ensure self is always selectable even if name doesn't exist in DB
      push(user?.name);
      push(user?.email);
      // Keep current value visible/selectable even if it's not a known user
      push(manager);

      return Array.from(unique).sort((a, b) =>
        a.localeCompare(b, "es", { sensitivity: "base" }),
      );
    }

    const employees = companyEmployees
      .map((name) => (typeof name === "string" ? name.trim() : ""))
      .filter(Boolean);

    // Si el usuario actual es admin, agregarlo a la lista de empleados
    if (user?.role === "admin" && user?.name) {
      const adminName = user.name.trim();
      if (!employees.includes(adminName)) {
        return [adminName, ...employees];
      }
    }

    // Superadmin (create): include self so the manager can be auto-assigned.
    if (isSuperAdminUser) {
      const name = (user?.name || "").trim() || (user?.email || "").trim();
      if (name && !employees.includes(name)) {
        return [name, ...employees];
      }
    }

    return employees;
  }, [
    companyEmployees,
    user,
    isSuperAdminUser,
    superAdminUsers,
    manager,
  ]);

  const shouldFilterConfiguredShiftManagers =
    usesConfiguredShiftHours &&
    accountKey === "FondoGeneral" &&
    namespace === "fg" &&
    movementModalOpen &&
    !editingEntryId;
  const employeeOptions = useMemo(
    () =>
      shouldFilterConfiguredShiftManagers
        ? configuredShiftEmployees
        : baseEmployeeOptions,
    [
      baseEmployeeOptions,
      configuredShiftEmployees,
      shouldFilterConfiguredShiftManagers,
    ],
  );

  useEffect(() => {
    const normalizedCompany = (company || "").trim();
    const normalizedCompanyLower = normalizedCompany.toLowerCase();

    // NO cargar movimientos si los tipos aún no están listos
    if (normalizedCompany.length === 0 || !fondoTypesLoaded) {
      setEntriesHydrated(false);
      setHydratedCompany("");
      setFondoEntries([]);
      storageSnapshotRef.current = null;
      return;
    }

    setEntriesHydrated(false);
    setHydratedCompany("");
    setFondoEntries([]);
    storageSnapshotRef.current = null;
    let isMounted = true;

    const matchesSelectedCompany = (
      storage?: MovementStorage<FondoEntry> | null,
    ) => {
      if (!storage) return false;
      const storedCompany = (storage.company || "").trim();
      if (storedCompany.length === 0) return true;
      return storedCompany.toLowerCase() === normalizedCompanyLower;
    };

    const loadEntries = async () => {
      beginMovementsLoading();
      try {
        const legacyOwnerKey = resolvedOwnerId
          ? MovimientosFondosService.buildLegacyOwnerMovementsKey(
              resolvedOwnerId,
            )
          : null;
        type StorageEntriesResult = {
          entries: FondoEntry[];
          storage: MovementStorage<FondoEntry>;
        };

        const buildEntriesFromStorage = (
          rawStorage: unknown,
          movementsOverride?: unknown[] | null,
          targetAccountKey: MovementAccountKey = accountKeyRef.current,
        ): StorageEntriesResult | null => {
          if (!rawStorage) return null;
          try {
            const storage =
              MovimientosFondosService.ensureMovementStorageShape<FondoEntry>(
                rawStorage,
                normalizedCompany,
              );
            const movements = Array.isArray(movementsOverride)
              ? (movementsOverride as unknown[])
              : (storage.operations?.movements ?? []);
            const scopedEntries = movements.filter((rawEntry) => {
              const candidate = rawEntry as Partial<FondoEntry>;
              const movementAccount = isMovementAccountKey(candidate.accountId)
                ? candidate.accountId
                : targetAccountKey;
              return movementAccount === targetAccountKey;
            });
            const entries = sanitizeFondoEntries(
              scopedEntries,
              undefined,
              targetAccountKey,
            ).sort(
              (a, b) => getPrimaryMovementTime(b) - getPrimaryMovementTime(a),
            );
            return { entries, storage };
          } catch (err) {
            console.error("Error parsing stored fondo entries:", err);
            return null;
          }
        };

        const buildEntriesFromRaw = (
          rawData: string | null,
        ): StorageEntriesResult | null => {
          if (!rawData) return null;
          try {
            const parsed = JSON.parse(rawData);
            return buildEntriesFromStorage(parsed);
          } catch (err) {
            console.error("Error parsing stored fondo entries:", err);
            return null;
          }
        };

        const loadRemoteEntries = async (
          docKey: string,
        ): Promise<{
          result: StorageEntriesResult | null;
          status: "success" | "not-found" | "error";
        }> => {
          if (!docKey) return { result: null, status: "error" };
          try {
            const remoteStorage =
              await MovimientosFondosService.getDocument<FondoEntry>(docKey);
            if (!remoteStorage) {
              return { result: null, status: "not-found" };
            }

            // Prefer V2 movements subcollection to avoid document overwrites/truncation.
            let v2Movements: FondoEntry[] = [];
            try {
              const targetAccountKey = accountKeyRef.current;
              const cacheKey = buildV2MovementsCacheKey(
                docKey,
                targetAccountKey,
              );
              const cached = v2MovementsCacheRef.current[cacheKey];
              if (cached?.loaded) {
                v2Movements = Array.isArray(cached.movements)
                  ? cached.movements
                  : [];
              } else {
                // Default remote load: only the active day/range (today unless both Desde/Hasta are set).
                await ensureV2MovementsLoaded(docKey);
                const next = v2MovementsCacheRef.current[cacheKey];
                v2Movements = Array.isArray(next?.movements)
                  ? (next!.movements as FondoEntry[])
                  : [];
              }
            } catch (listErr) {
              console.error(
                `[FG-V2] Error listing v2 movements (${docKey}):`,
                listErr,
              );
            }

            // One-time migration: if v2 is empty but legacy array has movements.
            try {
              const legacyMovements = (remoteStorage.operations?.movements ??
                []) as FondoEntry[];
              if (
                v2Movements.length === 0 &&
                Array.isArray(legacyMovements) &&
                legacyMovements.length > 0
              ) {
                const hasAny =
                  await MovimientosFondosService.hasAnyV2Movements(docKey);
                if (!hasAny) {
                  console.warn(
                    `[FG-V2] Migrating legacy movements to v2 (${docKey})`,
                    { legacyCount: legacyMovements.length },
                  );
                  const { migrated } =
                    await MovimientosFondosService.migrateLegacyMovementsToV2<FondoEntry>(
                      docKey,
                      legacyMovements,
                    );
                  console.warn(`[FG-V2] Migration completed (${docKey})`, {
                    migrated,
                  });

                  // Clear only the legacy array; balances may have changed during migration.
                  await MovimientosFondosService.clearLegacyMovements(docKey);

                  // After migration, load only the active day/range.
                  await ensureV2MovementsLoaded(docKey);
                  const cacheKey = buildV2MovementsCacheKey(
                    docKey,
                    accountKeyRef.current,
                  );
                  const next = v2MovementsCacheRef.current[cacheKey];
                  v2Movements = Array.isArray(next?.movements)
                    ? (next!.movements as FondoEntry[])
                    : [];
                }
              }
            } catch (migrateErr) {
              console.error(
                `[FG-V2] Error migrating legacy movements (${docKey}):`,
                migrateErr,
              );
            }

            return {
              result: buildEntriesFromStorage(
                remoteStorage,
                v2Movements,
                accountKeyRef.current,
              ),
              status: "success",
            };
          } catch (err) {
            console.error(
              `Error reading fondo entries from Firestore (${docKey}):`,
              err,
            );
            return { result: null, status: "error" };
          }
        };

        const companyKey =
          MovimientosFondosService.buildCompanyMovementsKey(normalizedCompany);
        let resolvedEntries: FondoEntry[] | null = null;
        let resolvedState: MovementStorageState | null = null;
        let hasResolvedSource = false;
        let staleLedger = false;
        let remoteConfirmedNotFound = false;
        let remoteAnyError = false;

        const assignResult = (result: StorageEntriesResult | null) => {
          if (!result || !isMounted) return false;
          if (!matchesSelectedCompany(result.storage)) return false;
          const leanStorage = { ...result.storage, operations: { movements: [] } };
          if (!applyConfirmedLedger(companyKey, leanStorage)) {
            hasResolvedSource = true;
            staleLedger = true;
            return true;
          }
          resolvedEntries = result.entries;
          resolvedState = result.storage?.state ?? null;
          hasResolvedSource = true;
          return true;
        };

        const tryRemoteKey = async (docKey: string | null) => {
          if (!docKey || hasResolvedSource) return;
          const { result, status } = await loadRemoteEntries(docKey);
          if (status === "error") {
            remoteAnyError = true;
            return;
          }
          if (status === "not-found") {
            remoteConfirmedNotFound = true;
            return;
          }
          if (status === "success" && result) {
            assignResult(result);
          }
        };

        await tryRemoteKey(companyKey);

        if (
          !hasResolvedSource &&
          legacyOwnerKey &&
          legacyOwnerKey !== companyKey
        ) {
          await tryRemoteKey(legacyOwnerKey);
        }

        if (!hasResolvedSource && remoteConfirmedNotFound && !remoteAnyError) {
          const emptyStorage =
            MovimientosFondosService.createEmptyMovementStorage<FondoEntry>(
              normalizedCompany,
            );
          if (!applyConfirmedLedger(companyKey, emptyStorage)) staleLedger = true;
          resolvedEntries = [];
          resolvedState = emptyStorage.state;
          hasResolvedSource = true;
          localStorage.removeItem(companyKey);
          if (legacyOwnerKey && legacyOwnerKey !== companyKey) {
            localStorage.removeItem(legacyOwnerKey);
          }
          const legacyKey = buildStorageKey(namespace, FONDO_KEY_SUFFIX);
          localStorage.removeItem(legacyKey);
        }

        if (!hasResolvedSource) {
          assignResult(buildEntriesFromRaw(localStorage.getItem(companyKey)));
        }

        if (
          !hasResolvedSource &&
          legacyOwnerKey &&
          legacyOwnerKey !== companyKey
        ) {
          assignResult(
            buildEntriesFromRaw(localStorage.getItem(legacyOwnerKey)),
          );
        }

        if (!hasResolvedSource) {
          const legacyKey = buildStorageKey(namespace, FONDO_KEY_SUFFIX);
          const legacyRaw = localStorage.getItem(legacyKey);
          if (legacyRaw) {
            try {
              const legacyParsed = JSON.parse(legacyRaw);
              const parsedEntries = sanitizeFondoEntries(
                legacyParsed,
                undefined,
                accountKeyRef.current,
              );
              if (parsedEntries.length > 0) {
                resolvedEntries = parsedEntries;
                const fallbackStorage =
                  MovimientosFondosService.createEmptyMovementStorage<FondoEntry>(
                    normalizedCompany,
                  );
                fallbackStorage.operations.movements = parsedEntries.map(
                  (entry) => ({
                    ...entry,
                    accountId: accountKeyRef.current,
                  }),
                );
                if (!applyConfirmedLedger(companyKey, fallbackStorage)) staleLedger = true;
              }
            } catch (err) {
              console.error("Error parsing legacy fondo entries:", err);
            }
          }
        }

        if (isMounted && !staleLedger) {
          setFondoEntries(resolvedEntries ?? []);
          if (resolvedState) {
            applyLedgerStateFromStorage(resolvedState);
          }
        }
      } catch (err) {
        console.error("Error reading fondo entries:", err);
        if (isMounted) {
          setFondoEntries([]);
        }
      } finally {
        if (isMounted) {
          setHydratedCompany(normalizedCompany);
          setHydratedAccountKey(accountKeyRef.current);
          setEntriesHydrated(true);
        }
        endMovementsLoading();
      }
    };

    void loadEntries();

    return () => {
      isMounted = false;
    };
  }, [
    namespace,
    resolvedOwnerId,
    company,
    fondoTypesLoaded,
    applyLedgerStateFromStorage,
    applyConfirmedLedger,
    beginMovementsLoading,
    endMovementsLoading,
  ]);

  // When switching tabs, do not reload from Firestore: just filter cached v2 movements in-memory.
  useEffect(() => {
    if (!entriesHydrated) return;
    const docKey = resolveV2DocKey({ company, resolvedOwnerId, v2MovementsCache: v2MovementsCacheRef.current, accountKey: accountKeyRef.current, MovimientosFondosService });
    if (!docKey) return;
    const cacheKey = buildV2MovementsCacheKey(docKey, accountKey);
    const cached = v2MovementsCacheRef.current[cacheKey];
    if (!cached?.loaded) return;

    const scopedEntries = cached.movements.filter((rawEntry) => {
      const candidate = rawEntry as Partial<FondoEntry>;
      const movementAccount = isMovementAccountKey(candidate.accountId)
        ? candidate.accountId
        : accountKey;
      return movementAccount === accountKey;
    });

    const entries = sanitizeFondoEntries(
      scopedEntries,
      undefined,
      accountKey,
    ).sort((a, b) => getPrimaryMovementTime(b) - getPrimaryMovementTime(a));
    setFondoEntries(entries);

    const state = storageSnapshotRef.current?.state;
    if (state) {
      applyLedgerStateFromStorage(state);
    }

    setHydratedAccountKey(accountKey);
  }, [
    accountKey,
    entriesHydrated,
    applyLedgerStateFromStorage,
  ]);

  // On-demand v2 loading: keep Firestore reads constrained to the active day/range.
  useEffect(() => {
    if (!entriesHydrated) return;
    const docKey = resolveV2DocKey({ company, resolvedOwnerId, v2MovementsCache: v2MovementsCacheRef.current, accountKey: accountKeyRef.current, MovimientosFondosService });
    if (!docKey) return;

    // Only query the remote range when BOTH Desde/Hasta are set.
    if (
      (effectiveFromFilter && !effectiveToFilter) ||
      (!effectiveFromFilter && effectiveToFilter)
    )
      return;

    void ensureV2MovementsLoaded(docKey);
  }, [
    entriesHydrated,
    pageSize,
    effectiveFromFilter,
    effectiveToFilter,
    currentDailyKey,
    ensureV2MovementsLoaded,
  ]);

  useEffect(() => {
    if (accountKey !== "FondoGeneral") {
      setLatestMovementOverall(null);
      setLatestMovementOverallLoaded(true);
      return;
    }
    const normalizedCompany = (company || "").trim();
    if (!normalizedCompany || !accountKey) return;
    let cancelled = false;
    const load = async () => {
      try {
        const docKey = resolveV2DocKey({ company: normalizedCompany, resolvedOwnerId, v2MovementsCache: v2MovementsCacheRef.current, accountKey, MovimientosFondosService });
        if (!docKey) {
          if (!cancelled) { setLatestMovementOverall(null); setLatestMovementOverallLoaded(true); }
          return;
        }
        const result = await MovimientosFondosService.listMovementsPage<FondoEntry>(docKey, { pageSize: 1, accountId: accountKey as MovementAccountKey });
        if (!cancelled) {
          setLatestMovementOverall(result.items[0] ?? null);
          setLatestMovementOverallLoaded(true);
        }
      } catch {
        if (!cancelled) {
          setLatestMovementOverall(null);
          setLatestMovementOverallLoaded(true);
        }
      }
    };
    load();
    return () => { cancelled = true; };
  }, [company, accountKey, resolvedOwnerId]);

  useEffect(() => {
    if (!selectedProvider) return;
    const exists = movementProviders.some((p) => p.code === selectedProvider);
    const isEditingSameProvider =
      editingEntryId && editingProviderCode === selectedProvider;
    if (!exists && !isEditingSameProvider) {
      setSelectedProvider("");
    }
  }, [
    movementProviders,
    selectedProvider,
    editingEntryId,
    editingProviderCode,
  ]);

  useEffect(() => {
    // Keep legacy validation for non-superadmin actors.
    // Superadmin may select users outside the company employee list when editing.
    if (isSuperAdminUser) return;
    if (isSessionLockedAlternativeFund) return;
    if (isPrincipalAlternativeFund) return;
    if (manager && !employeeOptions.includes(manager)) {
      setManager("");
    }
  }, [
    manager,
    employeeOptions,
    isSuperAdminUser,
    isSessionLockedAlternativeFund,
    isPrincipalAlternativeFund,
  ]);

  useEffect(() => {
    if (isIngreso) {
      setEgreso("");
    } else {
      setIngreso("");
    }
  }, [paymentType, isIngreso]);

  useEffect(() => {
    if (invoiceDocType !== "FCO" || !isEgreso) {
      setSelectedAppliedCreditNoteIds([]);
    }
  }, [invoiceDocType, isEgreso]);


  const resetFondoForm = useCallback(() => {
    setActiveMovementQueueItemId(null);
    setSelectedProvider("");
    setInvoiceNumber("");
    setExtraInvoices([]);
    setInvoiceDocType("FCO");
    setEgreso("");
    setIngreso("");
    setManager("");
    setManager2("");
    setSelectedAppliedCreditNoteIds([]);
    setSelectedPendingCreditInvoiceIds([]);
    setManualCreditNoteDrafts([]);
    setManualCreditNoteOpen(false);
    setManualCreditNoteTarget(null);
    setManualCreditNoteExtraInvoiceIndex(null);
    setManualCreditNoteInvoiceNumber("");
    setManualCreditNoteAmount("");
    setManualCreditNoteObservation("");
    setManualCreditNoteError("");
    setPaymentType("COMPRA INVENTARIO");
    setNotes("");
    setRoundUpInvoicePayment(false);
    setRoundUpMainInvoicePayment(true);
    setRoundUpTotalToThousand(false);
    setEditingEntryId(null);
    // Clear all validation errors
    setProviderError("");
    setInvoiceError("");
    setAmountError("");
    setManagerError("");
    setManager2Error("");
    setCierreFondoVentasTurnoSelection("");
    editingInProgressRef.current = false;
  }, []);

  const resetFondoFormAfterSuccessfulSave = useCallback(() => {
    if (!editingEntryId) {
      clearMovementDraft();
    }
    resetFondoForm();
  }, [clearMovementDraft, editingEntryId, resetFondoForm]);

  /**
   * Envía un correo de notificación cuando se crea o edita un movimiento,
   * solo si el proveedor tiene configurado un correo de notificación.
   */


  /**
   * Función auxiliar para persistir movimientos a Firestore de forma inmediata.
    * Retorna true si se guardó correctamente, false si hubo error.
   */
  const persistMovementToFirestore = useCallback(
    (
      updatedEntries: FondoEntry[],
      operationType: "create" | "edit" | "delete",
      change?: PersistMovementChange,
      extraWrites?: LedgerExtraWrites<FondoEntry>,
    ) =>
      persistMovementToFirestoreFn(
        updatedEntries,
        operationType,
        change,
        extraWrites,
        {
          company,
          accountKey,
          bypassPendingNightDailyClosing,
          storageSnapshotRef,
          v2MovementsCacheRef,
          registerLocalMutation,
          applyCommittedLedger: applyConfirmedLedger,
        },
      ),
    [
      company,
      accountKey,
      bypassPendingNightDailyClosing,
      registerLocalMutation,
      applyConfirmedLedger,
    ],
  );

  const {
    closingPaymentModalOpen,
    setClosingPaymentModalOpen,
    closingPaymentTarget,
    setClosingPaymentTarget,
    closingPaymentAmount,
    setClosingPaymentAmount,
    closingPaymentNotes,
    setClosingPaymentNotes,
    closingPaymentManager2,
    setClosingPaymentManager2,
    closingPaymentCreditNoteIds,
    setClosingPaymentCreditNoteIds,
    closingPaymentManualCreditNotes,
    setClosingPaymentManualCreditNotes,
    closingPaymentSubmitting,
    openClosingInvoicePaymentModal,
    closeClosingInvoicePaymentModal,
    handleMovementCreditInvoiceSelect,
    closingPaymentAvailableCreditNotes,
    closingPaymentCreditNotesTotal,
    submitClosingInvoicePayment,
  } = useClosingInvoicePayment({
    company,
    accountKey,
    isCajaNegra,
    bypassPendingNightDailyClosing,
    pendingCierreDeCaja,
    pendingClosingCreditInvoices,
    pendingCreditNotes,
    solicitarApertura: empresaSolicitaApertura,
    showToast,
    setPendingCierreModalOpen,
    setPendingClosingCreditInvoices,
    setSelectedProviderPendingCreditNotes,
    setPendingCreditNotes,
    applyLedgerStateFromStorage,
    applyConfirmedLedger,
    rebuildEntriesFromV2Cache,
    storageSnapshotRef,
    v2MovementsCacheRef,
    persistMovementToFirestore,
    setSelectedProvider,
    setMovementModalOpen,
    clearMovementDraft,
  });

  // Montos EXACTOS (con decimales) para el pago de FCR: el redondeo y la
  // habilitación de "Pagar completo" deben compararse contra el saldo real
  // (p. ej. ₡14.999,9), no contra su valor truncado.
  const closingPaymentExactPaid = closingPaymentTarget
    ? Math.max(0, roundMoney2(closingPaymentTarget.paidAmount))
    : 0;
  const closingPaymentExactTotal = closingPaymentTarget
    ? Math.max(
        0,
        roundMoney2(
          closingPaymentTarget.originalAmount ??
            closingPaymentTarget.amount,
        ),
      )
    : 0;
  const closingPaymentExactBalance = closingPaymentTarget
    ? Math.max(
        0,
        Math.min(
          closingPaymentExactTotal,
          roundMoney2(
            closingPaymentTarget.balanceDue ??
              Math.max(
                0,
                closingPaymentExactTotal - closingPaymentExactPaid,
              ),
          ),
        ),
      )
    : 0;
  const closingPaymentTypedAmount = Math.max(
    0,
    roundMoney2(closingPaymentAmount),
  );
  const closingCanSubmitFullPayment =
    closingPaymentExactBalance > 0 &&
    roundMoney2(closingPaymentTypedAmount) ===
      roundMoney2(closingPaymentExactBalance);

  const handleDeleteLatestDailyClosing = useCallback(
    (reason: string, requester: DeletionRequesterOption) =>
      deleteLatestDailyClosingFn(reason, requester, {
        isSuperAdminUser,
        company,
        accountKey,
        user,
        ownerAdminEmail,
        fondoEntries,
        setFondoEntries,
        setLedgerSnapshot,
        setDailyClosings,
        setExpandedClosings,
        setPendingCierreDeCaja,
        persistMovementToFirestore,
        showToast,
        deleteLatestClosingInProgressRef,
        lastDailyClosingSavedAtRef,
        lastMovementCreatedAtRef,
        lastMovementDedupeRef,
        storageSnapshotRef,
      }),
    [
      isSuperAdminUser,
      company,
      accountKey,
      user,
      ownerAdminEmail,
      fondoEntries,
      setFondoEntries,
       setLedgerSnapshot,
      setDailyClosings,
      setExpandedClosings,
      setPendingCierreDeCaja,
      persistMovementToFirestore,
      showToast,
      deleteLatestClosingInProgressRef,
      lastDailyClosingSavedAtRef,
      lastMovementCreatedAtRef,
      lastMovementDedupeRef,
      storageSnapshotRef,
    ],
  );

  const persistCreatedMovement = useCallback(
    (entry: FondoEntry, updatedEntries: FondoEntry[]) =>
      persistCreatedMovementFn(entry, updatedEntries, {
        persistMovementToFirestore,
        showToast,
        providers,
        accountKey,
        company,
        user,
        resetFondoForm: resetFondoFormAfterSuccessfulSave,
        movementAutoCloseLocked,
        isCajaNegra,
        setFondoEntries,
        setLedgerSnapshot,
        setPendingCierreDeCaja,
        setMovementModalOpen,
        editingInProgressRef,
        lastMovementDedupeRef,
        lastMovementCreatedAtRef,
      }),
    [
      persistMovementToFirestore,
      showToast,
      providers,
      accountKey,
      company,
      user,
      resetFondoFormAfterSuccessfulSave,
      movementAutoCloseLocked,
      isCajaNegra,
      setFondoEntries,
      setLedgerSnapshot,
      setPendingCierreDeCaja,
      setMovementModalOpen,
      editingInProgressRef,
      lastMovementDedupeRef,
      lastMovementCreatedAtRef,
    ],
  );

  useEffect(() => {
    if (!shouldFilterConfiguredShiftManagers) {
      setConfiguredShiftEmployeesLoading(false);
      return;
    }

    let cancelled = false;
    const tick = async () => {
      setConfiguredShiftEmployeesLoading(true);
      try {
        const nowISO = await getAuthoritativeNowISO();
        const resolution = await resolveShiftEmployeesForNow(nowISO);
        if (cancelled || !resolution) return;

        const employees =
          resolution.mode === "available" ? resolution.employees : [];
        setConfiguredShiftEmployees(employees);
        setManager((current: string) =>
          employees.includes(current) ? current : employees[0] || "",
        );
        setManagerError("");
      } catch (err) {
        console.error("[FG] Error loading configured shift employees:", err);
        if (!cancelled) {
          setConfiguredShiftEmployees([]);
          setManager("");
        }
      } finally {
        if (!cancelled) setConfiguredShiftEmployeesLoading(false);
      }
    };

    void tick();
    const interval = window.setInterval(tick, 60_000);
    return () => {
      cancelled = true;
      window.clearInterval(interval);
    };
  }, [
    resolveShiftEmployeesForNow,
    setManager,
    setManagerError,
    shouldFilterConfiguredShiftManagers,
  ]);

  useEffect(() => {
    // Fondo General fija el encargado según el turno (sin poder cambiarlo).
    const isFondoGeneralLocked =
      isRegularUser && accountKey === "FondoGeneral" && namespace === "fg";
    // Fondos alternativos de cuentas principales son libres. Solo Fondo
    // General puede fijar automáticamente el encargado por turno.
    const shouldAuto =
      isRegularUser &&
      movementModalOpen &&
      isFondoGeneralLocked &&
      !usesConfiguredShiftHours;

    if (!shouldAuto) {
      setManagerLockedByShift(false);
      return;
    }

    let cancelled = false;
    const tick = async () => {
      try {
        const nowISO = await getAuthoritativeNowISO();
        const resolution = await resolveShiftManagerForNow(nowISO);
        if (cancelled || !resolution) return;

        if (resolution.mode === "manual") {
          setManagerLockedByShift(false);
          return;
        }

        if (resolution.mode === "missing") {
          setManagerLockedByShift(false);
          return;
        }

        setManagerLockedByShift(isFondoGeneralLocked);
        if (resolution.mode === "auto" && !editingEntryId) {
          // En Fondo General el encargado queda fijado por turno; en las cuentas
          // extra solo se rellena si aún no hay uno elegido manualmente.
          if (isFondoGeneralLocked || !manager.trim()) {
            setManager(resolution.manager);
            setManagerError("");
          }
        }
      } catch (err) {
        console.error("[FG] Error auto-locking manager by shift:", err);
      }
    };

    void tick();
    const interval = window.setInterval(tick, 60_000);
    return () => {
      cancelled = true;
      window.clearInterval(interval);
    };
  }, [
    accountKey,
    editingEntryId,
    isCajaNegra,
    usesConfiguredShiftHours,
    isRegularUser,
    manager,
    movementModalOpen,
    namespace,
    resolveShiftManagerForNow,
  ]);

  const handleSubmitFondo = async (confirmedRoundUpSelections?: boolean[]) => {
    createMovementValidationIdRef.current += 1;
    const queuedItemIdAtSubmit = editingEntryId
      ? null
      : activeMovementQueueItemId;
    let movementSaved = false;
    const trackedPersistCreatedMovement: typeof persistCreatedMovement =
      async (...args) => {
        const saved = await persistCreatedMovement(...args);
        if (saved) movementSaved = true;
        return saved;
      };
    try {
      await handleSubmitFondoFn({
      company,
      isSaving,
      movementSubmitInProgressRef,
      manager,
      isCajaNegra,
      editingEntryId,
      getTodayInvoiceMMDD,
      invoiceNumber,
      extraInvoices,
      invoiceDocType,
      selectedProvider,
      setProviderError,
      selectedProviderExists,
      editingEntry,
      setInvoiceError,
      isRegularUser,
      accountKey,
      namespace,
      configurarHorasTurno: usesConfiguredShiftHours,
      empresaUsesSingleClosing,
      activeEmpresaForCompany: empresaForShiftResolution,
      getFGMonthlySchedulesCached,
      resolveShiftTimingForNow,
      resolveShiftEmployeesForNow,
      setConfiguredShiftEmployees,
      setMissingShiftExpectedShift,
      setMissingShiftDateKey,
      setMissingShiftModalOpen,
      setManager,
      setManagerError,
      manager2,
      isEditingPaidFcrMovement,
      setManager2Error,
      isEgreso,
      isIngreso,
      egreso,
      ingreso,
      notes,
      movementProviders,
      paymentType,
      roundUpInvoicePayment,
      roundUpMainInvoicePayment,
      roundUpTotalToThousand,
      confirmedRoundUpSelections,
      setAmountError,
      showToast,
      selectedAppliedCreditNoteIds,
      selectedProviderPendingCreditNotes,
      setPendingZeroAmountCreditNoteModalOpen,
      isAdminUser,
      isSuperAdminUser,
      ledgerSnapshot,
      fondoEntries,
      initialAmount,
      lastMovementCreatedAtRef,
      lastMovementDedupeRef,
      lastEditSaveTimestampRef,
      setIsSaving,
      editingInProgressRef,
      persistMovementToFirestore,
      persistCreatedMovement: trackedPersistCreatedMovement,
      setFondoEntries,
      setLedgerSnapshot,
      movementAutoCloseLocked,
      resetFondoForm: resetFondoFormAfterSuccessfulSave,
      setMovementModalOpen,
      ownerAdminEmail,
      activeOwnerId,
      user,
      manualCreditNoteDrafts,
      setSelectedProviderPendingCreditNotes,
      setSelectedAppliedCreditNoteIds,
      pendingClosingCreditInvoices,
      selectedPendingCreditInvoiceIds,
      setPendingClosingCreditInvoices,
      selectedProviderPendingCreditInvoices,
      setSelectedPendingCreditInvoiceIds,
      setFcrPaymentRecovery,
      v2MovementsCacheRef,
      rebuildEntriesFromV2Cache,
      applyLedgerStateFromStorage,
      applyConfirmedLedger,
      storageSnapshotRef,
      setNegativeBalanceModal,
      providers,
      movementCurrency,
      solicitarApertura: empresaSolicitaApertura,
      cierreFondoVentasTurnoSelection,
      fondoMovementIntervalSeconds,
      });
    } catch (error) {
      if (!movementSaved) throw error;
      console.error(
        "[FONDO] Movimiento guardado; fallo posterior al persistir:",
        error,
      );
    }
    const queueItemIdToDelete = resolveQueueItemIdToDelete(
      movementSaved,
      queuedItemIdAtSubmit,
    );
    if (queueItemIdToDelete && movementQueueScopeKey) {
      try {
        await deleteMovementQueueItem(
          queueItemIdToDelete,
          movementQueueScopeKey,
        );
        await refreshMovementQueue();
      } catch (error) {
        console.error(
          "[FG] Movimiento guardado; pendiente local no eliminado:",
          error,
        );
        showToast(
          "Movimiento guardado, pero el pendiente local no pudo eliminarse. Elimínalo manualmente.",
          "warning",
          7000,
        );
      }
    }
    return movementSaved;
  };

  const startEditingEntry = (entry: FondoEntry) => {
        // Verificar si hay una edición en progreso o guardada recientemente (últimos 2 segundos)
    const now = Date.now();
    const timeSinceLastEdit = now - lastEditSaveTimestampRef.current;

    if (editingInProgressRef.current) {
      showToast(
        "Ya hay una edición en progreso. Completa o cancela la edición actual antes de editar otro movimiento.",
        "warning",
        5000,
      );
      return;
    }

    if (timeSinceLastEdit < 2000) {
      showToast(
        "Debes esperar un momento antes de editar otro movimiento.",
        "warning",
        4000,
      );
      return;
    }

    // Marcar que hay una edición en progreso
    editingInProgressRef.current = true;

    // Allow editing of entries even if previously edited; we accumulate audit history.
    setEditingEntryId(entry.id);
    setExtraInvoices([]);
    setSelectedProvider(entry.providerCode);
    // Determine the correct payment type: use provider's type if exists, else entry's type
    const correctPaymentType =
      providerTypesMap.get(entry.providerCode) ?? entry.paymentType;
    setPaymentType(correctPaymentType);
    setInvoiceNumber(entry.invoiceNumber);
    setInvoiceDocType(normalizeInvoiceDocType((entry as any).invoiceDocType) as "FCO" | "FCR");
    setManager(entry.manager);
    setManager2(String((entry as any).manager2 || ""));
    setSelectedAppliedCreditNoteIds([]);
    setNotes(entry.notes ?? "");
    setMovementCurrency((entry.currency as "CRC" | "USD") ?? "CRC");
    // Set amounts based on the correct payment type, using the entry's amounts
    const isEgreso =
      isEgresoType(correctPaymentType) || isGastoType(correctPaymentType);
    if (isEgreso) {
      setEgreso(roundMoney2(entry.amountEgreso || entry.amountIngreso).toString());
      setIngreso("");
    } else {
      setIngreso(roundMoney2(entry.amountIngreso || entry.amountEgreso).toString());
      setEgreso("");
    }
    setMovementModalOpen(true);
  };

  const isMovementLocked = useCallback(
    (entry: FondoEntry): boolean =>
      isMovementLockedFn(entry, {
        accountKey,
        storageSnapshotRef,
      }),
    [accountKey],
  );

  const refreshRealDailyClosingsForOperationalDay = useCallback(async (
    operationalDateKey: string,
  ) => {
    setDailyClosingOperationalDateKey(operationalDateKey);
    setCierreDRealStatus(null);
    beginDailyClosingsRequest();
    setDailyClosingsHydrated(false);
    try {
      const document = await DailyClosingsService.getDocument(company.trim());
      const realDailyClosings = document
        ? DailyClosingsService.extractAllClosings(document)
        : [];
      const closingsForOperationalDay = realDailyClosings.filter(
        (closing) =>
          getCostaRicaOperationalDateKey(
            closing.closingDate,
            empresaForShiftResolution?.horarioApertura,
          ) === operationalDateKey,
      );
      const hasRealD = closingsForOperationalDay.some(
        (closing) =>
          inferDailyClosingTurno(
            closing,
            closingsForOperationalDay,
            empresaForShiftResolution?.horarioApertura,
          ) === "D",
      );
      setDailyClosings(realDailyClosings);
      setCierreDRealStatus({
        operationalDateKey,
        hasCierreD: hasRealD,
      });
      setDailyClosingsHydrated(true);
      return { realDailyClosings, closingsForOperationalDay, hasRealD };
    } catch (err) {
      setDailyClosingsHydrated(false);
      throw err;
    } finally {
      finishDailyClosingsRequest();
    }
  }, [
    beginDailyClosingsRequest,
    company,
    empresaForShiftResolution?.horarioApertura,
    finishDailyClosingsRequest,
    setDailyClosings,
    setDailyClosingsHydrated,
  ]);

  const handleEditMovement = async (entry: FondoEntry) => {
    // Superadmin should not edit "CIERRE FONDO VENTAS"; they should delete it.
    if (isSuperAdminUser && isCierreFondoVentasMovement(entry)) {
      showToast(
        'Este "CIERRE FONDO VENTAS" no se edita. Debe eliminarse.',
        "info",
        5000,
      );
      return;
    }

    if (isMovementLocked(entry)) {
      showToast(
        "Este movimiento está bloqueado (anterior al último cierre).",
        "info",
        5000,
      );
      return;
    }

    if (isAutoAdjustmentProvider(entry.providerCode)) {
      showToast("Los ajustes automáticos no se pueden editar.", "info", 5000);
      return;
    }

    if (
      Array.isArray(entry.appliedCreditNotes) &&
      entry.appliedCreditNotes.length > 0
    ) {
      showToast(
        "Este movimiento tiene notas de crédito aplicadas y no se puede editar.",
        "info",
        5000,
      );
      return;
    }

    if (isCashOpeningMovement(entry) && (isPrincipalAdmin || isSuperAdminUser)) {
      handleEditCashOpening(entry);
      return;
    }

    // If this movement was generated from a daily closing, open the daily-closing modal
    // prefilled with that closing's values so the user edits the closing (not the generic movement).
    if (entry.originalEntryId) {
      const closingId = entry.originalEntryId;
      let record = dailyClosings.find((d) => d.id === closingId);
      if (!record) {
        // If we don't have the closing record locally, fall back to the generic editor.
        startEditingEntry(entry);
        return;
      }

      let editingTurno = inferDailyClosingTurno(
        record,
        dailyClosings,
        empresaForShiftResolution?.horarioApertura,
      );
      const operationalDateKey = getCostaRicaOperationalDateKey(
        record.closingDate,
        empresaForShiftResolution?.horarioApertura,
      );
      if (!operationalDateKey) {
        showToast(
          "No se pudo resolver el dia operativo del cierre.",
          "error",
          6000,
        );
        return;
      }
      setDailyClosingOperationalDateKey(operationalDateKey);
      if (editingTurno === "N") {
        try {
          const refreshed =
            await refreshRealDailyClosingsForOperationalDay(operationalDateKey);
          record =
            refreshed.realDailyClosings.find((closing) => closing.id === closingId) ??
            record;
          editingTurno = inferDailyClosingTurno(
            record,
            refreshed.closingsForOperationalDay,
            empresaForShiftResolution?.horarioApertura,
          );
        } catch (err) {
          console.error("[FG] Error refreshing daily closings before edit:", err);
          showToast(
            "No se pudieron validar los cierres generales reales. Edicion bloqueada.",
            "error",
            6000,
          );
          return;
        }
      }
      const initial: DailyClosingFormValues = {
        closingDate: record.closingDate,
        manager: record.manager,
        notes: record.notes ?? "",
        singleClosingReason: record.singleClosingReason ?? "",
        noMovements: record.noMovements ?? false,
        noMovementsReason: record.noMovementsReason ?? "",
        totalCRC: record.totalCRC ?? 0,
        totalUSD: record.totalUSD ?? 0,
        breakdownCRC: record.breakdownCRC ?? {},
        breakdownUSD: record.breakdownUSD ?? {},
        ...(editingTurno ? { turno: editingTurno } : {}),
        ...(record.sinTurno ? { sinTurno: true } : {}),
        r08: record.reconciliation?.contica.r08 ?? 0,
        t11: record.reconciliation?.contica.t11 ?? 0,
        tucanCumulative: record.reconciliation?.externalSnapshots.tucanCumulative ?? 0,
        tiemposCumulative: record.reconciliation?.externalSnapshots.tiemposCumulative ?? 0,
      };
      setDailyClosingTurno(editingTurno);
      setEditingDailyClosingId(record.id);
      setDailyClosingSingleReasonRequired(false);
      setDailyClosingInitialValues(initial);
      setDailyClosingModalOpen(true);
      return;
    }

    // Default: open generic movement editor
    startEditingEntry(entry);
  };

  const cancelEditing = () => {
    closeMovementModal();
  };

  const openManualCreditNoteModal = async (extraInvoiceIndex?: number) => {
    setManualCreditNoteContext("movement");
    let nowISO: string;
    try {
      nowISO = await getAuthoritativeNowISO();
    } catch (err) {
      console.error("[FG] Error validating server time for credit note:", err);
      showToast(
        "No se pudo validar la hora del servidor. Operación bloqueada.",
        "error",
        6000,
      );
      return;
    }
    const isExtraTarget =
      typeof extraInvoiceIndex === "number" &&
      extraInvoiceIndex >= 0 &&
      extraInvoiceIndex < extraInvoices.length;
    const extraTarget = isExtraTarget
      ? extraInvoices[extraInvoiceIndex as number]
      : undefined;
    const currentMovementAmount = Math.max(
      0,
      Math.round(
        (Number(
          extraTarget
            ? extraTarget.amount
            : isEgreso
              ? egreso
              : ingreso,
        ) || 0) * 100,
      ) / 100,
    );
    setManualCreditNoteTarget({
      id: "manual-credit-note-draft",
      providerCode: selectedProvider,
      invoiceNumber: extraTarget
        ? String(extraTarget.invoiceNumber || "").trim()
        : invoiceNumber,
      paymentType,
      amountEgreso: isEgreso ? currentMovementAmount : 0,
      amountIngreso: isEgreso ? 0 : currentMovementAmount,
      manager,
      manager2: manager2 || undefined,
      notes: extraTarget
        ? String(extraTarget.observation || "").trim()
        : notes,
      createdAt: nowISO,
      currency: movementCurrency,
      accountId: accountKey,
      empresa: company,
      invoiceDocType: invoiceDocType === "FCR" ? "FCR" : "FCO",
    });
    setManualCreditNoteExtraInvoiceIndex(
      isExtraTarget ? (extraInvoiceIndex as number) : null,
    );
    setManualCreditNoteInvoiceNumber(
      "",
    );
    setManualCreditNoteAmount("");
    setManualCreditNoteObservation("");
    setManualCreditNoteError("");
    setManualCreditNoteOpen(true);
  };

  const openClosingManualCreditNoteModal = async () => {
    if (!closingPaymentTarget || closingPaymentExactBalance <= 0) return;

    let nowISO: string;
    try {
      nowISO = await getAuthoritativeNowISO();
    } catch (err) {
      console.error("[FG] Error validating server time for FCR credit note:", err);
      showToast(
        "No se pudo validar la hora del servidor. Operación bloqueada.",
        "error",
        6000,
      );
      return;
    }

    setManualCreditNoteContext("closing");
    setManualCreditNoteTarget({
      id: closingPaymentTarget.id,
      providerCode: closingPaymentTarget.providerCode,
      invoiceNumber: closingPaymentTarget.invoiceNumber,
      paymentType: closingPaymentTarget.paymentType,
      amountEgreso: closingPaymentExactBalance,
      amountIngreso: 0,
      manager: closingPaymentTarget.manager,
      manager2: closingPaymentManager2 || undefined,
      notes: closingPaymentNotes,
      createdAt: nowISO,
      currency: closingPaymentTarget.currency,
      accountId: closingPaymentTarget.accountId,
      empresa: company,
      invoiceDocType: "FCR",
    });
    setManualCreditNoteExtraInvoiceIndex(null);
    setManualCreditNoteInvoiceNumber("");
    setManualCreditNoteAmount("");
    setManualCreditNoteObservation("");
    setManualCreditNoteError("");
    setManualCreditNoteOpen(true);
  };

  const closeManualCreditNoteModal = () => {
    if (manualCreditNoteSaving) return;
    setManualCreditNoteOpen(false);
    setManualCreditNoteTarget(null);
    setManualCreditNoteExtraInvoiceIndex(null);
    setManualCreditNoteInvoiceNumber("");
    setManualCreditNoteAmount("");
    setManualCreditNoteObservation("");
    setManualCreditNoteError("");
  };

  const handleSaveManualCreditNote = async () => {
    if (manualCreditNoteContext === "closing") {
      const requestedAmount = Math.max(0, roundMoney2(manualCreditNoteAmount));
      if (
        requestedAmount > 0 &&
        roundMoney2(closingPaymentCreditNotesTotal + requestedAmount) >
          closingPaymentExactBalance
      ) {
        setManualCreditNoteError(
          `El monto supera el saldo disponible para aplicar (${formatByCurrency(
            closingPaymentTarget?.currency === "USD" ? "USD" : "CRC",
            Math.max(
              0,
              closingPaymentExactBalance - closingPaymentCreditNotesTotal,
            ),
          )}).`,
        );
        return;
      }
      await handleSaveManualCreditNoteFn({
        manualCreditNoteTarget,
        company,
        manualCreditNoteInvoiceNumber,
        manualCreditNoteAmount,
        manualCreditNoteObservation,
        setManualCreditNoteError,
        setManualCreditNoteSaving,
        manualCreditNoteDrafts: closingPaymentManualCreditNotes,
        setManualCreditNoteDrafts: setClosingPaymentManualCreditNotes,
        setSelectedAppliedCreditNoteIds: setClosingPaymentCreditNoteIds,
        manualCreditNoteExtraInvoiceIndex: null,
        extraInvoices: [],
        setExtraInvoices,
        showToast,
        closeManualCreditNoteModal,
      });
      return;
    }

    await handleSaveManualCreditNoteFn({
      manualCreditNoteTarget,
      company,
      manualCreditNoteInvoiceNumber,
      manualCreditNoteAmount,
      manualCreditNoteObservation,
      setManualCreditNoteError,
      setManualCreditNoteSaving,
      manualCreditNoteDrafts,
      setManualCreditNoteDrafts,
      setSelectedAppliedCreditNoteIds,
      manualCreditNoteExtraInvoiceIndex,
      extraInvoices,
      setExtraInvoices,
      showToast,
      closeManualCreditNoteModal,
    });
  };

  const removeExtraInvoiceCreditNote = useCallback(
    (index: number, noteId: string) => {
      setExtraInvoices((prev) =>
        prev.map((invoice, i) =>
          i === index
            ? {
                ...invoice,
                creditNotes: (invoice.creditNotes ?? []).filter(
                  (note) => note.id !== noteId,
                ),
              }
            : invoice,
        ),
      );
    },
    [setExtraInvoices],
  );

  // Check if current user is the principal admin (owner) of the company
  const isPrincipalAdmin = useMemo(() => {
    if (!isAdminUser) return false;
    const companyOwnerId = String(companyData?.ownerId || "").trim();
    if (!companyOwnerId) return false;
    return actorOwnerIds.some((ownerId) => String(ownerId) === companyOwnerId);
  }, [actorOwnerIds, companyData?.ownerId, isAdminUser]);

  const cierreFondoVentasProviderCode = useMemo(() => {
    const found = providers.find(
      (p) =>
        (p?.name || "").toString().toUpperCase() ===
        CIERRE_FONDO_VENTAS_PROVIDER_NAME,
    );
    return found?.code || null;
  }, [providers]);

  const isCashOpeningMovement = useCallback(
    (entry: FondoEntry): boolean =>
      entry.providerCode === APERTURA_FONDO_PROVIDER_CODE ||
      String(entry.providerCode || "").trim().toUpperCase() ===
        APERTURA_FONDO_PROVIDER_CODE,
    [],
  );

  const latestCierreFondoVentasMovementId = useMemo(() => {
    if (!fondoEntries || fondoEntries.length === 0) return null;

    const isVentas = (e: FondoEntry) => {
      if (cierreFondoVentasProviderCode) {
        return e.providerCode === cierreFondoVentasProviderCode;
      }
      const providerName = providers
        .find((p) => p.code === e.providerCode)
        ?.name?.toUpperCase();
      return providerName === CIERRE_FONDO_VENTAS_PROVIDER_NAME;
    };

    const matches = fondoEntries.filter(isVentas);
    if (matches.length === 0) return null;

    const toMs = (iso: unknown) => {
      try {
        const ms = new Date(String(iso || "")).getTime();
        return Number.isFinite(ms) ? ms : 0;
      } catch {
        return 0;
      }
    };

    let best = matches[0];
    let bestMs = toMs(best.createdAt);
    for (let i = 1; i < matches.length; i++) {
      const cur = matches[i];
      const curMs = toMs(cur.createdAt);
      if (curMs > bestMs) {
        best = cur;
        bestMs = curMs;
        continue;
      }
      if (
        curMs === bestMs &&
        String(cur.id).localeCompare(String(best.id)) > 0
      ) {
        best = cur;
        bestMs = curMs;
      }
    }
    return best?.id || null;
  }, [fondoEntries, providers, cierreFondoVentasProviderCode]);

  const isCierreFondoVentasMovement = useCallback(
    (entry: FondoEntry): boolean =>
      isCierreFondoVentasMovementFn(entry, {
        providers,
        cierreFondoVentasProviderCode,
      }),
    [providers, cierreFondoVentasProviderCode],
  );

  const getCierreFondoVentasForDailyClosing = useCallback(
    (operationalDateKey: string, turno: "D" | "N") => {
      const cierreEntries = fondoEntries
        .filter((entry) => {
          if (!isCierreFondoVentasMovement(entry)) return false;
          return (
            getCostaRicaOperationalDateKey(
              String(entry.createdAt || ""),
              empresaForShiftResolution?.horarioApertura,
            ) === operationalDateKey
          );
        })
        .slice()
        .sort(
          (a, b) =>
            Date.parse(String(b.createdAt || "")) -
            Date.parse(String(a.createdAt || "")),
        );

      if (
        cierreEntries.length === 0 &&
        turno === "N" &&
        pendingNightDailyClosing?.operationalDateKey === operationalDateKey
      ) {
        return { manager: pendingNightDailyClosing.manager };
      }

      if (cierreEntries.length === 0) return null;

      const resolveTurno = (entry: FondoEntry): "D" | "N" | undefined => {
        if (entry.sinTurno) return undefined;
        if (entry.turno === "D" || entry.turno === "N") return entry.turno;
        return isWithinFondoVentasNightClosingWindow({
          nowISO: String(entry.createdAt || ""),
          horarioCierre: empresaForShiftResolution?.horarioCierre,
          minutesBeforeEnd: cierreFondoVentasMinutesBeforeEnd,
          minutesAfterEnd: cierreFondoVentasMinutesAfterEnd,
        })
          ? "N"
          : "D";
      };

      return selectClosingMovementForDailyTurno(
        cierreEntries,
        turno,
        resolveTurno,
      );
    },
    [
      empresaForShiftResolution?.horarioCierre,
      cierreFondoVentasMinutesAfterEnd,
      cierreFondoVentasMinutesBeforeEnd,
      empresaForShiftResolution?.horarioApertura,
      fondoEntries,
      isCierreFondoVentasMovement,
      pendingNightDailyClosing,
    ],
  );

  const handleDeleteMovement = useCallback(
    (entry: FondoEntry) => {
      void handleDeleteMovementFn(entry, {
        accountKey,
        company,
        providers,
        cierreFondoVentasProviderCode,
        latestCierreFondoVentasMovementId,
        isPrincipalAdmin,
        isSuperAdminUser,
        showToast,
        setConfirmDeleteEntry,
        storageSnapshotRef,
      });
    },
    [
      accountKey,
      company,
      providers,
      cierreFondoVentasProviderCode,
      latestCierreFondoVentasMovementId,
      isPrincipalAdmin,
      isSuperAdminUser,
      showToast,
      setConfirmDeleteEntry,
      storageSnapshotRef,
    ],
  );

  const confirmDeleteMovement = useCallback(
    (reason?: string, requester?: DeletionRequesterOption | null) => {
      void confirmDeleteMovementFn({
        accountKey,
        company,
        providers,
        cierreFondoVentasProviderCode,
        latestCierreFondoVentasMovementId,
        isPrincipalAdmin,
        isSuperAdminUser,
        isSaving,
        showToast,
        setConfirmDeleteEntry,
        confirmDeleteEntry,
        setIsSaving,
        fondoEntries,
        setFondoEntries,
        setLedgerSnapshot,
        persistMovementToFirestore,
        ownerAdminEmail,
        user,
        storageSnapshotRef,
        lastDailyClosingSavedAtRef,
        lastMovementCreatedAtRef,
        lastMovementDedupeRef,
      }, reason, requester);
    },
    [
      accountKey,
      company,
      providers,
      cierreFondoVentasProviderCode,
      latestCierreFondoVentasMovementId,
      isPrincipalAdmin,
      isSuperAdminUser,
      isSaving,
      showToast,
      setConfirmDeleteEntry,
      confirmDeleteEntry,
      setIsSaving,
      fondoEntries,
      setFondoEntries,
       setLedgerSnapshot,
      persistMovementToFirestore,
      ownerAdminEmail,
      user,
      storageSnapshotRef,
      lastDailyClosingSavedAtRef,
      lastMovementCreatedAtRef,
      lastMovementDedupeRef,
    ],
  );

  const cancelDeleteMovement = useCallback(() => {
    void cancelDeleteMovementFn({
      setConfirmDeleteEntry,
    });
  }, [setConfirmDeleteEntry]);

  const isProviderSelectDisabled =
    !company || movementProvidersLoading || movementProviders.length === 0;
  // Detectar si estamos editando un movimiento EXISTENTE de CIERRE FONDO VENTAS (bloquear cambio de proveedor)
  // Solo aplica cuando editamos, no cuando creamos un nuevo movimiento
  const isEditingCierreFondoVentas = useMemo(() => {
    if (!editingEntryId) return false;
    // Buscar el movimiento original que se está editando
    const originalEntry = fondoEntries.find((e) => e.id === editingEntryId);
    if (!originalEntry) return false;
    // Verificar si el proveedor ORIGINAL del movimiento es CIERRE FONDO VENTAS
    const originalProvider = providers.find(
      (p) => p.code === originalEntry.providerCode,
    );
    return (
      originalProvider?.name?.toUpperCase() ===
      CIERRE_FONDO_VENTAS_PROVIDER_NAME
    );
  }, [editingEntryId, fondoEntries, providers]);

  const providerTypesMap = useMemo(() => {
    const map = new Map<string, FondoMovementType>();
    movementProviders.forEach((p) => {
      if (p.type && isFondoMovementType(p.type)) {
        map.set(p.code, p.type);
        return;
      }

      if (p.category === "Ingreso") {
        const fallback = ingresoTypes[0];
        if (fallback) map.set(p.code, fallback);
        return;
      }

      if (p.category === "Gasto") {
        const fallback = gastoTypes[0];
        if (fallback) map.set(p.code, fallback);
        return;
      }

      if (p.category === "Egreso") {
        const fallback = egresoTypes[0];
        if (fallback) map.set(p.code, fallback);
      }
    });
    return map;
  }, [movementProviders, ingresoTypes, gastoTypes, egresoTypes]);
  const selectedProviderExists = selectedProvider
    ? movementProviders.some((p) => p.code === selectedProvider)
    : false;

  // reset page when filters change so user sees first page of filtered results
  useEffect(() => {
    setPageIndex(0);
  }, [
    filterProviderCode,
    filterPaymentType,
    filterEditedOnly,
    searchQuery,
    fromFilter,
    toFilter,
  ]);

  const invoiceValid =
    /^[0-9]{1,4}$/.test(invoiceNumber) || invoiceNumber.length === 0;
  const parseAccountAmount = (value: string) => {
    const parsed = Number.parseFloat(value);
    return Number.isFinite(parsed)
      ? Math.round(parsed * 100) / 100
      : Number.NaN;
  };
  const egresoValue = parseAccountAmount(egreso);
  const ingresoValue = parseAccountAmount(ingreso);
  const egresoValid = isEgreso
    ? !Number.isNaN(egresoValue) && egresoValue > 0
    : true;
  const ingresoValid = isIngreso
    ? !Number.isNaN(ingresoValue) && ingresoValue > 0
    : true;
  const requiredAmountProvided = isEgreso
    ? egreso.trim().length > 0
    : ingreso.trim().length > 0;
  const extraInvoicesComplete =
    extraInvoices.length === 0 ||
    (invoiceDocType !== "FCR" && areExtraInvoicesComplete(extraInvoices));

  const selectedAppliedCreditNotes = useMemo(() => {
    if (!isEgreso || editingEntryId) return [];
    const selectedIds = new Set(selectedAppliedCreditNoteIds);
    const availableNotes =
      manualCreditNoteDrafts.length > 0 && invoiceDocType === "FCO"
        ? [
            ...manualCreditNoteDrafts.map((draft) => ({
              id: draft.id,
              invoiceNumber: draft.invoiceNumber,
              amount: draft.amount,
              balanceDue: draft.amount,
              currency: movementCurrency,
            })),
            ...selectedProviderPendingCreditNotes,
          ]
        : selectedProviderPendingCreditNotes;

    return availableNotes.filter(
      (note) => selectedIds.has(note.id) && note.currency === movementCurrency,
    );
  }, [
    editingEntryId,
    invoiceDocType,
    isEgreso,
    manualCreditNoteDrafts,
    movementCurrency,
    selectedAppliedCreditNoteIds,
    selectedProviderPendingCreditNotes,
  ]);

  const movementPendingCreditNotes = useMemo(
    () =>
      invoiceDocType === "FCO"
        ? manualCreditNoteDrafts.length > 0
          ? [
              ...manualCreditNoteDrafts.map((draft) => ({
                id: draft.id,
                invoiceNumber: draft.invoiceNumber,
                amount: draft.amount,
                balanceDue: draft.amount,
                currency: movementCurrency,
              })),
              ...selectedProviderPendingCreditNotes,
            ]
          : selectedProviderPendingCreditNotes
        : [],
    [invoiceDocType, manualCreditNoteDrafts, movementCurrency, selectedProviderPendingCreditNotes],
  );

  const selectedProviderType = selectedProvider
    ? providerTypesMap.get(selectedProvider) ?? ""
    : "";
  const isCompraInventarioProvider =
    selectedProviderType.trim().toUpperCase() === "COMPRA INVENTARIO";

  const creditNotesAppliedTotal = useMemo(() => {
    let remaining = Math.max(0, roundMoney2(egreso));
    let total = 0;
    selectedAppliedCreditNotes.forEach((note) => {
      if (remaining <= 0) return;
      const applied = Math.min(
        remaining,
        Math.max(0, roundMoney2(note.balanceDue)),
      );
      total += applied;
      remaining -= applied;
    });
    return total;
  }, [egreso, selectedAppliedCreditNotes]);

  const mainAmountBeforeRound = Math.max(
    0,
    isEgreso
      ? roundMoney2(egreso) - creditNotesAppliedTotal
      : roundMoney2(ingreso),
  );
  const computedAmountPayment = isEgreso || isIngreso
    ? roundCreditNotePaymentAmount(
        mainAmountBeforeRound,
        movementCurrency,
        accountKey,
        roundUpInvoicePayment &&
          roundUpMainInvoicePayment &&
          isCreditNotePaymentRoundUpEligible(
            mainAmountBeforeRound,
            movementCurrency,
            accountKey,
          ),
      )
    : undefined;

  const handleQueueCurrentMovement = useCallback(async () => {
    if (!movementQueueScopeKey || editingEntryId || movementQueueSaving) return;
    setMovementQueueSaving(true);
    try {
      const draft = buildMovementDraft();
      const summary = buildMovementQueueSummary({
        invoiceNumber,
        extraInvoices,
        mainAmountBeforeRounding: mainAmountBeforeRound,
        mainAmountPayment: computedAmountPayment ?? mainAmountBeforeRound,
        isEgreso,
        isIngreso,
        invoiceDocType,
        roundUpToThousand: roundUpInvoicePayment,
        roundUpTotalToThousand,
        currency: movementCurrency,
        accountKey,
      });
      const provider = movementProviders.find(
        (item) => item.code === selectedProvider,
      );
      await upsertMovementQueueItem({
        existingId: activeMovementQueueItemId,
        scopeKey: movementQueueScopeKey,
        providerCode: selectedProvider,
        providerName: provider?.name || selectedProvider,
        invoiceNumbers: summary.invoiceNumbers,
        displayTotal: summary.displayTotal,
        currency: movementCurrency,
        draft,
      });
      await refreshMovementQueue();
      clearMovementDraft();
      resetFondoForm();
      setMovementCurrency(currencyEnabled.CRC ? "CRC" : "USD");
      showToast(
        activeMovementQueueItemId
          ? "Movimiento pendiente actualizado. Puedes agregar otro proveedor."
          : "Movimiento agregado a pendientes. Puedes agregar otro proveedor.",
        "success",
        4000,
      );
    } catch (error) {
      console.error("[FG] No se pudo guardar el movimiento pendiente:", error);
      showToast(
        "No se pudo agregar el movimiento a pendientes. Los datos siguen en el formulario.",
        "error",
        6000,
      );
    } finally {
      setMovementQueueSaving(false);
    }
  }, [
    accountKey,
    activeMovementQueueItemId,
    buildMovementDraft,
    clearMovementDraft,
    computedAmountPayment,
    currencyEnabled.CRC,
    editingEntryId,
    extraInvoices,
    invoiceDocType,
    invoiceNumber,
    isEgreso,
    isIngreso,
    mainAmountBeforeRound,
    movementCurrency,
    movementProviders,
    movementQueueSaving,
    movementQueueScopeKey,
    refreshMovementQueue,
    resetFondoForm,
    roundUpInvoicePayment,
    roundUpTotalToThousand,
    selectedProvider,
    setMovementCurrency,
    showToast,
  ]);

  const handleLoadMovementQueueItem = useCallback(
    (item: FondoMovementQueueItem<MovementDraftState>) => {
      if (!movementQueueScopeKey || item.scopeKey !== movementQueueScopeKey) {
        showToast(
          "Este movimiento pendiente pertenece a otro fondo o sesión.",
          "error",
          5000,
        );
        return;
      }
      clearMovementDraft();
      applyMovementDraft(item.draft, item.id);
      setMovementQueueModalOpen(false);
    },
    [
      applyMovementDraft,
      clearMovementDraft,
      movementQueueScopeKey,
      showToast,
    ],
  );

  const handleDeleteMovementQueueItem = useCallback(
    async (item: FondoMovementQueueItem<MovementDraftState>) => {
      if (!movementQueueScopeKey || movementQueueDeletingId) return;
      setMovementQueueDeletingId(item.id);
      try {
        const deleted = await deleteMovementQueueItem(
          item.id,
          movementQueueScopeKey,
        );
        if (!deleted) {
          throw new Error("El pendiente no existe en el alcance activo.");
        }
        if (activeMovementQueueItemId === item.id) {
          setActiveMovementQueueItemId(null);
        }
        await refreshMovementQueue();
        showToast("Movimiento pendiente eliminado.", "success", 3000);
      } catch (error) {
        console.error("[FG] No se pudo eliminar el movimiento pendiente:", error);
        showToast("No se pudo eliminar el movimiento pendiente.", "error", 5000);
      } finally {
        setMovementQueueDeletingId(null);
      }
    },
    [
      activeMovementQueueItemId,
      movementQueueDeletingId,
      movementQueueScopeKey,
      refreshMovementQueue,
      showToast,
    ],
  );

  useEffect(() => {
    if (restoringMovementDraftRef.current) {
      restoringMovementDraftRef.current = false;
      return;
    }
    setManualCreditNoteDrafts([]);
    setSelectedAppliedCreditNoteIds((prev) =>
      prev.filter((id) => !isManualCreditNoteDraftId(id)),
    );
  }, [invoiceDocType, movementCurrency, selectedProvider]);

  useEffect(() => {
    setSelectedAppliedCreditNoteIds((prev) =>
      prev.filter((id) =>
        movementPendingCreditNotes.some(
          (note) =>
            note.id === id &&
            note.currency === movementCurrency &&
            Math.max(0, roundMoney2(note.balanceDue || note.amount)) > 0,
        ),
      ),
    );
  }, [movementCurrency, movementPendingCreditNotes]);

  const { currentBalanceCRC, currentBalanceUSD } = useMemo(() => {
    return {
      // currentBalance debe ser el balance real persistido, no el del rango filtrado.
      // Si el usuario ajusta initialBalance, reflejamos el delta sin depender de movimientos cargados.
      currentBalanceCRC:
        ledgerSnapshot.currentCRC +
        ((Number(initialAmount) || 0) - ledgerSnapshot.initialCRC),
      currentBalanceUSD:
        ledgerSnapshot.currentUSD +
        ((Number(initialAmountUSD) || 0) - ledgerSnapshot.initialUSD),
    };
  }, [ledgerSnapshot, initialAmount, initialAmountUSD]);

  const balanceAfterByIdCRC = useMemo(() => {
    // Derivar balances desde el currentBalance real (persistido), no desde initialAmount + subset.
    // Caminamos hacia atrás: balanceAfter(entry) se obtiene restando deltas de movimientos más recientes,
    // y se re-ancla en el saldo de apertura si la apertura está cargada (ver buildBalanceAfterById).
    return buildBalanceAfterById(
      fondoEntries.filter((e) => ((e.currency as any) || "CRC") === "CRC"),
      currentBalanceCRC,
      (entry) =>
        entry.providerCode === APERTURA_FONDO_PROVIDER_CODE &&
        (entry.openingBalanceCRC !== undefined ||
          (entry.amountIngreso || 0) > 0)
          ? roundMoney2(entry.openingBalanceCRC ?? entry.amountIngreso ?? 0)
          : null,
    );
  }, [accountKey, fondoEntries, currentBalanceCRC]);

  const balanceAfterByIdUSD = useMemo(() => {
    // La apertura (currency CRC pero con saldo USD) también ancla la cadena USD.
    return buildBalanceAfterById(
      fondoEntries.filter(
        (e) =>
          ((e.currency as any) || "CRC") === "USD" ||
          e.providerCode === APERTURA_FONDO_PROVIDER_CODE,
      ),
      currentBalanceUSD,
      (entry) =>
        entry.providerCode === APERTURA_FONDO_PROVIDER_CODE &&
        typeof entry.openingBalanceUSD === "number"
          ? roundMoney2(entry.openingBalanceUSD)
          : null,
    );
  }, [accountKey, fondoEntries, currentBalanceUSD]);

  const selectedProviderData = useMemo(() => {
    if (!selectedProvider) return null;
    return movementProviders.find((p) => p.code === selectedProvider) ?? null;
  }, [movementProviders, selectedProvider]);
  const isCierreFondoVentasSelected = useMemo(() => {
    if (!selectedProvider) return false;
    return (
      String(selectedProvider).trim().toUpperCase() ===
        CIERRE_FONDO_VENTAS_PROVIDER_NAME ||
      selectedProviderData?.name?.toUpperCase() ===
        CIERRE_FONDO_VENTAS_PROVIDER_NAME
    );
  }, [selectedProvider, selectedProviderData]);
  const showCierreFondoVentasTurnoSelector =
    canBypassClosingWindows &&
    !editingEntryId &&
    accountKey === "FondoGeneral" &&
    isCierreFondoVentasSelected;

  const movementCooldownExempt = useMemo(() => {
    if (editingEntryId || isAdminUser || isSuperAdminUser || isCajaNegra) {
      return true;
    }
    const providerForSelected = movementProviders.find(
      (p: any) => p.code === selectedProvider,
    );
    const providerDisplayForSelected =
      providerForSelected?.name || selectedProvider;
    return (
      isIngresoDesdeFondoVentasMovement(
        {
          providerCode: selectedProvider,
          paymentType,
          notes: (notes || "").trim(),
        },
        providerDisplayForSelected,
      ) ||
      isCierreFondoVentasMovementWithProvider(
        { providerCode: selectedProvider },
        providerDisplayForSelected,
      )
    );
  }, [
    editingEntryId,
    isAdminUser,
    isSuperAdminUser,
    isCajaNegra,
    movementProviders,
    selectedProvider,
    paymentType,
    notes,
  ]);

  const [movementCooldownRemainingMs, setMovementCooldownRemainingMs] =
    useState(0);

  useEffect(() => {
    if (!movementModalOpen || movementCooldownExempt) {
      setMovementCooldownRemainingMs(0);
      return;
    }
    const normalizedCompany = (company || "").trim();
    const createdKey = `fondogeneral-lastMovementCreatedAt:${normalizedCompany}:${accountKey}`;
    const computeRemaining = () => {
      let lastCreatedAtMs = lastMovementCreatedAtRef.current;
      if (typeof window !== "undefined") {
        try {
          const payload = parseLastCreatedCooldown(
            localStorage.getItem(createdKey),
          );
          const effectiveAt = getEffectiveLastCreatedAtMs(payload);
          if (effectiveAt > 0) {
            lastCreatedAtMs = Math.max(lastCreatedAtMs, effectiveAt);
          }
        } catch {
          // ignore
        }
      }
      if (lastCreatedAtMs <= 0) return 0;
      return getFondoMovementCooldownRemainingMs(
        lastCreatedAtMs,
        Date.now(),
        fondoMovementIntervalSeconds,
      );
    };
    setMovementCooldownRemainingMs(computeRemaining());
    const intervalId = window.setInterval(() => {
      setMovementCooldownRemainingMs(computeRemaining());
    }, 1000);
    return () => window.clearInterval(intervalId);
  }, [
    movementModalOpen,
    movementCooldownExempt,
    company,
    accountKey,
    lastMovementCreatedAtRef,
    fondoMovementIntervalSeconds,
  ]);

  const isSubmitDisabled =
    !company ||
    (!editingEntryId && isProviderSelectDisabled) ||
    !invoiceValid ||
    !extraInvoicesComplete ||
    !requiredAmountProvided ||
    !egresoValid ||
    !ingresoValid ||
    (!isEditingPaidFcrMovement && !manager) ||
    (showCierreFondoVentasTurnoSelector &&
      cierreFondoVentasTurnoSelection === "") ||
    employeesLoading ||
    isSaving;

  const amountFormatter = useMemo(
    () =>
      new Intl.NumberFormat("es-CR", {
        minimumFractionDigits: 0,
        maximumFractionDigits: 2,
      }),
    [],
  );
  const amountFormatterUSD = useMemo(
    () =>
      new Intl.NumberFormat("en-US", {
        minimumFractionDigits: 0,
        maximumFractionDigits: 2,
      }),
    [],
  );
  const dateTimeFormatter = useMemo(
    () =>
      new Intl.DateTimeFormat("es-CR", {
        dateStyle: "short",
        timeStyle: "short",
      }),
    [],
  );
  const formatByCurrency = (currency: "CRC" | "USD", value: number) =>
    currency === "USD"
      ? `$ ${amountFormatterUSD.format(roundMoney2(value))}`
      : `₡ ${amountFormatter.format(roundMoney2(value))}`;

  const pendingSupplierPaymentAlerts = useMemo(() => {
    const map = new Map<
      string,
      { providerCode: string; providerName: string; count: number; crc: number; usd: number }
    >();

    pendingClosingCreditInvoices.forEach((invoice) => {
      const totalAmount = Math.max(
        0,
        roundMoney2(invoice.originalAmount ?? invoice.amount),
      );
      const paidAmount = Math.max(
        0,
        roundMoney2(invoice.paidAmount),
      );
      const balanceAmount = Math.max(
        0,
        roundMoney2(invoice.balanceDue ?? totalAmount - paidAmount),
      );
      if (balanceAmount <= 0) return;

      const providerCode = invoice.providerCode;
      const current =
        map.get(providerCode) ??
        {
          providerCode,
          providerName: providersMap.get(providerCode) ?? providerCode,
          count: 0,
          crc: 0,
          usd: 0,
        };
      current.count += 1;
      if (invoice.currency === "USD") current.usd += balanceAmount;
      else current.crc += balanceAmount;
      map.set(providerCode, current);
    });

    return Array.from(map.values()).sort((a, b) => {
      const balanceA = a.crc + a.usd;
      const balanceB = b.crc + b.usd;
      if (balanceB !== balanceA) return balanceB - balanceA;
      return a.providerName.localeCompare(b.providerName, "es");
    });
  }, [pendingClosingCreditInvoices, providersMap]);

  const selectedProviderPendingPaymentAlert = useMemo(
    () =>
      selectedProvider
        ? pendingSupplierPaymentAlerts.find(
            (item) => item.providerCode === selectedProvider,
          ) ?? null
        : null,
    [pendingSupplierPaymentAlerts, selectedProvider],
  );

  const pendingCreditNotesByProvider = useMemo(() => {
    const map = new Map<string, number>();
    pendingCreditNotes.forEach((entry) => {
      const providerCode = String(entry.providerCode || "").trim();
      if (!providerCode) return;
      map.set(providerCode, (map.get(providerCode) ?? 0) + 1);
    });
    return map;
  }, [pendingCreditNotes]);

  const providerPendingCounts = useMemo(() => {
    const map = new Map<
      string,
      { pendingCreditNotesCount: number; pendingCreditInvoicesCount: number }
    >();

    pendingSupplierPaymentAlerts.forEach((item) => {
      map.set(item.providerCode, {
        pendingCreditNotesCount: 0,
        pendingCreditInvoicesCount: item.count,
      });
    });

    pendingCreditNotesByProvider.forEach((count, providerCode) => {
      const current =
        map.get(providerCode) ?? {
          pendingCreditNotesCount: 0,
          pendingCreditInvoicesCount: 0,
        };
      current.pendingCreditNotesCount = count;
      map.set(providerCode, current);
    });

    return map;
  }, [pendingCreditNotesByProvider, pendingSupplierPaymentAlerts]);

  const selectedProviderPendingNcCount = selectedProvider
    ? providerPendingCounts.get(selectedProvider)?.pendingCreditNotesCount ?? 0
    : 0;

  useEffect(() => {
    if (!selectedProvider || isCajaNegra) {
      setSelectedProviderPendingCreditNotes([]);
      return;
    }

    setSelectedProviderPendingCreditNotes(
      pendingCreditNotes
        .filter((note) => note.providerCode === selectedProvider)
        .map((note) => {
          const totalAmount = Math.max(
            0,
            Math.abs(roundMoney2(note.originalAmount ?? note.amount)),
          );
          const paidAmount = Math.max(
            0,
            roundMoney2(note.paidAmount),
          );
          const balanceDue = Math.max(
            0,
            Math.abs(roundMoney2(note.balanceDue ?? totalAmount - paidAmount)),
          );
          return {
            id: note.id,
            invoiceNumber: note.invoiceNumber,
            amount: totalAmount,
            balanceDue,
            paidAmount,
            currency: (note.currency === "USD" ? "USD" : "CRC") as "CRC" | "USD",
          };
        }),
    );
  }, [isCajaNegra, pendingCreditNotes, selectedProvider]);

  const selectedProviderPendingCreditInvoices = useMemo(
    () =>
      selectedProvider && !isCajaNegra
        ? pendingClosingCreditInvoices
            .filter((invoice) => invoice.providerCode === selectedProvider)
            .map((invoice) => {
              const totalAmount = Math.max(
                0,
                roundMoney2(invoice.originalAmount ?? invoice.amount),
              );
              const paidAmount = Math.max(
                0,
                roundMoney2(invoice.paidAmount),
              );
              const balanceDue = Math.max(
                0,
                roundMoney2(invoice.balanceDue ?? totalAmount - paidAmount),
              );
              return {
                id: invoice.id,
                invoiceNumber: invoice.invoiceNumber,
                amount: totalAmount,
                balanceDue,
                currency: (invoice.currency === "USD" ? "USD" : "CRC") as "CRC" | "USD",
              };
            })
            .filter((invoice) => invoice.balanceDue > 0)
        : [],
        [isCajaNegra, pendingClosingCreditInvoices, selectedProvider],
  );

  const filteredProvidersForMovement = useMemo(
    () =>
      movementProviders.map((provider) => {
        const pending = providerPendingCounts.get(provider.code);
        return {
          ...provider,
          pendingCreditNotesCount: pending?.pendingCreditNotesCount ?? 0,
          pendingCreditInvoicesCount: pending?.pendingCreditInvoicesCount ?? 0,
        };
      }),
    [movementProviders, providerPendingCounts],
  );

  useEffect(() => {
    if (!isEgreso || editingEntryId) {
      setSelectedPendingCreditInvoiceIds([]);
      return;
    }
    setSelectedPendingCreditInvoiceIds((prev) =>
      prev.filter((id) =>
        selectedProviderPendingCreditInvoices.some(
          (invoice) =>
            invoice.id === id && invoice.currency === movementCurrency,
        ),
      ),
    );
  }, [
    editingEntryId,
    isEgreso,
    movementCurrency,
    selectedProviderPendingCreditInvoices,
  ]);

  const formatDailyClosingDiff = (currency: "CRC" | "USD", diff: number) => {
    if (diff === 0) return "Sin diferencias";
    const sign = diff > 0 ? "+" : "-";
    return `${sign} ${formatByCurrency(currency, Math.abs(diff))}`;
  };

  const getDailyClosingDiffClass = (diff: number) => {
    if (diff === 0) return "text-[var(--muted-foreground)]";
    return diff > 0 ? "text-green-500" : "text-red-500";
  };

  const buildBreakdownLines = (
    currency: "CRC" | "USD",
    breakdown?: Record<number, number>,
  ) => {
    if (!breakdown) return [] as string[];
    return Object.entries(breakdown)
      .filter(([, count]) => count > 0)
      .map(
        ([denomination, count]) =>
          `${count} x ${formatByCurrency(currency, Number(denomination))}`,
      );
  };

  const amountClass = (
    isActive: boolean,
    inputHasValue: boolean,
    isValid: boolean,
  ) => {
    if (!isActive) return "border-[var(--input-border)]";
    if (inputHasValue && !isValid) return "border-red-500";
    return "border-[var(--input-border)]";
  };

  const getTodayInvoiceDDMM = (date: Date = new Date()) => {
    const dd = String(date.getDate()).padStart(2, "0");
    const mm = String(date.getMonth() + 1).padStart(2, "0");
    return `${dd}${mm}`;
  };

  const getTodayInvoiceDate = (date: Date = new Date()) => {
    const dd = String(date.getDate()).padStart(2, "0");
    const mm = String(date.getMonth() + 1).padStart(2, "0");
    const yyyy = date.getFullYear();
    return `${dd}-${mm}-${yyyy}`;
  };

  const getTodayInvoiceMMDD = (date: Date = new Date()) => {
    const dd = String(date.getDate()).padStart(2, "0");
    const mm = String(date.getMonth() + 1).padStart(2, "0");
    return `${mm}${dd}`;
  };

  const isInvoiceDocTypeLockedToContado = useMemo(() => {
    // Solo aplica al crear; en edición se respeta el valor histórico.
    if (editingEntryId) return false;
    if (!selectedProvider) return false;
    // Regla de negocio: solo proveedores tipo COMPRA INVENTARIO pueden usar crédito (FCR)
    return !isInventoryPurchaseProviderType(selectedProviderData?.type);
  }, [editingEntryId, selectedProvider, selectedProviderData]);

  useEffect(() => {
    // Solo al agregar (no al editar): si el proveedor no es COMPRA INVENTARIO,
    // bloquear el tipo de factura a contado.
    if (editingEntryId) return;
    if (!isInvoiceDocTypeLockedToContado) return;
    if (invoiceDocType !== "FCO") setInvoiceDocType("FCO");
  }, [editingEntryId, invoiceDocType, isInvoiceDocTypeLockedToContado]);

  const isInvoiceAutoDateLocked = useMemo(() => {
    if (isTiemposAccount) return false;
    if (isCajaNegra) return true;
    if (!selectedProvider) return false;
    if (isAutoAdjustmentProvider(selectedProvider)) return true;
    if (selectedProvider.toUpperCase() === CIERRE_FONDO_VENTAS_PROVIDER_NAME)
      return true;
    return (
      selectedProviderData?.name?.toUpperCase() ===
      CIERRE_FONDO_VENTAS_PROVIDER_NAME
    );
  }, [isCajaNegra, isTiemposAccount, selectedProvider, selectedProviderData]);

   // Si el proveedor es un cierre/ajuste automático, usar YYYY-MM-DD como Nro. factura y bloquear edición.
  useEffect(() => {
    if (!isInvoiceAutoDateLocked) return;
    // Al editar un movimiento existente, no sobrescribir el Nro. factura guardado.
    if (editingEntryId) return;
    const today =
      isCajaNegra
        ? getTodayInvoiceMMDD()
        : isAutoAdjustmentProvider(selectedProvider)
          ? getTodayInvoiceDate()
          : getTodayInvoiceDDMM();
    if (invoiceNumber !== today) {
      setInvoiceNumber(today);
      setInvoiceError("");
    }
  }, [isInvoiceAutoDateLocked, editingEntryId, invoiceNumber, isCajaNegra, selectedProvider]);

  const handleProviderChange = async (value: string) => {
    const prov = movementProviders.find((p) => p.code === value);
    const isCierreFondoVentasValue =
      !editingEntryId &&
      accountKey === "FondoGeneral" &&
      (String(value || "").trim().toUpperCase() === CIERRE_FONDO_VENTAS_PROVIDER_NAME ||
        prov?.name?.toUpperCase() === CIERRE_FONDO_VENTAS_PROVIDER_NAME);
    setCierreFondoVentasTurnoSelection("");
    setExtraInvoices([]);

    if (isCierreFondoVentasValue && canBypassClosingWindows) {
      setClosingTimeRequest(null);
    } else if (isCierreFondoVentasValue) {
      try {
        const nowISO = await getAuthoritativeNowISO();
        const nowTiming = await resolveShiftTimingForNow(nowISO);
        if (nowTiming?.withinHorario) {
          const normalizeMin = (min: number) => {
            if (!Number.isFinite(min)) return 0;
            const m = Math.trunc(min) % 1440;
            return m < 0 ? m + 1440 : m;
          };
          const formatMinuteOfDay = (minute: number) => {
            const normalized = normalizeMin(minute);
            const hours = Math.floor(normalized / 60);
            const mins = normalized % 60;
            return `${String(hours).padStart(2, "0")}:${String(mins).padStart(2, "0")}`;
          };
          const addMinutesToMinuteOfDay = (minute: number, delta: number) =>
            normalizeMin(minute + delta);
          const getMinutesRelativeTo = (minute: number, reference: number) => {
            const forward = normalizeMin(minute - reference);
            return forward > 720 ? forward - 1440 : forward;
          };

          const nowMin = normalizeMin(nowTiming.currentMin);
          const closeMin = normalizeMin(nowTiming.closeMin);
          const shiftDEndMin = normalizeMin(nowTiming.shiftChangeMin);
          const shiftNEndMin = closeMin;
          const operationalDateKey = getCostaRicaOperationalDateKey(
            nowISO,
            empresaForShiftResolution?.horarioApertura,
          );
          const effectiveDayMinutesAfterEnd =
            await resolveEffectiveClosingMinutesAfterEnd(
              nowISO,
              "D",
              operationalDateKey,
            );
          const effectiveNightMinutesAfterEnd =
            await resolveEffectiveClosingMinutesAfterEnd(
              nowISO,
              "N",
              operationalDateKey,
            );
          const extraMinutesAfterEndByShift = {
            D: Math.max(
              0,
              effectiveDayMinutesAfterEnd - cierreFondoVentasMinutesAfterEnd,
            ),
            N: Math.max(
              0,
              effectiveNightMinutesAfterEnd - cierreFondoVentasMinutesAfterEnd,
            ),
          };
          const closingsToday = fondoEntries
            .filter((e) => isCierreFondoVentasMovement(e))
            .filter((e) => {
              return (
                getCostaRicaOperationalDateKey(
                  String(e.createdAt || ""),
                  empresaForShiftResolution?.horarioApertura,
                ) === operationalDateKey
              );
            })
            .sort(
              (a, b) =>
                new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime(),
            );
          const occupiedClosingShifts = getOccupiedClosingShifts(closingsToday);
          const closingShift: ShiftCode = resolveFondoVentasClosingShift({
            currentMin: nowMin,
            shiftDEndMin,
            shiftNEndMin,
            expectedShift: nowTiming.expectedShift,
            minutesBeforeEnd: cierreFondoVentasMinutesBeforeEnd,
            minutesAfterEnd: effectiveDayMinutesAfterEnd,
            minutesAfterEndByShift: {
              D: effectiveDayMinutesAfterEnd,
              N: effectiveNightMinutesAfterEnd,
            },
            dayExtraRequestCutoffMinutes:
              cierreFondoVentasMinutesAfterEnd * 2 +
              extraMinutesAfterEndByShift.D,
            occupiedShifts: occupiedClosingShifts,
          });
          const referenceShiftEndMin =
            closingShift === "D" ? shiftDEndMin : shiftNEndMin;
          const referenceShiftLabel = closingShift === "D" ? "D" : "N";
          const referenceMinutesAfterEnd =
            closingShift === "N"
              ? effectiveNightMinutesAfterEnd
              : effectiveDayMinutesAfterEnd;
          const referenceShiftEndLabel =
            referenceShiftLabel === "D"
              ? formatMinuteOfDay(shiftDEndMin)
              : formatMinuteOfDay(shiftNEndMin);
          const referenceWindowStartLabel = formatMinuteOfDay(
            addMinutesToMinuteOfDay(
              referenceShiftEndMin,
              -cierreFondoVentasMinutesBeforeEnd,
            ),
          );
          const referenceWindowEndLabel = formatMinuteOfDay(
            addMinutesToMinuteOfDay(
              referenceShiftEndMin,
              referenceMinutesAfterEnd,
            ),
          );
          const minutesRelativeToReferenceEnd = getMinutesRelativeTo(
            nowMin,
            referenceShiftEndMin,
          );
          const isInReferenceWindow =
            minutesRelativeToReferenceEnd >=
              -cierreFondoVentasMinutesBeforeEnd &&
            minutesRelativeToReferenceEnd <=
              referenceMinutesAfterEnd;
          const requestKind = resolveFondoVentasClosingTimeRequestKind({
            minutesRelativeToEnd: minutesRelativeToReferenceEnd,
            minutesBeforeEnd: cierreFondoVentasMinutesBeforeEnd,
            minutesAfterEnd: referenceMinutesAfterEnd,
          });

          if (!canBypassClosingWindows && !isInReferenceWindow && requestKind) {
            const suggestedExtraMinutes =
              minutesRelativeToReferenceEnd > referenceMinutesAfterEnd
                ? Math.max(
                    15,
                    Math.ceil(
                      minutesRelativeToReferenceEnd - referenceMinutesAfterEnd,
                    ),
                  )
                : 15;
            const humanDelta =
              minutesRelativeToReferenceEnd <
              -cierreFondoVentasMinutesBeforeEnd
                ? `Faltan ${-cierreFondoVentasMinutesBeforeEnd - minutesRelativeToReferenceEnd} minutos para poder ingresar el cierre.`
                : `Han pasado ${minutesRelativeToReferenceEnd - referenceMinutesAfterEnd} minutos desde el cierre.`;
            if (operationalDateKey) {
              setClosingTimeRequest({
                turno: closingShift,
                kind: requestKind,
                operationalDateKey,
                extraMinutes: suggestedExtraMinutes,
                reason: humanDelta,
              });
            }
            showToast(
              `El \"CIERRE FONDO VENTAS\" solo se puede registrar desde las ${referenceWindowStartLabel} hasta las ${referenceWindowEndLabel} alrededor del fin del turno ${referenceShiftLabel} (${referenceShiftEndLabel}). ${humanDelta}.`,
              "warning",
              6000,
            );
            return;
          }

          setClosingTimeRequest(null);

          // Enforzar 2 cierres por día: uno al final de D y otro al final de N (cierre).
          // Bloquear duplicados por ventana.
          try {
            const nowKey = getCostaRicaDateKeyAndMinute(nowISO)?.dateKey;
            if (nowKey) {
              const hasDCierre = occupiedClosingShifts.has("D");
              const hasNCierre = occupiedClosingShifts.has("N");

              if (!canBypassClosingWindows && closingShift === "D" && hasDCierre) {
                showToast(
                  `Ya existe un "CIERRE FONDO VENTAS" para el turno D (${formatMinuteOfDay(
                    shiftDEndMin,
                  )}) de hoy.`,
                  "warning",
                  5500,
                );
                return;
              }
              if (!canBypassClosingWindows && closingShift === "N" && hasNCierre) {
                showToast(
                  `Ya existe un "CIERRE FONDO VENTAS" para el turno N (${formatMinuteOfDay(
                    shiftNEndMin,
                  )}) de hoy.`,
                  "warning",
                  5500,
                );
                return;
              }
            }
          } catch (dupErr) {
            console.error("[FG] Error checking duplicate cierres:", dupErr);
          }

          if (
            !canBypassClosingWindows &&
            closingShift === "N" &&
            closingsToday.length === 0 &&
            !empresaUsesSingleClosing &&
            !notes.startsWith(SINGLE_CLOSING_REASON_PREFIX)
          ) {
            setNotes(SINGLE_CLOSING_REASON_PREFIX);
          }
        } else if (nowTiming && !nowTiming.withinHorario) {
          const operationalDateKey = getCostaRicaOperationalDateKey(
            nowISO,
            empresaForShiftResolution?.horarioApertura,
          );
          const effectiveNightMinutesAfterEnd =
            await resolveEffectiveClosingMinutesAfterEnd(
              nowISO,
              "N",
              operationalDateKey,
            );
          const isInNightClosingWindow = isWithinFondoVentasNightClosingWindow({
            nowISO,
            horarioCierre: empresaForShiftResolution?.horarioCierre,
            minutesBeforeEnd: cierreFondoVentasMinutesBeforeEnd,
            minutesAfterEnd: effectiveNightMinutesAfterEnd,
          });
          const isPostCloseGraceOnNextDay =
            isFondoVentasPostCloseGraceOnNextDay({
              nowISO,
              horarioCierre: empresaForShiftResolution?.horarioCierre,
              minutesAfterEnd: effectiveNightMinutesAfterEnd,
          });
          if (isInNightClosingWindow && !isPostCloseGraceOnNextDay) {
            const todayClosings = fondoEntries.filter(
              (e) =>
                isCierreFondoVentasMovement(e) &&
                getCostaRicaOperationalDateKey(
                  String(e.createdAt || ""),
                  empresaForShiftResolution?.horarioApertura,
                ) === operationalDateKey,
            );
            if (getOccupiedClosingShifts(todayClosings).has("N")) {
              showToast(
                `Ya existe un "CIERRE FONDO VENTAS" para el turno N de hoy.`,
                "warning",
                5500,
              );
              return;
            }
            if (
              todayClosings.length === 0 &&
              !empresaUsesSingleClosing &&
              !notes.startsWith(SINGLE_CLOSING_REASON_PREFIX)
            ) {
              setNotes(SINGLE_CLOSING_REASON_PREFIX);
            }
          }
        }
      } catch (err) {
        console.error(
          "[FG] Error validating cierre fondo ventas on provider select:",
          err,
        );
        showToast(
          "No se pudo validar la hora del servidor. Cierre bloqueado.",
          "error",
          6000,
        );
        return;
      }
    } else if (notes.startsWith(SINGLE_CLOSING_REASON_PREFIX)) {
      setClosingTimeRequest(null);
      setNotes(notes.replace(SINGLE_CLOSING_REASON_PREFIX, ""));
    } else {
      setClosingTimeRequest(null);
    }

    setSelectedProvider(value);
    setProviderError(""); // Clear error when user starts typing
    const oldPaymentType = paymentType;
    let nextPaymentType: FondoEntry["paymentType"] = "COMPRA INVENTARIO";
    let shouldAutoDateInvoice = false;
    try {
      // (prov) already resolved above
      shouldAutoDateInvoice =
        !isTiemposAccount &&
        (isCajaNegra ||
          isAutoAdjustmentProvider(value) ||
          prov?.name?.toUpperCase() === CIERRE_FONDO_VENTAS_PROVIDER_NAME);
      if (
        prov &&
        prov.type &&
        isFondoMovementType(prov.type)
      ) {
        nextPaymentType = prov.type as FondoEntry["paymentType"];
        setPaymentType(nextPaymentType);
      } else if (prov?.category === "Ingreso") {
        nextPaymentType = FONDO_INGRESO_TYPES[0] as FondoEntry["paymentType"];
        setPaymentType(nextPaymentType);
      } else if (prov?.category === "Gasto") {
        nextPaymentType = FONDO_GASTO_TYPES[0] as FondoEntry["paymentType"];
        setPaymentType(nextPaymentType);
      } else if (prov?.category === "Egreso") {
        nextPaymentType = FONDO_EGRESO_TYPES[0] as FondoEntry["paymentType"];
        setPaymentType(nextPaymentType);
      } else if (isCajaNegra) {
        const upper = (prov?.code || value).toUpperCase();
        nextPaymentType = upper.includes("INGRESO")
          ? (FONDO_INGRESO_TYPES[0] as FondoEntry["paymentType"])
          : (FONDO_EGRESO_TYPES[0] as FondoEntry["paymentType"]);
        setPaymentType(nextPaymentType);
      } else {
        // fallback to default when provider has no type or it's invalid
        nextPaymentType = "COMPRA INVENTARIO";
        setPaymentType(nextPaymentType);
      }
    } catch {
      // defensive: ensure UI remains usable on unexpected provider shapes
      nextPaymentType = "COMPRA INVENTARIO";
      setPaymentType(nextPaymentType);
    }

    if (shouldAutoDateInvoice) {
      setInvoiceNumber(
        isCajaNegra
          ? getTodayInvoiceMMDD()
          : isAutoAdjustmentProvider(value)
            ? getTodayInvoiceDate()
            : getTodayInvoiceDDMM(),
      );
      setInvoiceError("");
    }

    // Move amount between egreso and ingreso fields if type changes
    const oldIsEgreso =
      isEgresoType(oldPaymentType) || isGastoType(oldPaymentType);
    const newIsEgreso =
      isEgresoType(nextPaymentType) || isGastoType(nextPaymentType);
    if (oldIsEgreso && !newIsEgreso && egreso.trim()) {
      setIngreso(egreso);
      setEgreso("");
    } else if (!oldIsEgreso && newIsEgreso && ingreso.trim()) {
      setEgreso(ingreso);
      setIngreso("");
    }
  };

  const handleRequestClosingTimeExtension = useCallback(async () => {
    if (!closingTimeRequest || !company) return;
    setClosingTimeRequestSaving(true);
    try {
      const requestId = await ClosingTimeExtensionsService.requestExtension({
        company,
        operationalDateKey: closingTimeRequest.operationalDateKey,
        turno: closingTimeRequest.turno,
        extraMinutes: closingTimeRequest.extraMinutes,
        reason: closingTimeRequest.reason,
        requestedBy: user?.email || user?.id || null,
      });
      showToast(
        `Solicitud enviada para turno ${closingTimeRequest.turno}. ID: ${requestId}`,
        "success",
        5000,
      );
      setClosingTimeRequest(null);
    } catch (err) {
      console.error("[FG] Error requesting cierre fondo ventas extension:", err);
      showToast("No se pudo enviar la solicitud de tiempo.", "error", 6000);
    } finally {
      setClosingTimeRequestSaving(false);
    }
  }, [closingTimeRequest, company, showToast, user]);
  const handleInvoiceNumberChange = (value: string) => {
    if (isInvoiceAutoDateLocked) return;
    setInvoiceNumber(value.replace(/\D/g, "").slice(0, 4));
    setInvoiceError(""); // Clear error when user starts typing
  };
  const managerOptionsLoading = shouldFilterConfiguredShiftManagers
    ? configuredShiftEmployeesLoading
    : Boolean(isSuperAdminUser)
      ? superAdminUsersLoading
      : employeesLoading;

  const managerSelectDisabled =
    isSessionLockedAlternativeFund ||
    !company ||
    (accountKey === "FondoGeneral" &&
      (managerOptionsLoading || employeeOptions.length === 0)) ||
    (!usesConfiguredShiftHours &&
      isRegularUser &&
      accountKey === "FondoGeneral" &&
      namespace === "fg" &&
      managerLockedByShift);
  const invoiceDisabled = !company || isInvoiceAutoDateLocked;
  const egresoBorderClass = amountClass(
    isEgreso,
    egreso.trim().length > 0,
    egresoValid,
  );
  const ingresoBorderClass = amountClass(
    isIngreso,
    ingreso.trim().length > 0,
    ingresoValid,
  );

  const closeMovementModal = () => {
    createMovementValidationIdRef.current += 1;
    persistMovementDraft();
    setMovementModalOpen(false);
    resetFondoForm();
    setMovementAutoCloseLocked(false);
  };
  const openCreateMovementDrawer = useCallback(() => {
    resetFondoForm();
    setMovementCurrency(currencyEnabled.CRC ? "CRC" : "USD");
    if (isCajaNegra && !isTiemposAccount) {
      setInvoiceNumber(getTodayInvoiceMMDD());
      setInvoiceError("");
    }
    // If a provider is already selected, derive paymentType from it so the form
    // doesn't stay with the reset default ('COMPRA INVENTARIO'). This prevents
    // cases where the UI shows a provider whose configured type (e.g. 'OTROS INGRESOS')
    // is ignored because resetFondoForm set the paymentType to the default.
    if (selectedProvider) {
      try {
        const prov = movementProviders.find((p) => p.code === selectedProvider);
        if (
          prov &&
          prov.type &&
          isFondoMovementType(prov.type)
        ) {
          setPaymentType(prov.type as FondoEntry["paymentType"]);
        } else if (prov?.category === "Ingreso") {
          setPaymentType(FONDO_INGRESO_TYPES[0] as FondoEntry["paymentType"]);
        } else if (prov?.category === "Gasto") {
          setPaymentType(FONDO_GASTO_TYPES[0] as FondoEntry["paymentType"]);
        } else if (prov?.category === "Egreso") {
          setPaymentType(FONDO_EGRESO_TYPES[0] as FondoEntry["paymentType"]);
        } else if (isCajaNegra) {
          const upper = (prov?.code || selectedProvider).toUpperCase();
          setPaymentType(
            upper.includes("INGRESO")
              ? (FONDO_INGRESO_TYPES[0] as FondoEntry["paymentType"])
              : (FONDO_EGRESO_TYPES[0] as FondoEntry["paymentType"]),
          );
        } else {
          setPaymentType("COMPRA INVENTARIO");
        }
      } catch {
        setPaymentType("COMPRA INVENTARIO");
      }
    }
    // If this FondoSection instance is scoped to ingresos/egresos, force that default
    if (mode === "ingreso") setPaymentType(FONDO_INGRESO_TYPES[0]);
    if (mode === "egreso") setPaymentType(FONDO_EGRESO_TYPES[0]);
    restoreMovementDraft();
    setMovementModalOpen(true);
  }, [
    resetFondoForm,
    currencyEnabled.CRC,
    selectedProvider,
    movementProviders,
    mode,
    isCajaNegra,
    isTiemposAccount,
    getTodayInvoiceMMDD,
    restoreMovementDraft,
  ]);

  const confirmOpenCreateMovementNow = useCallback(() => {
    setConfirmOpenCreateMovement(false);
    openCreateMovementDrawer();
  }, [openCreateMovementDrawer]);

  const handleOpenCreateMovement = async () => {
    // Confirmación solo para cuentas (BCR/BN/BAC), para evitar confusiones.
    // Skip confirmation for standalone extra accounts.
    if (accountKey !== "FondoGeneral" && !isCajaNegra) {
      setConfirmOpenCreateMovement(true);
      return;
    }

    if (createMovementOpening) return;
    setCreateMovementOpening(true);
    try {

    let configuredEmployeesForOpen: string[] | null = null;
    if (
      usesConfiguredShiftHours &&
      accountKey === "FondoGeneral" &&
      namespace === "fg"
    ) {
      try {
        const nowISO = await getAuthoritativeNowISO();
        const resolution = await resolveShiftEmployeesForNow(nowISO);
        if (!resolution || resolution.mode === "manual") {
          showToast(
            "Los movimientos están fuera del horario operativo y de la ventana posterior de cierre.",
            "warning",
            6000,
          );
          return;
        }
        if (resolution.mode === "missing") {
          setMissingShiftExpectedShift(resolution.expectedShift);
          setMissingShiftDateKey(resolution.dateKey);
          setMissingShiftModalOpen(true);
          return;
        }
        configuredEmployeesForOpen = resolution.employees;
        setConfiguredShiftEmployees(resolution.employees);
      } catch (err) {
        console.error(
          "[FG] Error checking configured shift employees before opening movement:",
          err,
        );
        showToast(
          "No se pudo validar la hora del servidor. Movimiento bloqueado.",
          "error",
          6000,
        );
        return;
      }
    }

    const shouldValidateShift =
      isRegularUser &&
      accountKey === "FondoGeneral" &&
      namespace === "fg" &&
      !isCajaNegra &&
      !usesConfiguredShiftHours;
    const validationId = ++createMovementValidationIdRef.current;
    const resolveMissingShift = async () => {
      try {
        const nowISO = await getAuthoritativeNowISO();
        const resolution = await resolveShiftManagerForNow(nowISO);
        return resolution?.mode === "missing" ? resolution : null;
      } catch (err) {
        console.error(
          "[FG] Error checking control horario before opening movement:",
          err,
        );
        return null;
      }
    };

    // El conteo físico no puede continuar hasta confirmar que existe turno.
    let promptPhysicalCount = shouldPromptPhysicalCount();
    if (
      accountKey === "FondoGeneral" &&
      empresaSolicitaApertura
    ) {
      const openingValidation = await validateFondoGeneralOpeningRequirement({
        company,
        accountKey,
        solicitarApertura: empresaSolicitaApertura,
      });
      if (validationId !== createMovementValidationIdRef.current) return;
      if (!openingValidation.allowed) {
        if (openingValidation.reason === "opening_required") {
          promptPhysicalCount = true;
        } else {
          showToast(openingValidation.message, "error", 7000);
          return;
        }
      } else {
        promptPhysicalCount = false;
      }
    }

    if (promptPhysicalCount) {
      const missingShift = shouldValidateShift
        ? await resolveMissingShift()
        : null;
      if (validationId !== createMovementValidationIdRef.current) return;
      if (missingShift) {
        setMissingShiftExpectedShift(missingShift.expectedShift);
        setMissingShiftDateKey(missingShift.dateKey);
        setMissingShiftModalOpen(true);
        return;
      }
      setConfirmPhysicalCountOpen(true);
      return;
    }

    // Abrir primero; la validación de red no debe bloquear respuesta visual.
    openCreateMovementDrawer();
    if (configuredEmployeesForOpen) {
      setManager(configuredEmployeesForOpen[0] || "");
      setManagerError("");
    }
    if (shouldValidateShift) {
      void resolveMissingShift().then((missingShift) => {
        if (
          !missingShift ||
          validationId !== createMovementValidationIdRef.current
        ) {
          return;
        }
        setMovementModalOpen(false);
        resetFondoForm();
        setMissingShiftExpectedShift(missingShift.expectedShift);
        setMissingShiftDateKey(missingShift.dateKey);
        setMissingShiftModalOpen(true);
      });
    }
    } finally {
      setCreateMovementOpening(false);
    }
  };

  const handleOpenDailyClosing = async () => {
    if (accountKey !== "FondoGeneral" || dailyClosingOpening) return;
    setDailyClosingOpening(true);
    try {
    setEditingDailyClosingId(null);

    let defaultManager = (user?.name || user?.email || "").trim();

    let nowISO: string;
    try {
      nowISO = await getAuthoritativeNowISO();
    } catch (err) {
      console.error("[FG] Error validating server time for daily closing:", err);
      showToast(
        "No se pudo validar la hora del servidor. Cierre bloqueado.",
        "error",
        6000,
      );
      return;
    }

    if (pendingNightDailyClosing) {
      const pendingHandled = await handleOpenRequiredNightDailyClosing(true);
      if (pendingHandled) return;
    }

    if (
      shouldValidateOpeningBeforeDailyClosing({
        isSuperAdminUser,
        solicitarApertura: empresaSolicitaApertura,
      })
    ) {
      const openingValidation = await validateFondoGeneralOpeningRequirement({
        company,
        accountKey,
        solicitarApertura: empresaSolicitaApertura,
      });
      if (!openingValidation.allowed) {
        if (openingValidation.reason === "validation_failed") {
          showToast(openingValidation.message, "error", 7000);
          return;
        }
        try {
          const requiredWindow = isRegularUser
            ? await resolveRequiredCashOpeningWindow(nowISO)
            : null;
          if (requiredWindow) {
            await openCashOpeningModalForNow(nowISO, requiredWindow);
          } else {
            setConfirmPhysicalCountOpen(true);
          }
        } catch (error) {
          console.error("[FG] Error validating opening before daily closing:", error);
          showToast(
            "No se pudo validar la configuracion horaria. Cierre bloqueado.",
            "error",
            6000,
          );
        }
        return;
      }
    }
    const operationalDateKey = getCostaRicaOperationalDateKey(
      nowISO,
      empresaForShiftResolution?.horarioApertura,
    );
    if (!operationalDateKey) {
      showToast(
        "No se pudo resolver el dia operativo actual. Cierre bloqueado.",
        "error",
        6000,
      );
      return;
    }
    let hasRealD: boolean;
    try {
      const refreshed =
        await refreshRealDailyClosingsForOperationalDay(operationalDateKey);
      hasRealD = refreshed.hasRealD;
    } catch (err) {
      console.error("[FG] Error refreshing daily closings before opening:", err);
      showToast(
        "No se pudieron validar los cierres generales reales. Cierre bloqueado.",
        "error",
        6000,
      );
      return;
    }

    try {
      const resolution = await resolveShiftManagerForNow(nowISO);
      if (resolution?.mode === "auto") {
        defaultManager = resolution.manager;
      }
    } catch (err) {
      console.error("[FG] Error resolving shift manager for daily closing:", err);
    }

    let dailyClosingPolicy = resolveAutomaticDailyClosingPolicy({
      empresaUsesSingleClosing,
      hasRealD,
      hasDayClosingMovement: false,
      hasNightClosingMovement: false,
    });
    try {
      if (activeEmpresaForCompany) {
        const closingMovements = fondoEntries.filter(
          (entry) =>
            isCierreFondoVentasMovement(entry) &&
            getCostaRicaOperationalDateKey(
              String(entry.createdAt || ""),
              empresaForShiftResolution?.horarioApertura,
            ) === operationalDateKey,
        );
        const resolveMovementTurno = (entry: FondoEntry): "D" | "N" | undefined => {
          if (entry.sinTurno) return undefined;
          if (entry.turno === "D" || entry.turno === "N") return entry.turno;
          return isWithinFondoVentasNightClosingWindow({
            nowISO: String(entry.createdAt || ""),
            horarioCierre: empresaForShiftResolution?.horarioCierre,
            minutesBeforeEnd: cierreFondoVentasMinutesBeforeEnd,
            minutesAfterEnd: cierreFondoVentasMinutesAfterEnd,
          })
            ? "N"
            : "D";
        };
        dailyClosingPolicy = resolveAutomaticDailyClosingPolicy({
          empresaUsesSingleClosing,
          hasRealD,
          hasDayClosingMovement: closingMovements.some(
            (entry) => resolveMovementTurno(entry) === "D",
          ),
          hasNightClosingMovement: closingMovements.some(
            (entry) => resolveMovementTurno(entry) === "N",
          ),
        });
      }
    } catch (err) {
      console.error("[FG] Error resolving single-closing reason requirement:", err);
    }

    const requireSingleReason =
      dailyClosingPolicy.requireSingleClosingReason;
    const dailyClosingTurnoForNow = dailyClosingPolicy.turno;
    if (isSuperAdminUser) {
      const initialValues: DailyClosingFormValues = {
        closingDate: nowISO,
        manager: defaultManager,
        notes: "",
        singleClosingReason: "",
        noMovements: false,
        noMovementsReason: "",
        totalCRC: currentBalanceCRC,
        totalUSD: currentBalanceUSD,
        breakdownCRC: {},
        breakdownUSD: {},
        r08: 0,
        t11: 0,
        tucanCumulative: 0,
        tiemposCumulative: 0,
      };

      setDailyClosingTurno(undefined);
      setDailyClosingSingleReasonRequired(requireSingleReason);
      setDailyClosingInitialValues(initialValues);
      setDailyClosingModalOpen(true);
      return;
    }

    const cierreFondoVentasForDailyClosing =
      getCierreFondoVentasForDailyClosing(
        operationalDateKey,
        dailyClosingTurnoForNow,
      );
    const cierreFondoVentasManager = String(
      cierreFondoVentasForDailyClosing?.manager || "",
    ).trim();
    if (!cierreFondoVentasManager) {
      showToast(
        "Debe existir un cierre fondo ventas con encargado para realizar el cierre diario.",
        "warning",
        6000,
      );
      return;
    }
    defaultManager = cierreFondoVentasManager;

    const initialValues: DailyClosingFormValues = {
      closingDate: nowISO,
      manager: defaultManager,
      notes: "",
      singleClosingReason: "",
      noMovements: false,
      noMovementsReason: "",
      totalCRC: currentBalanceCRC,
      totalUSD: currentBalanceUSD,
      breakdownCRC: {},
      breakdownUSD: {},
      turno: dailyClosingTurnoForNow,
      r08: 0,
      t11: 0,
      tucanCumulative: 0,
      tiemposCumulative: 0,
    };

    setDailyClosingTurno(initialValues.turno);
    setDailyClosingSingleReasonRequired(requireSingleReason);
    setDailyClosingInitialValues(initialValues);
    setDailyClosingModalOpen(true);
    } finally {
      setDailyClosingOpening(false);
    }
  };

  const handleOpenRequiredNightDailyClosing = useCallback(
    async (force = false) => {
      if (!pendingNightDailyClosing) return false;
      if (!force && !requiredNightDailyClosingActive) return false;

      if (
        dailyClosingModalOpen &&
        dailyClosingTurno === "N" &&
        dailyClosingOperationalDateKey ===
          pendingNightDailyClosing.operationalDateKey
      ) {
        return true;
      }

      let pendingContextLoaded = false;
      try {
        const normalizedCompany = String(company || "").trim();
        if (!normalizedCompany) {
          throw new Error("PENDING_CLOSING_COMPANY_REQUIRED");
        }
        const docId =
          MovimientosFondosService.buildCompanyMovementsKey(normalizedCompany);
        const cierreFondoVentas =
          await MovimientosFondosService.getMovementById<FondoEntry>(
            docId,
            pendingNightDailyClosing.movementId,
            "FondoGeneral",
          );
        const cierreOperationalDateKey = cierreFondoVentas
          ? getCostaRicaOperationalDateKey(
              String(cierreFondoVentas.createdAt || ""),
              empresaForShiftResolution?.horarioApertura,
            )
          : null;
        const cierreManager = String(cierreFondoVentas?.manager || "").trim();
        const sourcePending = cierreFondoVentas?.pendingNightDailyClosing;
        if (
          !cierreFondoVentas ||
          cierreFondoVentas.turno !== "N" ||
          sourcePending?.movementId !== pendingNightDailyClosing.movementId ||
          sourcePending?.operationalDateKey !==
            pendingNightDailyClosing.operationalDateKey ||
          cierreOperationalDateKey !==
            pendingNightDailyClosing.operationalDateKey ||
          Date.parse(String(cierreFondoVentas.createdAt || "")) !==
            Date.parse(pendingNightDailyClosing.createdAt) ||
          !cierreManager
        ) {
          throw new Error("PENDING_FONDO_VENTAS_CLOSING_NOT_FOUND");
        }

        pendingContextLoaded = true;
        const { closingsForOperationalDay, hasRealD } =
          await refreshRealDailyClosingsForOperationalDay(
            pendingNightDailyClosing.operationalDateKey,
          );
        const alreadyClosed = closingsForOperationalDay.some(
          (closing) =>
            inferDailyClosingTurno(
              closing,
              closingsForOperationalDay,
              empresaForShiftResolution?.horarioApertura,
            ) === "N",
        );
        if (alreadyClosed) {
          setPendingNightClosingDeadlineReached(false);
          setDailyClosingModalOpen(false);
          setDailyClosingInitialValues(null);
          void refreshMovements();
          return true;
        }
        const pendingClosingPolicy = resolveAutomaticDailyClosingPolicy({
          empresaUsesSingleClosing,
          hasRealD,
          hasDayClosingMovement: hasRealD,
          hasNightClosingMovement: true,
        });

        const initialValues: DailyClosingFormValues = {
          closingDate: cierreFondoVentas.createdAt,
          manager: cierreManager,
          notes: "",
          singleClosingReason: "",
          noMovements: false,
          noMovementsReason: "",
          totalCRC: currentBalanceCRC,
          totalUSD: currentBalanceUSD,
          breakdownCRC: {},
          breakdownUSD: {},
          turno: "N",
          r08: 0,
          t11: 0,
          tucanCumulative: 0,
          tiemposCumulative: 0,
        };

        clearDailyClosingModalDraft();
        setEditingDailyClosingId(null);
        setDailyClosingOperationalDateKey(
          pendingNightDailyClosing.operationalDateKey,
        );
        setDailyClosingTurno("N");
        setDailyClosingSingleReasonRequired(
          pendingClosingPolicy.requireSingleClosingReason,
        );
        setDailyClosingInitialValues(initialValues);
        setDailyClosingModalOpen(true);
      } catch (error) {
        console.error(
          "[FG] Error loading the pending night daily closing context:",
          error,
        );
        showToast(
          pendingContextLoaded
            ? "El cierre N sigue pendiente; no se pudo actualizar su información."
            : "El cierre N sigue pendiente, pero no se pudo cargar su cierre Fondo Ventas con encargado.",
          "error",
          7000,
        );
      }
      return true;
    },
    [
      company,
      currentBalanceCRC,
      currentBalanceUSD,
      dailyClosingModalOpen,
      dailyClosingOperationalDateKey,
      dailyClosingTurno,
      empresaUsesSingleClosing,
      empresaForShiftResolution?.horarioApertura,
      pendingNightDailyClosing,
      refreshMovements,
      refreshRealDailyClosingsForOperationalDay,
      requiredNightDailyClosingActive,
      setDailyClosingInitialValues,
      setDailyClosingModalOpen,
      setEditingDailyClosingId,
      showToast,
    ],
  );

  useEffect(() => {
    if (!requiredNightDailyClosingActive) return;
    void handleOpenRequiredNightDailyClosing();
  }, [
    handleOpenRequiredNightDailyClosing,
    requiredNightDailyClosingActive,
  ]);

  const handleCloseDailyClosing = () => {
    if (requiredNightDailyClosingActive) return;
    setDailyClosingModalOpen(false);
    setEditingDailyClosingId(null);
    setDailyClosingInitialValues(null);
    setDailyClosingOperationalDateKey("");
    setCierreDRealStatus(null);
    setDailyClosingSingleReasonRequired(false);
    setClosingPaymentModalOpen(false);
    setClosingPaymentTarget(null);
  };

  const handleCancelPhysicalCount = useCallback(() => {
    handleCancelPhysicalCountFn(setConfirmPhysicalCountOpen);
  }, []);

  const closePendingCierreModal = useCallback(() => {
    setPendingCierreModalOpen(false);
  }, []);

  const openCashOpeningModalForNow = useCallback(
    async (
      nowISO: string,
      requiredWindow: RequiredCashOpeningWindow | null,
    ) => {
      let openingManager = (user?.name || user?.email || "").trim();
      if (isRegularUser) {
        const resolution = await resolveShiftManagerForNow(nowISO);
        if (resolution?.mode === "auto") {
          openingManager = resolution.manager;
        }
      }

      setCashOpeningEditingEntry(null);
      requiredCashOpeningWindowRef.current = requiredWindow;
      setRequiredCashOpeningWindow(requiredWindow);
      setCashOpeningInitialValues({
        openingDate: requiredWindow?.effectiveOpeningISO ?? nowISO,
        manager: openingManager,
        notes: "",
        totalCRC: currentBalanceCRC,
        totalUSD: currentBalanceUSD,
        breakdownCRC: {},
        breakdownUSD: {},
      });
      setCashOpeningModalOpen(true);
    },
    [
      currentBalanceCRC,
      currentBalanceUSD,
      isRegularUser,
      resolveShiftManagerForNow,
      user?.email,
      user?.name,
    ],
  );

  const handleOpenCashOpening = useCallback(async () => {
    if (cashOpeningLoading) return;
    setCashOpeningLoading(true);
    try {
      let nowISO: string;
      try {
        nowISO = await getAuthoritativeNowISO();
      } catch (err) {
        console.error("[CASH_OPENING] Error validating server time:", err);
        showToast(
          "No se pudo validar la hora del servidor. Apertura bloqueada.",
          "error",
          6000,
        );
        return;
      }

      if (
        !canBypassClosingWindows &&
        !(await validateCashOpeningShiftWindow(nowISO))
      ) {
        return;
      }

      try {
        const requiredWindow = isRegularUser
          ? await resolveRequiredCashOpeningWindow(nowISO)
          : null;
        await openCashOpeningModalForNow(nowISO, requiredWindow);
        setConfirmPhysicalCountOpen(false);
      } catch (err) {
        console.error("[CASH_OPENING] Error resolving opening window:", err);
        showToast(
          "No se pudo validar la configuracion horaria. Apertura bloqueada.",
          "error",
          6000,
        );
      }
    } finally {
      setCashOpeningLoading(false);
    }
  }, [
    canBypassClosingWindows,
    cashOpeningLoading,
    isRegularUser,
    openCashOpeningModalForNow,
    resolveRequiredCashOpeningWindow,
    setConfirmPhysicalCountOpen,
    showToast,
    validateCashOpeningShiftWindow,
  ]);

  useEffect(() => {
    let cancelled = false;
    let timerId: number | null = null;

    const clearTimer = () => {
      if (timerId !== null) window.clearTimeout(timerId);
      timerId = null;
    };

    if (
      !isRegularUser ||
      accountKey !== "FondoGeneral" ||
      isCajaNegra ||
      !empresaSolicitaApertura ||
      cashOpeningEditingEntry
    ) {
      requiredCashOpeningWindowRef.current = null;
      setRequiredCashOpeningWindow(null);
      return clearTimer;
    }

    const checkRequiredOpening = async () => {
      clearTimer();
      let nextCheckMs = 30_000;
      try {
        const nowISO = await getAuthoritativeNowISO();
        const nowMs = Date.parse(nowISO);
        const { decision } = await resolveFreshCashOpeningContext(nowISO);
        if (decision.status === "unavailable") {
          throw new Error("CASH_OPENING_WINDOW_UNAVAILABLE");
        }
        const requiredWindow = await resolveRequiredCashOpeningWindow(
          nowISO,
          decision,
        );
        const nextTransitionISO =
          decision.status === "required"
            ? decision.releaseISO
            : decision.nextTransitionISO;
        const nextTransitionMs = Date.parse(nextTransitionISO);
        if (Number.isFinite(nowMs) && Number.isFinite(nextTransitionMs)) {
          nextCheckMs = Math.max(250, nextTransitionMs - nowMs + 100);
        }
        if (cancelled) return;

        if (requiredWindow) {
          requiredCashOpeningWindowRef.current = requiredWindow;
          setRequiredCashOpeningWindow(requiredWindow);
          if (!cashOpeningModalOpen) {
            await openCashOpeningModalForNow(nowISO, requiredWindow);
          }
        } else {
          const wasRequired = requiredCashOpeningWindowRef.current !== null;
          requiredCashOpeningWindowRef.current = null;
          setRequiredCashOpeningWindow(null);
          if (wasRequired && cashOpeningModalOpen) {
            setCashOpeningModalOpen(false);
            setCashOpeningInitialValues(null);
          }
        }
      } catch (error) {
        if (!cancelled) {
          console.error(
            "[CASH_OPENING] Error checking mandatory opening window:",
            error,
          );
        }
      }

      if (!cancelled) {
        timerId = window.setTimeout(
          () => void checkRequiredOpening(),
          nextCheckMs,
        );
      }
    };

    const handleVisibilityChange = () => {
      if (document.visibilityState === "visible") {
        void checkRequiredOpening();
      }
    };
    document.addEventListener("visibilitychange", handleVisibilityChange);
    void checkRequiredOpening();

    return () => {
      cancelled = true;
      clearTimer();
      document.removeEventListener("visibilitychange", handleVisibilityChange);
    };
  }, [
    accountKey,
    cashOpeningEditingEntry,
    cashOpeningModalOpen,
    empresaSolicitaApertura,
    isCajaNegra,
    isRegularUser,
    openCashOpeningModalForNow,
    resolveFreshCashOpeningContext,
    resolveRequiredCashOpeningWindow,
  ]);

  const buildCashOpeningInitialValuesFromEntry = useCallback(
    (entry: FondoEntry): CashOpeningFormValues => {
      const extractUserNotes = (value: string) => {
        const trimmed = String(value || "").trim();
        if (!trimmed) return "";
        const match = trimmed.match(/(?:^|\n)NOTAS:\s*([\s\S]*)$/i);
        return match?.[1]?.trim() ?? "";
      };

      return {
        openingDate: entry.createdAt || new Date().toISOString(),
        manager: entry.manager || "",
        notes: extractUserNotes(entry.notes),
        totalCRC: Math.trunc(Number(entry.openingBalanceCRC ?? 0) || 0),
        totalUSD: Math.trunc(Number(entry.openingBalanceUSD ?? 0) || 0),
        breakdownCRC: entry.openingBreakdownCRC ?? entry.breakdown ?? {},
        breakdownUSD: entry.openingBreakdownUSD ?? {},
      };
    },
    [],
  );

  const handleEditCashOpening = useCallback(
    (entry: FondoEntry) => {
      requiredCashOpeningWindowRef.current = null;
      setRequiredCashOpeningWindow(null);
      setCashOpeningEditingEntry(entry);
      setCashOpeningInitialValues(buildCashOpeningInitialValuesFromEntry(entry));
      setCashOpeningModalOpen(true);
    },
    [buildCashOpeningInitialValuesFromEntry, setCashOpeningModalOpen],
  );

  const handleCloseCashOpening = useCallback(() => {
    if (requiredCashOpeningWindowRef.current) return;
    setCashOpeningModalOpen(false);
    setCashOpeningInitialValues(null);
    setCashOpeningEditingEntry(null);
  }, []);

  const handleConfirmCashOpening = useCallback(
    async (opening: CashOpeningFormValues) => {
      let requiredWindowForSave: RequiredCashOpeningWindow | null = null;
      if (!cashOpeningEditingEntry && !canBypassClosingWindows) {
        let nowISO: string;
        try {
          nowISO = await getAuthoritativeNowISO();
        } catch (err) {
          console.error("[CASH_OPENING] Error validating server time:", err);
          showToast(
            "No se pudo validar la hora del servidor. Apertura bloqueada.",
            "error",
            6000,
          );
          return null;
        }
        if (!(await validateCashOpeningShiftWindow(nowISO))) return null;
        try {
          requiredWindowForSave = await resolveRequiredCashOpeningWindow(nowISO);
        } catch (err) {
          console.error("[CASH_OPENING] Error validating opening timing:", err);
          showToast(
            "No se pudo validar la configuracion horaria. Apertura bloqueada.",
            "error",
            6000,
          );
          return null;
        }
      }

      const apEntry = await handleConfirmCashOpeningFn(opening, {
        accountKey,
        company,
        currentBalanceCRC,
        currentBalanceUSD,
        persistMovementToFirestore,
        fondoEntries,
        setFondoEntries,
        setLedgerSnapshot,
        showToast,
        ownerAdminEmail,
        user,
        setCashOpeningModalOpen,
        setCashOpeningInitialValues,
        openingSubmitInProgressRef,
        existingEntry: cashOpeningEditingEntry,
        requiredWindow: requiredWindowForSave,
      });
      if (apEntry) {
        requiredCashOpeningWindowRef.current = null;
        setRequiredCashOpeningWindow(null);
        setLatestMovementOverall(apEntry);
      }
      return apEntry ?? null;
    },
    [
      accountKey,
      company,
      currentBalanceCRC,
      currentBalanceUSD,
      persistMovementToFirestore,
      fondoEntries,
      setFondoEntries,
      setLedgerSnapshot,
      showToast,
      ownerAdminEmail,
      user,
      setCashOpeningModalOpen,
      setCashOpeningInitialValues,
      openingSubmitInProgressRef,
      cashOpeningEditingEntry,
      canBypassClosingWindows,
      setLatestMovementOverall,
      resolveRequiredCashOpeningWindow,
      validateCashOpeningShiftWindow,
    ],
  );

  const handleConfirmDailyClosing = async (
    closing: DailyClosingFormValues,
  ): Promise<DailyClosingRecord | null> => {
    const closingForSubmit =
      !isSuperAdminUser &&
      closing.turno !== "D" &&
      closing.turno !== "N" &&
      !closing.sinTurno &&
      (dailyClosingTurno === "D" || dailyClosingTurno === "N")
        ? { ...closing, turno: dailyClosingTurno }
        : closing;
    const reportAttemptFailure = async (
      failure: DailyClosingFailureReport,
      values: DailyClosingFormValues = closingForSubmit,
    ) => {
      const attemptedAtISO = await getAuthoritativeNowISO().catch(
        () => new Date().toISOString(),
      );
      const result = await enqueueDailyClosingFailureAlert({
        company: String(company || "").trim() || "Empresa no disponible",
        accountKey,
        attemptedAtISO,
        closingDateISO: values.closingDate,
        userEmail: String(user?.email || "").trim() || "No disponible",
        manager: values.manager,
        turno: values.turno,
        sinTurno: values.sinTurno,
        totalCRC: values.totalCRC,
        totalUSD: values.totalUSD,
        currentBalanceCRC:
          failure.currentBalanceCRC !== undefined
            ? failure.currentBalanceCRC
            : currentBalanceCRC,
        currentBalanceUSD:
          failure.currentBalanceUSD !== undefined
            ? failure.currentBalanceUSD
            : currentBalanceUSD,
        breakdownCRC: values.breakdownCRC,
        breakdownUSD: values.breakdownUSD,
        r08: values.r08,
        t11: values.t11,
        tucanCumulative: values.tucanCumulative,
        tiemposCumulative: values.tiemposCumulative,
        notes: values.notes,
        phase: failure.phase,
        outcome: failure.outcome,
        reason: failure.reason,
        userNotification: failure.userNotification,
        technicalDetails: failure.technicalDetails,
      });
      if (result.failed.length > 0) {
        console.error("[CIERRE] Alerta incompleta; destinatarios fallidos:", result.failed);
      }
    };
    try {
      const operationalDateKey = getCostaRicaOperationalDateKey(
      closingForSubmit.closingDate,
      empresaForShiftResolution?.horarioApertura,
    );
    if (!operationalDateKey) {
      const reason = "No se pudo resolver el dia operativo del cierre.";
      showToast(
        reason,
        "error",
        6000,
      );
      await reportAttemptFailure({
        phase: "resolución del día operativo",
        outcome: "blocked",
        reason,
        userNotification: reason,
        technicalDetails: "OPERATIONAL_DATE_KEY_UNAVAILABLE",
      });
      return null;
    }
    const resolvesPendingNightDailyClosing = Boolean(
      pendingNightDailyClosing &&
      closingForSubmit.turno === "N" &&
      operationalDateKey === pendingNightDailyClosing.operationalDateKey &&
      Date.parse(closingForSubmit.closingDate) ===
        Date.parse(pendingNightDailyClosing.createdAt),
    );
    if (
      !editingDailyClosingId &&
      shouldValidateOpeningBeforeDailyClosing({
        isSuperAdminUser,
        solicitarApertura: empresaSolicitaApertura,
      }) &&
      !resolvesPendingNightDailyClosing
    ) {
      const openingValidation = await validateFondoGeneralOpeningRequirement({
        company,
        accountKey,
        solicitarApertura: empresaSolicitaApertura,
      });
      if (!openingValidation.allowed) {
        if (openingValidation.reason === "validation_failed") {
          showToast(openingValidation.message, "error", 7000);
          await reportAttemptFailure({
            phase: "validación de apertura",
            outcome: "blocked",
            reason: openingValidation.message,
            userNotification: openingValidation.message,
            technicalDetails: "OPENING_VALIDATION_FAILED",
          });
          return null;
        }
        const openingRequiredReason =
          "El cierre fue bloqueado porque falta registrar la apertura requerida.";
        try {
          const nowISO = await getAuthoritativeNowISO();
          const requiredWindow = isRegularUser
            ? await resolveRequiredCashOpeningWindow(nowISO)
            : null;
          setDailyClosingModalOpen(false);
          if (requiredWindow) {
            await openCashOpeningModalForNow(nowISO, requiredWindow);
          } else {
            setConfirmPhysicalCountOpen(true);
          }
        } catch (error) {
          console.error("[FG] Error validating opening before closing save:", error);
          const reason =
            "No se pudo validar la configuracion horaria. Cierre bloqueado.";
          showToast(reason, "error", 6000);
          await reportAttemptFailure({
            phase: "validación de apertura",
            outcome: "blocked",
            reason,
            userNotification: reason,
            technicalDetails:
              error instanceof Error ? error.message : String(error),
          });
          return null;
        }
        await reportAttemptFailure({
          phase: "validación de apertura",
          outcome: "blocked",
          reason: openingRequiredReason,
          userNotification: null,
          technicalDetails: "OPENING_REQUIRED_BEFORE_DAILY_CLOSING",
        });
        return null;
      }
    }
    const closingHasTurno =
      closingForSubmit.turno === "D" || closingForSubmit.turno === "N";
    if (!closingHasTurno && !closingForSubmit.sinTurno) {
      const reason = "Debe seleccionar el turno del cierre.";
      showToast(reason, "warning", 5000);
      await reportAttemptFailure({
        phase: "validación del turno",
        outcome: "blocked",
        reason,
        userNotification: reason,
        technicalDetails: "DAILY_CLOSING_SHIFT_REQUIRED",
      });
      return null;
    }

    let closingWithCierreManager: DailyClosingFormValues = closingForSubmit;
    if (
      closingHasTurno &&
      (!isSuperAdminUser || resolvesPendingNightDailyClosing)
    ) {
      let cierreFondoVentasForDailyClosing: Pick<FondoEntry, "manager"> | null =
        null;
      if (resolvesPendingNightDailyClosing && pendingNightDailyClosing) {
        let pendingCierreFondoVentas: FondoEntry | null = null;
        try {
          const normalizedCompany = String(company || "").trim();
          if (!normalizedCompany) {
            throw new Error("PENDING_CLOSING_COMPANY_REQUIRED");
          }
          const docId =
            MovimientosFondosService.buildCompanyMovementsKey(normalizedCompany);
          pendingCierreFondoVentas =
            await MovimientosFondosService.getMovementById<FondoEntry>(
              docId,
              pendingNightDailyClosing.movementId,
              "FondoGeneral",
            );
        } catch (error) {
          console.error(
            "[FG] Error validating the pending Fondo Ventas closing:",
            error,
          );
          const reason =
            "No se pudo validar el cierre Fondo Ventas N que originó el pendiente.";
          showToast(reason, "error", 7000);
          await reportAttemptFailure({
            phase: "validación del cierre Fondo Ventas pendiente",
            outcome: "blocked",
            reason,
            userNotification: reason,
            technicalDetails:
              error instanceof Error ? error.message : String(error),
          });
          return null;
        }
        const sourceOperationalDateKey = pendingCierreFondoVentas
          ? getCostaRicaOperationalDateKey(
              String(pendingCierreFondoVentas.createdAt || ""),
              empresaForShiftResolution?.horarioApertura,
            )
          : null;
        const sourcePending =
          pendingCierreFondoVentas?.pendingNightDailyClosing;
        if (
          !pendingCierreFondoVentas ||
          pendingCierreFondoVentas.turno !== "N" ||
          sourcePending?.movementId !== pendingNightDailyClosing.movementId ||
          sourcePending?.operationalDateKey !==
            pendingNightDailyClosing.operationalDateKey ||
          sourceOperationalDateKey !== operationalDateKey ||
          Date.parse(
            String(pendingCierreFondoVentas.createdAt || ""),
          ) !==
            Date.parse(pendingNightDailyClosing.createdAt)
        ) {
          const reason =
            "No se pudo validar el cierre Fondo Ventas N que originó el pendiente.";
          showToast(reason, "error", 7000);
          await reportAttemptFailure({
            phase: "validación del cierre Fondo Ventas pendiente",
            outcome: "blocked",
            reason,
            userNotification: reason,
            technicalDetails: "PENDING_FONDO_VENTAS_CLOSING_MISMATCH",
          });
          return null;
        }
        cierreFondoVentasForDailyClosing = pendingCierreFondoVentas;
      } else {
        cierreFondoVentasForDailyClosing =
          getCierreFondoVentasForDailyClosing(
            operationalDateKey,
            closingForSubmit.turno!,
          );
      }
      const cierreFondoVentasManager = String(
        cierreFondoVentasForDailyClosing?.manager || "",
      ).trim();
      if (!cierreFondoVentasManager) {
        const reason =
          "Debe existir un cierre fondo ventas con encargado para guardar el cierre diario.";
        showToast(reason, "warning", 6000);
        await reportAttemptFailure({
          phase: "resolución del encargado",
          outcome: "blocked",
          reason,
          userNotification: reason,
          technicalDetails: "FONDO_VENTAS_CLOSING_MANAGER_REQUIRED",
        });
        return null;
      }
      closingWithCierreManager = {
        ...closingForSubmit,
        manager: cierreFondoVentasManager,
      };
    }

    if (closingForSubmit.sinTurno && !closingForSubmit.manager.trim()) {
      const reason =
        "Debe indicar un encargado para guardar el cierre sin turno.";
      showToast(reason, "warning", 5000);
      await reportAttemptFailure({
        phase: "validación del encargado",
        outcome: "blocked",
        reason,
        userNotification: reason,
        technicalDetails: "DAILY_CLOSING_MANAGER_REQUIRED",
      });
      return null;
    }
    const dailyClosingMinutesAfterClose =
      closingHasTurno
        ? await resolveEffectiveClosingMinutesAfterEnd(
            closingForSubmit.closingDate,
            closingForSubmit.turno!,
            operationalDateKey,
          )
        : cierreFondoVentasMinutesAfterEnd;

    const savedRecord = await handleConfirmDailyClosingFn(closingWithCierreManager, {
      accountKey,
      activeOwnerId,
      beginDailyClosingsRequest,
      company,
      currentBalanceCRC,
      currentBalanceUSD,
      dailyClosingSubmitInProgressRef,
      dailyClosings,
      dailyClosingsRequestCountRef,
      editingDailyClosingId,
      finishDailyClosingsRequest,
      fondoEntries,
      formatToastWaitTime,
      horarioApertura: empresaForShiftResolution?.horarioApertura,
      horarioCierre: empresaForShiftResolution?.horarioCierre,
      isRegularUser,
      lastDailyClosingSavedAtRef,
      minutesAfterClose: dailyClosingMinutesAfterClose,
      authorizedOperationalDateKey: operationalDateKey,
      pendingNightDailyClosing: resolvesPendingNightDailyClosing
        ? pendingNightDailyClosing
        : null,
      unicoCierre: empresaUsesSingleClosing,
      requireSingleClosingReason:
        dailyClosingSingleReasonRequired &&
        !editingDailyClosingId &&
        !isSuperAdminUser &&
        !empresaUsesSingleClosing,
      systemVerificationEnabled: activeEmpresaForCompany?.verificacionSistemas !== false,
      solicitarApertura: empresaSolicitaApertura,
      loadedDailyClosingKeysRef,
      loadingDailyClosingKeysRef,
      ownerAdminEmail,
      persistMovementToFirestore,
      reportDailyClosingFailure: (failure) =>
        reportAttemptFailure(failure, closingWithCierreManager),
      setDailyClosingInitialValues,
      setDailyClosingModalOpen,
      setDailyClosings,
      setDailyClosingsHydrated,
      setEditingDailyClosingId,
      setFondoEntries,
      setLedgerSnapshot,
      setPendingCierreDeCaja,
      showToast,
      storageSnapshotRef,
      isCurrentLedgerContext,
      user,
    });
    if (savedRecord) {
      setDailyClosingSummaryRecord(savedRecord);
      setLatestMovementOverall({
        requiresOpening: empresaSolicitaApertura,
        accountId: "FondoGeneral",
      } as FondoEntry);
    }
      return savedRecord;
    } catch (error) {
      const reason =
        error instanceof Error
          ? error.message
          : typeof error === "string"
            ? error
            : "Error desconocido al preparar el cierre.";
      console.error("[CIERRE] Error inesperado antes de completar el cierre:", error);
      showToast(`Error al realizar el cierre: ${reason}`, "error", 10000);
      await reportAttemptFailure({
        phase: "preparación o ejecución del cierre",
        outcome: "blocked",
        reason,
        userNotification: `Error al realizar el cierre: ${reason}`,
        technicalDetails:
          error instanceof Error && error.stack ? error.stack : undefined,
      });
      return null;
    }
  };

  const validateBeforeMovementSubmitConfirm = useCallback(async () => {
    // Validar facturas adicionales (factura #2 en adelante) antes de abrir la confirmación.
    if (!editingEntryId && extraInvoices.length > 0 && invoiceDocType !== "FCR") {
      for (let index = 0; index < extraInvoices.length; index += 1) {
        const extra = extraInvoices[index];
        const invoiceNumberValid = /^[0-9]{1,4}$/.test(
          String(extra.invoiceNumber || "").trim(),
        );
        const amountValue = Number.parseFloat(
          String(extra.amount || "").replace(/\s/g, ""),
        );
        const amountValid = Number.isFinite(amountValue) && amountValue > 0;
        if (!invoiceNumberValid) {
          showToast(
            `Ingresa un número de factura válido (1-4 dígitos) en la factura #${index + 2}.`,
            "warning",
            5000,
          );
          return false;
        }
        if (!amountValid) {
          showToast(
            `Ingresa un monto válido en la factura #${index + 2}.`,
            "warning",
            5000,
          );
          return false;
        }
        const extraCreditNotesTotal = (extra.creditNotes ?? []).reduce(
          (sum, creditNote) =>
            sum + Math.max(0, Math.round((Number(creditNote.amount) || 0) * 100) / 100),
          0,
        );
        if (extraCreditNotesTotal > amountValue) {
          showToast(
            `Las notas de crédito de la factura #${index + 2} superan su monto.`,
            "warning",
            5000,
          );
          return false;
        }
      }
    }

    const selectedProviderData = movementProviders.find(
      (provider) => provider.code === selectedProvider,
    );
    const isCierreFondoVentasSelection =
      selectedProviderData?.name?.toUpperCase() ===
        CIERRE_FONDO_VENTAS_PROVIDER_NAME ||
      String(selectedProvider || "").trim().toUpperCase() ===
        CIERRE_FONDO_VENTAS_PROVIDER_NAME;

    if (
      !isCierreFondoVentasSelection ||
      editingEntryId ||
      !activeEmpresaForCompany
    ) {
      return true;
    }

    if (canBypassClosingWindows && cierreFondoVentasTurnoSelection === "") {
      showToast("Debe seleccionar Turno D, Turno N o Sin turno.", "warning", 5000);
      return false;
    }
    if (canBypassClosingWindows) {
      return true;
    }

    try {
      const nowISO = await getAuthoritativeNowISO();
      const normalizedCompany = (company || "").trim();
      const companyKeysToTry = (() => {
        const set = new Set<string>();
        if (normalizedCompany) set.add(normalizedCompany);
        [activeEmpresaForCompany?.name, activeEmpresaForCompany?.ubicacion, activeEmpresaForCompany?.id]
          .map((v) =>
            typeof v === "string" ? v.trim() : String(v || "").trim(),
          )
          .filter(Boolean)
          .forEach((v) => set.add(v));
        return Array.from(set);
      })();

      const parts = new Intl.DateTimeFormat("en-US", {
        timeZone: "America/Costa_Rica",
        year: "numeric",
        month: "2-digit",
      }).formatToParts(new Date(nowISO));
      const year = Number(parts.find((p) => p.type === "year")?.value);
      const month1 = Number(parts.find((p) => p.type === "month")?.value);
      const month0 = Math.max(0, Math.min(11, month1 - 1));

      if (
        companyKeysToTry.length === 0 ||
        !Number.isFinite(year) ||
        !Number.isFinite(month1)
      ) {
        return true;
      }

      const schedulesLists = await Promise.all(
        companyKeysToTry.map((key) =>
          getFGMonthlySchedulesCached(key, year, month0),
        ),
      );
      const monthSchedules = schedulesLists.flat();
      const timing = getControlHorarioShiftTiming({
        nowISO,
        empresa: activeEmpresaForCompany,
        monthSchedules,
        closingMovements: fondoEntries,
        providers: movementProviders,
      });

      const nowMs = new Date(nowISO).getTime();
      const operationalDateKey = getCostaRicaOperationalDateKey(
        nowISO,
        empresaForShiftResolution?.horarioApertura,
      );
      const effectiveNightMinutesAfterEnd =
        await resolveEffectiveClosingMinutesAfterEnd(
          nowISO,
          "N",
          operationalDateKey,
        );
      const hasRecentDayClosing = fondoEntries.some((entry) => {
        const createdAt = String(entry.createdAt || "");
        const createdAtMs = new Date(createdAt).getTime();
        const ageMs = nowMs - createdAtMs;
        return (
          isCierreFondoVentasMovement(entry) &&
          Number.isFinite(createdAtMs) &&
          ageMs >= 0 &&
          ageMs <= 24 * 60 * 60 * 1000 &&
          !isWithinFondoVentasNightClosingWindow({
            nowISO: createdAt,
            horarioCierre: empresaForShiftResolution?.horarioCierre,
            minutesBeforeEnd:
              activeEmpresaForCompany.cierreFondoVentasMinutesBeforeEnd ??
              CIERRE_FONDO_VENTAS_MINUTES_BEFORE_END,
            minutesAfterEnd:
              activeEmpresaForCompany.cierreFondoVentasMinutesAfterEnd ??
              CIERRE_FONDO_VENTAS_MINUTES_AFTER_END,
          })
        );
      });
      const isInNightClosingWindow = isWithinFondoVentasNightClosingWindow({
        nowISO,
        horarioCierre: empresaForShiftResolution?.horarioCierre,
        minutesBeforeEnd:
          activeEmpresaForCompany.cierreFondoVentasMinutesBeforeEnd ??
          CIERRE_FONDO_VENTAS_MINUTES_BEFORE_END,
        minutesAfterEnd: effectiveNightMinutesAfterEnd,
      });
      const isPostCloseGraceOnNextDay =
        isFondoVentasPostCloseGraceOnNextDay({
          nowISO,
          horarioCierre: empresaForShiftResolution?.horarioCierre,
          minutesAfterEnd: effectiveNightMinutesAfterEnd,
        });

      if (timing.withinHorario) {
        const normalizeMin = (value: number) => ((value % 1440) + 1440) % 1440;
        const addMinutes = (value: number, delta: number) =>
          normalizeMin(value + delta);
        const nowMin = normalizeMin(timing.currentMin);
        const nightEndMin = normalizeMin(timing.closeMin);
        const nightWindowStartMin = addMinutes(
          nightEndMin,
          -(
            activeEmpresaForCompany.cierreFondoVentasMinutesBeforeEnd ??
            CIERRE_FONDO_VENTAS_MINUTES_BEFORE_END
          ),
        );
        const nightWindowEndMin = addMinutes(
          nightEndMin,
          effectiveNightMinutesAfterEnd + 1,
        );
        const isWithinWindow =
          nightWindowStartMin <= nightWindowEndMin
            ? nowMin >= nightWindowStartMin && nowMin < nightWindowEndMin
            : nowMin >= nightWindowStartMin || nowMin < nightWindowEndMin;

        if (
          !canBypassClosingWindows &&
          isWithinWindow &&
          !isPostCloseGraceOnNextDay &&
          !hasRecentDayClosing &&
          !empresaUsesSingleClosing
        ) {
          const singleClosingReason = getSingleClosingReasonFromNotes(notes);
          if (!validateSingleClosingReason(singleClosingReason).valid) {
            showToast(
              SINGLE_CLOSING_REASON_INVALID_MESSAGE,
              "warning",
              6000,
            );
            return false;
          }
        }
      } else if (
        !canBypassClosingWindows &&
        isInNightClosingWindow &&
        !isPostCloseGraceOnNextDay &&
        !hasRecentDayClosing &&
        !empresaUsesSingleClosing
      ) {
        const singleClosingReason = getSingleClosingReasonFromNotes(notes);
        if (!validateSingleClosingReason(singleClosingReason).valid) {
          showToast(
            SINGLE_CLOSING_REASON_INVALID_MESSAGE,
            "warning",
            6000,
          );
          return false;
        }
      }
    } catch (err) {
      console.error("[FG] Error validating single-closing reason before confirm:", err);
    }

    return true;
  }, [
    movementProviders,
    selectedProvider,
    editingEntryId,
    activeEmpresaForCompany,
    company,
    getFGMonthlySchedulesCached,
    fondoEntries,
    canBypassClosingWindows,
    cierreFondoVentasTurnoSelection,
    notes,
    resolveEffectiveClosingMinutesAfterEnd,
    showToast,
    isCierreFondoVentasMovement,
    extraInvoices,
    invoiceDocType,
  ]);

  const handleAdminCompanyChange = useCallback(
    (value: string) => {
      if (!canSelectCompany) return;
      const previousValue = adminCompany;
      setAdminCompany(value);
      try {
        localStorage.setItem(SHARED_COMPANY_STORAGE_KEY, value);
        // Disparar evento de storage manualmente para sincronizar dentro de la misma ventana
        window.dispatchEvent(
          new StorageEvent("storage", {
            key: SHARED_COMPANY_STORAGE_KEY,
            newValue: value,
            oldValue: previousValue,
            storageArea: localStorage,
          }),
        );
      } catch (error) {
        console.error("Error saving selected company to localStorage:", error);
      }
      setLatestMovementOverall(null);
      setLatestMovementOverallLoaded(false);
      resetStateForCompanyChange({
        mode,
        keepFiltersAcrossCompanies,
        setEntriesHydrated,
        setHydratedCompany,
        setFondoEntries,
        storageSnapshotRef,
        setInitialAmount,
        setInitialAmountUSD,
        setDailyClosingsHydrated,
        setDailyClosings,
        setDailyClosingsRefreshing,
        dailyClosingsRequestCountRef,
        loadedDailyClosingKeysRef,
        loadingDailyClosingKeysRef,
        setCurrencyEnabled,
        setMovementModalOpen,
        resetFondoForm,
        setMovementAutoCloseLocked,
        setSelectedProvider,
        setFilterProviderCode,
        setFilterPaymentType,
        setFilterEditedOnly,
        setSearchQuery,
        setFromFilter,
        setToFilter,
        setQuickRange,
        setPageIndex,
      });
      if (!keepFiltersAcrossCompanies) {
        setNotesSearchQuery("");
        resetAppliedSearchFilters();
      }
    },
    [
      canSelectCompany,
      mode,
      resetFondoForm,
      adminCompany,
      keepFiltersAcrossCompanies,
    ],
  );

  // Escuchar cambios de empresa desde ProviderSection (sincronización bidireccional)
  useEffect(() => {
    if (!canSelectCompany) return;

    const handleStorageChange = (event: StorageEvent) => {
      if (
        event.key === SHARED_COMPANY_STORAGE_KEY &&
        event.newValue &&
        event.newValue !== adminCompany
      ) {
        setAdminCompany(event.newValue);
        // Reset state when company changes from external source
        resetStateForCompanyChange({
          mode,
          keepFiltersAcrossCompanies,
          setEntriesHydrated,
          setHydratedCompany,
          setFondoEntries,
          storageSnapshotRef,
          setInitialAmount,
          setInitialAmountUSD,
          setDailyClosingsHydrated,
          setDailyClosings,
          setDailyClosingsRefreshing,
          dailyClosingsRequestCountRef,
          loadedDailyClosingKeysRef,
          loadingDailyClosingKeysRef,
          setCurrencyEnabled,
          setMovementModalOpen,
          resetFondoForm,
          setMovementAutoCloseLocked,
          setSelectedProvider,
          setFilterProviderCode,
          setFilterPaymentType,
          setFilterEditedOnly,
          setSearchQuery,
          setFromFilter,
          setToFilter,
          setQuickRange,
          setPageIndex,
        });
        if (!keepFiltersAcrossCompanies) {
          setNotesSearchQuery("");
          resetAppliedSearchFilters();
        }
      }
    };

    window.addEventListener("storage", handleStorageChange);
    return () => window.removeEventListener("storage", handleStorageChange);
  }, [
    canSelectCompany,
    adminCompany,
    mode,
    resetFondoForm,
    keepFiltersAcrossCompanies,
  ]);

  const handleFondoKeyDown = (
    event: React.KeyboardEvent<HTMLInputElement | HTMLSelectElement>,
  ) => {
    if (event.key === "Enter") {
      event.preventDefault();
      handleSubmitFondo();
    }
  };

  const closingsAreLoading =
    accountKey === "FondoGeneral" &&
    dailyClosingHistoryOpen &&
    (!dailyClosingsHydrated || dailyClosingsRefreshing);

  const isFondoMovementsLoading = useMemo(() => {
    return Boolean(company) && (!entriesHydrated || movementsLoading);
  }, [company, entriesHydrated, movementsLoading]);

  // Keep superadmin totals collapsed by default per-day.
  useEffect(() => {
    if (!isSuperAdminUser) return;
    if (!isSingleDayFilter) {
      setSuperAdminTotalsOpen(false);
      return;
    }
    setSuperAdminTotalsOpen(false);
  }, [isSuperAdminUser, isSingleDayFilter, effectiveFromFilter]);

  const totalsByCurrency = useMemo(
    () => calculateFondoTotalsByCurrency(filteredEntries),
    [filteredEntries],
  );
  const todayRoundingSummary = useMemo(
    () => calculateFondoGeneralDailyRounding(fondoEntries, todayKey),
    [fondoEntries, todayKey],
  );

  const getCompanyKey = useCallback(
    (emp: Empresas) =>
      String(emp?.name || emp?.ubicacion || emp?.id || "").trim(),
    [],
  );

  const getCompanyLabel = useCallback(
    (emp: Empresas) => {
      const name = String(emp?.name || "").trim();
      const ubicacion = String(emp?.ubicacion || "").trim();
      const key = getCompanyKey(emp);

      if (!name && !ubicacion) return key || "Sin nombre";
      if (!ubicacion) return name || key || "Sin nombre";
      if (!name) return ubicacion || key || "Sin nombre";

      const nameLower = name.toLowerCase();
      const ubicLower = ubicacion.toLowerCase();

      if (nameLower === ubicLower) return name;

      let baseName = name;
      if (nameLower.includes(ubicLower)) {
        const escaped = ubicacion.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
        baseName = name
          .replace(new RegExp(escaped, "ig"), " ")
          .replace(/\s{2,}/g, " ")
          .trim();
      }

      return `${ubicacion} - ${baseName || name}`;
    },
    [getCompanyKey],
  );

  const companySelectId = `fg-company-select-${namespace}`;
  const showCompanySelector =
    canSelectCompany &&
    (ownerCompaniesLoading ||
      sortedOwnerCompanies.length > 0 ||
      !!ownerCompaniesError);
  const currentCompanyLabel = useMemo(() => {
    const selected = String(company || "").trim();
    if (!selected) return "Sin empresa seleccionada";

    const match = sortedOwnerCompanies.find(
      (emp) => getCompanyKey(emp) === selected,
    );
    return match ? getCompanyLabel(match).split(" - ")[0] : selected;
  }, [company, sortedOwnerCompanies, getCompanyKey, getCompanyLabel]);
  const companySelectorContent = useMemo(() => {
    if (!showCompanySelector) return null;

    return (
      <CompanySelectorContent
        company={company}
        companySelectId={companySelectId}
        currentCompanyLabel={currentCompanyLabel}
        getCompanyKey={getCompanyKey}
        getCompanyLabel={getCompanyLabel}
        handleAdminCompanyChange={handleAdminCompanyChange}
        ownerCompaniesError={ownerCompaniesError}
        ownerCompaniesLoading={ownerCompaniesLoading}
        sortedOwnerCompanies={sortedOwnerCompanies}
      />
    );
  }, [
    showCompanySelector,
    currentCompanyLabel,
    ownerCompaniesError,
    companySelectId,
    company,
    ownerCompaniesLoading,
    sortedOwnerCompanies,
    handleAdminCompanyChange,
    getCompanyKey,
    getCompanyLabel,
  ]);

  useEffect(() => {
    if (!onCompanySelectorChange) return;
    if (companySelectorPlacement === "external") {
      onCompanySelectorChange(companySelectorContent);
      return () => onCompanySelectorChange(null);
    }
    onCompanySelectorChange(null);
  }, [
    companySelectorPlacement,
    companySelectorContent,
    onCompanySelectorChange,
  ]);

  if (authLoading) {
    return (
      <div id={id} className="mt-6">
        <div className="p-6 bg-[var(--card-bg)] border border-[var(--input-border)] rounded text-center">
          <p className="text-[var(--muted-foreground)]">Cargando permisos...</p>
        </div>
      </div>
    );
  }

  if (!canAccessSection) {
    return (
      <div id={id} className="mt-6">
        <AccessRestrictedMessage
          description={`No tienes permisos para acceder a ${namespaceDescription}.`}
        />
      </div>
    );
  }

  if (!fondoTypesLoaded) {
    return (
      <div
        id={id}
        className="mt-6 grid min-h-[240px] w-full self-stretch place-items-center"
      >
        <div className="mx-auto w-full max-w-md p-8 bg-[var(--card-bg)] border border-[var(--input-border)] rounded text-center space-y-3">
          <div className="flex justify-center">
            <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-[var(--accent)]"></div>
          </div>
          <p className="text-[var(--muted-foreground)]">
            Cargando tipos de movimientos...
          </p>
          <p className="text-xs text-[var(--muted-foreground)]">
            Esto solo ocurre la primera vez
          </p>
        </div>
      </div>
    );
  }

  return (
    <div
      id={id}
      className="mt-3 sm:mt-4 lg:mt-6
      mx-auto
      flex h-full min-h-0 w-full flex-1 flex-col
      space-y-3 sm:space-y-4 lg:space-y-6
      px-0"
    >
      {companySelectorPlacement === "content" && companySelectorContent && (
        <div className="w-full rounded-lg border border-[var(--input-border)] bg-[var(--card-bg)]/70 p-3 sm:p-4">
          {companySelectorContent}
        </div>
      )}

      <FondoFiltersToolbar
        filterProviderCode={filterProviderCode}
        setFilterProviderCode={setFilterProviderCode}
        setProviderFilter={setProviderFilter}
        providerSearchInput={providerSearchInput}
        setProviderSearchInput={setProviderSearchInput}
        isProviderDropdownOpen={isProviderDropdownOpen}
        setIsProviderDropdownOpen={setIsProviderDropdownOpen}
        movementProvidersLoading={movementProvidersLoading}
        filteredProvidersForFilter={filteredProvidersForFilter}
        filterPaymentType={filterPaymentType}
        setFilterPaymentType={setFilterPaymentType}
        setTypeFilter={setTypeFilter}
        typeSearchInput={typeSearchInput}
        setTypeSearchInput={setTypeSearchInput}
        isTypeDropdownOpen={isTypeDropdownOpen}
        setIsTypeDropdownOpen={setIsTypeDropdownOpen}
        searchQuery={searchQuery}
        setSearchQuery={setSearchQuery}
        notesSearchQuery={notesSearchQuery}
        setNotesSearchQuery={setNotesSearchQuery}
        filtersDropdownRef={filtersDropdownRef}
        filtersDropdownOpen={filtersDropdownOpen}
        setFiltersDropdownOpen={setFiltersDropdownOpen}
        showPendingClosingCreditInvoices={showPendingClosingCreditInvoices}
        setShowPendingClosingCreditInvoices={
          setShowPendingClosingCreditInvoices
        }
        filterEditedOnly={filterEditedOnly}
        setFilterEditedOnly={setFilterEditedOnly}
        quickRange={quickRange}
        todayKey={todayKey}
        fromFilter={fromFilter}
        setFromFilter={setFromFilter}
        toFilter={toFilter}
        setToFilter={setToFilter}
        calendarFromOpen={calendarFromOpen}
        setCalendarFromOpen={setCalendarFromOpen}
        calendarToOpen={calendarToOpen}
        setCalendarToOpen={setCalendarToOpen}
        calendarFromMonth={calendarFromMonth}
        setCalendarFromMonth={setCalendarFromMonth}
        calendarToMonth={calendarToMonth}
        setCalendarToMonth={setCalendarToMonth}
        formatKeyToDisplay={formatKeyToDisplay}
        setQuickRange={setQuickRange}
        setPageSize={setPageSize}
        setPageIndex={setPageIndex}
        fromCalendarRef={fromCalendarRef}
        toCalendarRef={toCalendarRef}
        fromButtonRef={fromButtonRef}
        toButtonRef={toButtonRef}
        accountKey={accountKey}
        isCajaNegra={isCajaNegra}
        setDailyClosingHistoryRange={setDailyClosingHistoryRange}
        setDailyClosingHistoryOpen={setDailyClosingHistoryOpen}
        closingsAreLoading={closingsAreLoading}
        pendingCierreDeCaja={pendingCierreDeCaja}
        dailyClosingOpening={dailyClosingOpening}
        createMovementOpening={createMovementOpening}
        handleOpenDailyClosing={handleOpenDailyClosing}
        handleOpenCreateMovement={handleOpenCreateMovement}
        entriesHydrated={entriesHydrated}
        refreshMovements={handleRefreshMovements}
        movementsRefreshing={movementsRefreshing}
        searchingMovements={movementsLoading}
        showSearchButton={showMovementSearchButton}
        onSearch={handleApplyMovementSearch}
        resetAppliedSearchFilters={resetAppliedSearchFilters}
        onQuickRangeResolved={handleQuickMovementRangeResolved}
      />

      {!authLoading && !company && (
        <p className="text-sm text-[var(--muted-foreground)] mb-4">
          {canSelectCompany
            ? "Selecciona una empresa para continuar."
            : "Tu usuario no tiene una empresa asociada; registra una empresa para continuar."}
        </p>
      )}

      {providersError && (
        <div className="mb-4 text-sm text-red-500">
          {/false for '|missing or insufficient permissions/i.test(
            providersError,
          )
            ? "No se pudieron cargar los proveedores. Intenta de nuevo."
            : providersError}
        </div>
      )}
      {fondoTypesError && (
        <div className="mb-4 flex items-center gap-3 text-sm text-amber-300">
          <span>{fondoTypesError}</span>
          <button
            type="button"
            onClick={() => void retryFondoTypes()}
            className="rounded border border-amber-400/40 px-2 py-1 text-xs font-semibold hover:bg-amber-500/10"
          >
            Reintentar tipos
          </button>
        </div>
      )}
      {movementLoadError && (
        <div className="mb-4 flex items-center gap-3 text-sm text-amber-300">
          <span>{movementLoadError.message}</span>
          <button
            type="button"
            onClick={() => void retryMovements()}
            className="rounded border border-amber-400/40 px-2 py-1 text-xs font-semibold hover:bg-amber-500/10"
          >
            Reintentar movimientos
          </button>
        </div>
      )}

      {movementModalOpen && (
      <MovementDrawer
        open={movementModalOpen}
        onClose={closeMovementModal}
        editingEntry={editingEntry}
        movementAutoCloseLocked={movementAutoCloseLocked}
        onToggleMovementAutoCloseLocked={() =>
          setMovementAutoCloseLocked((prev) => !prev)
        }
        beforeConfirmSubmit={validateBeforeMovementSubmitConfirm}
        onCashCounterUpdateError={() =>
          showToast(
            "El movimiento se guardó, pero el contador de Fondo General no pudo actualizarse. Revísalo antes del siguiente pago.",
            "warning",
            7000,
          )
        }
        onCashCounterManualUpdate={(changeRequired, suggestedAmount) =>
          showToast(
            changeRequired
              ? `Movimiento guardado. Faltan cambiar ₡${changeRequired.toLocaleString("es-CR")}. Recomendación: entregar ₡${suggestedAmount?.toLocaleString("es-CR") ?? "0"} en billetes y completar el cambio en el contador.`
              : "Movimiento guardado. Actualización manual del contador requerida.",
            "warning",
            7000,
          )
        }
        selectedProvider={selectedProvider}
        onProviderChange={handleProviderChange}
        providers={filteredProvidersForMovement}
        providersLoading={movementProvidersLoading}
        isProviderSelectDisabled={
          isProviderSelectDisabled ||
          isEditingCierreFondoVentas ||
          isEditingPaidFcrMovement
        }
        providerDisabledTooltip={
          isEditingPaidFcrMovement
            ? "Solo se puede editar el monto y la observacion de un pago FCR"
            : isEditingCierreFondoVentas
            ? 'No se puede cambiar el proveedor de un movimiento "CIERRE FONDO VENTAS"'
            : undefined
        }
        selectedProviderExists={selectedProviderExists}
        invoiceNumber={invoiceNumber}
        onInvoiceNumberChange={handleInvoiceNumberChange}
        extraInvoices={extraInvoices}
        onExtraInvoicesChange={setExtraInvoices}
        invoiceDocType={invoiceDocType}
        onInvoiceDocTypeChange={setInvoiceDocType}
        allowCreditInvoiceOption={Boolean(
          editingEntryId && invoiceDocType === "FCR",
        )}
        lockInvoiceDocTypeToContado={isInvoiceDocTypeLockedToContado}
        invoiceValid={invoiceValid}
        invoiceDisabled={invoiceDisabled || isEditingPaidFcrMovement}
        paymentType={paymentType}
        isEgreso={isEgreso}
        isIngreso={isIngreso}
        egreso={egreso}
        onEgresoChange={handleEgresoChange}
        egresoBorderClass={egresoBorderClass}
        ingreso={ingreso}
        onIngresoChange={handleIngresoChange}
        ingresoBorderClass={ingresoBorderClass}
        notes={notes}
        onNotesChange={handleNotesChange}
        manager={manager}
        onManagerChange={(value) => {
          if (!isSessionLockedAlternativeFund) {
            handleManagerChange(value);
          }
        }}
        manager2={manager2}
        onManager2Change={handleManager2Change}
        accountKey={accountKey}
        showManager2={false}
        managerSelectDisabled={managerSelectDisabled || isEditingPaidFcrMovement}
        manager2SelectDisabled={
          !company || managerOptionsLoading || employeeOptions.length === 0
        }
        employeeOptions={employeeOptions}
        employeesLoading={managerOptionsLoading}
        editingEntryId={editingEntryId}
        onCancelEditing={cancelEditing}
        onSubmit={handleSubmitFondo}
        isSubmitDisabled={isSubmitDisabled}
        isSaving={isSaving}
        movementCooldownRemainingMs={movementCooldownRemainingMs}
        movementCooldownDurationMs={fondoMovementCooldownMs}
        onFieldKeyDown={handleFondoKeyDown}
        currency={movementCurrency}
        onCurrencyChange={(c) => setMovementCurrency(c)}
        currencySelectDisabled={isEditingPaidFcrMovement}
        currencyEnabled={currencyEnabled}
        providerError={providerError}
        invoiceError={invoiceError}
        amountError={amountError}
        managerError={managerError}
        manager2Error={manager2Error}
        showClosingTurnoSelector={showCierreFondoVentasTurnoSelector}
        closingTurnoSelection={cierreFondoVentasTurnoSelection}
        onClosingTurnoSelectionChange={setCierreFondoVentasTurnoSelection}
        pendingCreditNotesCount={selectedProviderPendingNcCount}
        pendingCreditInvoicesCount={
          isEditingPaidFcrMovement
            ? 0
            : selectedProviderPendingPaymentAlert?.count ?? 0
        }
        pendingCreditInvoicesBalanceLabel={
          !isEditingPaidFcrMovement && selectedProviderPendingPaymentAlert
            ? [
                selectedProviderPendingPaymentAlert.crc > 0
                  ? formatByCurrency(
                      "CRC",
                      selectedProviderPendingPaymentAlert.crc,
                    )
                  : "",
                selectedProviderPendingPaymentAlert.usd > 0
                  ? formatByCurrency(
                      "USD",
                      selectedProviderPendingPaymentAlert.usd,
                    )
                  : "",
              ]
                .filter(Boolean)
                .join(" / ")
            : ""
        }
        pendingCreditInvoices={
          isEditingPaidFcrMovement ? [] : selectedProviderPendingCreditInvoices
        }
        onSelectPendingCreditInvoice={handleMovementCreditInvoiceSelect}
        pendingCreditNotes={movementPendingCreditNotes}
        selectedCreditNoteIds={selectedAppliedCreditNoteIds}
        onToggleCreditNote={(id) => {
          const note = movementPendingCreditNotes.find((item) => item.id === id);
          if (
            note &&
            Math.max(0, Math.trunc(Number(note.balanceDue || note.amount) || 0)) === 0
          ) {
            setPendingZeroAmountCreditNoteModalOpen(true);
            return;
          }
          setSelectedAppliedCreditNoteIds((prev) =>
            prev.includes(id)
              ? prev.filter((item) => item !== id)
              : [...prev, id],
          );
        }}
        creditNotesAppliedTotal={creditNotesAppliedTotal}
        amountPayment={computedAmountPayment}
        roundUpToThousand={roundUpInvoicePayment}
        onRoundUpToThousandChange={setRoundUpInvoicePayment}
        roundUpMainInvoicePayment={roundUpMainInvoicePayment}
        onRoundUpMainInvoicePaymentChange={setRoundUpMainInvoicePayment}
        roundUpTotalToThousand={roundUpTotalToThousand}
        onRoundUpTotalToThousandChange={setRoundUpTotalToThousand}
        onAddManualCreditNote={(extraInvoiceIndex) => {
          void openManualCreditNoteModal(extraInvoiceIndex);
        }}
        onRemoveExtraInvoiceCreditNote={removeExtraInvoiceCreditNote}
        balanceCRC={currentBalanceCRC}
        balanceUSD={currentBalanceUSD}
        isCompraInventarioProvider={isCompraInventarioProvider}
        closingTimeRequest={{
          visible: Boolean(closingTimeRequest),
          label: closingTimeRequest
            ? closingTimeRequest.kind === "anticipado"
              ? `Solicitar tiempo anticipado para cierre ${closingTimeRequest.turno}`
              : `Solicitar tiempo extra ${closingTimeRequest.turno}`
            : "Solicitar tiempo",
          disabled: closingTimeRequestSaving,
          onClick: () => {
            void handleRequestClosingTimeExtension();
          },
        }}
        pendingMovementQueueCount={movementQueueItems.length}
        onOpenPendingMovementQueue={() => {
          setMovementQueueModalOpen(true);
          void refreshMovementQueue();
        }}
        onQueueCurrentMovement={() => {
          void handleQueueCurrentMovement();
        }}
        isQueueCurrentMovementDisabled={!movementQueueScopeKey}
        isQueueCurrentMovementSaving={movementQueueSaving}
      />
      )}

      {movementQueueModalOpen && (
      <PendingMovementQueueModal
        open={movementQueueModalOpen}
        items={movementQueueItems}
        loading={movementQueueLoading}
        deletingId={movementQueueDeletingId}
        onClose={() => setMovementQueueModalOpen(false)}
        onLoad={handleLoadMovementQueueItem}
        onDelete={handleDeleteMovementQueueItem}
      />
      )}

      {manualCreditNoteOpen && (
      <ManualCreditNoteDrawer
        open={manualCreditNoteOpen}
        error={manualCreditNoteError}
        target={manualCreditNoteTarget}
        invoiceNumber={manualCreditNoteInvoiceNumber}
        amount={manualCreditNoteAmount}
        observation={manualCreditNoteObservation}
        saving={manualCreditNoteSaving}
        providersMap={providersMap}
        formatByCurrency={formatByCurrency}
        onClose={closeManualCreditNoteModal}
        onInvoiceNumberChange={setManualCreditNoteInvoiceNumber}
        onAmountChange={setManualCreditNoteAmount}
        onObservationChange={setManualCreditNoteObservation}
        onSubmit={() => {
          void handleSaveManualCreditNote();
        }}
      />
      )}

      {!isCajaNegra &&
        !movementProvidersLoading &&
        movementProviders.length === 0 &&
        company && (
          <p className="text-sm text-[var(--muted-foreground)] mt-3">
            Registra un proveedor para poder asociarlo a los movimientos del
            fondo.
          </p>
        )}

      {!isSuperAdminUser &&
        !managerOptionsLoading &&
        employeeOptions.length === 0 &&
        company && (
          <p className="text-sm text-[var(--muted-foreground)] mt-2">
            La empresa no tiene empleados registrados; agrega empleados para
            seleccionar un encargado.
          </p>
        )}

      <div className="mt-6 grid grid-cols-1 gap-4 xl:grid-cols-[minmax(0,1fr)_300px]">
        <div className="min-w-0">
          {fondoEntries.length === 0 && !showPendingClosingCreditInvoices ? (
            isFondoMovementsLoading ? (
              <FondoMovementsSkeleton />
            ) : (
              <div className="flex min-h-[180px] flex-col items-center justify-center rounded-lg border border-dashed border-[var(--input-border)] bg-[var(--card-bg)]/60 px-4 py-6 text-center">
                <div className="mb-3 flex h-10 w-10 items-center justify-center rounded border border-[var(--input-border)] bg-[var(--muted)]/20 text-[var(--muted-foreground)]">
                  <FileText className="h-5 w-5" />
                </div>
                <p className="text-sm font-medium text-[var(--foreground)]">
                  No hay movimientos aun.
                </p>
                <p className="mt-1 text-xs text-[var(--muted-foreground)]">
                  Los registros apareceran aqui cuando se agregue el primer
                  movimiento.
                </p>
              </div>
            )
          ) : (
            <div className="relative overflow-hidden rounded-lg border border-[var(--input-border)] bg-[var(--card-bg)]/80 text-white shadow-sm">
              {isFondoMovementsLoading && (
                <div className="absolute inset-0 z-30 flex items-center justify-center bg-[#020617]/35 backdrop-blur-sm">
                  <div className="flex min-w-[210px] flex-col items-center rounded-lg border border-cyan-400/25 bg-[#0d1117]/85 px-5 py-4 text-center shadow-2xl shadow-black/40">
                    <div className="relative flex h-12 w-12 items-center justify-center">
                      <div className="absolute inset-0 animate-ping rounded-full bg-cyan-400/20" />
                      <div className="relative flex h-12 w-12 items-center justify-center rounded-full border border-cyan-400/30 bg-cyan-500/10">
                        <Loader2 className="h-6 w-6 animate-spin text-cyan-200" />
                      </div>
                    </div>
                    <p className="mt-3 text-sm font-semibold text-cyan-50">
                      Actualizando movimientos
                    </p>
                    <p className="mt-1 text-xs text-cyan-100/60">
                      Aplicando filtros y fechas
                    </p>
                  </div>
                </div>
              )}
              <div className="flex flex-col gap-4 border-b border-[var(--input-border)] px-4 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-5">
                <div>
                  <h2 className="text-xl font-semibold tracking-tight text-[var(--foreground)]">
                    Movimientos ({filteredEntries.length})
                  </h2>
                  <p className="mt-1 text-sm text-[var(--muted-foreground)]">
                    Mostrando {pageRange.from}-{pageRange.to} de{" "}
                    {filteredEntries.length}
                  </p>
                </div>
                <div className="flex w-full flex-col gap-3 sm:w-auto sm:flex-row sm:items-center sm:gap-2">
                  <div className="flex w-full items-center gap-2 sm:w-auto">
                    <span className="text-xs font-semibold uppercase tracking-wide">
                      Mostrar
                    </span>
                    <select
                      value={
                        pageSize === "all"
                          ? "all"
                          : pageSize === "daily"
                            ? "daily"
                            : String(pageSize)
                      }
                      onChange={(e) => {
                        const v = e.target.value;
                        if (v === "all") setPageSize("all");
                        else if (v === "daily") setPageSize("daily");
                        else setPageSize(Number.parseInt(v, 10) || 10);
                      }}
                      className="h-11 min-w-0 flex-1 rounded border border-[var(--input-border)] bg-[var(--card-bg)] px-3 text-xs text-[var(--foreground)] outline-none transition-colors hover:border-[var(--accent)]/60 sm:flex-initial"
                    >
                      <option value="daily">Diariamente</option>
                      <option value="5">5</option>
                      <option value="10">10</option>
                      <option value="15">15</option>
                      <option value="all">Todos</option>
                    </select>
                  </div>
                  <div className="flex w-full flex-col items-stretch gap-2 sm:w-auto sm:flex-row sm:items-center">
                    <div className="flex flex-col items-stretch gap-2 text-[var(--muted-foreground)] sm:flex-row sm:items-center sm:gap-3">
                      <label className="flex min-h-11 cursor-pointer items-center gap-2 rounded border border-cyan-700/35 bg-cyan-950/25 px-3 py-2 transition-colors hover:border-cyan-500/45">
                        <input
                          aria-label="Recordar filtros"
                          title="Recordar filtros"
                          className="h-4 w-4 cursor-pointer accent-[var(--accent)]"
                          type="checkbox"
                          checked={rememberFilters}
                          onChange={(e) => setRememberFilters(e.target.checked)}
                        />
                        <span className="whitespace-nowrap text-xs">
                          Recordar ajustes
                        </span>
                      </label>
                      {isAdminUser && (
                        <label className="flex min-h-11 cursor-pointer items-center gap-2 rounded border border-cyan-700/35 bg-cyan-950/25 px-3 py-2 transition-colors hover:border-cyan-500/45">
                          <input
                            aria-label="Mantener filtros entre empresas"
                            title="Mantener filtros entre empresas"
                            className="h-4 w-4 cursor-pointer accent-[var(--accent)]"
                            type="checkbox"
                            checked={keepFiltersAcrossCompanies}
                            onChange={(e) =>
                              setKeepFiltersAcrossCompanies(e.target.checked)
                            }
                          />
                          <span className="whitespace-nowrap text-xs">
                            Mantener entre empresas
                          </span>
                        </label>
                      )}
                    </div>
                    <div className="flex w-full items-center gap-2 sm:w-auto">
                      <button
                        type="button"
                        onClick={handlePrevPage}
                        disabled={disablePrevButton}
                        className="h-11 min-w-11 flex-1 rounded border border-[var(--input-border)] px-3 text-xs font-medium transition-colors hover:border-[var(--accent)] hover:bg-[var(--muted)] disabled:cursor-not-allowed disabled:opacity-45 sm:flex-initial"
                      >
                        Ant
                      </button>
                      <div className="flex min-h-11 min-w-0 flex-1 items-center justify-center rounded border border-cyan-700/35 bg-cyan-950/25 px-2 py-2 text-[10px] font-medium text-[var(--foreground)] whitespace-nowrap sm:min-w-24 sm:flex-initial sm:text-xs">
                        {isDailyMode
                          ? formatGroupLabel(currentDailyKey)
                          : `${Math.min(pageIndex + 1, totalPages)}/${totalPages}`}
                      </div>
                      <button
                        type="button"
                        onClick={handleNextPage}
                        disabled={disableNextButton}
                        className="h-11 min-w-11 flex-1 rounded border border-[var(--input-border)] px-3 text-xs font-medium transition-colors hover:border-[var(--accent)] hover:bg-[var(--muted)] disabled:cursor-not-allowed disabled:opacity-45 sm:flex-initial"
                      >
                        Sig
                      </button>
                    </div>
                  </div>
                </div>
              </div>
              <ResponsiveMovementViews
                renderMobile={() => (
              <div className="space-y-3 px-3 pb-[calc(7rem+env(safe-area-inset-bottom))] pt-3">
                <PendingCreditInvoicesSection
                  variant="mobile"
                  showPendingClosingCreditInvoices={showPendingClosingCreditInvoices}
                  pendingClosingCreditInvoices={pendingClosingCreditInvoices}
                  providersMap={providersMap}
                  dateTimeFormatter={dateTimeFormatter}
                  formatByCurrency={formatByCurrency}
                  onOpenPaymentModal={openClosingInvoicePaymentModal}
                  loading={pendingInvoicesLoading}
                  error={pendingInvoicesError}
                  hasMore={hasMorePendingInvoices}
                  onLoadMore={loadMorePendingInvoices}
                  onRetry={reloadPendingInvoices}
                />

                <div role="list" aria-label="Movimientos de fondos" className="space-y-3">
                  {Array.from(groupedByDay.entries()).flatMap(
                    ([, entries]) =>
                      entries.map((fe) => {
                        const providerName =
                          providersMap.get(fe.providerCode) ?? fe.providerCode;
                        const providerType = providerTypesMap.get(
                          fe.providerCode,
                        );
                        const entryCurrency =
                          (fe.currency as "CRC" | "USD") || "CRC";
                        const normalizedIngreso = roundMoney2(
                          fe.amountIngreso || 0,
                        );
                        const normalizedEgreso = roundMoney2(
                          resolveEffectiveEgresoAmount(fe),
                        );
                        const invoiceEgresoAmount = roundMoney2(
                          String(fe.id || "").startsWith("fcr-pago-")
                            ? (fe.originalAmount ?? fe.amountEgreso) || 0
                            : fe.amountEgreso || 0,
                        );
                        let isEntryEgreso =
                          isEgresoType(fe.paymentType) ||
                          isGastoType(fe.paymentType);
                        if (
                          normalizedIngreso > 0 &&
                          normalizedEgreso === 0
                        ) {
                          isEntryEgreso = false;
                        } else if (
                          normalizedEgreso > 0 &&
                          normalizedIngreso === 0
                        ) {
                          isEntryEgreso = true;
                        }
                        const movementAmount = isEntryEgreso
                          ? normalizedEgreso
                          : normalizedIngreso;
                        const balanceAfter =
                          entryCurrency === "USD"
                            ? (balanceAfterByIdUSD.get(fe.id) ??
                              roundMoney2(currentBalanceUSD))
                            : (balanceAfterByIdCRC.get(fe.id) ??
                              roundMoney2(currentBalanceCRC));
                        const previousBalance = isEntryEgreso
                          ? balanceAfter + normalizedEgreso
                          : balanceAfter - normalizedIngreso;
                        const isPaidFcrEntry = isPaidFcrMovement(fe);
                        const isLockedMovement = isMovementLocked(fe);
                        const primaryManager = getPrimaryMovementManager(fe);
                        const primaryDateIso = getPrimaryMovementDateISO(fe);
                        const recordedAt = new Date(primaryDateIso);
                        const formattedDate = Number.isNaN(recordedAt.getTime())
                          ? "Sin fecha"
                          : dateTimeFormatter.format(recordedAt);
                        const originalRegisteredAt = new Date(
                          fe.invoiceCreatedAt || fe.createdAt,
                        );
                        const formattedOriginalRegisteredAt = Number.isNaN(
                          originalRegisteredAt.getTime(),
                        )
                          ? "Sin fecha"
                          : dateTimeFormatter.format(originalRegisteredAt);
                        const isFcrInfoExpanded = expandedFcrInfoRows.has(fe.id);
                        const owedFcrAmountRaw = fe.amountDue ?? fe.balanceDue;
                        const owedFcrAmount = Number.isFinite(
                          Number(owedFcrAmountRaw),
                        )
                          ? Math.max(0, roundMoney2(owedFcrAmountRaw))
                          : null;
                        const originalFcrAmount = Number.isFinite(
                          Number(fe.originalAmount),
                        )
                          ? Math.max(0, roundMoney2(fe.originalAmount))
                          : null;
                        const isAppliedCreditNotesExpanded =
                          expandedAppliedCreditNotesRows.has(fe.id);
                        const hasAppliedCreditNotes =
                          Array.isArray(fe.appliedCreditNotes) &&
                          fe.appliedCreditNotes.length > 0;
                        const appliedCreditNotesTotal = hasAppliedCreditNotes
                          ? fe.appliedCreditNotes!.reduce(
                              (sum, note) =>
                                sum +
                                Math.max(
                                  0,
                                  roundMoney2(note.appliedAmount),
                                ),
                              0,
                            )
                          : 0;
                        const individualRoundingAdjustment =
                          resolveIndividualMovementRoundingAdjustment(fe);
                        const totalRoundingAdjustment =
                          resolveTotalMovementRoundingAdjustment(fe);
                        const storedRoundingAbsorbed =
                          typeof fe.roundingAbsorbed === "number" &&
                          fe.roundingAbsorbed > 0
                            ? Math.max(0, roundMoney2(fe.roundingAbsorbed))
                            : 0;
                        const hasStoredRoundingBreakdown =
                          (typeof fe.roundingAdjustment === "number" &&
                            Number.isFinite(fe.roundingAdjustment)) ||
                          totalRoundingAdjustment !== 0 ||
                          storedRoundingAbsorbed > 0;
                        const appliedCreditNotesAdjustment =
                          hasStoredRoundingBreakdown
                            ? Math.abs(individualRoundingAdjustment)
                            : Math.max(
                                0,
                                Math.abs(
                                  invoiceEgresoAmount -
                                    appliedCreditNotesTotal -
                                    normalizedEgreso,
                                ),
                              );
                        const appliedCreditNotesAdjustmentIsPositive =
                          hasStoredRoundingBreakdown
                            ? individualRoundingAdjustment > 0
                            : normalizedEgreso >
                              Math.max(
                                0,
                                invoiceEgresoAmount -
                                  appliedCreditNotesTotal,
                              );
                        const isAutoAdjustment = isAutoAdjustmentProvider(
                          fe.providerCode,
                        );
                        const providerNameUpper = String(providerName)
                          .trim()
                          .toUpperCase();
                        const isGeneralClosingRow =
                          providerNameUpper === AUTO_ADJUSTMENT_PROVIDER_CODE ||
                          providerNameUpper ===
                            AUTO_ADJUSTMENT_PROVIDER_CODE_LEGACY ||
                          hasGeneralClosingAdjustmentNotes(fe.notes);
                        const isCashOpeningRow =
                          fe.providerCode === APERTURA_FONDO_PROVIDER_CODE ||
                          providerNameUpper === APERTURA_FONDO_PROVIDER_CODE;
                        const isCashOpeningAdjustment =
                          isCashOpeningRow &&
                          String(fe.notes || "")
                            .toUpperCase()
                            .includes(
                              "AJUSTE APLICADO AL SALDO DE APERTURA",
                            );
                        const displayPaymentType = isCashOpeningAdjustment
                          ? AUTO_ADJUSTMENT_OPENING_TYPE
                          : (isAutoAdjustment || isGeneralClosingRow) &&
                              !hasGeneralClosingNoDiffNotes(fe.notes) &&
                              fe.paymentType !== "INFORMATIVO"
                            ? "AJUSTE CIERRE"
                            : fe.paymentType === "INFORMATIVO" && providerType
                              ? providerType
                              : !providerType
                                ? "INFORMATIVO"
                                : fe.paymentType;
                        const closingRecord = fe.originalEntryId
                          ? dailyClosings.find(
                              (closing) => closing.id === fe.originalEntryId,
                            )
                          : null;
                        const hasPersistedClosingBalance =
                          fe.closingBalanceCRC !== undefined ||
                          fe.closingBalanceUSD !== undefined ||
                          Boolean(closingRecord);

                        const isClosingBalanceRow =
                          (isAutoAdjustment || isGeneralClosingRow) &&
                          hasPersistedClosingBalance;
                        const cardDirection = isCashOpeningRow
                          ? "neutral"
                          : isEntryEgreso
                            ? "expense"
                            : "income";
                        const cardMovementType = isCashOpeningRow
                          ? "Apertura"
                          : isEntryEgreso
                            ? "Egreso"
                            : "Ingreso";
                        const cardAmountLabel = isCashOpeningRow
                          ? "Saldo de apertura"
                          : "Monto del movimiento";
                        const cardAmount = isCashOpeningRow ? (
                          <>
                            {currencyEnabled.CRC
                              ? formatByCurrency(
                                  "CRC",
                                  Math.trunc(fe.openingBalanceCRC ?? 0),
                                )
                              : null}
                            {currencyEnabled.CRC && currencyEnabled.USD ? (
                              <br />
                            ) : null}
                            {currencyEnabled.USD
                              ? formatByCurrency(
                                  "USD",
                                  Math.trunc(fe.openingBalanceUSD ?? 0),
                                )
                              : null}
                          </>
                        ) : (
                          `${isEntryEgreso ? "-" : "+"} ${formatByCurrency(
                            entryCurrency,
                            movementAmount,
                          )}`
                        );
                        const cardBalanceSummary = isClosingBalanceRow ? (
                          <>
                            <div>Saldo al cierre</div>
                            <ClosingBalanceDisplay
                              currencyEnabled={currencyEnabled}
                              closingCRC={Math.trunc(
                                fe.closingBalanceCRC ??
                                  closingRecord?.totalCRC ??
                                  closingRecord?.recordedBalanceCRC ??
                                  0,
                              )}
                              closingUSD={Math.trunc(
                                fe.closingBalanceUSD ??
                                  closingRecord?.totalUSD ??
                                  closingRecord?.recordedBalanceUSD ??
                                  0,
                              )}
                              breakdownCRC={
                                closingRecord?.breakdownCRC ?? null
                              }
                              breakdownUSD={
                                closingRecord?.breakdownUSD ?? null
                              }
                              formatByCurrency={formatByCurrency}
                              copyToClipboard={copyToClipboard}
                              onCopyError={() =>
                                showToast(
                                  "No se pudieron copiar las denominaciones.",
                                  "error",
                                )
                              }
                            />
                          </>
                        ) : undefined;

                        const expandedContent =
                          (hasAppliedCreditNotes &&
                            isAppliedCreditNotesExpanded &&
                            !isPaidFcrEntry) ||
                          (isPaidFcrEntry && isFcrInfoExpanded) ? (
                            <div>
                              {hasAppliedCreditNotes &&
                              isAppliedCreditNotesExpanded &&
                              !isPaidFcrEntry ? (
                                <AppliedCreditNotesDetails
                                  notes={fe.appliedCreditNotes!}
                                  currency={entryCurrency}
                                  appliedCreditNotesTotal={
                                    appliedCreditNotesTotal
                                  }
                                  formatByCurrency={formatByCurrency}
                                  variant="sky"
                                />
                              ) : null}
                              {isPaidFcrEntry && isFcrInfoExpanded ? (
                                <PaidFcrInfoRow
                                  variant="mobile"
                                  primaryManager={primaryManager}
                                  formattedDate={formattedDate}
                                  manager={fe.manager}
                                  formattedOriginalRegisteredAt={
                                    formattedOriginalRegisteredAt
                                  }
                                  originalFcrAmount={originalFcrAmount}
                                  owedFcrAmount={owedFcrAmount}
                                  entryCurrency={entryCurrency}
                                  hasAppliedCreditNotes={
                                    hasAppliedCreditNotes
                                  }
                                  appliedCreditNotes={
                                    fe.appliedCreditNotes ?? []
                                  }
                                  appliedCreditNotesTotal={
                                    appliedCreditNotesTotal
                                  }
                                  appliedCreditNotesAdjustment={
                                    appliedCreditNotesAdjustment
                                  }
                                  formatByCurrency={formatByCurrency}
                                  colSpan={7}
                                />
                              ) : null}
                            </div>
                          ) : undefined;

                        return (
                          <div key={fe.id} role="listitem">
                            <FondoMovementMobileCard
                              ariaLabel={`Movimiento ${fe.invoiceNumber || "sin factura"} de ${providerName || "proveedor sin nombre"}`}
                              title={providerName || "Proveedor sin nombre"}
                              dateTime={formattedDate}
                              direction={cardDirection}
                              movementType={cardMovementType}
                              amountLabel={cardAmountLabel}
                              amount={cardAmount}
                              balanceBefore={
                                !isCashOpeningRow && !isClosingBalanceRow
                                  ? formatByCurrency(
                                      entryCurrency,
                                      previousBalance,
                                    )
                                  : undefined
                              }
                              balanceAfter={
                                !isCashOpeningRow && !isClosingBalanceRow
                                  ? formatByCurrency(
                                      entryCurrency,
                                      balanceAfter,
                                    )
                                  : undefined
                              }
                              balanceSummary={cardBalanceSummary}
                              observation={fe.notes}
                              badges={
                                <>
                                  {fe.isAudit ? (
                                    <button
                                      type="button"
                                      data-tone="audit"
                                      onClick={() => {
                                        if (!fe.auditDetails) return;
                                        try {
                                          const parsed = JSON.parse(
                                            fe.auditDetails,
                                          );
                                          const history = Array.isArray(
                                            parsed?.history,
                                          )
                                            ? parsed.history
                                            : parsed?.before && parsed?.after
                                              ? [
                                                  {
                                                    at:
                                                      parsed.at ?? fe.createdAt,
                                                    before: parsed.before,
                                                    after: parsed.after,
                                                  },
                                                ]
                                              : [];
                                          setAuditModalData({ history });
                                          setAuditModalOpen(true);
                                        } catch {
                                          // El distintivo permanece informativo si el historial es inválido.
                                        }
                                      }}
                                    >
                                      <Pencil aria-hidden="true" />
                                      Editado
                                    </button>
                                  ) : null}
                                  {isPaidFcrEntry ? (
                                    <span data-tone="credit">
                                      FC
                                    </span>
                                  ) : null}
                                  {isLockedMovement ? (
                                    <span data-tone="locked">
                                      <Lock aria-hidden="true" />
                                      Bloqueado
                                    </span>
                                  ) : null}
                                </>
                              }
                              details={[
                                {
                                  label: "Factura / referencia",
                                  value: fe.invoiceNumber
                                    ? `#${fe.invoiceNumber}`
                                    : "-",
                                },
                                {
                                  label: "Encargado",
                                  value: primaryManager || "-",
                                },
                                {
                                  label: "Moneda",
                                  value: entryCurrency,
                                },
                                {
                                  label: "Tipo",
                                  value:
                                    displayPaymentType === "INFORMATIVO"
                                      ? "Informativo"
                                      : formatMovementType(displayPaymentType),
                                },
                                ...(appliedCreditNotesTotal > 0
                                  ? [
                                      {
                                        label: "NC aplicadas",
                                        value: formatByCurrency(
                                          entryCurrency,
                                          appliedCreditNotesTotal,
                                        ),
                                      },
                                    ]
                                  : []),
                                ...(appliedCreditNotesAdjustment > 0
                                  ? [
                                      {
                                        label:
                                          totalRoundingAdjustment !== 0
                                            ? "Redondeo individual"
                                            : "Redondeo",
                                        value: `${
                                          appliedCreditNotesAdjustmentIsPositive
                                            ? "+"
                                            : "-"
                                        }${formatByCurrency(
                                          entryCurrency,
                                          appliedCreditNotesAdjustment,
                                        )}`,
                                      },
                                    ]
                                  : []),
                                ...(totalRoundingAdjustment !== 0
                                  ? [
                                      {
                                        label: "Redondeo total",
                                        value: `${
                                          totalRoundingAdjustment > 0
                                            ? "+"
                                            : "-"
                                        }${formatByCurrency(
                                          entryCurrency,
                                          Math.abs(totalRoundingAdjustment),
                                        )}`,
                                      },
                                    ]
                                  : []),
                              ]}
                              expandedContent={expandedContent}
                              actions={
                                <MovementActionsCell
                                  variant="mobile"
                                  entry={fe}
                                  isCashOpeningMovement={
                                    isCashOpeningMovement(fe)
                                  }
                                  isLockedMovement={isLockedMovement}
                                  isPaidFcrEntry={isPaidFcrEntry}
                                  hasAppliedCreditNotes={
                                    hasAppliedCreditNotes
                                  }
                                  isAppliedCreditNotesExpanded={
                                    isAppliedCreditNotesExpanded
                                  }
                                  isFcrInfoExpanded={isFcrInfoExpanded}
                                  isAutoAdjustment={isAutoAdjustment}
                                  isPrincipalAdmin={isPrincipalAdmin}
                                  isSuperAdminUser={isSuperAdminUser}
                                  latestCierreFondoVentasMovementId={
                                    latestCierreFondoVentasMovementId
                                  }
                                  editingEntryId={editingEntryId}
                                  isCierreFondoVentasMovement={
                                    isCierreFondoVentasMovement
                                  }
                                  onEdit={handleEditMovement}
                                  onDelete={handleDeleteMovement}
                                  onToggleFcrInfo={(entryId) => {
                                    setExpandedFcrInfoRows((previous) => {
                                      const next = new Set(previous);
                                      if (next.has(entryId)) next.delete(entryId);
                                      else next.add(entryId);
                                      return next;
                                    });
                                  }}
                                  onToggleAppliedCreditNotes={(entryId) => {
                                    setExpandedAppliedCreditNotesRows(
                                      (previous) => {
                                        const next = new Set(previous);
                                        if (next.has(entryId))
                                          next.delete(entryId);
                                        else next.add(entryId);
                                        return next;
                                      },
                                    );
                                  }}
                                />
                              }
                              dimmed={isLockedMovement}
                            />
                          </div>
                        );
                      }),
                  )}
                </div>
              </div>
                )}
                renderDesktop={() => (

              <div>
                <ResizableMovementsViewport>
                {(effectiveFromFilter || effectiveToFilter) && (
                  <div className="px-2 sm:px-3 py-2">
                    <div className="text-xs sm:text-sm text-[var(--muted-foreground)] flex flex-col sm:flex-row sm:items-center gap-2">
                      <span>
                        Filtro:{" "}
                        {effectiveFromFilter
                          ? formatGroupLabel(effectiveFromFilter)
                          : "-"}
                        {effectiveToFilter
                          ? ` ? ${formatGroupLabel(effectiveToFilter)}`
                          : ""}
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          setFromFilter(null);
                          setToFilter(null);
                          setFilterProviderCode("all");
                          setFilterPaymentType("all");
                          setSearchQuery("");
                          setQuickRange(null);
                          resetAppliedSearchFilters();
                          setPageIndex(0);
                          setPageSize("daily");
                        }}
                        className="px-2 py-1 border border-[var(--input-border)] rounded text-[var(--muted-foreground)] hover:bg-[var(--muted)] text-xs self-start"
                      >
                        Limpiar
                      </button>
                    </div>
                  </div>
                )}
                <div
                  className="overflow-x-auto"
                  role="region"
                  aria-label="Tabla de movimientos de fondos"
                  tabIndex={0}
                >
                  <table className="w-full min-w-[900px] border-separate border-spacing-0 text-xs sm:text-sm">
                    <caption className="sr-only">Movimientos de fondos</caption>
                    <colgroup>
                      <col style={{ width: columnWidths.hora }} />
                      <col style={{ width: columnWidths.motivo }} />
                      <col style={{ width: columnWidths.tipo }} />
                      <col style={{ width: columnWidths.factura }} />
                      <col style={{ width: columnWidths.monto }} />
                      <col style={{ width: columnWidths.encargado }} />
                      <col style={{ width: columnWidths.editar }} />
                    </colgroup>
                    <thead className="sticky top-0 z-10 bg-cyan-950/35 text-xs uppercase tracking-wide text-cyan-50/80">
                      <tr>
                        <th scope="col" className="px-3 py-2 text-left font-semibold">
                          <div className="relative pr-2">
                            <div className="flex items-center gap-2">
                              <Clock className="w-4 h-4" />
                              Hora
                            </div>
                            <ColumnResizeHandle
                              label="Ajustar columna Hora"
                              value={parseInt(columnWidths.hora, 10)}
                              onPointerStart={(event) => startResizing(event, "hora")}
                              onChange={(width) =>
                                setColumnWidths((previous) => ({
                                  ...previous,
                                  hora: `${width}px`,
                                }))
                              }
                            />
                          </div>
                        </th>
                        <th scope="col" className="px-3 py-2 text-left font-semibold">
                          <div className="relative pr-2">
                            <div className="flex items-center gap-2">
                              <Layers className="w-4 h-4" />
                              Motivo
                            </div>
                            <ColumnResizeHandle
                              label="Ajustar columna Motivo"
                              value={parseInt(columnWidths.motivo, 10)}
                              onPointerStart={(event) => startResizing(event, "motivo")}
                              onChange={(width) =>
                                setColumnWidths((previous) => ({
                                  ...previous,
                                  motivo: `${width}px`,
                                }))
                              }
                            />
                          </div>
                        </th>
                        <th scope="col" className="px-3 py-2 text-left font-semibold">
                          <div className="relative pr-2">
                            <div className="flex items-center gap-2">
                              <Tag className="w-4 h-4" />
                              Tipo
                            </div>
                            <ColumnResizeHandle
                              label="Ajustar columna Tipo"
                              value={parseInt(columnWidths.tipo, 10)}
                              onPointerStart={(event) => startResizing(event, "tipo")}
                              onChange={(width) =>
                                setColumnWidths((previous) => ({
                                  ...previous,
                                  tipo: `${width}px`,
                                }))
                              }
                            />
                          </div>
                        </th>
                        <th scope="col" className="px-3 py-2 text-left font-semibold">
                          <div className="relative pr-2">
                            <div className="flex items-center gap-2">
                              <FileText className="w-4 h-4" />
                               Nro. factura
                            </div>
                            <ColumnResizeHandle
                              label="Ajustar columna Nro. factura"
                              value={parseInt(columnWidths.factura, 10)}
                              onPointerStart={(event) => startResizing(event, "factura")}
                              onChange={(width) =>
                                setColumnWidths((previous) => ({
                                  ...previous,
                                  factura: `${width}px`,
                                }))
                              }
                            />
                          </div>
                        </th>
                        <th scope="col" className="px-3 py-2 text-left font-semibold">
                          <div className="relative pr-2">
                            <div className="flex items-center gap-2">
                              <Banknote className="w-4 h-4" />
                              Monto
                            </div>
                            <ColumnResizeHandle
                              label="Ajustar columna Monto"
                              value={parseInt(columnWidths.monto, 10)}
                              onPointerStart={(event) => startResizing(event, "monto")}
                              onChange={(width) =>
                                setColumnWidths((previous) => ({
                                  ...previous,
                                  monto: `${width}px`,
                                }))
                              }
                            />
                          </div>
                        </th>
                        <th scope="col" className="px-3 py-2 text-left font-semibold">
                          <div className="relative pr-2">
                            <div className="flex items-center gap-2">
                              <UserCircle className="w-4 h-4" />
                              Encargado
                            </div>
                            <ColumnResizeHandle
                              label="Ajustar columna Encargado"
                              value={parseInt(columnWidths.encargado, 10)}
                              onPointerStart={(event) => startResizing(event, "encargado")}
                              onChange={(width) =>
                                setColumnWidths((previous) => ({
                                  ...previous,
                                  encargado: `${width}px`,
                                }))
                              }
                            />
                          </div>
                        </th>
                        <th scope="col" className="px-3 py-2 text-left font-semibold">
                          <div className="relative pr-2">
                            <div className="flex items-center justify-end gap-2">
                              <button
                                type="button"
                                onClick={() =>
                                  setSortAsc((prev: boolean) => {
                                    try {
                                      localStorage.setItem(
                                        "fondogeneral-sortAscTouched",
                                        "true",
                                      );
                                    } catch {
                                      // ignore storage errors
                                    }
                                    return !prev;
                                  })
                                }
                                title={
                                  sortAsc
                                    ? "Mostrar más reciente arriba"
                                    : "Mostrar más reciente abajo"
                                }
                                aria-label="Invertir orden de movimientos"
                                className="p-1 border border-[var(--input-border)] rounded hover:bg-[var(--muted)]"
                              >
                                <ArrowUpDown className="w-4 h-4" />
                              </button>
                            </div>
                            <ColumnResizeHandle
                              label="Ajustar columna Acciones"
                              value={parseInt(columnWidths.editar, 10)}
                              onPointerStart={(event) => startResizing(event, "editar")}
                              onChange={(width) =>
                                setColumnWidths((previous) => ({
                                  ...previous,
                                  editar: `${width}px`,
                                }))
                              }
                            />
                          </div>
                        </th>
                      </tr>
                    </thead>
                    <PendingCreditInvoicesSection
                      showPendingClosingCreditInvoices={showPendingClosingCreditInvoices}
                      pendingClosingCreditInvoices={pendingClosingCreditInvoices}
                      providersMap={providersMap}
                      dateTimeFormatter={dateTimeFormatter}
                      formatByCurrency={formatByCurrency}
                      onOpenPaymentModal={openClosingInvoicePaymentModal}
                      loading={pendingInvoicesLoading}
                      error={pendingInvoicesError}
                      hasMore={hasMorePendingInvoices}
                      onLoadMore={loadMorePendingInvoices}
                      onRetry={reloadPendingInvoices}
                    />
                    {Array.from(groupedByDay.entries()).map(
                      ([dayKey, entries]) => (
                        <tbody key={dayKey}>
                          {entries.map((fe) => {
                            // the newest entry is the first element in fondoEntries (inserted at index 0)
                            const isMostRecent = fe.id === fondoEntries[0]?.id;
                            const providerName =
                              providersMap.get(fe.providerCode) ??
                              fe.providerCode;
                            const providerType = providerTypesMap.get(
                              fe.providerCode,
                            );
                            const entryCurrency =
                              (fe.currency as "CRC" | "USD") || "CRC";
                            const normalizedIngreso = roundMoney2(
                              fe.amountIngreso || 0,
                            );
                            const normalizedEgreso = roundMoney2(
                              resolveEffectiveEgresoAmount(fe),
                            );
                            const invoiceEgresoAmount = roundMoney2(
                              String(fe.id || "").startsWith("fcr-pago-")
                                ? (fe.originalAmount ?? fe.amountEgreso) || 0
                                : (fe.amountEgreso || 0),
                            );
                            const appliedCreditNotesTotal = Array.isArray(
                              fe.appliedCreditNotes,
                            )
                              ? fe.appliedCreditNotes.reduce(
                                  (sum, note) =>
                                    sum +
                                    Math.max(
                                      0,
                                      roundMoney2(note.appliedAmount),
                                    ),
                                  0,
                                )
                              : 0;
                            // Los pagos de FCR guardan el redondeo absorbido por
                            // movimiento (p. ej. abono de ₡5,766 sobre factura de
                            // ₡15,766 debita ₡5,000 y absorbe ₡766). Si el
                            // movimiento no lo trae (pagos viejos), se deriva del
                            // total de la factura cuando ya quedó saldada.
                            const storedRoundingAbsorbed =
                              typeof fe.roundingAbsorbed === "number" &&
                              fe.roundingAbsorbed > 0
                                ? Math.max(0, roundMoney2(fe.roundingAbsorbed))
                                : 0;
                            const individualRoundingAdjustment =
                              resolveIndividualMovementRoundingAdjustment(fe);
                            const totalRoundingAdjustment =
                              resolveTotalMovementRoundingAdjustment(fe);
                            const hasStoredRoundingBreakdown =
                              (typeof fe.roundingAdjustment === "number" &&
                                Number.isFinite(fe.roundingAdjustment)) ||
                              totalRoundingAdjustment !== 0 ||
                              storedRoundingAbsorbed > 0;
                            const appliedCreditNotesAdjustment =
                              hasStoredRoundingBreakdown
                                ? Math.abs(individualRoundingAdjustment)
                                : Math.max(
                                    0,
                                    Math.abs(
                                      invoiceEgresoAmount -
                                        appliedCreditNotesTotal -
                                        normalizedEgreso,
                                    ),
                                  );
                            const appliedCreditNotesAdjustmentIsPositive =
                              hasStoredRoundingBreakdown
                                ? individualRoundingAdjustment > 0
                                : normalizedEgreso >
                                  Math.max(
                                    0,
                                    invoiceEgresoAmount -
                                      appliedCreditNotesTotal,
                                  );
                            const appliedCreditNotesAdjustmentLabel =
                              totalRoundingAdjustment !== 0
                                ? "Redondeo individual"
                                : "Redondeo";
                            const appliedCreditNotesAdjustmentPrefix = appliedCreditNotesAdjustmentIsPositive
                              ? "+"
                              : "-";
                            let isEntryEgreso =
                              isEgresoType(fe.paymentType) ||
                              isGastoType(fe.paymentType);
                            if (
                              normalizedIngreso > 0 &&
                              normalizedEgreso === 0
                            ) {
                              isEntryEgreso = false;
                            } else if (
                              normalizedEgreso > 0 &&
                              normalizedIngreso === 0
                            ) {
                              isEntryEgreso = true;
                            }
                            const movementAmount = isEntryEgreso
                              ? normalizedEgreso
                              : normalizedIngreso;
                            const balanceAfter =
                              entryCurrency === "USD"
                                ? (balanceAfterByIdUSD.get(fe.id) ??
                                  roundMoney2(currentBalanceUSD))
                                : (balanceAfterByIdCRC.get(fe.id) ??
                                  roundMoney2(currentBalanceCRC));
                            // compute the balance immediately before this movement was applied (in the movement currency)
                            const previousBalance = isEntryEgreso
                              ? balanceAfter + normalizedEgreso
                              : balanceAfter - normalizedIngreso;
                            const isPaidFcrEntry = isPaidFcrMovement(fe);
                            const isLockedMovement = isMovementLocked(fe);
                            const primaryManager =
                              getPrimaryMovementManager(fe);
                            const primaryDateIso =
                              getPrimaryMovementDateISO(fe);
                            const recordedAt = new Date(primaryDateIso);
                            const formattedDate = Number.isNaN(
                              recordedAt.getTime(),
                            )
                              ? "Sin fecha"
                              : dateTimeFormatter.format(recordedAt);
                            const originalRegisteredAt = new Date(
                              fe.invoiceCreatedAt || fe.createdAt,
                            );
                            const formattedOriginalRegisteredAt = Number.isNaN(
                              originalRegisteredAt.getTime(),
                            )
                              ? "Sin fecha"
                              : dateTimeFormatter.format(originalRegisteredAt);
                            const isFcrInfoExpanded = expandedFcrInfoRows.has(
                              fe.id,
                            );
                            const owedFcrAmountRaw =
                              fe.amountDue ?? fe.balanceDue;
                            const owedFcrAmount = Number.isFinite(
                              Number(owedFcrAmountRaw),
                            )
                              ? Math.max(
                                  0,
                                  roundMoney2(owedFcrAmountRaw),
                                )
                              : null;

                            const originalFcrAmount = Number.isFinite(
                              Number(fe.originalAmount),
                            )
                              ? Math.max(
                                  0,
                                  roundMoney2(fe.originalAmount),
                                )
                              : null;
                            const isAppliedCreditNotesExpanded =
                              expandedAppliedCreditNotesRows.has(fe.id);
                            const hasAppliedCreditNotes =
                              Array.isArray(fe.appliedCreditNotes) &&
                              fe.appliedCreditNotes.length > 0;
                            const isAutoAdjustment = isAutoAdjustmentProvider(
                              fe.providerCode,
                            );
                            const providerNameUpper = String(providerName)
                              .trim()
                              .toUpperCase();
                            const isGeneralClosingRow =
                              providerNameUpper ===
                                AUTO_ADJUSTMENT_PROVIDER_CODE ||
                              providerNameUpper ===
                                AUTO_ADJUSTMENT_PROVIDER_CODE_LEGACY ||
                              hasGeneralClosingAdjustmentNotes(fe.notes);
                            const isCashOpeningRow =
                              fe.providerCode === APERTURA_FONDO_PROVIDER_CODE ||
                              providerNameUpper === APERTURA_FONDO_PROVIDER_CODE;
                            const isCashOpeningAdjustment =
                              isCashOpeningRow &&
                              String(fe.notes || "")
                                .toUpperCase()
                                .includes("AJUSTE APLICADO AL SALDO DE APERTURA");
                            const displayPaymentType =
                              isCashOpeningAdjustment
                                ? AUTO_ADJUSTMENT_OPENING_TYPE
                                : (isAutoAdjustment || isGeneralClosingRow) &&
                              !hasGeneralClosingNoDiffNotes(fe.notes) &&
                              fe.paymentType !== "INFORMATIVO"
                                ? "AJUSTE CIERRE"
                                : fe.paymentType === "INFORMATIVO" &&
                                    providerType
                                  ? providerType
                                  : !providerType
                                    ? "INFORMATIVO"
                                    : fe.paymentType;
                            const isSuccessfulClosing =
                              isAutoAdjustment && movementAmount === 0;
                            const amountPrefix = isEntryEgreso ? "-" : "+";
                            // prepare tooltip text for edited entries
                            let auditTooltip: string | undefined;
                            let parsedAudit: any | null = null;
                            if (fe.isAudit && fe.auditDetails) {
                              try {
                                const parsed = JSON.parse(
                                  fe.auditDetails,
                                ) as any;
                                // normalize to history array for backward compatibility
                                let history: any[] = [];
                                if (Array.isArray(parsed?.history)) {
                                  history = parsed.history;
                                } else if (parsed?.before && parsed?.after) {
                                  history = [
                                    {
                                      at: parsed.at ?? fe.createdAt,
                                      before: parsed.before,
                                      after: parsed.after,
                                    },
                                  ];
                                }
                                parsedAudit = { history };

                                // build tooltip from accumulated history (show each change timestamp + small summary)
                                const lines: string[] = history.map((h) => {
                                  const at = h?.at
                                    ? dateTimeFormatter.format(new Date(h.at))
                                      : "-";
                                  const before = h?.before ?? {};
                                  const after = h?.after ?? {};
                                  const parts: string[] = [];

                                  // Con el nuevo formato simplificado, mostramos todos los campos presentes
                                  if (
                                    "providerCode" in before ||
                                    "providerCode" in after
                                  ) {
                                    parts.push(
                                      `Proveedor: ${before.providerCode ?? "-"} -> ${
                                        after.providerCode ?? "-"
                                      }`,
                                    );
                                  }
                                  if (
                                    "invoiceNumber" in before ||
                                    "invoiceNumber" in after
                                  ) {
                                    parts.push(
                                      `Factura: ${before.invoiceNumber ?? "-"} -> ${
                                        after.invoiceNumber ?? "-"
                                      }`,
                                    );
                                  }
                                  if (
                                    "paymentType" in before ||
                                    "paymentType" in after
                                  ) {
                                    parts.push(
                                      `Tipo: ${before.paymentType ?? "-"} -> ${
                                        after.paymentType ?? "-"
                                      }`,
                                    );
                                  }

                                  // Manejar cambio de moneda
                                  if (
                                    "currency" in before ||
                                    "currency" in after
                                  ) {
                                    const beforeCur =
                                      before.currency || entryCurrency || "CRC";
                                    const afterCur =
                                      after.currency || entryCurrency || "CRC";
                                    if (beforeCur !== afterCur) {
                                      parts.push(
                                        `Moneda: ${beforeCur} ? ${afterCur}`,
                                      );
                                    }
                                  }

                                  // Manejar montos (pueden estar en amountEgreso o amountIngreso)
                                  if (
                                    "amountEgreso" in before ||
                                    "amountEgreso" in after ||
                                    "amountIngreso" in before ||
                                    "amountIngreso" in after
                                  ) {
                                    const beforeAmt = Number(
                                      before.amountEgreso ||
                                        before.amountIngreso ||
                                        0,
                                    );
                                    const afterAmt = Number(
                                      after.amountEgreso ||
                                        after.amountIngreso ||
                                        0,
                                    );
                                    const beforeCur =
                                      (before.currency as "CRC" | "USD") ||
                                      entryCurrency ||
                                      "CRC";
                                    const afterCur =
                                      (after.currency as "CRC" | "USD") ||
                                      entryCurrency ||
                                      "CRC";
                                    parts.push(
                                      `Monto: ${formatByCurrency(
                                        beforeCur,
                                        beforeAmt,
                                      )} ? ${formatByCurrency(afterCur, afterAmt)}`,
                                    );
                                  }

                                  if (
                                    "manager" in before ||
                                    "manager" in after
                                  ) {
                                    parts.push(
                                      `Encargado: ${before.manager ?? "-"} -> ${
                                        after.manager ?? "-"
                                      }`,
                                    );
                                  }
                                  if ("notes" in before || "notes" in after) {
                                    parts.push(
                                      `Notas: "${before.notes ?? ""}" ? "${
                                        after.notes ?? ""
                                      }"`,
                                    );
                                  }

                                  return `${at}: ${
                                    parts.join("; ") ||
                                    "Editado (sin cambios detectados)"
                                  } `;
                                });
                                auditTooltip = lines.join("\n");
                              } catch {
                                auditTooltip = "Editado";
                                parsedAudit = null;
                              }
                            }
                            return (
                              <React.Fragment key={fe.id}>
                                <tr
                                  className={`transition-colors hover:bg-[var(--muted)]/35 [&>td]:border-b [&>td]:border-cyan-900/35 ${
                                    isMostRecent
                                      ? "bg-gray-500/10 hover:bg-gray-500/20"
                                      : ""
                                  } ${isMovementLocked(fe) ? "opacity-60" : ""}`}
                                >
                                  <td className="px-3 py-2 align-top text-[var(--muted-foreground)]">
                                    {formattedDate}
                                  </td>
                                  <td className="px-3 py-2 align-top text-[var(--muted-foreground)]">
                                    <div className="flex items-center gap-2">
                                      <div className="font-semibold text-[var(--foreground)]">
                                        {providerName}
                                      </div>

                                      {fe.isAudit && (
                                        <div
                                          role="button"
                                          tabIndex={0}
                                          onClick={() => {
                                            if (parsedAudit) {
                                              setAuditModalData(parsedAudit);
                                              setAuditModalOpen(true);
                                            }
                                          }}
                                          onKeyDown={(e) => {
                                            if (
                                              (e.key === "Enter" ||
                                                e.key === " ") &&
                                              parsedAudit
                                            ) {
                                              setAuditModalData(parsedAudit);
                                              setAuditModalOpen(true);
                                            }
                                          }}
                                          title={auditTooltip}
                                          className="inline-flex cursor-pointer items-center gap-1.5 rounded border border-yellow-500/25 bg-yellow-500/10 px-2 py-0.5 text-[11px] text-yellow-300 transition-colors hover:bg-yellow-500/20"
                                        >
                                          <Pencil className="w-3 h-3 text-yellow-300" />
                                          <span>Editado</span>
                                        </div>
                                      )}
                                      {isPaidFcrMovement(fe) && (
                                        <span className="inline-flex items-center gap-1 rounded border border-amber-500/40 bg-amber-500/15 px-2 py-0.5 text-[11px] font-semibold text-amber-200">
                                          <Tag className="w-3 h-3" />
                                          FC
                                        </span>
                                      )}
                                    </div>
                                    <MovementNotesBlock notes={fe.notes} />
                                  </td>
                                  <td className="px-3 py-2 align-top text-[var(--muted-foreground)]">
                                    <span className="inline-flex max-w-full items-center rounded border border-[var(--input-border)] bg-[var(--muted)]/15 px-2 py-1 text-xs text-[var(--foreground)]">
                                      {displayPaymentType === "INFORMATIVO"
                                        ? "-"
                                        : formatMovementType(
                                            displayPaymentType,
                                          )}
                                    </span>
                                  </td>
                                  <td className="px-3 py-2 align-top text-[var(--muted-foreground)]">
                                    <span className="font-medium text-[var(--foreground)]">
                                      #{fe.invoiceNumber}
                                    </span>
                                  </td>
                                  <td className="px-3 py-2 align-top">
                                    {isCashOpeningRow ? (
                                      (() => {
                                        const openingCRC = Math.trunc(
                                          fe.openingBalanceCRC ?? 0,
                                        );
                                        const openingUSD = Math.trunc(
                                          fe.openingBalanceUSD ?? 0,
                                        );
                                        const breakdownCRC =
                                          fe.openingBreakdownCRC ?? fe.breakdown ?? {};
                                        const breakdownUSD =
                                          fe.openingBreakdownUSD ?? {};
                                        const keyCRC = `${fe.id}:CRC`;
                                        const keyUSD = `${fe.id}:USD`;
                                        const isCRCExpanded = expandedOpeningBalances.has(keyCRC);
                                        const isUSDExpanded = expandedOpeningBalances.has(keyUSD);

                                        const renderBills = (
                                          breakdown: Record<number, number>,
                                          expanded: boolean,
                                        ) => {
                                          if (!expanded) return null;
                                          const items = Object.entries(breakdown)
                                            .filter(([, count]) => Number(count) > 0)
                                            .map(([denom, count]) => `${denom}x${count}`)
                                            .join(" · ");
                                          return (
                                            <div className="mt-1 rounded border border-[var(--input-border)] bg-[var(--card-bg)] px-2 py-1 text-left text-xs text-[var(--foreground)]">
                                              {items || "-"}
                                            </div>
                                          );
                                        };

                                        return (
                                          <div className="flex flex-col gap-1 text-right">
                                            <div className="text-xs text-[var(--muted-foreground)]">
                                              Saldo de apertura
                                            </div>
                                            {currencyEnabled.CRC && (
                                              <button
                                                type="button"
                                                onClick={() =>
                                                  toggleExpandedOpeningBalance(keyCRC)
                                                }
                                                aria-expanded={isCRCExpanded}
                                                className="flex w-full flex-col items-end rounded border border-[var(--input-border)] bg-[var(--muted)]/15 px-3 py-1 text-sm font-semibold text-[var(--foreground)] transition-colors hover:bg-[var(--muted)]/25"
                                              >
                                                <span>{formatByCurrency("CRC", openingCRC)}</span>
                                                {renderBills(breakdownCRC, isCRCExpanded)}
                                              </button>
                                            )}
                                            {currencyEnabled.USD && (
                                              <button
                                                type="button"
                                                onClick={() =>
                                                  toggleExpandedOpeningBalance(keyUSD)
                                                }
                                                aria-expanded={isUSDExpanded}
                                                className="flex w-full flex-col items-end rounded border border-[var(--input-border)] bg-[var(--muted)]/15 px-3 py-1 text-sm font-semibold text-[var(--foreground)] transition-colors hover:bg-[var(--muted)]/25"
                                              >
                                                <span>{formatByCurrency("USD", openingUSD)}</span>
                                                {renderBills(breakdownUSD, isUSDExpanded)}
                                              </button>
                                            )}
                                          </div>
                                        );
                                      })()
                                    ) : isAutoAdjustment ? (
                                      (() => {
                                        const closingRecord = fe.originalEntryId
                                          ? dailyClosings.find(
                                              (d) =>
                                                d.id === fe.originalEntryId,
                                            )
                                          : null;

                                        const hasPersistedClosingBalance =
                                          fe.closingBalanceCRC !== undefined ||
                                          fe.closingBalanceUSD !== undefined ||
                                          Boolean(closingRecord);

                                        if (!hasPersistedClosingBalance) {
                                          if (isSuccessfulClosing) {
                                            return (
                                              <div className="text-center text-[var(--muted-foreground)]">
                                                -
                                              </div>
                                            );
                                          }

                                          return (
                                            <div className="flex flex-col gap-1 text-right">
                                              <div className="flex items-center justify-end gap-2">
                                                {isEntryEgreso ? (
                                                  <ArrowUpRight className="w-4 h-4 text-red-500" />
                                                ) : (
                                                  <ArrowDownRight className="w-4 h-4 text-green-500" />
                                                )}
                                                <span
                                                  className={`rounded px-2 py-1 text-xs font-semibold ${
                                                    isEntryEgreso
                                                      ? "bg-red-500/10 text-red-400"
                                                      : "bg-emerald-500/10 text-emerald-400"
                                                  }`}
                                                >
                                                  {`${amountPrefix} ${formatByCurrency(
                                                    entryCurrency,
                                                    movementAmount,
                                                  )}`}
                                                </span>
                                              </div>
                                              <span className="text-xs text-[var(--muted-foreground)] flex items-center justify-center gap-1">
                                                <span>Saldo anterior:</span>
                                                <span>
                                                  {formatByCurrency(
                                                    entryCurrency,
                                                    previousBalance,
                                                  )}
                                                </span>
                                              </span>
                                            </div>
                                          );
                                        }

                                        const closingCRC = Math.trunc(
                                          fe.closingBalanceCRC ??
                                            closingRecord?.totalCRC ??
                                            closingRecord?.recordedBalanceCRC ??
                                            0,
                                        );
                                        const closingUSD = Math.trunc(
                                          fe.closingBalanceUSD ??
                                            closingRecord?.totalUSD ??
                                            closingRecord?.recordedBalanceUSD ??
                                            0,
                                        );

                                        return (
                                          <div className="flex flex-col gap-1 text-right">
                                            {movementAmount !== 0 ? (
                                              <div className="flex items-center justify-end gap-2">
                                                {isEntryEgreso ? (
                                                  <ArrowUpRight className="w-4 h-4 text-red-500" />
                                                ) : (
                                                  <ArrowDownRight className="w-4 h-4 text-green-500" />
                                                )}
                                                <span
                                                  className={`rounded px-2 py-1 text-xs font-semibold ${
                                                    isEntryEgreso
                                                      ? "bg-red-500/10 text-red-400"
                                                      : "bg-emerald-500/10 text-emerald-400"
                                                  }`}
                                                >
                                                  {`${amountPrefix} ${formatByCurrency(
                                                    entryCurrency,
                                                    movementAmount,
                                                  )}`}
                                                </span>
                                              </div>
                                            ) : null}

                                            <div className="text-xs text-[var(--muted-foreground)]">
                                              Saldo al cierre
                                            </div>
                                            <ClosingBalanceDisplay
                                              currencyEnabled={currencyEnabled}
                                              closingCRC={closingCRC}
                                              closingUSD={closingUSD}
                                              breakdownCRC={
                                                closingRecord?.breakdownCRC ?? null
                                              }
                                              breakdownUSD={
                                                closingRecord?.breakdownUSD ?? null
                                              }
                                              formatByCurrency={formatByCurrency}
                                              copyToClipboard={copyToClipboard}
                                              onCopyError={() =>
                                                showToast(
                                                  "No se pudieron copiar las denominaciones.",
                                                  "error",
                                                )
                                              }
                                            />
                                          </div>
                                        );
                                      })()
                                    ) : isSuccessfulClosing ? (
                                      <div className="text-center text-[var(--muted-foreground)]">
                                        -
                                      </div>
                                    ) : (
                                      <div className="flex flex-col gap-1 text-right">
                                        <div className="flex items-center justify-end gap-2">
                                          {isEntryEgreso ? (
                                            <ArrowUpRight className="w-4 h-4 text-red-500" />
                                          ) : (
                                            <ArrowDownRight className="w-4 h-4 text-green-500" />
                                          )}
                                          <span
                                            className={`pl-4 rounded px-2 py-1 font-semibold whitespace-nowrap text-[var(--foreground)] ${
                                              isEntryEgreso
                                                ? "bg-red-500/10 text-red-400"
                                                : "bg-emerald-500/10 text-emerald-400"
                                            } ${
                                              isEntryEgreso &&
                                              appliedCreditNotesTotal > 0
                                                ? "text-sm"
                                                : "text-sm"
                                            }`}
                                          >
                                            {`${amountPrefix} ${formatByCurrency(
                                              entryCurrency,
                                              movementAmount,
                                            )}`}
                                          </span>
                                        </div>
                                        <div className="mt-0.5 flex w-full min-w-0 flex-col gap-1 self-start text-left">
                                          <div className="flex w-full flex-col items-center gap-0 rounded border border-[var(--input-border)] bg-[var(--muted)]/20 px-2 py-1">
                                            <span className="flex items-center justify-center gap-1 text-xs text-[var(--muted-foreground)]">
                                              <Banknote className="h-3 w-3 shrink-0" />
                                              Saldo anterior
                                            </span>
                                            <span className="w-full pl-4 text-center text-sm font-semibold text-[var(--foreground)] whitespace-nowrap">
                                              {formatByCurrency(
                                                entryCurrency,
                                                previousBalance,
                                              )}
                                            </span>
                                          </div>
                                          {isEntryEgreso &&
                                            (appliedCreditNotesTotal > 0 ||
                                              appliedCreditNotesAdjustment >
                                                0) && (
                                              <>
                                                <div className="flex w-full items-center gap-0 rounded bg-sky-500/10 px-2 py-1">
                                                  <span className="flex items-center justify-center gap-1 text-xs text-sky-200">
                                                    <FileText className="h-3 w-3 shrink-0" />
                                                    Factura
                                                  </span>
                                                  <span className="w-full pl-4 text-center text-sm font-semibold text-sky-100 whitespace-nowrap">
                                                    {formatByCurrency(
                                                      entryCurrency,
                                                      invoiceEgresoAmount,
                                                    )}
                                                  </span>
                                                </div>
                                                {isPaidFcrEntry &&
                                                  owedFcrAmount !== null && (
                                                  <div className="flex w-full items-center gap-0 rounded border border-emerald-500/15 bg-emerald-500/10 px-2 py-1">
                                                    <span className="flex items-center justify-center gap-1 text-xs text-emerald-200">
                                                      <Banknote className="h-3 w-3 shrink-0" />
                                                      Saldo restante
                                                    </span>
                                                    <span className="w-full pl-4 text-center text-sm font-semibold text-emerald-100 whitespace-nowrap">
                                                      {formatByCurrency(
                                                        entryCurrency,
                                                        owedFcrAmount,
                                                      )}
                                                    </span>
                                                  </div>
                                                )}
                                                {appliedCreditNotesTotal >
                                                  0 && (
                                                  <button
                                                    type="button"
                                                    onClick={() => {
                                                      setExpandedAppliedCreditNotesRows(
                                                        (prev) => {
                                                          const next = new Set(
                                                            prev,
                                                          );
                                                          if (next.has(fe.id)) {
                                                            next.delete(fe.id);
                                                          } else {
                                                            next.add(fe.id);
                                                          }
                                                          return next;
                                                        },
                                                      );
                                                    }}
                                                    title={isAppliedCreditNotesExpanded ? "Ocultar NCs" : "Ver NCs aplicadas"}
                                                    aria-expanded={isAppliedCreditNotesExpanded}
                                                    className={`flex w-full gap-0 rounded border px-2 py-1 text-left transition-all ${
                                                      isAppliedCreditNotesExpanded
                                                        ? "border-yellow-500/40 bg-yellow-500/30"
                                                        : "border-yellow-500/20 bg-yellow-500/20 hover:border-yellow-500/30 hover:bg-yellow-500/25"
                                                    }`}
                                                  >
                                                    <span className="flex items-center justify-center gap-1 text-xs text-yellow-300">
                                                      <Tag className="h-3 w-3 shrink-0" />
                                                      NC
                                                    </span>
                                                    <span className="flex items-center justify-end gap-1 pl-4 text-center text-sm font-semibold text-yellow-300 whitespace-nowrap">
                                                      -
                                                      {formatByCurrency(
                                                        entryCurrency,
                                                        appliedCreditNotesTotal,
                                                      )}
                                                      <ChevronDown className={`h-3 w-3 transition-transform duration-200 ${
                                                        isAppliedCreditNotesExpanded ? "rotate-180" : ""
                                                      }`} />
                                                    </span>
                                                  </button>
                                                )}
                                                {appliedCreditNotesAdjustment >
                                                  0 &&
                                                  (!isPaidFcrEntry ||
                                                    storedRoundingAbsorbed >
                                                      0 ||
                                                    (owedFcrAmount !== null &&
                                                      owedFcrAmount <= 0)) && (
                                                  <div className="flex w-full items-center gap-0 rounded border border-orange-500/15 bg-orange-500/10 px-2 py-1">
                                                    <span className="flex items-center justify-center gap-1 text-xs text-orange-200">
                                                      <RotateCcw className="h-3 w-3 shrink-0" />
                                                      {appliedCreditNotesAdjustmentLabel}
                                                    </span>
                                                    <span className="flex w-full items-center justify-end gap-1 pl-4 text-center text-sm font-semibold text-orange-200 whitespace-nowrap">
                                                      {appliedCreditNotesAdjustmentPrefix}
                                                      {formatByCurrency(
                                                        entryCurrency,
                                                        appliedCreditNotesAdjustment,
                                                      )}
                                                    </span>
                                                  </div>
                                                )}
                                                {totalRoundingAdjustment !== 0 && (
                                                  <div className="flex w-full items-center gap-1 rounded border border-violet-500/15 bg-violet-500/10 px-2 py-1">
                                                    <span
                                                      className="flex min-w-0 flex-1 items-center gap-1 text-xs leading-tight text-violet-200"
                                                      title="Ajuste por redondeo del total"
                                                    >
                                                      <Layers className="h-3 w-3 shrink-0" />
                                                      Ajuste del total
                                                    </span>
                                                    <span className="flex shrink-0 items-center justify-end gap-1 text-sm font-semibold text-violet-200 whitespace-nowrap">
                                                      {totalRoundingAdjustment > 0
                                                        ? "+"
                                                        : "-"}
                                                      {formatByCurrency(
                                                        entryCurrency,
                                                        Math.abs(
                                                          totalRoundingAdjustment,
                                                        ),
                                                      )}
                                                    </span>
                                                  </div>
                                                )}
                                                {hasAppliedCreditNotes &&
                                                  isAppliedCreditNotesExpanded &&
                                                  Array.isArray(
                                                    fe.appliedCreditNotes,
                                                  ) &&
                                                  fe.appliedCreditNotes.map(
                                                    (note) => {
                                                      const noteLabel =
                                                        note.invoiceNumber
                                                          ? `NC #${note.invoiceNumber}`
                                                          : `NC ${note.id}`;
                                                      const appliedAmount =
                                                        Math.max(
                                                          0,
                                                          Math.trunc(
                                                            Number(
                                                              note.appliedAmount,
                                                            ) || 0,
                                                          ),
                                                        );
                                                      return (
                                                        <div
                                                          key={note.id}
                                                          className="flex w-full items-center gap-0 rounded border border-yellow-500/10 bg-yellow-500/5 px-2 py-0.5"
                                                        >
                                                          <span className="flex items-center gap-1 text-[11px] text-yellow-200">
                                                            <CheckCircle className="h-2.5 w-2.5 shrink-0" />
                                                            {noteLabel}
                                                          </span>
                                                          <span className="w-full text-right text-xs font-medium text-yellow-200">
                                                            -
                                                            {formatByCurrency(
                                                              entryCurrency,
                                                              appliedAmount,
                                                            )}
                                                          </span>
                                                        </div>
                                                      );
                                                    },
                                                  )}
                                              </>
                                            )}
                                        </div>
                                      </div>
                                    )}
                                  </td>
                                  <td className="px-3 py-2 align-top text-[var(--muted-foreground)]">
                                    {primaryManager}
                                  </td>
                                  <MovementActionsCell
                                    entry={fe}
                                    isCashOpeningMovement={isCashOpeningMovement(fe)}
                                    isLockedMovement={isLockedMovement}
                                    isPaidFcrEntry={isPaidFcrEntry}
                                    hasAppliedCreditNotes={hasAppliedCreditNotes}
                                    isAppliedCreditNotesExpanded={isAppliedCreditNotesExpanded}
                                    isFcrInfoExpanded={isFcrInfoExpanded}
                                    isAutoAdjustment={isAutoAdjustment}
                                    isPrincipalAdmin={isPrincipalAdmin}
                                    isSuperAdminUser={isSuperAdminUser}
                                    latestCierreFondoVentasMovementId={latestCierreFondoVentasMovementId}
                                    editingEntryId={editingEntryId}
                                    isCierreFondoVentasMovement={isCierreFondoVentasMovement}
                                    onEdit={handleEditMovement}
                                    onDelete={handleDeleteMovement}
                                    onToggleFcrInfo={(entryId) => {
                                      setExpandedFcrInfoRows((prev) => {
                                        const next = new Set(prev);
                                        if (next.has(entryId)) {
                                          next.delete(entryId);
                                        } else {
                                          next.add(entryId);
                                        }
                                        return next;
                                      });
                                    }}
                                    onToggleAppliedCreditNotes={(entryId) => {
                                      setExpandedAppliedCreditNotesRows((prev) => {
                                        const next = new Set(prev);
                                        if (next.has(entryId)) {
                                          next.delete(entryId);
                                        } else {
                                          next.add(entryId);
                                        }
                                        return next;
                                      });
                                    }}
                                  />
                                </tr>

                                {hasAppliedCreditNotes &&
                                  isAppliedCreditNotesExpanded &&
                                  !isPaidFcrEntry && (
                                    <AppliedCreditNotesDetails
                                      notes={fe.appliedCreditNotes!}
                                      currency={entryCurrency}
                                      appliedCreditNotesTotal={appliedCreditNotesTotal}
                                      formatByCurrency={formatByCurrency}
                                      variant="sky"
                                      colSpan={7}
                                    />
                                  )}

                                {isPaidFcrEntry && isFcrInfoExpanded && (
                                  <PaidFcrInfoRow
                                    primaryManager={primaryManager}
                                    formattedDate={formattedDate}
                                    manager={fe.manager}
                                    formattedOriginalRegisteredAt={formattedOriginalRegisteredAt}
                                    originalFcrAmount={originalFcrAmount}
                                    owedFcrAmount={owedFcrAmount}
                                    entryCurrency={entryCurrency}
                                    hasAppliedCreditNotes={hasAppliedCreditNotes}
                                    appliedCreditNotes={fe.appliedCreditNotes ?? []}
                                    appliedCreditNotesTotal={appliedCreditNotesTotal}
                                    appliedCreditNotesAdjustment={appliedCreditNotesAdjustment}
                                    formatByCurrency={formatByCurrency}
                                    colSpan={7}
                                  />
                                )}
                              </React.Fragment>
                            );
                          })}
                        </tbody>
                      ),
                    )}
                  </table>
                </div>
                </ResizableMovementsViewport>
              </div>
                )}
              />
            </div>
          )}

          {/* Totals for the current search / filters */}
          {isSingleDayFilter &&
            filteredEntries.length > 0 &&
            (isAdminUser || isSuperAdminUser) && (
              <FondoTotalsSummary
                isSuperAdminUser={isSuperAdminUser}
                superAdminTotalsOpen={superAdminTotalsOpen}
                onToggleSuperAdminTotalsOpen={() =>
                  setSuperAdminTotalsOpen((p) => !p)
                }
                totalsByCurrency={totalsByCurrency}
                formatByCurrency={formatByCurrency}
              />
            )}
        </div>

        <FondoCurrentBalanceCard
          enabledBalanceCurrencies={enabledBalanceCurrencies}
          currentBalanceCRC={currentBalanceCRC}
          currentBalanceUSD={currentBalanceUSD}
          formatByCurrency={formatByCurrency}
          todayRoundingSummary={
            accountKey === "FondoGeneral" &&
            todayRoundingSummary.movementCount > 0
              ? todayRoundingSummary
              : undefined
          }
        />
        {company && <LedgerSyncStatus status={ledgerSyncStatus} />}
        {fcrPaymentRecovery?.company === company && (
          <div role="alert" className="mt-2 rounded border border-amber-400 bg-amber-50 p-3 text-sm text-amber-900">
            El movimiento {fcrPaymentRecovery.mainMovementId} quedó guardado, pero sus pagos FCR
            {fcrPaymentRecovery.invoiceNumbers.length > 0 ? ` (${fcrPaymentRecovery.invoiceNumbers.join(", ")})` : ""} no se aplicaron.
            Pague esas facturas desde FC/NC sin volver a guardar el movimiento.
            <button type="button" className="ml-2 underline" onClick={() => { window.location.hash = "#facturas"; }}>
              Ir a FC/NC
            </button>
          </div>
        )}
      </div>

      {auditModalOpen && (
        <AuditHistoryModal
          open={auditModalOpen}
          onClose={() => setAuditModalOpen(false)}
          auditModalData={auditModalData}
          dateTimeFormatter={dateTimeFormatter}
          formatByCurrency={formatByCurrency}
          providersMap={providersMap}
        />
      )}
      {/* daily closings block removed from inline view */}
      {dailyClosingModalOpen && (
        <DailyClosingModal
          key={`daily-${dailyClosingModalOpen ? "open" : "closed"}-${editingDailyClosingId ?? dailyClosingInitialValues?.closingDate ?? "new"}`}
          open={dailyClosingModalOpen}
          dismissible={!requiredNightDailyClosingActive}
          onClose={handleCloseDailyClosing}
          onConfirm={handleConfirmDailyClosing}
          onTurnoChange={setDailyClosingTurno}
          initialValues={dailyClosingInitialValues}
          editId={editingDailyClosingId}
          onShowHistory={() => {
            setDailyClosingHistoryRange("today");
            setDailyClosingHistoryOpen(true);
          }}
          employees={employeeOptions}
          loadingEmployees={employeesLoading}
          currentBalanceCRC={currentBalanceCRC}
          currentBalanceUSD={currentBalanceUSD}
          requireSingleClosingReason={
            dailyClosingSingleReasonRequired &&
            !editingDailyClosingId &&
            !isSuperAdminUser &&
            !empresaUsesSingleClosing
          }
          managerReadonly={!editingDailyClosingId}
          turno={dailyClosingTurno}
          requireTurnoSelection={
            !editingDailyClosingId && isSuperAdminUser
          }
          cierreFondoVentasMinutesBeforeEnd={cierreFondoVentasMinutesBeforeEnd}
          cierreFondoVentasMinutesAfterEnd={cierreFondoVentasMinutesAfterEnd}
          previousReconciliation={dailyClosingTurno === "N" ? dailyClosingDayD?.reconciliation : null}
          cumulativeContica={dailyClosingTurno === "N" ? {
            r08: dailyClosingDayD?.reconciliation?.calculated.cumulativeR08 ?? 0,
            t11: dailyClosingDayD?.reconciliation?.calculated.cumulativeT11 ?? 0,
          } : { r08: 0, t11: 0 }}
          systemVerificationEnabled={activeEmpresaForCompany?.verificacionSistemas !== false}
        />
      )}

      {dailyClosingSummaryRecord && (
        <DailyClosingSummaryModal
          open={Boolean(dailyClosingSummaryRecord)}
          record={dailyClosingSummaryRecord}
          onClose={() => setDailyClosingSummaryRecord(null)}
        />
      )}

      {closingPaymentModalOpen && (
      <FacturaPaymentModal
        open={closingPaymentModalOpen}
        target={closingPaymentTarget}
        providerName={
          closingPaymentTarget
            ? providers.find(
                (provider) =>
                  provider.code === closingPaymentTarget.providerCode,
              )?.name || closingPaymentTarget.providerCode
            : ""
        }
        employeeOptions={employeeOptions}
        employeesLoading={employeesLoading}
        balanceCRC={currentBalanceCRC}
        balanceUSD={currentBalanceUSD}
        paymentAmount={closingPaymentAmount}
        paymentNotes={closingPaymentNotes}
        paymentManager2={closingPaymentManager2}
        selectedPaymentPaid={closingPaymentExactPaid}
        selectedPaymentBalance={closingPaymentExactBalance}
        selectedPaymentStatus={String(
          closingPaymentTarget?.paymentStatus || "PENDIENTE",
        )}
        paymentSubmitting={closingPaymentSubmitting}
        canSubmitFullPayment={closingCanSubmitFullPayment}
        allowPartialPayment={true}
        onClose={closeClosingInvoicePaymentModal}
        onPaymentAmountChange={setClosingPaymentAmount}
        onPaymentNotesChange={setClosingPaymentNotes}
        onPaymentManager2Change={setClosingPaymentManager2}
        onSubmitPartial={() => submitClosingInvoicePayment("partial")}
        onSubmitFull={() => submitClosingInvoicePayment("full")}
        onCashCounterUpdateError={() =>
          showToast(
            "El pago se guardó, pero el contador de Fondo General no pudo actualizarse. Revísalo antes del siguiente pago.",
            "warning",
            7000,
          )
        }
        pendingCreditNotes={closingPaymentAvailableCreditNotes}
        selectedCreditNoteIds={closingPaymentCreditNoteIds}
        onToggleCreditNote={(id) => {
          setClosingPaymentCreditNoteIds((prev) =>
            prev.includes(id)
              ? prev.filter((item) => item !== id)
              : [...prev, id],
          );
        }}
        creditNotesAppliedTotal={closingPaymentCreditNotesTotal}
        manualCreditNotes={closingPaymentManualCreditNotes}
        onAddManualCreditNote={() => {
          void openClosingManualCreditNoteModal();
        }}
        onRemoveManualCreditNote={(id) => {
          setClosingPaymentManualCreditNotes((prev) =>
            prev.filter((note) => note.id !== id),
          );
          setClosingPaymentCreditNoteIds((prev) =>
            prev.filter((noteId) => noteId !== id),
          );
        }}
      />
      )}

      <ConfirmModal
        open={confirmOpenCreateMovement}
        title="Confirmar empresa y cuenta"
        message={`Vas a registrar un movimiento en la empresa "${
          company || ""
        }" y en la cuenta "${accountKey}". Verifica que sea correcto antes de continuar.`}
        confirmText="Continuar"
        cancelText="Cancelar"
        actionType="change"
        onConfirm={confirmOpenCreateMovementNow}
        onCancel={cancelOpenCreateMovement}
      />

      <ConfirmModal
        open={missingShiftModalOpen}
        title="Turno no asignado"
        message={`No se cuenta con un turno (${missingShiftExpectedShift}) asignado para ${missingShiftDateKey || "hoy"}. Debes asignarlo en Control Horario para continuar.`}
        confirmText="Ir a Control Horario"
        cancelText="Cancelar"
        actionType="change"
        onConfirm={() => {
          setMissingShiftModalOpen(false);
          setMovementModalOpen(false);
          window.location.hash = "#controlhorario";
        }}
        onCancel={() => setMissingShiftModalOpen(false)}
      />

      {(confirmPhysicalCountOpen ||
        pendingCierreModalOpen ||
        confirmDeleteEntry?.open) && (
        <FondoConfirmModals
          confirmPhysicalCountOpen={confirmPhysicalCountOpen}
          cashOpeningLoading={cashOpeningLoading}
          handleCancelPhysicalCount={handleCancelPhysicalCount}
          handleOpenCashOpening={handleOpenCashOpening}
          pendingCierreModalOpen={pendingCierreModalOpen}
          closePendingCierreModal={closePendingCierreModal}
          confirmDeleteEntry={confirmDeleteEntry}
          deletionKind={movementDeletionKind}
          deletionRequesterOptions={deletionRequesterOptions}
          deletionRequestersLoading={deletionRequestersLoading}
          deleteMovementLoading={isSaving}
          confirmDeleteMovement={confirmDeleteMovement}
          cancelDeleteMovement={cancelDeleteMovement}
        />
      )}

      {cashOpeningModalOpen && (
        <CashOpeningModal
          key={`cash-opening-${cashOpeningModalOpen ? "open" : "closed"}-${cashOpeningEditingEntry?.id ?? cashOpeningInitialValues?.openingDate ?? "new"}`}
          open={cashOpeningModalOpen}
          required={Boolean(requiredCashOpeningWindow && !cashOpeningEditingEntry)}
          onClose={handleCloseCashOpening}
          onConfirm={handleConfirmCashOpening}
          initialValues={cashOpeningInitialValues}
          employees={employeeOptions}
          loadingEmployees={employeesLoading}
          currentBalanceCRC={currentBalanceCRC}
          currentBalanceUSD={currentBalanceUSD}
          managerReadonly={isRegularUser}
          persistDraft={!cashOpeningEditingEntry}
          draftStorageKey={`fondogeneral-cash-opening-modal-draft:${company || "default"}:${accountKey}`}
        />
      )}

      <ConfirmModal
        open={pendingZeroAmountCreditNoteModalOpen}
        title="NC pendiente en monto 0"
        message={`Existe ${
          pendingZeroAmountCreditNotes.length === 1
            ? "una nota de credito pendiente con monto 0"
            : `${pendingZeroAmountCreditNotes.length} notas de credito pendientes con monto 0`
        }. Debes corregir el monto desde FC/NC antes de agregar un movimiento.`}
        singleButton
        singleButtonText="Ir a FC/NC"
        actionType="change"
        onCancel={() => {
          setPendingZeroAmountCreditNoteModalOpen(false);
          window.location.hash = "#facturas";
        }}
        onConfirm={() => {}}
      />

      <ConfirmModal
        open={negativeBalanceModal.open}
        title="Saldo insuficiente"
        message={
          <div className="space-y-4">
            <p className="text-sm text-muted-foreground">
              Esta acción no puede llevarse a cabo porque el saldo quedaría en
              negativo.
            </p>

            <div className="rounded-lg border border-destructive/20 bg-destructive/5 p-4 space-y-3">
              <div className="flex justify-between items-center">
                <span className="text-sm text-muted-foreground">
                  Monto de la salida
                </span>
                <span className="font-semibold">
                  {negativeBalanceModal.currency === "USD" ? "$ " : "₡ "}
                  {new Intl.NumberFormat(
                    negativeBalanceModal.currency === "USD" ? "en-US" : "es-CR",
                    {
                      minimumFractionDigits: 0,
                      maximumFractionDigits: 0,
                    },
                  ).format(negativeBalanceModal.amount)}
                </span>
              </div>

              <div className="border-t border-destructive/20" />

              <div className="flex justify-between items-center">
                <span className="text-sm text-muted-foreground">
                  Saldo resultante
                </span>
                <span className="font-semibold text-destructive flex items-center gap-1">
                  <span>?</span>
                  {negativeBalanceModal.currency === "USD" ? "$ " : "₡ "}
                  {new Intl.NumberFormat(
                    negativeBalanceModal.currency === "USD" ? "en-US" : "es-CR",
                    {
                      minimumFractionDigits: 0,
                      maximumFractionDigits: 0,
                    },
                  ).format(negativeBalanceModal.resultingNegativeAmount)}
                </span>
              </div>
            </div>
          </div>
        }
        confirmText="De Acuerdo"
        cancelText=""
        singleButton={true}
        singleButtonText="De Acuerdo"
        actionType="assign"
        onConfirm={() =>
          setNegativeBalanceModal({
            open: false,
            amount: 0,
            currency: "CRC",
            resultingNegativeAmount: 0,
          })
        }
        onCancel={() =>
          setNegativeBalanceModal({
            open: false,
            amount: 0,
            currency: "CRC",
            resultingNegativeAmount: 0,
          })
        }
      />

      {dailyClosingHistoryOpen && (
      <DailyClosingHistoryModal
        open={dailyClosingHistoryOpen}
        onClose={() => setDailyClosingHistoryOpen(false)}
        closingsAreLoading={closingsAreLoading}
        dailyClosings={dailyClosings}
        quickRange={dailyClosingHistoryRange}
        onQuickRangeChange={setDailyClosingHistoryRange}
        dailyClosingDateFormatter={dailyClosingDateFormatter}
        dateTimeFormatter={dateTimeFormatter}
        buildBreakdownLines={buildBreakdownLines}
        formatByCurrency={formatByCurrency}
        formatDailyClosingDiff={formatDailyClosingDiff}
        getDailyClosingDiffClass={getDailyClosingDiffClass}
        fondoEntries={fondoEntries}
        isAutoAdjustmentProvider={isAutoAdjustmentProvider}
        expandedClosings={expandedClosings}
        setExpandedClosings={setExpandedClosings}
        canDeleteLatestClosing={
          Boolean(isSuperAdminUser) &&
          accountKey === "FondoGeneral" &&
          Boolean((company || "").trim()) &&
          dailyClosings.length > 0
        }
        latestClosingLabel={latestDailyClosingLabel}
        deletionRequesterOptions={deletionRequesterOptions}
        deletionRequestersLoading={deletionRequestersLoading}
        onDeleteLatestClosing={handleDeleteLatestDailyClosing}
      />
      )}
    </div>
  );
}
