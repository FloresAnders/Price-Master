"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { DocumentData, QueryDocumentSnapshot } from "firebase/firestore";
import {
  Plus,
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  RotateCcw,
  Search,
  ChevronDown,
  CreditCard,
  ShoppingCart,
  Clock,
  CheckCircle,
  Eye,
  FileText,
  Pencil,
  BadgeCheck,
  Save,
  Trash2,
  X,
} from "lucide-react";
import { useProviders } from "@/hooks/useProviders";
import { useAuth } from "@/hooks/useAuth";
import { useActorOwnership } from "@/hooks/useActorOwnership";
import useToast from "@/hooks/useToast";
import {
  FacturasService,
  type FacturaMovement,
} from "@/services/facturas";
import { PendingInvoiceDeletionRequestsService } from "@/services/pending-invoice-deletion-requests";
import {
  MovimientosFondosService,
  type MovementCurrencyKey,
} from "@/services/movimientos-fondos";
import { DailyClosingsService } from "@/services/daily-closings";
import { EmpresasService } from "@/services/empresas";
import { SchedulesService } from "@/services/schedules";
import CreateInvoiceDrawer from "../components/drawers/CreateInvoiceDrawer";
import { ManualCreditNoteDrawer } from "../components/drawers/ManualCreditNoteDrawer";
import ConfirmModal from "@/components/ui/ConfirmModal";
import { ModalDialog } from "@/components/ui/ModalDialog";
import {
  resolveEmployeesFromControlHorario,
  resolveManagerFromControlHorario,
  type ShiftCode,
} from "@/utils/controlHorarioManager";
import { getAuthoritativeNowISO } from "@/utils/serverTime";
import { getConfiguredShiftHours } from "@/utils/companyShiftHours";
import { CIERRE_FONDO_VENTAS_MINUTES_AFTER_END } from "../constants";
import { resolveFacturaPaymentType } from "./facturaPaymentType";
import {
  EMPTY_FACTURA_APPLIED_SEARCH_FILTERS,
  matchesFacturaAppliedFilters,
  normalizeFacturaAppliedSearchFilters,
  resolveFacturaBalance,
  resolveFacturaPaidAmount,
  resolveFacturaSearchPaymentTypes,
  resolveFacturaStatus,
  resolveFacturaStatusLabel,
  type FacturaAppliedSearchFilters,
  type FacturaViewFilter,
} from "./facturaSearchFilters";
import { resolveCreateInvoiceOpeningDecision } from "./createInvoiceShiftManager";
import { mergeSavedFacturas, type FacturaQueryView } from "./mergeSavedFacturas";
import { FacturaMobileCard } from "./FacturaMobileCard";
import { validateFondoGeneralOpeningRequirement } from "../utils/fondo/openingRequirement";
import { shouldBypassPendingNightDailyClosing } from "../utils/closing/pendingNightDailyClosing";
import { resolveFcrPaymentAmounts } from "../utils/fondo/fcrPaymentAmounts";
import {
  appendManualCreditNoteDraft,
  type ManualCreditNoteDraft,
} from "../utils/fondo/manualCreditNoteDrafts";
import {
  buildManualCreditNoteMovement,
  isInvoicePaymentApplicationValid,
  resolveInvoicePaymentCreditNotes,
  resolvePendingCreditNoteOptionsForInvoice,
} from "../utils/invoicePayment/creditNotes";
import { commitFcrPayments } from "../utils/invoicePayment/fcrLedgerTransaction";
import { writeLedgerLocalCacheIfCurrent } from "../hooks/fondo/ledgerSnapshotGuard";
import { resolveAnnualDateRange } from "../utils/annualDateRange";
import { invalidateFondoCache } from "@/services/fondo-cache";
import { usePendingClosingCreditInvoices } from "../hooks/usePendingClosingCreditInvoices";
import type { FondoEntry } from "../types";

import type { Empresas } from "../../../types/firestore";

const formatMovementType = (type: string) => {
  const trimmed = String(type || "").trim();
  if (!trimmed) return "";
  return trimmed.replace(/_/g, " ");
};

const roundMoney2 = (value: unknown): number => {
  const parsed = typeof value === "number" ? value : Number(value);
  return Number.isFinite(parsed) ? Math.round(parsed * 100) / 100 : 0;
};

const sanitizeMoneyInput = (value: string) => {
  const stripped = value.replace(/\s/g, "").replace(/[^\d.,]/g, "");
  const decimalIndex = Math.max(
    stripped.lastIndexOf(","),
    stripped.lastIndexOf("."),
  );
  if (decimalIndex === -1) return stripped.replace(/[.,]/g, "");
  const integerPart = stripped.slice(0, decimalIndex).replace(/[.,]/g, "");
  const fractionPart = stripped
    .slice(decimalIndex + 1)
    .replace(/[.,]/g, "")
    .slice(0, 2);
  return fractionPart.length > 0
    ? `${integerPart}.${fractionPart}`
    : `${integerPart}.`;
};

const formatInvoiceDocTypeLabel = (value: string) => {
  const docType = String(value || "")
    .trim()
    .toUpperCase();
  if (docType === "FCR") return "Factura a Credito";
  if (docType === "NC") return "Nota de Credito";
  if (docType === "FCO") return "Factura a Contado";
  return formatMovementType(docType);
};

const buildFacturaMovementId = (): string =>
  `FAC-${Date.now()}-${Math.random().toString(36).slice(2, 8).toUpperCase()}`;

const dateKeyFromDate = (date: Date): string => {
  const yyyy = date.getFullYear();
  const mm = String(date.getMonth() + 1).padStart(2, "0");
  const dd = String(date.getDate()).padStart(2, "0");
  return `${yyyy}-${mm}-${dd}`;
};

const dateKeyInCostaRica = (iso: string): string => {
  try {
    const parts = new Intl.DateTimeFormat("en-CA", {
      timeZone: "America/Costa_Rica",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).formatToParts(new Date(iso));
    const yyyy = parts.find((p) => p.type === "year")?.value;
    const mm = parts.find((p) => p.type === "month")?.value;
    const dd = parts.find((p) => p.type === "day")?.value;
    if (!yyyy || !mm || !dd) return "";
    return `${yyyy}-${mm}-${dd}`;
  } catch {
    return "";
  }
};

const formatKeyToDisplay = (key: string): string => {
  const parts = String(key || "").split("-");
  if (parts.length !== 3) return key;
  const [yyyy, mm, dd] = parts;
  return `${dd}/${mm}/${yyyy}`;
};

const SHARED_COMPANY_STORAGE_KEY = "fg_selected_company_shared";

const CIERRE_FONDO_VENTAS_PROVIDER_NAME = "CIERRE FONDO VENTAS";

const isFacturaPaymentRecord = (movement: FacturaMovement): boolean =>
  String(movement.id || "").startsWith("fcr-pago-");

export default function FacturasCreditoPage() {
  const { user } = useAuth();
  const { showToast } = useToast();
  const { ownerIds: actorOwnerIds } = useActorOwnership(user);
  const company = useMemo(
    () => String(user?.ownercompanie || "").trim(),
    [user?.ownercompanie],
  );

  const isAdminOrSuperAdmin =
    user?.role === "admin" || user?.role === "superadmin";
  const [selectedCompany, setSelectedCompany] = useState(() => {
    if (!isAdminOrSuperAdmin) return company;
    try {
      const stored = localStorage.getItem(SHARED_COMPANY_STORAGE_KEY);
      return stored || company;
    } catch {
      return company;
    }
  });
  const selectedCompanyRef = useRef(selectedCompany);
  selectedCompanyRef.current = selectedCompany;

  useEffect(() => {
    if (!isAdminOrSuperAdmin) {
      setSelectedCompany(company);
    }
  }, [company, isAdminOrSuperAdmin]);

  const { providers, loading: providersLoading } =
    useProviders(selectedCompany);

  const [movements, setMovements] = useState<FacturaMovement[]>([]);
  const movementsRef = useRef<FacturaMovement[]>([]);
  movementsRef.current = movements;
  const loadedMovementsQueryKeyRef = useRef("");
  const savedMovementsRevisionRef = useRef(0);
  const [reloadMovementsVersion, setReloadMovementsVersion] = useState(0);
  const [movementsLoading, setMovementsLoading] = useState(false);
  const [movementsLoadingMore, setMovementsLoadingMore] = useState(false);
  const [movementsHasMore, setMovementsHasMore] = useState(false);
  const movementsCursorRef =
    useRef<QueryDocumentSnapshot<DocumentData> | null>(null);
  const [paymentModalOpen, setPaymentModalOpen] = useState(false);
  const [paymentTarget, setPaymentTarget] = useState<FacturaMovement | null>(
    null,
  );
  const [paymentAmount, setPaymentAmount] = useState("");
  const [paymentNotes, setPaymentNotes] = useState("");
  const [paymentManager2, setPaymentManager2] = useState("");
  const [paymentSubmitting, setPaymentSubmitting] = useState(false);
  const [paymentCreditNoteIds, setPaymentCreditNoteIds] = useState<string[]>([]);
  const [paymentManualCreditNotes, setPaymentManualCreditNotes] = useState<
    ManualCreditNoteDraft[]
  >([]);
  const [manualCreditNoteOpen, setManualCreditNoteOpen] = useState(false);
  const [manualCreditNoteInvoiceNumber, setManualCreditNoteInvoiceNumber] =
    useState("");
  const [manualCreditNoteAmount, setManualCreditNoteAmount] = useState("");
  const [manualCreditNoteObservation, setManualCreditNoteObservation] =
    useState("");
  const [manualCreditNoteError, setManualCreditNoteError] = useState("");
  const [paymentBalances, setPaymentBalances] = useState({ CRC: 0, USD: 0 });
  const [createDrawerOpen, setCreateDrawerOpen] = useState(false);
  const [createSubmitting, setCreateSubmitting] = useState(false);
  const [createProviderCode, setCreateProviderCode] = useState("");
  const [createProviderFilter, setCreateProviderFilter] = useState("");
  const [createOnlyInventoryProviders, setCreateOnlyInventoryProviders] =
    useState(true);
  const [isCreateProviderDropdownOpen, setIsCreateProviderDropdownOpen] =
    useState(false);
  const [createInvoiceNumber, setCreateInvoiceNumber] = useState("");
  const [createAdditionalInvoices, setCreateAdditionalInvoices] = useState<
    Array<{ invoiceNumber: string; amount: string }>
  >([]);
  const [createInvoiceDocType, setCreateInvoiceDocType] = useState<
    "FCR" | "NC"
  >("FCR");
  const [createAmount, setCreateAmount] = useState("");
  const [createCurrency, setCreateCurrency] =
    useState<MovementCurrencyKey>("CRC");
  const [createNotes, setCreateNotes] = useState("");
  const [createManager, setCreateManager] = useState("");
  const [createFormError, setCreateFormError] = useState<string | null>(null);
  const [confirmZeroNCOpen, setConfirmZeroNCOpen] = useState(false);
  const [editZeroNCTarget, setEditZeroNCTarget] =
    useState<FacturaMovement | null>(null);
  const [editZeroNCAmount, setEditZeroNCAmount] = useState("");
  const [editZeroNCError, setEditZeroNCError] = useState<string | null>(null);
  const [editZeroNCSubmitting, setEditZeroNCSubmitting] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<FacturaMovement | null>(null);
  const [deleteConfirmOpen, setDeleteConfirmOpen] = useState(false);
  const [deleteSubmitting, setDeleteSubmitting] = useState(false);
  const [deletionRequestSubmittingId, setDeletionRequestSubmittingId] =
    useState<string | null>(null);
  const [pendingDeletionRequestIds, setPendingDeletionRequestIds] = useState<
    Set<string>
  >(new Set());
  const [deletionRequestTarget, setDeletionRequestTarget] =
    useState<FacturaMovement | null>(null);
  const [deletionRequestReason, setDeletionRequestReason] = useState("");
  const [deletionRequestError, setDeletionRequestError] = useState<string | null>(
    null,
  );
  const {
    pendingCreditNotes,
    setPendingCreditNotes,
  } = usePendingClosingCreditInvoices({
    company: selectedCompany,
    enabled: Boolean(selectedCompany) && paymentModalOpen,
  });

  // Filter state (mirrors Fondo toolbar names)
  const [, setProviderFilter] = useState("");
  const [filterProviderCode, setFilterProviderCode] = useState<string>("all");
  const [isProviderDropdownOpen, setIsProviderDropdownOpen] = useState(false);

  const [, setTypeFilter] = useState("");
  const [filterPaymentType, setFilterPaymentType] = useState<string>("all");
  const [isTypeDropdownOpen, setIsTypeDropdownOpen] = useState(false);

  const [docTypeFilter, setDocTypeFilter] = useState<
    "all" | "FCR" | "NC" | "FCO"
  >("all");
  const [, setDocTypeFilterLabel] = useState("");
  const [isDocTypeDropdownOpen, setIsDocTypeDropdownOpen] = useState(false);
  const [providerDropdownQuery, setProviderDropdownQuery] = useState("");
  const [typeDropdownQuery, setTypeDropdownQuery] = useState("");
  const [docTypeDropdownQuery, setDocTypeDropdownQuery] = useState("");

  const [searchQuery, setSearchQuery] = useState("");
  const [notesSearchQuery, setNotesSearchQuery] = useState("");
  const [appliedSearchFilters, setAppliedSearchFilters] =
    useState<FacturaAppliedSearchFilters>(() => ({
      ...EMPTY_FACTURA_APPLIED_SEARCH_FILTERS,
    }));
  const [filterEditedOnly, setFilterEditedOnly] = useState(false);
  const [filterPendingCredit, setFilterPendingCredit] = useState(false);
  const [filterNCPending, setFilterNCPending] = useState(false);
  const [filterPagada, setFilterPagada] = useState(false);
  const [filterPartial, setFilterPartial] = useState(false);
  const [filterRebajadas, setFilterRebajadas] = useState(false);
  const [totalsExpanded, setTotalsExpanded] = useState(false);
  const resetViewFilters = useCallback(() => {
    setFilterEditedOnly(false);
    setFilterPendingCredit(false);
    setFilterNCPending(false);
    setFilterPagada(false);
    setFilterPartial(false);
    setFilterRebajadas(false);
  }, []);
  const setExclusiveViewFilter = useCallback(
    (
      filter:
        | "filterEditedOnly"
        | "filterPendingCredit"
        | "filterNCPending"
        | "filterPagada"
        | "filterPartial"
        | "filterRebajadas",
      checked: boolean,
    ) => {
      resetViewFilters();
      if (!checked) return;
      if (filter === "filterEditedOnly") setFilterEditedOnly(true);
      if (filter === "filterPendingCredit") setFilterPendingCredit(true);
      if (filter === "filterNCPending") setFilterNCPending(true);
      if (filter === "filterPagada") setFilterPagada(true);
      if (filter === "filterPartial") setFilterPartial(true);
      if (filter === "filterRebajadas") setFilterRebajadas(true);
    },
    [resetViewFilters],
  );
  const draftViewFilter: FacturaViewFilter = filterPendingCredit
    ? "pending-credit"
    : filterNCPending
      ? "pending-credit-note"
      : filterPagada
        ? "paid"
        : filterPartial
          ? "partial"
          : filterRebajadas
            ? "discounted"
            : null;
  const hasActiveStatusFilter = Boolean(appliedSearchFilters.view);
  const hasActiveViewFilter = hasActiveStatusFilter || filterEditedOnly;
  const [rememberFilters] = useState(() => {
    if (typeof window !== "undefined") {
      return localStorage.getItem("fg_rememberFilters") === "true";
    }
    return false;
  });

  const previousSearchCompanyRef = useRef(selectedCompany);
  useEffect(() => {
    if (previousSearchCompanyRef.current === selectedCompany) return;
    previousSearchCompanyRef.current = selectedCompany;
    setFilterProviderCode("all");
    setProviderFilter("");
    setProviderDropdownQuery("");
    setFilterPaymentType("all");
    setTypeFilter("");
    setTypeDropdownQuery("");
    setSearchQuery("");
    setNotesSearchQuery("");
    resetViewFilters();
    setAppliedSearchFilters({ ...EMPTY_FACTURA_APPLIED_SEARCH_FILTERS });
    setFromFilter(null);
    setToFilter(null);
    setAppliedFromFilter(null);
    setAppliedToFilter(null);
    setQuickRange(null);
    setPageIndex(0);
  }, [resetViewFilters, selectedCompany]);

  const [fromFilter, setFromFilter] = useState<string | null>(null);
  const [toFilter, setToFilter] = useState<string | null>(null);
  const [appliedFromFilter, setAppliedFromFilter] = useState<string | null>(
    null,
  );
  const [appliedToFilter, setAppliedToFilter] = useState<string | null>(null);
  const [quickRange, setQuickRange] = useState<string | null>(null);

  const [calendarFromOpen, setCalendarFromOpen] = useState(false);
  const [calendarToOpen, setCalendarToOpen] = useState(false);
  const [calendarFromMonth, setCalendarFromMonth] = useState<Date>(() => {
    const m = new Date();
    m.setDate(1);
    m.setHours(0, 0, 0, 0);
    return m;
  });
  const [calendarToMonth, setCalendarToMonth] = useState<Date>(() => {
    const m = new Date();
    m.setDate(1);
    m.setHours(0, 0, 0, 0);
    return m;
  });

  const [pageIndex, setPageIndex] = useState(0);
  const [rowsPerPage, setRowsPerPage] = useState<"daily" | number>("daily");
  const [currentDailyKey, setCurrentDailyKey] = useState(() =>
    dateKeyFromDate(new Date()),
  );

  const [filtersDropdownOpen, setFiltersDropdownOpen] = useState(false);

  const fromButtonRef = React.useRef<HTMLButtonElement | null>(null);
  const toButtonRef = React.useRef<HTMLButtonElement | null>(null);
  const fromCalendarRef = React.useRef<HTMLDivElement | null>(null);
  const toCalendarRef = React.useRef<HTMLDivElement | null>(null);
  const providerDropdownRef = React.useRef<HTMLDivElement | null>(null);
  const typeDropdownRef = React.useRef<HTMLDivElement | null>(null);
  const docTypeDropdownRef = React.useRef<HTMLDivElement | null>(null);
  const filtersDropdownRef = React.useRef<HTMLDivElement | null>(null);

  // Column widths for resizable columns (px based) with persistence
  const [columnWidths, setColumnWidths] = useState<Record<string, string>>(
    () => {
      const defaults: Record<string, string> = {
        fecha: "80px",
        proveedor: "250px",
        factura: "120px",
        tipo: "160px",
        monto: "170px",
        estado: "240px",
        accion: "170px",
      };
      try {
        if (typeof window !== "undefined") {
          const raw = localStorage.getItem("facturas-columnWidths");
          if (raw) {
            const parsed = JSON.parse(raw || "{}");
            return { ...defaults, ...parsed };
          }
        }
      } catch {
        // ignore and use defaults
      }
      return defaults;
    },
  );
  const resizingRef = React.useRef<{
    key: string;
    startX: number;
    startWidth: number;
  } | null>(null);

  const startResizing = (event: React.MouseEvent, key: string) => {
    event.preventDefault();
    const startWidth = parseInt(columnWidths[key] || "100", 10) || 100;
    resizingRef.current = { key, startX: event.clientX, startWidth };
  };

  useEffect(() => {
    const onMove = (e: MouseEvent) => {
      const r = resizingRef.current;
      if (!r) return;
      const delta = e.clientX - r.startX;
      const newW = Math.max(40, r.startWidth + delta);
      setColumnWidths((prev) => ({ ...prev, [r.key]: `${newW}px` }));
    };
    const onUp = () => {
      resizingRef.current = null;
    };
    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);
    return () => {
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", onUp);
    };
  }, [columnWidths]);

  // Persist column widths when changed
  useEffect(() => {
    try {
      if (typeof window !== "undefined") {
        localStorage.setItem(
          "facturas-columnWidths",
          JSON.stringify(columnWidths),
        );
      }
    } catch {
      // ignore storage errors
    }
  }, [columnWidths]);

  const todayKey = useMemo(() => dateKeyFromDate(new Date()), []);

  // Recalcular todayKey cada minuto para sesiones largas
  useEffect(() => {
    const id = window.setInterval(() => {
       
      setComputedTodayKey(dateKeyFromDate(new Date()));
    }, 60_000);
    return () => window.clearInterval(id);
  }, []);

  const [computedTodayKey, setComputedTodayKey] = useState(() => dateKeyFromDate(new Date()));
  const effectiveTodayKey = computedTodayKey || todayKey;
  const companySelectId = "facturas-company-select";
  const [availableCompanies, setAvailableCompanies] = useState<Empresas[]>([]);
  const [pendingCierreDeCaja, setPendingCierreDeCaja] = useState(false);
  const [pendingCierreModalOpen, setPendingCierreModalOpen] = useState(false);
  const [availableCompaniesLoading, setAvailableCompaniesLoading] =
    useState(false);
  const [availableCompaniesError, setAvailableCompaniesError] = useState<
    string | null
  >(null);
  const [companyEmployees, setCompanyEmployees] = useState<string[]>([]);
  const [configuredShiftEmployees, setConfiguredShiftEmployees] = useState<
    string[]
  >([]);
  const [employeesLoading, setEmployeesLoading] = useState(false);
  const [createManagerLockedByShift, setCreateManagerLockedByShift] =
    useState(false);

  const [missingShiftModalOpen, setMissingShiftModalOpen] = useState(false);
  const [missingShiftExpectedShift, setMissingShiftExpectedShift] =
    useState<ShiftCode>("D");
  const [missingShiftDateKey, setMissingShiftDateKey] = useState("");

  const getMonthlySchedulesCached = useCallback(
    (locationValue: string, year: number, month0: number) =>
      SchedulesService.getSchedulesByLocationYearMonth(locationValue, year, month0),
    [],
  );

  const getCompanyKey = useCallback(
    (emp: Empresas) =>
      String(emp?.name || emp?.ubicacion || emp?.id || "").trim(),
    [],
  );

  const selectedEmpresaMeta = useMemo(() => {
    const normalize = (value: unknown) =>
      String(value || "")
        .trim()
        .toLowerCase();
    const normalizedSelected = normalize(selectedCompany);
    if (!normalizedSelected) return null;
    return (
      availableCompanies.find((emp) => {
        const candidates = [emp?.name, emp?.ubicacion, emp?.id]
          .map(normalize)
          .filter(Boolean);
        return candidates.includes(normalizedSelected);
      }) ?? null
    );
  }, [availableCompanies, selectedCompany]);

  const selectedUsesConfiguredShiftHours = useMemo(
    () => getConfiguredShiftHours(selectedEmpresaMeta) !== null,
    [selectedEmpresaMeta],
  );

  const getSelectedCompanyKeys = useCallback(() => {
    const normalizedCompany = String(selectedCompany || "").trim();
    if (!normalizedCompany) return [];

    const set = new Set<string>();
    set.add(normalizedCompany);
    [
      selectedEmpresaMeta?.name,
      selectedEmpresaMeta?.ubicacion,
      selectedEmpresaMeta?.id,
    ]
      .map((v) => (typeof v === "string" ? v.trim() : String(v || "").trim()))
      .filter(Boolean)
      .forEach((v) => set.add(v));
    return Array.from(set);
  }, [selectedCompany, selectedEmpresaMeta]);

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

  const getFetchDateRange = useCallback(() => {
    const nowKey = dateKeyFromDate(new Date());

    if (appliedFromFilter && appliedToFilter) {
      const from = appliedFromFilter;
      let to = appliedToFilter;
      if (from > to) to = from;
      const startDate = new Date(from + "T06:00:00.000Z");
      const endDate = new Date(to + "T06:00:00.000Z");
      endDate.setDate(endDate.getDate() + 1);
      return {
        startIso: startDate.toISOString(),
        endIso: endDate.toISOString(),
      };
    }

    if (appliedFromFilter && !appliedToFilter) {
      const startDate = new Date(appliedFromFilter + "T06:00:00.000Z");
      const endDate = new Date(nowKey + "T06:00:00.000Z");
      endDate.setDate(endDate.getDate() + 1);
      return {
        startIso: startDate.toISOString(),
        endIso: endDate.toISOString(),
      };
    }

    if (!appliedFromFilter && appliedToFilter) {
      const endDate = new Date(appliedToFilter + "T06:00:00.000Z");
      endDate.setDate(endDate.getDate() + 1);
      return {
        startIso: "1970-01-01T06:00:00.000Z",
        endIso: endDate.toISOString(),
      };
    }

    const day = currentDailyKey || dateKeyFromDate(new Date());
    const startOfDay = new Date(day + "T06:00:00.000Z");
    const endOfDay = new Date(startOfDay);
    endOfDay.setDate(endOfDay.getDate() + 1);
    return {
      startIso: startOfDay.toISOString(),
      endIso: endOfDay.toISOString(),
    };
  }, [appliedFromFilter, appliedToFilter, currentDailyKey]);

  const queryView: FacturaQueryView = useMemo(() => {
    const range = getFetchDateRange();
    return {
      company: selectedCompany,
      startIso: range.startIso,
      endIso: range.endIso,
      filterEditedOnly,
      providerCode: appliedSearchFilters.providerCode === "all" ? "" : appliedSearchFilters.providerCode,
      paymentType: appliedSearchFilters.paymentType === "all" ? "" : appliedSearchFilters.paymentType,
      invoiceNumber: appliedSearchFilters.invoiceNumber || "",
      limit: 800,
    };
  }, [selectedCompany, filterEditedOnly, appliedSearchFilters, getFetchDateRange]);
  const queryViewRef = useRef(queryView);
  queryViewRef.current = queryView;

  const refreshPendingDeletionRequests = useCallback(async (companyName: string) => {
    const requests = await PendingInvoiceDeletionRequestsService.getPendingDeletionRequestsByCompany(companyName);
    if (selectedCompanyRef.current !== companyName) return;
    setPendingDeletionRequestIds(new Set(requests.map((request) => request.invoiceId).filter(Boolean)));
  }, []);

  const applySavedMovements = useCallback((companyName: string, saved: FacturaMovement[]) => {
    if (selectedCompanyRef.current !== companyName) return;
    savedMovementsRevisionRef.current += 1;
    void refreshPendingDeletionRequests(companyName).catch((error) => {
      console.error("[FACTURAS] Error loading deletion requests:", error);
    });
    if (loadedMovementsQueryKeyRef.current !== JSON.stringify(queryViewRef.current)) {
      setReloadMovementsVersion((version) => version + 1);
      return;
    }
    const result = mergeSavedFacturas(movementsRef.current, saved, queryViewRef.current);
    movementsRef.current = result.movements;
    setMovements(result.movements);
    if (result.requiresReload) setReloadMovementsVersion((version) => version + 1);
  }, [refreshPendingDeletionRequests]);

  useEffect(() => {
    setColumnWidths((prev) => {
      const next = { ...prev };
      const minimums: Record<string, number> = {
        monto: 170,
        estado: 240,
        accion: 170,
      };
      let changed = false;

      Object.entries(minimums).forEach(([key, minimum]) => {
        const current = parseInt(String(prev[key] || "0"), 10) || 0;
        if (current < minimum) {
          next[key] = `${minimum}px`;
          changed = true;
        }
      });

      return changed ? next : prev;
    });
  }, []);

  const actorOwnerIdSet = useMemo(
    () => new Set(actorOwnerIds.map((id) => String(id).trim()).filter(Boolean)),
    [actorOwnerIds],
  );

  const visibleCompanies = useMemo(() => {
    if (user?.role === "superadmin") return availableCompanies;
    if (actorOwnerIdSet.size === 0) return [];

    return availableCompanies.filter((emp) => {
      const ownerId = String(emp?.ownerId || "").trim();
      return ownerId ? actorOwnerIdSet.has(ownerId) : false;
    });
  }, [availableCompanies, actorOwnerIdSet, user?.role]);

  const paymentEmployeeOptions = useMemo(() => {
    const unique = new Set<string>();
    const add = (value: unknown) => {
      const name = String(value || "").trim();
      if (name) unique.add(name);
    };

    if (selectedUsesConfiguredShiftHours) {
      configuredShiftEmployees.forEach((name) => add(name));
      if (configuredShiftEmployees.includes(paymentManager2)) add(paymentManager2);
      return Array.from(unique).sort((a, b) =>
        a.localeCompare(b, "es", { sensitivity: "base" }),
      );
    }

    companyEmployees.forEach((name) => add(name));

    if (user?.role === "admin" || user?.role === "superadmin") {
      add(user?.name);
      add(user?.email);
    }

    add(paymentManager2);

    return Array.from(unique).sort((a, b) =>
      a.localeCompare(b, "es", { sensitivity: "base" }),
    );
  }, [
    companyEmployees,
    configuredShiftEmployees,
    selectedUsesConfiguredShiftHours,
    paymentManager2,
    user?.email,
    user?.name,
    user?.role,
  ]);

  const createPaymentType = useMemo(
    () => resolveFacturaPaymentType("PENDIENTE"),
    [],
  );

  const filteredCreateProviders = useMemo(
    () =>
      providers
        .filter((provider) => {
          if (provider.active === false) return false;
          if (createOnlyInventoryProviders) {
            const providerType = String(provider.type || "")
              .trim()
              .toUpperCase();
            if (providerType !== "COMPRA INVENTARIO") return false;
          }

          const byName = String(provider.name || "")
            .toLowerCase()
            .includes(createProviderFilter.toLowerCase());
          const byCode = String(provider.code || "")
            .toLowerCase()
            .includes(createProviderFilter.toLowerCase());
          return byName || byCode;
        })
        .sort((a, b) =>
          String(a.name || a.code).localeCompare(
            String(b.name || b.code),
            "es",
            {
              sensitivity: "base",
            },
          ),
        ),
    [createOnlyInventoryProviders, createProviderFilter, providers],
  );

  useEffect(() => {
    if (!createProviderCode) {
      setCreateProviderFilter("");
      return;
    }

    const selected = providers.find(
      (provider) => provider.code === createProviderCode,
    );

    setCreateProviderFilter(
      selected ? `${selected.name} (${selected.code})` : createProviderCode,
    );
  }, [createProviderCode, providers]);

  const resolveConfiguredShiftEmployeesForNow = useCallback(
    async (nowISO: string) => {
      if (!selectedUsesConfiguredShiftHours || !selectedEmpresaMeta) return null;

      const companyKeysToTry = getSelectedCompanyKeys();
      if (companyKeysToTry.length === 0) return null;

      const yearMonthFormatter = new Intl.DateTimeFormat("en-US", {
        timeZone: "America/Costa_Rica",
        year: "numeric",
        month: "2-digit",
      });
      const ymParts = yearMonthFormatter.formatToParts(new Date(nowISO));
      const year = Number(ymParts.find((p) => p.type === "year")?.value);
      const month1 = Number(ymParts.find((p) => p.type === "month")?.value);
      const month0 = Math.max(0, Math.min(11, month1 - 1));
      const dateKey = dateKeyInCostaRica(nowISO);
      if (!Number.isFinite(year) || !Number.isFinite(month1)) {
        return { dateKey, employees: [] };
      }

      const scheduleMonths = new Map<string, { year: number; month0: number }>();
      scheduleMonths.set(`${year}-${month0}`, { year, month0 });
      const previousParts = yearMonthFormatter.formatToParts(
        new Date(new Date(nowISO).getTime() - 24 * 60 * 60 * 1000),
      );
      const previousYear = Number(
        previousParts.find((p) => p.type === "year")?.value,
      );
      const previousMonth1 = Number(
        previousParts.find((p) => p.type === "month")?.value,
      );
      if (Number.isFinite(previousYear) && Number.isFinite(previousMonth1)) {
        const previousMonth0 = Math.max(0, Math.min(11, previousMonth1 - 1));
        scheduleMonths.set(`${previousYear}-${previousMonth0}`, {
          year: previousYear,
          month0: previousMonth0,
        });
      }
      const schedulesLists = await Promise.all(
        companyKeysToTry.flatMap((key) =>
          Array.from(scheduleMonths.values()).map((target) =>
            getMonthlySchedulesCached(key, target.year, target.month0),
          ),
        ),
      );
      const resolution = resolveEmployeesFromControlHorario({
        nowISO,
        empresa: selectedEmpresaMeta,
        monthSchedules: schedulesLists.flat(),
        nightGraceMinutes:
          selectedEmpresaMeta.cierreFondoVentasMinutesAfterEnd ??
          CIERRE_FONDO_VENTAS_MINUTES_AFTER_END,
      });
      if (resolution.mode === "manual") {
        return { dateKey, employees: [], outsideHorario: true as const };
      }
      if (resolution.mode === "missing") {
        return {
          dateKey: resolution.dateKey,
          employees: [],
          expectedShift: resolution.expectedShift,
        };
      }
      return {
        dateKey: resolution.dateKey,
        employees: resolution.employees,
        expectedShift: resolution.expectedShift,
      };
    },
    [
      getMonthlySchedulesCached,
      getSelectedCompanyKeys,
      selectedUsesConfiguredShiftHours,
      selectedEmpresaMeta,
    ],
  );

  const resetCreateForm = useCallback(() => {
    setCreateProviderCode("");
    setCreateProviderFilter("");
    setCreateOnlyInventoryProviders(true);
    setIsCreateProviderDropdownOpen(false);
    setCreateInvoiceNumber("");
    setCreateAdditionalInvoices([]);
    setCreateInvoiceDocType("FCR");
    setCreateAmount("");
    setCreateCurrency("CRC");
    setCreateNotes("");
    setCreateManager(
      selectedUsesConfiguredShiftHours
        ? configuredShiftEmployees[0] || ""
        : String(user?.name || user?.email || "").trim(),
    );
    setCreateFormError(null);
  }, [
    configuredShiftEmployees,
    selectedUsesConfiguredShiftHours,
    user?.email,
    user?.name,
  ]);

  const handleCloseCreateDrawer = useCallback(() => {
    setCreateDrawerOpen(false);
    setIsCreateProviderDropdownOpen(false);
    setCreateFormError(null);
  }, []);

  const resolveShiftManagerForNow = useCallback(
    async (nowISO: string) => {
      const empresa = selectedEmpresaMeta;
      const normalizedCompany = String(selectedCompany || "").trim();
      if (!empresa || !normalizedCompany) return null;

      const companyKeysToTry = getSelectedCompanyKeys();
      if (companyKeysToTry.length === 0) return null;

      const ymParts = new Intl.DateTimeFormat("en-US", {
        timeZone: "America/Costa_Rica",
        year: "numeric",
        month: "2-digit",
      }).formatToParts(new Date(nowISO));
      const year = Number(ymParts.find((p) => p.type === "year")?.value);
      const month1 = Number(ymParts.find((p) => p.type === "month")?.value);
      const month0 = Math.max(0, Math.min(11, month1 - 1));
      if (!Number.isFinite(year) || !Number.isFinite(month1)) return null;

      const schedulesLists = await Promise.all(
        companyKeysToTry.map((key) => getMonthlySchedulesCached(key, year, month0)),
      );
      const monthSchedules = schedulesLists.flat();
      return resolveManagerFromControlHorario({
        nowISO,
        empresa,
        monthSchedules,
        closingMovements: movements as Array<{
          createdAt?: string;
          providerCode?: string;
        }>,
        providers,
        cierreFondoVentasMinutesAfterEnd:
          selectedEmpresaMeta?.cierreFondoVentasMinutesAfterEnd ??
          CIERRE_FONDO_VENTAS_MINUTES_AFTER_END,
      });
    },
    [
      getMonthlySchedulesCached,
      getSelectedCompanyKeys,
      movements,
      providers,
      selectedCompany,
      selectedEmpresaMeta,
    ],
  );

  useEffect(() => {
    const shouldAuto = user?.role === "user" && createDrawerOpen;

    if (!shouldAuto || selectedUsesConfiguredShiftHours) {
      setCreateManagerLockedByShift(false);
      return;
    }

    let cancelled = false;
    const tick = async () => {
      try {
        const nowISO = await getAuthoritativeNowISO();
        const resolution = await resolveShiftManagerForNow(nowISO);
        if (cancelled || !resolution) return;

        if (resolution.mode === "manual") {
          setCreateManagerLockedByShift(false);
          return;
        }

        if (resolution.mode === "missing") {
          setCreateManagerLockedByShift(false);
          return;
        }

        setCreateManagerLockedByShift(true);
        if (resolution.mode === "auto") {
          setCreateManager(resolution.manager);
        }
      } catch (err) {
        console.error("[FACTURAS] Error auto-locking manager by shift:", err);
      }
    };

    void tick();
    const interval = window.setInterval(tick, 60_000);
    return () => {
      cancelled = true;
      window.clearInterval(interval);
    };
  }, [
    createDrawerOpen,
    selectedUsesConfiguredShiftHours,
    resolveShiftManagerForNow,
    user?.role,
  ]);

  const submitCreateMovement = useCallback(async (confirmedZeroNC = false) => {
    const empresa = String(selectedCompany || "").trim();
    if (!empresa) {
      setCreateFormError("Selecciona una empresa antes de guardar la factura.");
      return;
    }

    const providerCode = String(createProviderCode || "").trim();
    if (!providerCode) {
      setCreateFormError("Selecciona un proveedor.");
      return;
    }

    const invoiceDrafts = [
      { invoiceNumber: createInvoiceNumber, amount: createAmount },
      ...createAdditionalInvoices,
    ].map((invoice) => ({
      invoiceNumber: String(invoice.invoiceNumber || "").trim().toUpperCase(),
      amount: Math.max(0, roundMoney2(invoice.amount)),
    }));

    for (let index = 0; index < invoiceDrafts.length; index += 1) {
      const invoice = invoiceDrafts[index];
      if (!/^[0-9]{1,4}$/.test(invoice.invoiceNumber)) {
        setCreateFormError(
          `Ingresa un numero de factura valido (1-4 digitos) en la factura #${index + 1}.`,
        );
        return;
      }
      if (invoice.amount <= 0 && createInvoiceDocType !== "NC") {
        setCreateFormError(
          `Ingresa un monto mayor a cero en la factura #${index + 1}.`,
        );
        return;
      }
    }

    if (
      createInvoiceDocType === "NC" &&
      invoiceDrafts.some((invoice) => invoice.amount <= 0) &&
      !confirmedZeroNC
    ) {
      setCreateFormError(null);
      setConfirmZeroNCOpen(true);
      return;
    }

    let nowISO: string;
    try {
      nowISO = await getAuthoritativeNowISO();
    } catch (err) {
      console.error("[FACTURAS] Error validating server time before save:", err);
      setCreateFormError(
        "No se pudo validar la hora del servidor. Guardado bloqueado.",
      );
      return;
    }
    let effectiveManager = String(createManager || "").trim();

    if (selectedUsesConfiguredShiftHours) {
      try {
        const resolution = await resolveConfiguredShiftEmployeesForNow(nowISO);
        const employeesWithHours = resolution?.employees ?? [];
        setConfiguredShiftEmployees(employeesWithHours);
        if (resolution?.outsideHorario) {
          setCreateFormError(
            "La operación está fuera del horario configurado y de la ventana posterior de cierre.",
          );
          return;
        }
        if (employeesWithHours.length === 0) {
          setMissingShiftExpectedShift(resolution?.expectedShift || "D");
          setMissingShiftDateKey(resolution?.dateKey || dateKeyInCostaRica(nowISO));
          setMissingShiftModalOpen(true);
          return;
        }
        if (!employeesWithHours.includes(effectiveManager)) {
          setCreateFormError("Selecciona un encargado con horas asignadas.");
          return;
        }
      } catch (err) {
        console.error("[FACTURAS] Error resolving configured shift hours:", err);
        setCreateFormError(
          "No se pudo validar la hora del servidor. Guardado bloqueado.",
        );
        return;
      }
    }

    if (user?.role === "user" && !selectedUsesConfiguredShiftHours) {
      try {
        const resolution = await resolveShiftManagerForNow(nowISO);
        if (resolution) {
          if (resolution.mode === "missing") {
            setMissingShiftExpectedShift(resolution.expectedShift);
            setMissingShiftDateKey(resolution.dateKey);
            setMissingShiftModalOpen(true);
            return;
          }
          if (resolution.mode === "auto") {
            effectiveManager = resolution.manager;
            setCreateManager(resolution.manager);
          }
        }
      } catch (err) {
        console.error("[FACTURAS] Error resolving manager from control horario:", err);
        setCreateFormError(
          "No se pudo validar la hora del servidor. Guardado bloqueado.",
        );
        return;
      }
    }

    if (!effectiveManager) {
      setCreateFormError("Selecciona un encargado.");
      return;
    }

    const isCreditNote = createInvoiceDocType === "NC";

    const movements: FacturaMovement[] = invoiceDrafts.map((invoice) => ({
      id: buildFacturaMovementId(),
      empresa,
      accountId: "FondoGeneral",
      amount: invoice.amount,
      originalAmount: invoice.amount,
      amountDue: invoice.amount,
      amountEgreso: isCreditNote ? 0 : invoice.amount,
      amountIngreso: isCreditNote ? invoice.amount : 0,
      createdAt: nowISO,
      currency: createCurrency,
      invoiceNumber: invoice.invoiceNumber,
      manager: effectiveManager,
      notes: String(createNotes || "").trim(),
      invoiceDocType: createInvoiceDocType,
      paymentType: resolveFacturaPaymentType("PENDIENTE"),
      providerCode,
      paidAmount: undefined,
      balanceDue: invoice.amount,
      paymentStatus: "PENDIENTE",
      zeroAmountEditCount:
        isCreditNote && invoice.amount === 0 ? 0 : undefined,
    }));

    setCreateSubmitting(true);
    setCreateFormError(null);
    try {
      await FacturasService.upsertMovements(empresa, movements);
      applySavedMovements(empresa, movements);
      showToast(
        movements.length > 1
          ? isCreditNote
            ? `${movements.length} notas de credito guardadas.`
            : `${movements.length} facturas a credito guardadas.`
          : isCreditNote
            ? "Nota de credito guardada."
            : "Factura a credito guardada.",
        "success",
        3500,
      );
      setCreateDrawerOpen(false);
      resetCreateForm();
    } catch (error) {
      console.error("[FACTURAS] Error creating movement:", error);
      setCreateFormError(
        movements.length > 1
          ? "No se pudieron guardar las facturas."
          : "No se pudo guardar la factura.",
      );
    } finally {
      setCreateSubmitting(false);
    }
  }, [
    createAmount,
    createAdditionalInvoices,
    createCurrency,
    createInvoiceDocType,
    createInvoiceNumber,
    createManager,
    createNotes,
    createProviderCode,
    applySavedMovements,
    resetCreateForm,
    resolveConfiguredShiftEmployeesForNow,
    resolveShiftManagerForNow,
    selectedCompany,
    showToast,
    selectedUsesConfiguredShiftHours,
    user?.role,
  ]);

  const openEditZeroNCModal = useCallback((movement: FacturaMovement) => {
    setEditZeroNCTarget(movement);
    setEditZeroNCAmount("");
    setEditZeroNCError(null);
  }, []);

  const closeEditZeroNCModal = useCallback(() => {
    if (editZeroNCSubmitting) return;
    setEditZeroNCTarget(null);
    setEditZeroNCAmount("");
    setEditZeroNCError(null);
  }, [editZeroNCSubmitting]);

  const submitEditZeroNCAmount = useCallback(async () => {
    if (!editZeroNCTarget) return;
    const amount = Math.max(0, Math.trunc(Number(editZeroNCAmount) || 0));
    if (amount <= 0) {
      setEditZeroNCError("Ingresa un monto mayor a cero.");
      return;
    }
    if (Math.max(0, Math.trunc(Number(editZeroNCTarget.amount) || 0)) !== 0) {
      setEditZeroNCError("Esta nota de credito ya tiene monto.");
      return;
    }
    if (Math.max(0, Math.trunc(Number(editZeroNCTarget.zeroAmountEditCount) || 0)) > 0) {
      setEditZeroNCError("Esta nota de credito ya fue editada una vez.");
      return;
    }

    let nowISO: string;
    try {
      nowISO = await getAuthoritativeNowISO();
    } catch (err) {
      console.error("[FACTURAS] Error validating server time before edit:", err);
      setEditZeroNCError(
        "No se pudo validar la hora del servidor. Edición bloqueada.",
      );
      return;
    }
    const updatedMovement: FacturaMovement = {
      ...editZeroNCTarget,
      amount,
      originalAmount: amount,
      amountDue: amount,
      amountEgreso: 0,
      amountIngreso: amount,
      paidAmount: undefined,
      balanceDue: amount,
      paymentStatus: "PENDIENTE",
      paymentType: resolveFacturaPaymentType("PENDIENTE"),
      updateAt: nowISO,
      zeroAmountEditCount: 1,
      zeroAmountEditedAt: nowISO,
    };

    setEditZeroNCSubmitting(true);
    setEditZeroNCError(null);
    try {
      await FacturasService.upsertMovement(selectedCompany, updatedMovement);
      applySavedMovements(selectedCompany, [updatedMovement]);
      showToast("Monto de nota de credito actualizado.", "success", 3500);
      setEditZeroNCTarget(null);
      setEditZeroNCAmount("");
    } catch (error) {
      console.error("[FACTURAS] Error updating zero NC amount:", error);
      setEditZeroNCError("No se pudo actualizar el monto.");
    } finally {
      setEditZeroNCSubmitting(false);
    }
  }, [
    editZeroNCAmount,
    editZeroNCTarget,
    applySavedMovements,
    selectedCompany,
    showToast,
  ]);

  const executeDeleteMovement = useCallback(async () => {
    if (!deleteTarget) return;
    setDeleteSubmitting(true);
    try {
      await FacturasService.deleteMovement(selectedCompany, deleteTarget.id);
      setMovements((prev) => prev.filter((m) => m.id !== deleteTarget.id));
      showToast("Factura eliminada correctamente.", "success", 3500);
      setDeleteTarget(null);
      setDeleteConfirmOpen(false);
    } catch (error) {
      console.error("[FACTURAS] Error deleting movement:", error);
      showToast("No se pudo eliminar la factura.", "error", 4000);
    } finally {
      setDeleteSubmitting(false);
    }
  }, [deleteTarget, selectedCompany, showToast]);

  const handleRequestInvoiceDeletion = useCallback(
    async (movement: FacturaMovement) => {
      const companyName = String(selectedCompany || "").trim();
      if (!companyName) {
        showToast("Seleccione una empresa.", "error", 3500);
        return;
      }
      if (resolveFacturaStatus(movement) !== "PENDIENTE") {
        showToast("Solo se puede solicitar eliminacion de pendientes.", "warning", 4500);
        return;
      }
      if (pendingDeletionRequestIds.has(movement.id)) {
        showToast("Eliminacion solicitada.", "info", 3500);
        return;
      }

      setDeletionRequestTarget(movement);
      setDeletionRequestReason("");
      setDeletionRequestError(null);
    },
    [pendingDeletionRequestIds, selectedCompany, showToast],
  );

  const submitInvoiceDeletionRequest = useCallback(async () => {
    const movement = deletionRequestTarget;
    if (!movement) return;
    const reason = deletionRequestReason.trim();
    if (!reason) {
      setDeletionRequestError("Debe indicar el motivo de eliminacion.");
      return;
    }

    const companyName = String(selectedCompany || "").trim();
    if (!companyName) {
      setDeletionRequestError("Seleccione una empresa.");
      return;
    }
    if (pendingDeletionRequestIds.has(movement.id)) {
      showToast("Eliminacion solicitada.", "info", 3500);
      setDeletionRequestTarget(null);
      setDeletionRequestReason("");
      setDeletionRequestError(null);
      return;
    }

    setDeletionRequestSubmittingId(movement.id);
    try {
      await PendingInvoiceDeletionRequestsService.requestDeletion({
        company: companyName,
        invoice: {
          ...movement,
          paymentStatus: resolveFacturaStatus(movement),
        },
        reason,
        requestedBy: user?.email || user?.id || null,
      });
      setPendingDeletionRequestIds((prev) => new Set(prev).add(movement.id));
      showToast("Solicitud de eliminacion enviada.", "success", 3500);
      setDeletionRequestTarget(null);
      setDeletionRequestReason("");
      setDeletionRequestError(null);
    } catch (error) {
      console.error("[FACTURAS] Error requesting invoice deletion:", error);
      const message =
        error instanceof Error && error.message
          ? error.message
          : "No se pudo enviar la solicitud.";
      setDeletionRequestError(message);
    } finally {
      setDeletionRequestSubmittingId(null);
    }
    },
    [
      deletionRequestReason,
      deletionRequestTarget,
      pendingDeletionRequestIds,
      selectedCompany,
      showToast,
      user,
    ],
  );

  useEffect(() => {
    if (visibleCompanies.length === 0) {
      if (selectedCompany) setSelectedCompany("");
      return;
    }

    const selected = String(selectedCompany || "").trim();

    const exists = visibleCompanies.some(
      (emp) => getCompanyKey(emp) === selected,
    );

    if (selected && exists) return;

    // Try to prefer localStorage shared value
    let preferred: Empresas | undefined;
    if (isAdminOrSuperAdmin) {
      try {
        const stored = localStorage.getItem(SHARED_COMPANY_STORAGE_KEY);
        if (stored) {
          preferred = visibleCompanies.find(
            (emp) => getCompanyKey(emp) === stored,
          );
        }
      } catch {
        // ignore
      }
    }

    if (!preferred) {
      const userCompanyKey = String(user?.ownercompanie || "").trim();
      if (userCompanyKey) {
        preferred = visibleCompanies.find(
          (emp) =>
            getCompanyKey(emp) === userCompanyKey ||
            String(emp?.id || "").trim() === userCompanyKey,
        );
      }
    }

    if (!preferred) {
      const userOwnerId = String(user?.ownerId || "").trim();
      if (userOwnerId) {
        preferred = visibleCompanies.find(
          (emp) => String(emp?.ownerId || "").trim() === userOwnerId,
        );
      }
    }

    setSelectedCompany(
      preferred ? getCompanyKey(preferred) : getCompanyKey(visibleCompanies[0]),
    );
  }, [
    getCompanyKey,
    selectedCompany,
    visibleCompanies,
    user?.ownercompanie,
    user?.ownerId,
  ]);

  const selectedPaymentBalance = useMemo(() => {
    if (!paymentTarget) return 0;
    const total = Math.max(
      0,
      Math.trunc(
        Number(paymentTarget.originalAmount ?? paymentTarget.amount) || 0,
      ),
    );
    const paid = resolveFacturaPaidAmount(paymentTarget);
    return Math.max(0, Math.min(total, total - paid));
  }, [paymentTarget]);

  const selectedPaymentPaid = useMemo(() => {
    if (!paymentTarget) return 0;
    return resolveFacturaPaidAmount(paymentTarget);
  }, [paymentTarget]);

  const paymentAvailableCreditNotes = useMemo(
    () =>
      resolvePendingCreditNoteOptionsForInvoice(
        pendingCreditNotes,
        paymentTarget,
      ),
    [paymentTarget, pendingCreditNotes],
  );

  const paymentCreditNoteResolution = useMemo(
    () =>
      resolveInvoicePaymentCreditNotes({
        balance: selectedPaymentBalance,
        currency: paymentTarget?.currency === "USD" ? "USD" : "CRC",
        selectedIds: paymentCreditNoteIds,
        pendingCreditNotes: paymentAvailableCreditNotes,
        manualCreditNotes: paymentManualCreditNotes,
      }),
    [
      paymentAvailableCreditNotes,
      paymentCreditNoteIds,
      paymentManualCreditNotes,
      paymentTarget?.currency,
      selectedPaymentBalance,
    ],
  );

  const paymentManualCreditNoteTarget = useMemo<FondoEntry | null>(() => {
    if (!paymentTarget) return null;
    return {
      ...paymentTarget,
      amountEgreso: selectedPaymentBalance,
      amountIngreso: 0,
      invoiceDocType: "FCR",
    };
  }, [paymentTarget, selectedPaymentBalance]);

  const formatPaymentCurrency = useCallback(
    (currency: "CRC" | "USD", amount: number) =>
      amount.toLocaleString(currency === "USD" ? "en-US" : "es-CR", {
        style: "currency",
        currency,
        minimumFractionDigits: 0,
        maximumFractionDigits: 2,
      }),
    [],
  );

  const enteredPaymentAmount = useMemo(
    () => Math.max(0, roundMoney2(paymentAmount)),
    [paymentAmount],
  );

  const canSubmitFullPayment = useMemo(
    () =>
      selectedPaymentBalance > 0 &&
      enteredPaymentAmount === selectedPaymentBalance,
    [enteredPaymentAmount, selectedPaymentBalance],
  );

  const paymentResolvedAmounts = useMemo(
    () =>
      paymentTarget
        ? resolveFcrPaymentAmounts({
            balance: selectedPaymentBalance,
            creditNotesTotal: paymentCreditNoteResolution.total,
            enteredAmount: enteredPaymentAmount,
            mode: "partial",
            currency: paymentTarget.currency,
            accountKey: paymentTarget.accountId,
          })
        : null,
    [
      enteredPaymentAmount,
      paymentCreditNoteResolution.total,
      paymentTarget,
      selectedPaymentBalance,
    ],
  );

  const closePaymentModal = useCallback(() => {
    setPaymentModalOpen(false);
    setPaymentTarget(null);
    setPaymentAmount("");
    setPaymentNotes("");
    setPaymentManager2("");
    setPaymentCreditNoteIds([]);
    setPaymentManualCreditNotes([]);
    setManualCreditNoteOpen(false);
    setManualCreditNoteError("");
  }, []);

  const openPaymentModal = useCallback(
    (movement: FacturaMovement) => {
      if (pendingCierreDeCaja) {
        setPendingCierreModalOpen(true);
        return;
      }
      const total = Math.max(
        0,
        roundMoney2(movement.originalAmount ?? movement.amount),
      );
      const paid = resolveFacturaPaidAmount(movement);
      const balance = Math.max(0, Math.min(total, total - paid));
      setPaymentTarget(movement);
      setPaymentAmount(String(balance));
      setPaymentNotes(String(movement.notes || ""));
      setPaymentManager2(String(movement.manager2 || ""));
      setPaymentCreditNoteIds([]);
      setPaymentManualCreditNotes([]);
      setPaymentBalances({ CRC: 0, USD: 0 });
      setPaymentModalOpen(true);

      if (selectedCompany) {
        const docId = MovimientosFondosService.buildCompanyMovementsKey(selectedCompany);
        void MovimientosFondosService.getDocument(docId)
          .then((storage) => {
            const balances = storage?.state?.balancesByAccount ?? [];
            const resolveBalance = (currency: "CRC" | "USD") => {
              const entry = balances.find(
                (item) =>
                  item.accountId === movement.accountId &&
                  item.currency === currency,
              );
              return Number(entry?.currentBalance ?? entry?.initialBalance ?? 0) || 0;
            };
            setPaymentBalances({
              CRC: resolveBalance("CRC"),
              USD: resolveBalance("USD"),
            });
          })
          .catch((error) => {
            console.warn("[FACTURAS] No se pudo cargar el saldo del fondo:", error);
          });
      }
    },
    [pendingCierreDeCaja, selectedCompany],
  );

  const openPaymentManualCreditNote = useCallback(() => {
    if (!paymentTarget || selectedPaymentBalance <= 0) return;
    setManualCreditNoteInvoiceNumber("");
    setManualCreditNoteAmount("");
    setManualCreditNoteObservation("");
    setManualCreditNoteError("");
    setManualCreditNoteOpen(true);
  }, [paymentTarget, selectedPaymentBalance]);

  const closePaymentManualCreditNote = useCallback(() => {
    setManualCreditNoteOpen(false);
    setManualCreditNoteInvoiceNumber("");
    setManualCreditNoteAmount("");
    setManualCreditNoteObservation("");
    setManualCreditNoteError("");
  }, []);

  const savePaymentManualCreditNote = useCallback(() => {
    const invoiceNumber = manualCreditNoteInvoiceNumber.trim().toUpperCase();
    if (!/^[0-9]{1,4}$/.test(invoiceNumber)) {
      setManualCreditNoteError(
        "Ingresa un número de factura válido (1-4 dígitos).",
      );
      return;
    }

    const amount = Math.max(0, roundMoney2(manualCreditNoteAmount));
    if (amount <= 0) {
      setManualCreditNoteError("Ingresa un monto mayor a cero.");
      return;
    }
    if (
      roundMoney2(paymentCreditNoteResolution.requestedTotal + amount) >
      selectedPaymentBalance
    ) {
      setManualCreditNoteError(
        `El monto supera el saldo disponible para aplicar (${formatPaymentCurrency(
          paymentTarget?.currency === "USD" ? "USD" : "CRC",
          Math.max(
            0,
            selectedPaymentBalance - paymentCreditNoteResolution.requestedTotal,
          ),
        )}).`,
      );
      return;
    }

    const result = appendManualCreditNoteDraft(
      paymentManualCreditNotes,
      {
        invoiceNumber,
        amount,
        observation: manualCreditNoteObservation.trim() || undefined,
      },
      paymentCreditNoteIds,
    );
    setPaymentManualCreditNotes(result.drafts);
    setPaymentCreditNoteIds(result.selectedIds);
    closePaymentManualCreditNote();
  }, [
    closePaymentManualCreditNote,
    formatPaymentCurrency,
    manualCreditNoteAmount,
    manualCreditNoteInvoiceNumber,
    manualCreditNoteObservation,
    paymentCreditNoteIds,
    paymentCreditNoteResolution.requestedTotal,
    paymentManualCreditNotes,
    paymentTarget?.currency,
    selectedPaymentBalance,
  ]);

  const submitPayment = useCallback(
    async (mode: "partial" | "full") => {
      if (pendingCierreDeCaja) {
        setPendingCierreModalOpen(true);
        return;
      }
      if (!selectedCompany) {
        showToast(
          "Selecciona una empresa antes de registrar el pago.",
          "error",
          4000,
        );
        return;
      }
      if (!paymentTarget) return;

      const parentInvoiceAmount = Math.max(
        0,
        roundMoney2(
          paymentTarget.originalAmount ??
            paymentTarget.amount ??
            selectedPaymentPaid + Math.max(0, roundMoney2(resolveFacturaBalance(paymentTarget))),
        ),
      );
      const totalAmount = parentInvoiceAmount;
      const balance = Math.max(
        0,
        Math.min(totalAmount, totalAmount - selectedPaymentPaid),
      );
      const enteredAmount = enteredPaymentAmount;
      if (enteredAmount > balance) {
        showToast(
          "El monto no puede superar el saldo pendiente.",
          "error",
          4000,
        );
        return;
      }
      if (paymentCreditNoteResolution.overLimit) {
        showToast(
          "Las notas de credito seleccionadas superan el saldo pendiente.",
          "error",
          5000,
        );
        return;
      }
      // Misma regla de redondeo que el pago desde Fondo General: el fondo se
      // debita por el monto redondeado hacia abajo a la unidad de mil y la
      // diferencia queda absorbida como redondeo (reduce el saldo pendiente).
      // Un abono de ₡5,766 sobre un saldo de ₡15,766 debita ₡5,000 y deja el
      // saldo en ₡10,000; un pago completo de ₡15,766 debita ₡15,000 y salda.
      const resolvedAmounts = resolveFcrPaymentAmounts({
        balance,
        creditNotesTotal: paymentCreditNoteResolution.total,
        enteredAmount,
        mode,
        currency: paymentTarget.currency,
        accountKey: paymentTarget.accountId,
      });
      const paymentAmountToApply = resolvedAmounts.cashDebit;
      const totalAppliedToInvoice = resolvedAmounts.totalAppliedToInvoice;

      if (mode === "full" && enteredAmount !== balance) {
        showToast(
          "Para pagar completo, el monto debe coincidir con el saldo pendiente.",
          "error",
          4000,
        );
        return;
      }

      if (!isInvoicePaymentApplicationValid(resolvedAmounts)) {
        showToast("No hay monto por aplicar a la factura.", "error", 4000);
        return;
      }

      let nowISO: string;
      try {
        nowISO = await getAuthoritativeNowISO();
      } catch (err) {
        console.error("[FACTURAS] Error validating server time before payment:", err);
        showToast(
          "No se pudo validar la hora del servidor. Pago bloqueado.",
          "error",
          5000,
        );
        return;
      }
      const cleanedNotes = paymentNotes.trim();
      const cleanedManager2 = paymentManager2.trim();
      const manualAppliedCreditNotes = paymentCreditNoteResolution.manualNotes.map(
        (note, index) => ({
          ...note,
          id: `manual-nc-${paymentTarget.id}-${nowISO.replace(/\D/g, "")}-${index + 1}-${crypto.randomUUID()}`,
        }),
      );
      const newlyAppliedCreditNotes = [
        ...paymentCreditNoteResolution.persistedNotes,
        ...manualAppliedCreditNotes,
      ];

      const paymentManager2Value = cleanedManager2 || null;

      const movementDocId =
        MovimientosFondosService.buildCompanyMovementsKey(selectedCompany);
      const targetAccountKey = paymentTarget.accountId;
      if (
        targetAccountKey === "CajaNegra" ||
        targetAccountKey === "Tucan" ||
        targetAccountKey === "Tiempos"
      ) {
        showToast(
          "Desde esta cuenta no se debe gestionar facturas a crédito.",
          "error",
          4500,
        );
        return;
      }

      const openingValidation = await validateFondoGeneralOpeningRequirement({
        company: selectedCompany,
        accountKey: targetAccountKey,
        solicitarApertura: selectedEmpresaMeta?.solicitarApertura !== false,
      });
      if (!openingValidation.allowed) {
        showToast(
          openingValidation.message,
          openingValidation.reason === "validation_failed" ? "error" : "warning",
          7000,
        );
        return;
      }

      setPaymentSubmitting(true);
      try {
        const committed = await commitFcrPayments({
          company: selectedCompany, accountId: targetAccountKey, nowISO,
          bypassPendingNightDailyClosing: shouldBypassPendingNightDailyClosing({
            isAdminOrSuperAdmin,
            bloquearCierre: selectedEmpresaMeta?.bloquearCierre,
          }),
          applications: [{
            invoice: paymentTarget,
            cashDebit: paymentAmountToApply,
            totalAppliedToInvoice,
            roundingAbsorbed: resolvedAmounts.roundingAbsorbed,
            appliedCreditNotes: newlyAppliedCreditNotes,
            manualCreditNoteMovements: manualAppliedCreditNotes.map((note) => buildManualCreditNoteMovement({
            id: note.id,
            company: selectedCompany,
            invoice: paymentTarget,
            note,
            createdAt: nowISO,
            manager2: paymentManager2Value || undefined,
            })),
            notes: cleanedNotes,
            manager2: paymentManager2Value || undefined,
          }],
        });
        const ledger = committed.ledger;

        if (paymentCreditNoteResolution.persistedNotes.length > 0) {
          setPendingCreditNotes((current) =>
            current
              .map((note) => {
                const applied = paymentCreditNoteResolution.persistedNotes.find(
                  (item) => item.id === note.id,
                );
                if (!applied) return note;
                const amount = Math.max(
                  0,
                  roundMoney2(note.originalAmount ?? note.amount),
                );
                const paidAmount = Math.min(
                  amount,
                  roundMoney2((note.paidAmount ?? 0) + applied.appliedAmount),
                );
                return {
                  ...note,
                  paidAmount,
                  balanceDue: Math.max(0, roundMoney2(amount - paidAmount)),
                };
              })
              .filter((note) => Math.max(0, roundMoney2(note.balanceDue)) > 0),
          );
        }

        // Misma actualización de caché (IndexedDB) que un movimiento normal al guardar.
        await invalidateFondoCache({
          companyId: String(selectedCompany || "").trim(),
          accountId: targetAccountKey,
          resource: "movements",
        });
        try {
          if (selectedCompanyRef.current === selectedCompany) {
            writeLedgerLocalCacheIfCurrent(localStorage, movementDocId, ledger, selectedCompany);
          }
        } catch (storageError) {
          console.warn("[FACTURAS] localStorage snapshot write failed:", storageError);
        }

        applySavedMovements(selectedCompany, committed.affectedFacturas);
        showToast(
          committed.invoices[0].paymentStatus === "PAGADA" && paymentAmountToApply <= 0
            ? "Factura saldada con notas de crédito."
            : committed.invoices[0].paymentStatus === "PAGADA"
              ? "Factura pagada y movimiento generado."
            : "Abono registrado.",
          "success",
          3500,
        );
        closePaymentModal();
      } catch (error) {
        console.error("[FACTURAS] Error saving payment:", error);
        showToast("No se pudo registrar el pago.", "error", 5000);
      } finally {
        setPaymentSubmitting(false);
      }
    },
    [
      closePaymentModal,
      isAdminOrSuperAdmin,
      applySavedMovements,
      enteredPaymentAmount,
      paymentCreditNoteResolution,
      paymentManager2,
      paymentNotes,
      paymentTarget,
      pendingCierreDeCaja,
      selectedCompany,
      selectedEmpresaMeta?.bloquearCierre,
      selectedEmpresaMeta?.solicitarApertura,
      selectedPaymentPaid,
      setPendingCreditNotes,
      showToast,
    ],
  );

  const closingProviderCodes = useMemo(() => Array.from(new Set(
    providers
      .filter((provider) => provider.name?.trim().toUpperCase() === CIERRE_FONDO_VENTAS_PROVIDER_NAME)
      .map((provider) => provider.code)
      .filter(Boolean),
  )), [providers]);

  useEffect(() => {
    let cancelled = false;
    const checkPending = async () => {
      setPendingCierreDeCaja(false);
      if (!selectedCompany || providersLoading || closingProviderCodes.length === 0) return;
      try {
        const docId =
          MovimientosFondosService.buildCompanyMovementsKey(selectedCompany);
        if (!docId) return;
        const latestClosings = await Promise.all(closingProviderCodes.map((providerCode) =>
          MovimientosFondosService.getLatestMovementByProvider(docId, providerCode),
        ));
        if (cancelled) return;

        // Find the most recent 'CIERRE FONDO VENTAS' movement timestamp
        let cierreEntryTs = 0;
        for (const movement of latestClosings) {
          if (!movement) continue;
          const parsed = Date.parse(String(movement.createdAt || movement.updateAt || ""));
          if (!Number.isNaN(parsed) && parsed > cierreEntryTs) cierreEntryTs = parsed;
        }

        if (cancelled) return;

        if (cierreEntryTs > 0) {
          // Load daily closings document and get latest closing timestamp
          try {
            const doc = await DailyClosingsService.getDocument(selectedCompany);
            let latestDailyClosingTs = 0;
            if (doc) {
              const records = DailyClosingsService.extractAllClosings(doc);
              for (const r of records) {
                const ts = Date.parse(r.createdAt || r.closingDate || "");
                if (!Number.isNaN(ts) && ts > latestDailyClosingTs)
                  latestDailyClosingTs = ts;
              }
            }
            if (!cancelled) {
              setPendingCierreDeCaja(cierreEntryTs > latestDailyClosingTs);
              console.log(
                "[CIERRE-DEBUG][FACTURAS] cierreEntryTs, latestDailyClosingTs:",
                cierreEntryTs,
                latestDailyClosingTs,
              );
            }
          } catch {
            if (!cancelled) {
              setPendingCierreDeCaja(false);
              console.log(
                "[CIERRE-DEBUG][FACTURAS] no se bloquea pago por error al leer cierres",
              );
            }
          }
        } else {
          if (!cancelled) setPendingCierreDeCaja(false);
        }
      } catch {
        // ignore errors; default to not blocking
      }
    };
    void checkPending();
    return () => {
      cancelled = true;
    };
  }, [selectedCompany, closingProviderCodes, providersLoading]);

  const closePendingCierreModal = useCallback(() => {
    setPendingCierreModalOpen(false);
  }, []);
  useEffect(() => {
    let cancelled = false;
    if (!selectedCompany) {
      movementsRef.current = [];
      loadedMovementsQueryKeyRef.current = "";
      movementsCursorRef.current = null;
      setMovementsHasMore(false);
      setMovements([]);
      return;
    }

    const revisionAtStart = savedMovementsRevisionRef.current;
    loadedMovementsQueryKeyRef.current = "";
    movementsCursorRef.current = null;
    setMovementsHasMore(false);
    setMovementsLoading(true);
    const loadPromise = filterEditedOnly
      ? FacturasService.listAuditedMovementsByEmpresaPage(selectedCompany, {
          pageSize: 200,
        })
      : (() => {
          const range = getFetchDateRange();
          return FacturasService.listMovementsByDateRangePage(selectedCompany, {
            startIso: range.startIso,
            endIso: range.endIso,
            providerCode:
              appliedSearchFilters.providerCode === "all"
                ? undefined
                : appliedSearchFilters.providerCode,
            paymentType:
              appliedSearchFilters.paymentType === "all"
                ? undefined
                : appliedSearchFilters.paymentType,
            invoiceNumber: appliedSearchFilters.invoiceNumber || undefined,
            pageSize: 200,
          });
        })();
    loadPromise
      .then((page) => {
        if (cancelled || revisionAtStart !== savedMovementsRevisionRef.current) return;
        const visible = page.items.filter((movement) => !isFacturaPaymentRecord(movement));
        movementsRef.current = visible;
        movementsCursorRef.current = page.cursor;
        setMovementsHasMore(!page.exhausted && Boolean(page.cursor));
        loadedMovementsQueryKeyRef.current = JSON.stringify(queryView);
        setMovements(visible);
      })
      .catch((err) => {
        console.error("[FACTURAS] Error loading movements:", err);
        if (!cancelled) {
          showToast(
            "No se pudieron cargar las facturas. Intente de nuevo.",
            "error",
            5000,
          );
        }
      })
      .finally(() => {
        if (!cancelled) setMovementsLoading(false);
      });

    return () => {
      cancelled = true;
    };
    },
  [
    selectedCompany,
    getFetchDateRange,
    showToast,
    filterEditedOnly,
    appliedSearchFilters,
    reloadMovementsVersion,
    queryView,
  ]);

  const loadMoreMovements = useCallback(async () => {
    const cursor = movementsCursorRef.current;
    if (
      movementsLoadingMore ||
      !movementsHasMore ||
      !selectedCompany ||
      !cursor
    ) {
      return;
    }
    const revisionAtStart = savedMovementsRevisionRef.current;
    const queryKeyAtStart = JSON.stringify(queryView);
    setMovementsLoadingMore(true);
    try {
      const page = filterEditedOnly
        ? await FacturasService.listAuditedMovementsByEmpresaPage(
            selectedCompany,
            { pageSize: 200, cursor },
          )
        : await FacturasService.listMovementsByDateRangePage(selectedCompany, {
            startIso: queryView.startIso,
            endIso: queryView.endIso,
            providerCode: queryView.providerCode || undefined,
            paymentType: queryView.paymentType || undefined,
            invoiceNumber: queryView.invoiceNumber || undefined,
            pageSize: 200,
            cursor,
          });
      if (
        revisionAtStart !== savedMovementsRevisionRef.current ||
        loadedMovementsQueryKeyRef.current !== queryKeyAtStart
      ) {
        return;
      }
      const visible = page.items.filter(
        (movement) => !isFacturaPaymentRecord(movement),
      );
      movementsRef.current = (() => {
        const seen = new Set(movementsRef.current.map((item) => item.id));
        return [
          ...movementsRef.current,
          ...visible.filter((item) => !seen.has(item.id)),
        ];
      })();
      movementsCursorRef.current = page.cursor;
      setMovementsHasMore(!page.exhausted && Boolean(page.cursor));
      setMovements(movementsRef.current);
    } catch (error) {
      console.error("[FACTURAS] Error loading more movements:", error);
      showToast(
        "No se pudieron cargar más facturas. Intente de nuevo.",
        "error",
        5000,
      );
    } finally {
      setMovementsLoadingMore(false);
    }
  }, [
    filterEditedOnly,
    movementsHasMore,
    movementsLoadingMore,
    queryView,
    selectedCompany,
    showToast,
  ]);

  useEffect(() => {
    let cancelled = false;

    setAvailableCompaniesLoading(true);
    setAvailableCompaniesError(null);

    EmpresasService.getAllEmpresas()
      .then((data) => {
        if (cancelled) return;
        setAvailableCompanies(data);
      })
      .catch((error) => {
        if (cancelled) return;
        setAvailableCompanies([]);
        setAvailableCompaniesError(
          error instanceof Error
            ? error.message
            : "No se pudieron cargar las empresas disponibles.",
        );
      })
      .finally(() => {
        if (!cancelled) setAvailableCompaniesLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [setAvailableCompanies]);

  useEffect(() => {
    if (!selectedCompany) {
      setCompanyEmployees([]);
      setConfiguredShiftEmployees([]);
      setEmployeesLoading(false);
      return;
    }

    setEmployeesLoading(true);
    const match = availableCompanies.find(
      (emp) => getCompanyKey(emp) === selectedCompany,
    );
    const names =
      match?.empleados?.map((emp) => emp.Empleado).filter(Boolean) ?? [];
    setCompanyEmployees(names as string[]);
    setEmployeesLoading(false);
  }, [availableCompanies, getCompanyKey, selectedCompany]);

  useEffect(() => {
    if (!selectedUsesConfiguredShiftHours) {
      setConfiguredShiftEmployees([]);
      return;
    }

    let cancelled = false;
    setEmployeesLoading(true);
    getAuthoritativeNowISO()
      .then((nowISO) => resolveConfiguredShiftEmployeesForNow(nowISO))
      .then((resolution) => {
        if (!cancelled) setConfiguredShiftEmployees(resolution?.employees ?? []);
      })
      .catch((error) => {
        console.error("[FACTURAS] Error loading configured shift employees:", error);
        if (!cancelled) setConfiguredShiftEmployees([]);
      })
      .finally(() => {
        if (!cancelled) setEmployeesLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [selectedUsesConfiguredShiftHours, resolveConfiguredShiftEmployeesForNow]);

  useEffect(() => {
    if (!selectedUsesConfiguredShiftHours || !createDrawerOpen) return;
    setCreateManager((current) =>
      configuredShiftEmployees.includes(current)
        ? current
        : configuredShiftEmployees[0] || "",
    );
  }, [
    configuredShiftEmployees,
    createDrawerOpen,
    selectedUsesConfiguredShiftHours,
  ]);

  useEffect(() => {
    if (!isAdminOrSuperAdmin) return;

    const onStorage = (e: StorageEvent) => {
      if (e.key === SHARED_COMPANY_STORAGE_KEY && e.newValue !== null) {
        setSelectedCompany(e.newValue);
      }
    };

    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, [isAdminOrSuperAdmin]);

  useEffect(() => {
    const onMouseDown = (e: MouseEvent) => {
      const target = e.target as Node;

      if (
        isProviderDropdownOpen &&
        providerDropdownRef.current &&
        !providerDropdownRef.current.contains(target)
      ) {
        setIsProviderDropdownOpen(false);
      }
      if (
        isTypeDropdownOpen &&
        typeDropdownRef.current &&
        !typeDropdownRef.current.contains(target)
      ) {
        setIsTypeDropdownOpen(false);
      }
      if (
        isDocTypeDropdownOpen &&
        docTypeDropdownRef.current &&
        !docTypeDropdownRef.current.contains(target)
      ) {
        setIsDocTypeDropdownOpen(false);
      }

      if (
        filtersDropdownOpen &&
        filtersDropdownRef.current &&
        !filtersDropdownRef.current.contains(target)
      ) {
        setFiltersDropdownOpen(false);
      }

      if (
        calendarFromOpen &&
        fromCalendarRef.current &&
        fromButtonRef.current &&
        !fromCalendarRef.current.contains(target) &&
        !fromButtonRef.current.contains(target)
      ) {
        setCalendarFromOpen(false);
      }

      if (
        calendarToOpen &&
        toCalendarRef.current &&
        toButtonRef.current &&
        !toCalendarRef.current.contains(target) &&
        !toButtonRef.current.contains(target)
      ) {
        setCalendarToOpen(false);
      }
    };

    document.addEventListener("mousedown", onMouseDown);
    return () => document.removeEventListener("mousedown", onMouseDown);
  }, [
    calendarFromOpen,
    calendarToOpen,
    isProviderDropdownOpen,
    isTypeDropdownOpen,
    isDocTypeDropdownOpen,
    filtersDropdownOpen,
  ]);

  useEffect(() => {
    const saved = localStorage.getItem("fg_filters");
    if (saved && rememberFilters) {
      try {
        const parsed = JSON.parse(saved);
        const activeFilter =
          (!!parsed.filterPendingCredit && "filterPendingCredit") ||
          (!!parsed.filterNCPending && "filterNCPending") ||
          (!!parsed.filterPagada && "filterPagada") ||
          (!!parsed.filterPartial && "filterPartial") ||
          (!!parsed.filterRebajadas && "filterRebajadas") ||
          (!!parsed.filterEditedOnly && "filterEditedOnly") ||
          null;
        if (activeFilter) {
          setExclusiveViewFilter(activeFilter, true);
        } else {
          resetViewFilters();
        }
      } catch {
        /* ignore */
      }
    }
  }, [rememberFilters, resetViewFilters, setExclusiveViewFilter]);

  useEffect(() => {
    if (rememberFilters) {
      localStorage.setItem(
        "fg_filters",
        JSON.stringify({
          filterPendingCredit,
          filterNCPending,
          filterPagada,
          filterPartial,
          filterRebajadas,
          filterEditedOnly,
        }),
      );
    }
  }, [
    rememberFilters,
    filterPendingCredit,
    filterNCPending,
    filterPagada,
    filterPartial,
    filterRebajadas,
    filterEditedOnly,
  ]);

  const providerNameByCode = useMemo(() => {
    const map = new Map<string, string>();
    for (const p of providers) map.set(p.code, p.name || p.code);
    return map;
  }, [providers]);

  const movementTypes = useMemo(() => {
    return resolveFacturaSearchPaymentTypes(movements);
  }, [movements]);

  const pendingSupplierAlerts = useMemo(() => {
    const map = new Map<
      string,
      {
        providerCode: string;
        providerName: string;
        count: number;
        crc: number;
        usd: number;
      }
    >();

    for (const movement of movements) {
      if (
        String(movement.invoiceDocType || "")
          .trim()
          .toUpperCase() !== "FCR"
      ) {
        continue;
      }
      const balance = resolveFacturaBalance(movement);
      if (balance <= 0 || resolveFacturaStatus(movement) === "PAGADA") {
        continue;
      }
      const providerCode = movement.providerCode;
      const current = map.get(providerCode) ?? {
        providerCode,
        providerName: providerNameByCode.get(providerCode) || providerCode,
        count: 0,
        crc: 0,
        usd: 0,
      };
      current.count += 1;
      if (movement.currency === "USD") current.usd += balance;
      else current.crc += balance;
      map.set(providerCode, current);
    }

    return Array.from(map.values()).sort((a, b) => {
      const balanceA = a.crc + a.usd;
      const balanceB = b.crc + b.usd;
      if (balanceB !== balanceA) return balanceB - balanceA;
      return a.providerName.localeCompare(b.providerName, "es");
    });
  }, [movements, providerNameByCode]);

  const filteredMovements = useMemo(() => {
    const docTypeQuery = docTypeDropdownQuery.trim().toLowerCase();

    return movements.filter((m) => {
      if (!matchesFacturaAppliedFilters(m, appliedSearchFilters)) return false;

      if (docTypeFilter !== "all" && m.invoiceDocType !== docTypeFilter) {
        return false;
      }
      if (docTypeFilter === "all" && docTypeQuery) {
        const docHaystack = formatInvoiceDocTypeLabel(
          m.invoiceDocType,
        ).toLowerCase();
        if (!docHaystack.includes(docTypeQuery)) return false;
      }

      if (!hasActiveViewFilter) {
        if (appliedFromFilter || appliedToFilter) {
          const key = dateKeyInCostaRica(m.createdAt);
          if (appliedFromFilter && key && key < appliedFromFilter) return false;
          if (appliedToFilter && key && key > appliedToFilter) return false;
        } else {
          const key = dateKeyInCostaRica(m.createdAt);
          if (key && key !== currentDailyKey) return false;
        }
      }

      if (filterEditedOnly) {
        const anyAudit = Boolean((m as any).isAudit);
        if (!anyAudit) return false;
      }

      return true;
    });
  }, [
    movements,
    appliedSearchFilters,
    docTypeFilter,
    appliedFromFilter,
    appliedToFilter,
    currentDailyKey,
    filterEditedOnly,
    hasActiveViewFilter,
    docTypeDropdownQuery,
  ]);

  const handleOpenCreateMovement = async () => {
    if (!selectedCompany) {
      showToast(
        "Selecciona una empresa antes de agregar una factura.",
        "error",
        4000,
      );
      return;
    }

    if (selectedUsesConfiguredShiftHours) {
      try {
        const nowISO = await getAuthoritativeNowISO();
        const resolution = await resolveConfiguredShiftEmployeesForNow(nowISO);
        const employeesWithHours = resolution?.employees ?? [];
        setConfiguredShiftEmployees(employeesWithHours);
        if (resolution?.outsideHorario) {
          showToast(
            "La operación está fuera del horario configurado y de la ventana posterior de cierre.",
            "warning",
            6000,
          );
          return;
        }
        if (employeesWithHours.length === 0) {
          setMissingShiftExpectedShift(resolution?.expectedShift || "D");
          setMissingShiftDateKey(resolution?.dateKey || dateKeyInCostaRica(nowISO));
          setMissingShiftModalOpen(true);
          return;
        }
        resetCreateForm();
        setCreateManager(employeesWithHours[0] || "");
        setCreateManagerLockedByShift(false);
        setCreateDrawerOpen(true);
        return;
      } catch (err) {
        console.error("[FACTURAS] Error checking configured shift hours:", err);
        showToast(
          "No se pudo validar la hora del servidor. Apertura bloqueada.",
          "error",
          6000,
        );
        return;
      }
    }

    let openingManager: string | null = null;
    let openingManagerLockedByShift = false;

    if (user?.role === "user") {
      try {
        const nowISO = await getAuthoritativeNowISO();
        const decision = resolveCreateInvoiceOpeningDecision({
          fallbackManager: String(user?.name || user?.email || "").trim(),
          resolution: await resolveShiftManagerForNow(nowISO),
        });

        if (decision.mode === "missing") {
          setMissingShiftExpectedShift(decision.expectedShift);
          setMissingShiftDateKey(decision.dateKey);
          setMissingShiftModalOpen(true);
          return;
        }

        openingManager = decision.manager;
        openingManagerLockedByShift = decision.managerLockedByShift;
      } catch (err) {
        console.error(
          "[FACTURAS] Error checking control horario before opening drawer:",
          err,
        );
        showToast(
          "No se pudo validar la hora del servidor. Apertura bloqueada.",
          "error",
          6000,
        );
        return;
      }
    }
    resetCreateForm();
    if (openingManager !== null) {
      setCreateManager(openingManager);
    }
    setCreateManagerLockedByShift(openingManagerLockedByShift);
    setCreateDrawerOpen(true);
  };

  const handleApplySearch = useCallback(() => {
    setAppliedSearchFilters(
      normalizeFacturaAppliedSearchFilters({
        providerCode: filterProviderCode,
        paymentType: filterPaymentType,
        invoiceNumber: searchQuery,
        notesQuery: notesSearchQuery,
        view: draftViewFilter,
      }),
    );
    setAppliedFromFilter(fromFilter);
    setAppliedToFilter(toFilter);
    setPageIndex(0);
  }, [
    draftViewFilter,
    filterPaymentType,
    filterProviderCode,
    fromFilter,
    notesSearchQuery,
    searchQuery,
    toFilter,
  ]);

  const hasDateRangeFilter =
    Boolean(appliedFromFilter || appliedToFilter) || hasActiveViewFilter;
  const effectiveRowsPerPage = hasDateRangeFilter
    ? typeof rowsPerPage === "number"
      ? rowsPerPage
      : 10
    : rowsPerPage;
  const isDailyView = effectiveRowsPerPage === "daily";

  const totalPages = useMemo(() => {
    if (effectiveRowsPerPage === "daily") return 1;
    const total = Math.ceil(filteredMovements.length / effectiveRowsPerPage);
    return Math.max(1, total);
  }, [filteredMovements.length, effectiveRowsPerPage]);

  useEffect(() => {
    if (pageIndex > totalPages - 1) {
      setPageIndex(Math.max(0, totalPages - 1));
    }
  }, [pageIndex, totalPages]);

  useEffect(() => {
    setPageIndex(0);
    setCurrentDailyKey(dateKeyFromDate(new Date()));
  }, [
    appliedSearchFilters,
    docTypeFilter,
    appliedFromFilter,
    appliedToFilter,
    filterEditedOnly,
    selectedCompany,
    rowsPerPage,
  ]);

  const pagedMovements = useMemo(() => {
    if (isDailyView) {
      return filteredMovements.filter(
        (m) => dateKeyInCostaRica(m.createdAt) === currentDailyKey,
      );
    }
    const start = pageIndex * effectiveRowsPerPage;
    return filteredMovements.slice(start, start + effectiveRowsPerPage);
  }, [
    filteredMovements,
    pageIndex,
    effectiveRowsPerPage,
    currentDailyKey,
    isDailyView,
  ]);

  const pageRange = useMemo(() => {
    if (filteredMovements.length === 0) {
      return { from: 0, to: 0 };
    }
    if (isDailyView) {
      return { from: 1, to: filteredMovements.length };
    }
    const from = pageIndex * effectiveRowsPerPage + 1;
    const to = Math.min(
      filteredMovements.length,
      (pageIndex + 1) * effectiveRowsPerPage,
    );
    return { from, to };
  }, [filteredMovements.length, pageIndex, effectiveRowsPerPage, isDailyView]);

  const visibleSummaryMetrics = useMemo(() => {
    const metrics = new Set<"subtotal" | "rebajos" | "total" | "saldos">();

    if (!hasActiveViewFilter) {
      metrics.add("subtotal");
      metrics.add("rebajos");
      metrics.add("total");
      return Array.from(metrics);
    }

    if (appliedSearchFilters.view === "pending-credit") metrics.add("subtotal");
    if (
      appliedSearchFilters.view === "pending-credit-note" ||
      appliedSearchFilters.view === "discounted"
    ) {
      metrics.add("rebajos");
    }
    if (
      appliedSearchFilters.view === "paid" ||
      appliedSearchFilters.view === "partial" ||
      filterEditedOnly
    ) {
      metrics.add("total");
    }
    if (appliedSearchFilters.view === "partial") metrics.add("saldos");

    if (metrics.size === 0) {
      metrics.add("subtotal");
      metrics.add("rebajos");
      metrics.add("total");
    }

    return Array.from(metrics);
  }, [
    hasActiveViewFilter,
    appliedSearchFilters.view,
    filterEditedOnly,
  ]);

  const filteredMovementTotals = useMemo(() => {
    const totalsByCurrency = new Map<
      MovementCurrencyKey,
      { subtotal: number; rebajos: number; total: number; saldos: number }
    >();

    filteredMovements.forEach((movement) => {
      const currency: MovementCurrencyKey =
        movement.currency === "USD" ? "USD" : "CRC";
      const current = totalsByCurrency.get(currency) || {
        subtotal: 0,
        rebajos: 0,
        total: 0,
        saldos: 0,
      };
      const amount = Math.max(
        0,
        Math.trunc(
          Number(movement.originalAmount ?? movement.amount) || 0,
        ),
      );
      const docType = String(movement.invoiceDocType || "")
        .trim()
        .toUpperCase();

      if (docType === "NC") {
        current.rebajos += amount;
        current.total -= amount;
      } else {
        current.subtotal += amount;
        current.total += amount;
      }

      current.saldos += Math.max(
        0,
        Math.trunc(Number(resolveFacturaBalance(movement)) || 0),
      );

      totalsByCurrency.set(currency, current);
    });

    return Array.from(totalsByCurrency.entries()).map(([currency, totals]) => ({
      currency,
      ...totals,
    }));
  }, [filteredMovements]);

  const formatSummaryCurrency = useCallback(
    (value: number, currency: MovementCurrencyKey) =>
      value.toLocaleString("es-CR", {
        style: "currency",
        currency,
        minimumFractionDigits: 0,
        maximumFractionDigits: 0,
      }),
    [],
  );
  /*-------------------Cambio de empresa-----------------------------------*/

  const sortedOwnerCompanies = useMemo(() => {
    const normalize = (value: unknown) =>
      String(value || "")
        .trim()
        .toLowerCase();

    const valueKey = (emp: Empresas) =>
      normalize(emp?.name || emp?.ubicacion || emp?.id || "");

    const score = (emp: Empresas) =>
      (normalize(emp?.id) ? 2 : 0) +
      (normalize(emp?.name) ? 1 : 0) +
      (normalize(emp?.ubicacion) ? 1 : 0);

    const byKey = new Map<string, Empresas>();
    visibleCompanies.forEach((emp) => {
      const key = valueKey(emp);
      if (!key) return;
      const existing = byKey.get(key);
      if (!existing || score(emp) > score(existing)) {
        byKey.set(key, emp);
      }
    });

    const deduped = Array.from(byKey.values());

    const ubicacionesWithNamed = new Set<string>();
    deduped.forEach((emp) => {
      const name = normalize(emp?.name);
      const ubicacion = normalize(emp?.ubicacion);
      if (name && ubicacion) ubicacionesWithNamed.add(ubicacion);
    });

    const cleaned = deduped.filter((emp) => {
      const name = normalize(emp?.name);
      const ubicacion = normalize(emp?.ubicacion);
      if (!name && ubicacion && ubicacionesWithNamed.has(ubicacion))
        return false;
      return true;
    });

    return cleaned.sort((a, b) =>
      (a.name || a.ubicacion || "").localeCompare(
        b.name || b.ubicacion || "",
        "es",
        {
          sensitivity: "base",
        },
      ),
    );
  }, [visibleCompanies]);

  const currentCompanyLabel = useMemo(() => {
    const selected = String(selectedCompany || "").trim();
    if (!selected) return "Sin empresa seleccionada";

    const match = sortedOwnerCompanies.find(
      (emp) => getCompanyKey(emp) === selected,
    );
    return match ? getCompanyLabel(match).split(" - ")[0] : selected;
  }, [selectedCompany, sortedOwnerCompanies, getCompanyKey, getCompanyLabel]);

  const handleAdminCompanyChange = useCallback((nextCompany: string) => {
    const value = String(nextCompany || "").trim();
    setSelectedCompany(value);
    try {
      const prev = localStorage.getItem(SHARED_COMPANY_STORAGE_KEY);
      localStorage.setItem(SHARED_COMPANY_STORAGE_KEY, value);
      window.dispatchEvent(
        new StorageEvent("storage", {
          key: SHARED_COMPANY_STORAGE_KEY,
          newValue: value,
          oldValue: prev,
          storageArea: localStorage,
        }),
      );
    } catch (error) {
      console.error("Error saving selected company to localStorage:", error);
    }
  }, []);

  const formatMovementDateTime = useCallback((value: string) => {
    try {
      const d = new Date(String(value || ""));
      if (Number.isNaN(d.getTime())) return { date: "--/--/--", time: "--:--" };

      const date = new Intl.DateTimeFormat("es-CR", {
        dateStyle: "short",
      }).format(d);
      const time = new Intl.DateTimeFormat("es-CR", {
        hour: "numeric",
        minute: "2-digit",
        hour12: true,
      }).format(d);

      return { date, time };
    } catch {
      return { date: "--/--/--", time: "--:--" };
    }
  }, []);

  const providerInitials = useCallback((value: string) => {
    const clean = String(value || "").trim();
    if (!clean) return "?";
    const pieces = clean.split(/\s+/).filter(Boolean);
    if (pieces.length === 1) return pieces[0].slice(0, 2).toUpperCase();
    return `${pieces[0]?.[0] ?? ""}${pieces[1]?.[0] ?? ""}`.toUpperCase();
  }, []);

  const providerTone = useCallback((value: string) => {
    const key = String(value || "")
      .trim()
      .toLowerCase();
    const palette = [
      "from-slate-600 to-slate-800 text-slate-50",
      "from-cyan-600 to-sky-700 text-slate-50",
      "from-emerald-600 to-teal-700 text-slate-50",
      "from-amber-600 to-orange-700 text-slate-50",
      "from-violet-600 to-fuchsia-700 text-slate-50",
    ];
    let sum = 0;
    for (let index = 0; index < key.length; index += 1) {
      sum += key.charCodeAt(index);
    }
    return palette[sum % palette.length];
  }, []);

  const statusTone = useCallback((status: string) => {
    switch (status) {
      case "PAGADA":
        return "border-emerald-400/55 bg-emerald-500/22 text-emerald-50 shadow-[0_0_0_1px_rgba(16,185,129,0.10)]";
      case "REBAJADA":
        return "border-cyan-400/50 bg-cyan-500/18 text-cyan-50 shadow-[0_0_0_1px_rgba(6,182,212,0.10)]";
      case "PARCIAL":
        return "border-amber-400/55 bg-amber-500/20 text-amber-50 shadow-[0_0_0_1px_rgba(245,158,11,0.10)]";
      case "PENDIENTE":
        return "border-amber-400/55 bg-amber-500/18 text-amber-50 shadow-[0_0_0_1px_rgba(245,158,11,0.10)]";
      default:
        return "border-slate-400/45 bg-slate-500/18 text-slate-100";
    }
  }, []);

  const registerPaymentTone = pendingCierreDeCaja
    ? "border-red-500/35 bg-red-500/12 text-red-100 hover:border-red-400/45 hover:bg-red-500/18"
    : "border-amber-500/45 bg-amber-500/14 text-amber-100 hover:border-amber-300/55 hover:bg-amber-500/22";

  return (
    <div className="min-h-screen w-full bg-[radial-gradient(circle_at_top_left,_rgba(255,255,255,0.05),_transparent_30%),radial-gradient(circle_at_bottom_right,_rgba(255,255,255,0.03),_transparent_26%),linear-gradient(180deg,_#0b0f16_0%,_#0d1117_42%,_#10151d_100%)] px-3 py-4 text-[var(--foreground)] sm:px-4 lg:px-6 lg:py-6">
      <div className="mx-auto flex w-full max-w-none flex-col gap-4">
        <section className="relative z-30 overflow-visible rounded-2xl border border-[var(--input-border)] bg-[var(--card-bg)]/82 shadow-[0_18px_60px_rgba(0,0,0,0.35)] backdrop-blur-xl">
          <div className="space-y-4 border-b border-[var(--input-border)] p-4 sm:p-5">
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4 2xl:grid-cols-[1.1fr_0.95fr_0.95fr_0.9fr_1.15fr_auto_auto_auto]">
              <div className="relative min-w-0" ref={providerDropdownRef}>
                <input
                  type="text"
                  value={providerDropdownQuery}
                  onChange={(event) => {
                    setProviderDropdownQuery(event.target.value);
                    setFilterProviderCode("all");
                    setProviderFilter("");
                    setIsProviderDropdownOpen(true);
                  }}
                  onFocus={() => setIsProviderDropdownOpen(true)}
                  placeholder={
                    providersLoading ? "Cargando proveedores..." : "Proveedor"
                  }
                  className="h-11 w-full rounded-xl border border-[var(--input-border)] bg-[var(--card-bg)] px-4 pr-10 text-sm text-[var(--foreground)] outline-none transition-colors placeholder:text-[var(--muted-foreground)] focus:border-cyan-500/45 focus:ring-2 focus:ring-cyan-500/20"
                  aria-label="Proveedor"
                />
                <span className="pointer-events-none absolute right-2 top-1/2 flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded-lg border border-cyan-500/25 bg-cyan-500/8 text-cyan-300/90">
                  <Search className="h-4 w-4" />
                </span>
                {isProviderDropdownOpen && (
                  <div className="absolute z-[90] mt-2 max-h-64 w-full overflow-y-auto rounded-2xl border border-[var(--input-border)] bg-[var(--card-bg)] shadow-2xl shadow-black/50">
                    <button
                      type="button"
                      className="w-full px-4 py-2.5 text-left text-sm text-[var(--foreground)] transition-colors hover:bg-cyan-500/8"
                      onMouseDown={() => {
                        setFilterProviderCode("all");
                        setProviderFilter("");
                        setProviderDropdownQuery("");
                        setIsProviderDropdownOpen(false);
                      }}
                    >
                      Todos los proveedores
                    </button>
                    {providers
                      .filter((provider) => {
                        const needle = providerDropdownQuery
                          .trim()
                          .toLowerCase();
                        if (!needle) return true;
                        return `${provider.name} ${provider.code}`
                          .toLowerCase()
                          .includes(needle);
                      })
                      .slice(0, 24)
                      .map((provider) => (
                        <button
                          key={provider.code}
                          type="button"
                          className={`w-full px-4 py-2.5 text-left text-sm transition-colors hover:bg-cyan-500/8 ${
                            filterProviderCode === provider.code
                              ? "bg-cyan-500/10 text-[var(--foreground)]"
                              : "text-[var(--foreground)]/90"
                          }`}
                          onMouseDown={() => {
                            setFilterProviderCode(provider.code);
                            setProviderFilter(
                              `${provider.name} (${provider.code})`,
                            );
                            setProviderDropdownQuery(
                              `${provider.name} (${provider.code})`,
                            );
                            setIsProviderDropdownOpen(false);
                          }}
                        >
                          {provider.name} ({provider.code})
                        </button>
                      ))}
                  </div>
                )}
              </div>

              <div className="relative min-w-0" ref={typeDropdownRef}>
                <input
                  type="text"
                  value={typeDropdownQuery}
                  onChange={(event) => {
                    setTypeDropdownQuery(event.target.value);
                    setFilterPaymentType("all");
                    setTypeFilter("");
                    setIsTypeDropdownOpen(true);
                  }}
                  onFocus={() => setIsTypeDropdownOpen(true)}
                  placeholder="Tipo movimiento"
                  className="h-11 w-full rounded-xl border border-[var(--input-border)] bg-[var(--card-bg)] px-4 pr-10 text-sm text-[var(--foreground)] outline-none transition-colors placeholder:text-[var(--muted-foreground)] focus:border-cyan-500/45 focus:ring-2 focus:ring-cyan-500/20"
                  aria-label="Tipo movimiento"
                />
                <span className="pointer-events-none absolute right-2 top-1/2 flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded-lg border border-cyan-500/25 bg-cyan-500/8 text-cyan-300/90">
                  <Search className="h-4 w-4" />
                </span>
                {isTypeDropdownOpen && (
                  <div className="absolute z-[90] mt-2 max-h-64 w-full overflow-y-auto rounded-2xl border border-[var(--input-border)] bg-[var(--card-bg)] shadow-2xl shadow-black/50">
                    <button
                      type="button"
                      className="w-full px-4 py-2.5 text-left text-sm text-[var(--foreground)] transition-colors hover:bg-cyan-500/8"
                      onMouseDown={() => {
                        setFilterPaymentType("all");
                        setTypeFilter("");
                        setTypeDropdownQuery("");
                        setIsTypeDropdownOpen(false);
                      }}
                    >
                      Todos los tipos
                    </button>
                    {movementTypes
                      .filter((type) => {
                        const needle = typeDropdownQuery.trim().toLowerCase();
                        if (!needle) return true;
                        return formatMovementType(type)
                          .toLowerCase()
                          .includes(needle);
                      })
                      .slice(0, 30)
                      .map((type) => (
                        <button
                          key={type}
                          type="button"
                          className={`w-full px-4 py-2.5 text-left text-sm transition-colors hover:bg-cyan-500/8 ${
                            filterPaymentType === type
                              ? "bg-cyan-500/10 text-[var(--foreground)]"
                              : "text-[var(--foreground)]/90"
                          }`}
                          onMouseDown={() => {
                            setFilterPaymentType(type);
                            setTypeFilter(formatMovementType(type));
                            setTypeDropdownQuery(formatMovementType(type));
                            setIsTypeDropdownOpen(false);
                          }}
                        >
                          {formatMovementType(type)}
                        </button>
                      ))}
                  </div>
                )}
              </div>

              <div className="relative min-w-0" ref={docTypeDropdownRef}>
                <input
                  type="text"
                  value={docTypeDropdownQuery}
                  onChange={(event) => {
                    setDocTypeDropdownQuery(event.target.value);
                    setDocTypeFilter("all");
                    setDocTypeFilterLabel("");
                    setIsDocTypeDropdownOpen(true);
                  }}
                  onFocus={() => setIsDocTypeDropdownOpen(true)}
                  placeholder="Documento"
                  className="h-11 w-full rounded-xl border border-[var(--input-border)] bg-[var(--card-bg)] px-4 pr-10 text-sm text-[var(--foreground)] outline-none transition-colors placeholder:text-[var(--muted-foreground)] focus:border-cyan-500/45 focus:ring-2 focus:ring-cyan-500/20"
                  aria-label="Documento"
                />
                <span className="pointer-events-none absolute right-2 top-1/2 flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded-lg border border-cyan-500/25 bg-cyan-500/8 text-cyan-300/90">
                  <Search className="h-4 w-4" />
                </span>
                {isDocTypeDropdownOpen && (
                  <div className="absolute z-[90] mt-2 max-h-64 w-full overflow-y-auto rounded-2xl border border-[var(--input-border)] bg-[var(--card-bg)] shadow-2xl shadow-black/50">
                    <button
                      type="button"
                      className="w-full px-4 py-2.5 text-left text-sm text-[var(--foreground)] transition-colors hover:bg-cyan-500/8"
                      onMouseDown={() => {
                        setDocTypeFilter("all");
                        setDocTypeFilterLabel("");
                        setDocTypeDropdownQuery("");
                        setIsDocTypeDropdownOpen(false);
                      }}
                    >
                      Todos los documentos
                    </button>
                    {[
                      { value: "FCR", label: "Factura a Credito" },
                      { value: "NC", label: "Nota de Credito" },
                      { value: "FCO", label: "Factura a Contado" },
                    ]
                      .filter((item) => {
                        const needle = docTypeDropdownQuery
                          .trim()
                          .toLowerCase();
                        if (!needle) return true;
                        return `${item.label} ${item.value}`
                          .toLowerCase()
                          .includes(needle);
                      })
                      .map((item) => (
                        <button
                          key={item.value}
                          type="button"
                          className={`w-full px-4 py-2.5 text-left text-sm transition-colors hover:bg-cyan-500/8 ${
                            docTypeFilter === item.value
                              ? "bg-cyan-500/10 text-[var(--foreground)]"
                              : "text-[var(--foreground)]/90"
                          }`}
                          onMouseDown={() => {
                            setDocTypeFilter(
                              item.value as "FCR" | "NC" | "FCO",
                            );
                            setDocTypeFilterLabel(item.label);
                            setDocTypeDropdownQuery(item.label);
                            setIsDocTypeDropdownOpen(false);
                          }}
                        >
                          {item.label}
                        </button>
                      ))}
                  </div>
                )}
              </div>

              <div className="relative min-w-0">
                <input
                  type="search"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Número de factura"
                  className="h-11 w-full rounded-xl border border-[var(--input-border)] bg-[var(--card-bg)] px-4 pr-11 text-sm text-[var(--foreground)] outline-none transition-colors placeholder:text-[var(--muted-foreground)] focus:border-cyan-500/45 focus:ring-2 focus:ring-cyan-500/20"
                  aria-label="Número de factura"
                />
                <span className="pointer-events-none absolute right-2 top-1/2 flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded-lg border border-cyan-500/25 bg-cyan-500/8 text-cyan-300/90">
                  <Search className="h-4 w-4" />
                </span>
              </div>

              <div className="relative min-w-0">
                <input
                  type="search"
                  value={notesSearchQuery}
                  onChange={(event) => setNotesSearchQuery(event.target.value)}
                  placeholder="Buscar en notas cargadas"
                  className="h-11 w-full rounded-xl border border-[var(--input-border)] bg-[var(--card-bg)] px-4 pr-11 text-sm text-[var(--foreground)] outline-none transition-colors placeholder:text-[var(--muted-foreground)] focus:border-cyan-500/45 focus:ring-2 focus:ring-cyan-500/20"
                  aria-label="Buscar en notas cargadas"
                />
                <span className="pointer-events-none absolute right-2 top-1/2 flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded-lg border border-cyan-500/25 bg-cyan-500/8 text-cyan-300/90">
                  <Search className="h-4 w-4" />
                </span>
              </div>

              <div className="relative min-w-0" ref={filtersDropdownRef}>
                <button
                  type="button"
                  onClick={() => setFiltersDropdownOpen((prev) => !prev)}
                  className="inline-flex h-11 items-center justify-center gap-2 rounded-xl border border-cyan-500/25 bg-cyan-500/8 px-4 text-sm font-semibold text-cyan-100 transition-colors hover:border-cyan-500/45 hover:bg-cyan-500/12"
                  aria-haspopup="menu"
                  aria-expanded={filtersDropdownOpen}
                  title="Vista"
                >
                  <Eye className="h-4 w-4" />
                  <span>Vista</span>
                </button>

                {filtersDropdownOpen && (
                  <div className="absolute left-0 top-full z-[95] mt-2 w-[300px] rounded-2xl border border-[var(--input-border)] bg-[var(--card-bg)] p-2 shadow-2xl shadow-black/50 backdrop-blur-xl">
                    <label className="flex cursor-pointer items-center gap-3 rounded-xl px-3 py-2.5 text-sm text-[var(--foreground)] transition-colors hover:bg-[var(--muted)]/20">
                      <input
                        type="checkbox"
                        checked={filterPendingCredit}
                        onChange={(event) =>
                          setExclusiveViewFilter(
                            "filterPendingCredit",
                            event.target.checked,
                          )
                        }
                        className="h-4 w-4 accent-amber-400"
                      />
                      <FileText className="h-4 w-4 shrink-0 text-amber-300/90" />
                      <span className="leading-tight">
                        Facturas de crédito pendientes
                      </span>
                    </label>
                    <label className="flex cursor-pointer items-center gap-3 rounded-xl px-3 py-2.5 text-sm text-[var(--foreground)] transition-colors hover:bg-[var(--muted)]/20">
                      <input
                        type="checkbox"
                        checked={filterNCPending}
                        onChange={(event) =>
                          setExclusiveViewFilter(
                            "filterNCPending",
                            event.target.checked,
                          )
                        }
                        className="h-4 w-4 accent-cyan-400"
                      />
                      <BadgeCheck className="h-4 w-4 shrink-0 text-cyan-300/90" />
                      <span className="leading-tight">
                        Notas de crédito pendientes
                      </span>
                    </label>
                    <label className="flex cursor-pointer items-center gap-3 rounded-xl px-3 py-2.5 text-sm text-[var(--foreground)] transition-colors hover:bg-[var(--muted)]/20">
                      <input
                        type="checkbox"
                        checked={filterPagada}
                        onChange={(event) =>
                          setExclusiveViewFilter(
                            "filterPagada",
                            event.target.checked,
                          )
                        }
                        className="h-4 w-4 accent-emerald-400"
                      />
                      <CheckCircle className="h-4 w-4 shrink-0 text-emerald-300/90" />
                      <span className="leading-tight">Pagadas</span>
                    </label>
                    <label className="flex cursor-pointer items-center gap-3 rounded-xl px-3 py-2.5 text-sm text-[var(--foreground)] transition-colors hover:bg-[var(--muted)]/20">
                      <input
                        type="checkbox"
                        checked={filterPartial}
                        onChange={(event) =>
                          setExclusiveViewFilter(
                            "filterPartial",
                            event.target.checked,
                          )
                        }
                        className="h-4 w-4 accent-amber-400"
                      />
                      <Clock className="h-4 w-4 shrink-0 text-amber-300/90" />
                      <span className="leading-tight">Parciales</span>
                    </label>
                    <label className="flex cursor-pointer items-center gap-3 rounded-xl px-3 py-2.5 text-sm text-[var(--foreground)] transition-colors hover:bg-[var(--muted)]/20">
                      <input
                        type="checkbox"
                        checked={filterRebajadas}
                        onChange={(event) =>
                          setExclusiveViewFilter(
                            "filterRebajadas",
                            event.target.checked,
                          )
                        }
                        className="h-4 w-4 accent-emerald-400"
                      />
                      <BadgeCheck className="h-4 w-4 shrink-0 text-emerald-300/90" />
                      <span className="leading-tight">Rebajadas</span>
                    </label>
                    
                  </div>
                )}
              </div>

              <button
                type="button"
                onClick={handleApplySearch}
                disabled={movementsLoading}
                className="inline-flex h-11 items-center justify-center gap-2 rounded-xl border border-cyan-500/60 bg-cyan-500/10 px-4 text-sm font-semibold text-cyan-100 transition-colors hover:border-cyan-400 hover:bg-cyan-500/20 disabled:cursor-not-allowed disabled:opacity-60"
                title="Buscar facturas con los filtros seleccionados"
              >
                <Search
                  className={`h-4 w-4 ${movementsLoading ? "animate-pulse" : ""}`}
                />
                <span>{movementsLoading ? "Buscando..." : "Buscar"}</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setFilterProviderCode("all");
                  setProviderFilter("");
                  setProviderDropdownQuery("");
                  setFilterPaymentType("all");
                  setTypeFilter("");
                  setTypeDropdownQuery("");
                  setDocTypeFilter("all");
                  setDocTypeFilterLabel("");
                  setDocTypeDropdownQuery("");
                  resetViewFilters();
                  setSearchQuery("");
                  setNotesSearchQuery("");
                  setAppliedSearchFilters({
                    ...EMPTY_FACTURA_APPLIED_SEARCH_FILTERS,
                  });
                  setFromFilter(null);
                  setToFilter(null);
                  setAppliedFromFilter(null);
                  setAppliedToFilter(null);
                  setQuickRange(null);
                  setCalendarFromOpen(false);
                  setCalendarToOpen(false);
                  setIsProviderDropdownOpen(false);
                  setIsTypeDropdownOpen(false);
                  setIsDocTypeDropdownOpen(false);
                  setFiltersDropdownOpen(false);
                  const month = new Date();
                  month.setDate(1);
                  month.setHours(0, 0, 0, 0);
                  setCalendarFromMonth(new Date(month));
                  setCalendarToMonth(new Date(month));
                  setPageIndex(0);
                }}
                className="inline-flex h-11 items-center justify-center gap-2 rounded-xl border border-[var(--input-border)] bg-[var(--card-bg)] px-4 text-sm font-semibold text-[var(--foreground)] transition-colors hover:border-cyan-500/45 hover:bg-cyan-500/8"
                title="Limpiar"
              >
                <RotateCcw className="h-4 w-4" />
                <span>Limpiar</span>
              </button>
            </div>

            <div className="grid gap-3 xl:grid-cols-[1fr_auto] xl:items-end">
              <div className="grid gap-3 sm:grid-cols-3">
                <div className="relative min-w-0">
                  <label className="mb-1 block text-[11px] font-semibold uppercase tracking-[0.18em] text-slate-400">
                    Desde
                  </label>
                  <button
                    type="button"
                    ref={fromButtonRef}
                    onClick={() => setCalendarFromOpen((prev) => !prev)}
                    className="flex h-11 w-full items-center justify-between rounded-xl border border-[var(--input-border)] bg-[var(--card-bg)] px-4 text-sm text-[var(--foreground)] transition-colors hover:border-cyan-500/45 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-500/20"
                  >
                    <span className="text-[var(--foreground)]/90">
                      {fromFilter
                        ? formatKeyToDisplay(fromFilter)
                        : "dd/mm/yyyy"}
                    </span>
                    <CalendarDays className="h-4 w-4 text-cyan-300/85" />
                  </button>
                  {calendarFromOpen && (
                    <div
                      ref={fromCalendarRef}
                      className="absolute left-0 top-full z-50 mt-2 w-full min-w-[280px] sm:w-72"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <div className="w-full rounded-xl border border-[var(--input-border)] bg-[var(--card-bg)] p-3 text-[var(--foreground)] shadow-2xl shadow-black/50">
                        <div className="mb-2 flex items-center justify-between">
                          <button
                            type="button"
                            onClick={() => {
                              const m = new Date(calendarFromMonth);
                              m.setMonth(m.getMonth() - 1);
                              setCalendarFromMonth(new Date(m));
                            }}
                            className="rounded p-1 hover:bg-[var(--muted)]"
                          >
                            <ChevronLeft className="h-4 w-4" />
                          </button>
                          <div className="text-sm font-semibold capitalize">
                            {calendarFromMonth.toLocaleString("es-CR", {
                              month: "long",
                              year: "numeric",
                            })}
                          </div>
                          <button
                            type="button"
                            onClick={() => {
                              const m = new Date(calendarFromMonth);
                              m.setMonth(m.getMonth() + 1);
                              setCalendarFromMonth(new Date(m));
                            }}
                            className="rounded p-1 hover:bg-[var(--muted)]"
                          >
                            <ChevronRight className="h-4 w-4" />
                          </button>
                        </div>
                        <div className="grid grid-cols-7 gap-1 text-center text-xs text-[var(--muted-foreground)]">
                          {["D", "L", "M", "M", "J", "V", "S"].map((d, i) => (
                            <div key={`${d}-${i}`} className="py-1">
                              {d}
                            </div>
                          ))}
                        </div>
                        <div className="mt-2 grid grid-cols-7 gap-1 text-sm">
                          {(() => {
                            const cells: React.ReactNode[] = [];
                            const year = calendarFromMonth.getFullYear();
                            const month = calendarFromMonth.getMonth();
                            const first = new Date(year, month, 1);
                            const start = first.getDay();
                            const daysInMonth = new Date(
                              year,
                              month + 1,
                              0,
                            ).getDate();
                            for (let i = 0; i < start; i++)
                              cells.push(<div key={`pad-f-${i}`} />);
                            for (let day = 1; day <= daysInMonth; day++) {
                               const d = new Date(year, month, day);
                               const key = dateKeyFromDate(d);
                               const enabled = key <= effectiveTodayKey;
                               const isSelected = fromFilter === key;
                              if (enabled) {
                                cells.push(
                                  <button
                                    key={key}
                                    type="button"
                                    onClick={() => {
                                      setQuickRange(null);
                                      setFromFilter(key);
                                      setCalendarFromOpen(false);
                                      setPageIndex(0);
                                    }}
                                    className={`rounded py-1 ${isSelected ? "bg-cyan-500 text-white" : "hover:bg-[var(--muted)]"}`}
                                  >
                                    {day}
                                  </button>,
                                );
                              } else {
                                cells.push(
                                  <div
                                    key={key}
                                    className="py-1 text-[var(--muted-foreground)] opacity-60"
                                  >
                                    {day}
                                  </div>,
                                );
                              }
                            }
                            return cells;
                          })()}
                        </div>
                        <div className="mt-3 flex justify-between">
                          <button
                            type="button"
                            onClick={() => {
                              setQuickRange(null);
                              setFromFilter(null);
                              setCalendarFromOpen(false);
                            }}
                            className="rounded border border-[var(--input-border)] px-2 py-1 text-[var(--muted-foreground)] hover:bg-[var(--muted)]"
                          >
                            Limpiar
                          </button>
                          <button
                            type="button"
                            onClick={() => setCalendarFromOpen(false)}
                            className="rounded border border-[var(--input-border)] px-2 py-1 text-[var(--muted-foreground)] hover:bg-[var(--muted)]"
                          >
                            Cerrar
                          </button>
                        </div>
                      </div>
                    </div>
                  )}
                </div>

                <div className="relative min-w-0">
                  <label className="mb-1 block text-[11px] font-semibold uppercase tracking-[0.18em] text-slate-400">
                    Hasta
                  </label>
                  <button
                    type="button"
                    ref={toButtonRef}
                    onClick={() => setCalendarToOpen((prev) => !prev)}
                    className="flex h-11 w-full items-center justify-between rounded-xl border border-[var(--input-border)] bg-[var(--card-bg)] px-4 text-sm text-[var(--foreground)] transition-colors hover:border-cyan-500/45 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-500/20"
                  >
                    <span className="text-[var(--foreground)]/90">
                      {toFilter ? formatKeyToDisplay(toFilter) : "dd/mm/yyyy"}
                    </span>
                    <CalendarDays className="h-4 w-4 text-cyan-300/85" />
                  </button>
                  {calendarToOpen && (
                    <div
                      ref={toCalendarRef}
                      className="absolute left-0 top-full z-50 mt-2 w-full min-w-[280px] sm:w-72"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <div className="w-full rounded-xl border border-[var(--input-border)] bg-[var(--card-bg)] p-3 text-[var(--foreground)] shadow-2xl shadow-black/50">
                        <div className="mb-2 flex items-center justify-between">
                          <button
                            type="button"
                            onClick={() => {
                              const m = new Date(calendarToMonth);
                              m.setMonth(m.getMonth() - 1);
                              setCalendarToMonth(new Date(m));
                            }}
                            className="rounded p-1 hover:bg-[var(--muted)]"
                          >
                            <ChevronLeft className="h-4 w-4" />
                          </button>
                          <div className="text-sm font-semibold capitalize">
                            {calendarToMonth.toLocaleString("es-CR", {
                              month: "long",
                              year: "numeric",
                            })}
                          </div>
                          <button
                            type="button"
                            onClick={() => {
                              const m = new Date(calendarToMonth);
                              m.setMonth(m.getMonth() + 1);
                              setCalendarToMonth(new Date(m));
                            }}
                            className="rounded p-1 hover:bg-[var(--muted)]"
                          >
                            <ChevronRight className="h-4 w-4" />
                          </button>
                        </div>
                        <div className="grid grid-cols-7 gap-1 text-center text-xs text-[var(--muted-foreground)]">
                          {["D", "L", "M", "M", "J", "V", "S"].map((d, i) => (
                            <div key={`${d}-${i}`} className="py-1">
                              {d}
                            </div>
                          ))}
                        </div>
                        <div className="mt-2 grid grid-cols-7 gap-1 text-sm">
                          {(() => {
                            const cells: React.ReactNode[] = [];
                            const year = calendarToMonth.getFullYear();
                            const month = calendarToMonth.getMonth();
                            const first = new Date(year, month, 1);
                            const start = first.getDay();
                            const daysInMonth = new Date(
                              year,
                              month + 1,
                              0,
                            ).getDate();
                            for (let i = 0; i < start; i++)
                              cells.push(<div key={`pad-t-${i}`} />);
                            for (let day = 1; day <= daysInMonth; day++) {
                               const d = new Date(year, month, day);
                               const key = dateKeyFromDate(d);
                               const enabled = key <= effectiveTodayKey;
                               const isSelected = toFilter === key;
                              if (enabled) {
                                cells.push(
                                  <button
                                    key={key}
                                    type="button"
                                    onClick={() => {
                                      setQuickRange(null);
                                      setToFilter(key);
                                      setCalendarToOpen(false);
                                      setPageIndex(0);
                                    }}
                                    className={`rounded py-1 ${isSelected ? "bg-cyan-500 text-white" : "hover:bg-[var(--muted)]"}`}
                                  >
                                    {day}
                                  </button>,
                                );
                              } else {
                                cells.push(
                                  <div
                                    key={key}
                                    className="py-1 text-[var(--muted-foreground)] opacity-60"
                                  >
                                    {day}
                                  </div>,
                                );
                              }
                            }
                            return cells;
                          })()}
                        </div>
                        <div className="mt-3 flex justify-between">
                          <button
                            type="button"
                            onClick={() => {
                              setQuickRange(null);
                              setToFilter(null);
                              setCalendarToOpen(false);
                            }}
                            className="rounded border border-[var(--input-border)] px-2 py-1 text-[var(--muted-foreground)] hover:bg-[var(--muted)]"
                          >
                            Limpiar
                          </button>
                          <button
                            type="button"
                            onClick={() => setCalendarToOpen(false)}
                            className="rounded border border-[var(--input-border)] px-2 py-1 text-[var(--muted-foreground)] hover:bg-[var(--muted)]"
                          >
                            Cerrar
                          </button>
                        </div>
                      </div>
                    </div>
                  )}
                </div>

                <div className="min-w-0">
                  <label className="mb-1 block text-[11px] font-semibold uppercase tracking-[0.18em] text-slate-400">
                    Filtro
                  </label>
                  <select
                    className="h-11 w-full rounded-xl border border-[var(--input-border)] bg-[var(--card-bg)] px-4 text-sm text-[var(--foreground)] outline-none transition-colors hover:border-cyan-500/45 focus:border-cyan-500/45"
                    value={quickRange || ""}
                    onChange={(e) => {
                      const v = e.target.value;
                      setQuickRange(v || null);
                      if (!v) {
                        setFromFilter(null);
                        setToFilter(null);
                        setAppliedFromFilter(null);
                        setAppliedToFilter(null);
                        setAppliedSearchFilters({
                          ...EMPTY_FACTURA_APPLIED_SEARCH_FILTERS,
                        });
                        setPageIndex(0);
                        return;
                      }
                      const now = new Date();
                      let from: Date | null = null;
                      let to: Date | null = null;
                      const annualRange = resolveAnnualDateRange(v, now);
                      if (annualRange) {
                        ({ from, to } = annualRange);
                      } else if (v === "today") {
                        const t = new Date(now);
                        from = to = t;
                      } else if (v === "yesterday") {
                        const y = new Date(now);
                        y.setDate(now.getDate() - 1);
                        from = to = y;
                      } else if (v === "thisweek") {
                        const day = now.getDay();
                        const diff = now.getDate() - day + (day === 0 ? -6 : 1);
                        from = new Date(now.setDate(diff));
                        to = new Date();
                      } else if (v === "lastweek") {
                        const day = now.getDay();
                        const diff =
                          now.getDate() - day + (day === 0 ? -6 : 1) - 7;
                        from = new Date(
                          now.getFullYear(),
                          now.getMonth(),
                          diff,
                        );
                        to = new Date(
                          now.getFullYear(),
                          now.getMonth(),
                          diff + 6,
                        );
                      } else if (v === "lastmonth") {
                        from = new Date(
                          now.getFullYear(),
                          now.getMonth() - 1,
                          1,
                        );
                        to = new Date(now.getFullYear(), now.getMonth(), 0);
                      } else if (v === "month") {
                        from = new Date(now.getFullYear(), now.getMonth(), 1);
                        to = new Date(now.getFullYear(), now.getMonth() + 1, 0);
                      } else if (v === "last30") {
                        const last = new Date();
                        const first = new Date();
                        first.setDate(last.getDate() - 29);
                        from = first;
                        to = last;
                      }
                      if (from && to) {
                        const fromKey = dateKeyFromDate(from);
                        const toKey = dateKeyFromDate(to);
                        setFromFilter(fromKey);
                        setToFilter(toKey);
                        setAppliedFromFilter(fromKey);
                        setAppliedToFilter(toKey);
                        setAppliedSearchFilters({
                          ...EMPTY_FACTURA_APPLIED_SEARCH_FILTERS,
                        });
                        setPageIndex(0);
                      }
                    }}
                  >
                    <option value="">Filtro de fecha</option>
                    <option value="today">Hoy</option>
                    <option value="yesterday">Ayer</option>
                    <option value="thisweek">Esta semana</option>
                    <option value="lastweek">Semana anterior</option>
                    <option value="lastmonth">Mes anterior</option>
                    <option value="last30">Últimos 30 días</option>
                    <option value="month">Mes actual</option>
                    <option value="year">Este año</option>
                    <option value="lastyear">Año anterior</option>
                  </select>
                </div>
              </div>

              <div className="flex flex-col gap-3 lg:flex-row lg:items-center">
                <div className="flex min-w-0 flex-1 flex-col gap-3 rounded-2xl border border-[var(--input-border)] bg-[var(--card-bg)]/75 px-4 py-3 sm:flex-row sm:items-center sm:gap-4">
                  <div className="shrink-0">
                    <p className="text-[11px] uppercase tracking-[0.18em] text-slate-400">
                      {user?.role === "user"
                        ? "Empresa asignada"
                        : "Empresa actual"}
                    </p>

                    <p
                      className="text-sm font-semibold text-[var(--foreground)]"
                      title={currentCompanyLabel}
                    >
                      {currentCompanyLabel}
                    </p>
                  </div>

                  {availableCompaniesError && (
                    <p className="text-xs text-red-300">
                      {availableCompaniesError}
                    </p>
                  )}

                  {user?.role !== "user" && (
                    <select
                      id={companySelectId}
                      value={selectedCompany}
                      onChange={(e) => handleAdminCompanyChange(e.target.value)}
                      disabled={
                        availableCompaniesLoading ||
                        sortedOwnerCompanies.length === 0
                      }
                      className="ml-auto h-11 w-full rounded-xl border border-[var(--input-border)] bg-[var(--card-bg)] px-4 text-sm text-[var(--foreground)] outline-none transition-colors hover:border-[var(--accent)]/45 focus:border-[var(--accent)]/45 disabled:cursor-not-allowed disabled:opacity-70 sm:min-w-[200px] sm:w-auto lg:min-w-[260px]"
                    >
                      {availableCompaniesLoading && (
                        <option value="">Cargando empresas...</option>
                      )}

                      {!availableCompaniesLoading &&
                        sortedOwnerCompanies.length === 0 && (
                          <option value="">Sin empresas disponibles</option>
                        )}

                      {!availableCompaniesLoading &&
                        sortedOwnerCompanies.length > 0 && (
                          <>
                            <option value="" disabled hidden>
                              Selecciona una empresa
                            </option>

                            {sortedOwnerCompanies.map((emp, index) => (
                              <option
                                key={
                                  emp.id ||
                                  emp.name ||
                                  emp.ubicacion ||
                                  `company-${index}`
                                }
                                value={getCompanyKey(emp)}
                              >
                                {getCompanyLabel(emp)}
                              </option>
                            ))}
                          </>
                        )}
                    </select>
                  )}
                </div>

                <button
                  type="button"
                  onClick={handleOpenCreateMovement}
                  className="inline-flex h-11 w-full items-center justify-center gap-2 rounded-xl border border-cyan-500/35 bg-gradient-to-r from-cyan-600 to-sky-700 px-5 text-sm font-semibold text-white shadow-[0_10px_24px_rgba(8,145,178,0.28)] transition-transform hover:translate-y-[-1px] hover:from-cyan-500 hover:to-sky-600 sm:w-auto sm:shrink-0"
                >
                  <Plus className="h-4 w-4" />
                  <span>Agregar FC/NC</span>
                </button>
              </div>
            </div>
          </div>
        </section>

        <section className="rounded-2xl border border-[var(--input-border)] bg-[var(--card-bg)]/82 shadow-[0_18px_60px_rgba(0,0,0,0.35)] backdrop-blur-xl">
          <div className="flex flex-col gap-4 border-b border-[var(--input-border)] px-4 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-5">
            <div>
              <h2 className="text-xl font-semibold tracking-tight text-[var(--foreground)]">
                Facturas ({filteredMovements.length})
              </h2>
              <p className="mt-1 text-sm text-[var(--muted-foreground)]">
                Mostrando {pageRange.from}-{pageRange.to} de{" "}
                {filteredMovements.length}
              </p>
              {movementsHasMore && (
                <button
                  type="button"
                  onClick={() => void loadMoreMovements()}
                  disabled={movementsLoadingMore}
                  className="mt-1 text-xs font-semibold text-cyan-400 transition-colors hover:text-cyan-300 disabled:opacity-50"
                >
                  {movementsLoadingMore
                    ? "Cargando más..."
                    : "Cargar más facturas"}
                </button>
              )}
            </div>
            <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:gap-2 text-sm text-[var(--foreground)]">
              <span className="inline-flex min-h-11 self-start items-center rounded-full border border-[var(--input-border)] bg-[var(--muted)]/20 px-3 py-1.5 text-xs font-semibold tracking-wide text-[var(--foreground)]/90">
                {movementsLoading ? "Cargando..." : currentCompanyLabel}
              </span>
              <div className="flex w-full flex-wrap items-center gap-2 rounded-xl border border-[var(--input-border)] bg-[var(--card-bg)] p-2 sm:w-auto">
                <select
                  value={isDailyView ? "daily" : String(effectiveRowsPerPage)}
                  onChange={(e) => {
                    const v = e.target.value;
                    if (v === "daily") {
                      setRowsPerPage("daily");
                      setCurrentDailyKey(dateKeyFromDate(new Date()));
                    } else {
                      setRowsPerPage(Number(v));
                    }
                    setPageIndex(0);
                  }}
                  className="h-11 min-w-0 flex-1 rounded-lg border border-[var(--input-border)] bg-[var(--card-bg)] px-3 text-xs text-[var(--foreground)] outline-none transition-colors hover:border-cyan-500/45 sm:flex-initial"
                  aria-label="Filas por pagina"
                >
                  <option value="daily" disabled={hasDateRangeFilter}>
                    Diariamente
                  </option>
                  {[5, 10, 20].map((size) => (
                    <option key={size} value={size}>
                      {size} por pagina
                    </option>
                  ))}
                </select>
                <div className="flex min-w-0 flex-1 items-center justify-end gap-1 sm:flex-initial">
                  <button
                    type="button"
                    onClick={() => {
                      if (isDailyView) {
                        setCurrentDailyKey((prev) => {
                          if (prev <= "1970-01-01") return "1970-01-01";
                          const d = new Date(prev + "T12:00:00");
                          d.setDate(d.getDate() - 1);
                          return dateKeyFromDate(d);
                        });
                      } else {
                        setPageIndex((prev) => Math.max(0, prev - 1));
                      }
                    }}
                    disabled={
                      isDailyView
                        ? currentDailyKey <= "1970-01-01"
                        : pageIndex === 0
                    }
                    className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-lg border border-[var(--input-border)] text-[var(--foreground)] transition-colors hover:border-[var(--accent)]/45 disabled:cursor-not-allowed disabled:opacity-40"
                    aria-label={isDailyView ? "Día anterior" : "Página anterior"}
                  >
                    <ChevronLeft className="h-3 w-3 sm:h-4 sm:w-4" />
                  </button>
                  <span className="min-w-0 flex-1 text-center text-xs text-[var(--muted-foreground)] sm:min-w-[96px]">
                    {isDailyView
                      ? formatKeyToDisplay(currentDailyKey)
                      : `${pageIndex + 1} / ${totalPages}`}
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      if (isDailyView) {
                        setCurrentDailyKey((prev) => {
                           if (prev >= effectiveTodayKey) return effectiveTodayKey;
                          const d = new Date(prev + "T12:00:00");
                          d.setDate(d.getDate() + 1);
                          const next = dateKeyFromDate(d);
                           return next > effectiveTodayKey ? effectiveTodayKey : next;
                        });
                      } else {
                        setPageIndex((prev) =>
                          Math.min(totalPages - 1, prev + 1),
                        );
                      }
                    }}
                    disabled={
                      isDailyView
                        ? currentDailyKey >= effectiveTodayKey
                        : pageIndex >= totalPages - 1
                    }
                    className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-lg border border-[var(--input-border)] text-[var(--foreground)] transition-colors hover:border-[var(--accent)]/45 disabled:cursor-not-allowed disabled:opacity-40"
                    aria-label={isDailyView ? "Día siguiente" : "Página siguiente"}
                  >
                    <ChevronRight className="h-3 w-3 sm:h-4 sm:w-4" />
                  </button>
                </div>
              </div>
            </div>
          </div>

          <div className="border-b border-[var(--input-border)]">
            <button
              type="button"
              onClick={() => setTotalsExpanded((prev) => !prev)}
              className="flex w-full items-center justify-between px-4 py-3 text-sm font-semibold text-[var(--foreground)] transition-colors hover:bg-slate-600 sm:px-5 "
            >
              <span className="text-xs font-semibold uppercase tracking-[0.24em] text-[var(--muted-foreground)]">
                Totales
              </span>
              <ChevronDown
                className={`h-4 w-4 text-[var(--muted-foreground)] transition-transform duration-200 ${
                  totalsExpanded ? "rotate-180" : ""
                }`}
              />
            </button>
            {totalsExpanded && (
              <div className="grid gap-3 px-4 py-4 sm:grid-cols-2 sm:px-5 xl:grid-cols-3">
                {filteredMovementTotals.length === 0
                  ? visibleSummaryMetrics.map((metric) => (
                      <div
                        key={metric}
                        className="rounded-2xl border border-[var(--input-border)] bg-[var(--muted)]/15 px-4 py-3"
                      >
                        <p className="text-xs font-semibold uppercase tracking-[0.24em] text-[var(--muted-foreground)]">
                          {metric === "subtotal"
                            ? "Subtotal"
                            : metric === "rebajos"
                              ? "Rebajos"
                              : metric === "saldos"
                                ? "Total saldos"
                              : "Total"}
                        </p>
                        <p className="mt-2 text-lg font-semibold text-[var(--foreground)]">
                          ₡0
                        </p>
                      </div>
                    ))
                  : filteredMovementTotals.flatMap((summary) =>
                      visibleSummaryMetrics.map((metric) => (
                        <div
                          key={`${summary.currency}-${metric}`}
                          className="rounded-2xl border border-[var(--input-border)] bg-[var(--muted)]/15 px-4 py-3"
                        >
                          <p className="text-xs font-semibold uppercase tracking-[0.24em] text-[var(--muted-foreground)]">
                            {metric === "subtotal"
                              ? "Subtotal"
                              : metric === "rebajos"
                                ? "Rebajos"
                                : metric === "saldos"
                                  ? "Total saldos"
                                : "Total"}
                          </p>
                          <p className="mt-1 text-[11px] font-medium uppercase tracking-[0.22em] text-cyan-200/75">
                            {summary.currency}
                          </p>
                          <p className="mt-2 text-lg font-semibold text-[var(--foreground)]">
                            {formatSummaryCurrency(metric === "rebajos" ? -summary[metric] : summary[metric], summary.currency)}
                          </p>
                        </div>
                      )),
                    )}
              </div>
            )}
          </div>

          <div
            className="space-y-3 px-3 pb-[calc(7rem+env(safe-area-inset-bottom))] pt-3 sm:hidden"
            aria-label="Facturas y notas de crédito"
          >
            {movementsLoading
              ? Array.from({ length: 3 }, (_, index) => (
                  <div
                    key={index}
                    className="min-h-52 animate-pulse rounded-2xl border border-[var(--input-border)] bg-cyan-100/5"
                    aria-hidden="true"
                  />
                ))
              : pagedMovements.map((movement) => {
                  const amount = Math.abs(Number(movement.amount) || 0);
                  const signedAmount =
                    String(movement.invoiceDocType || "")
                      .trim()
                      .toUpperCase() === "NC"
                      ? -amount
                      : amount;
                  const amountLabel = signedAmount.toLocaleString("es-CR", {
                    style: "currency",
                    currency: movement.currency,
                    minimumFractionDigits: 0,
                    maximumFractionDigits: 0,
                  });
                  const paymentStatus = resolveFacturaStatus(movement);
                  const paymentStatusLabel =
                    resolveFacturaStatusLabel(movement);
                  const paymentBalance = resolveFacturaBalance(movement);
                  const isPaid = paymentBalance === 0;
                  const isPendingDeletionCandidate =
                    (movement.invoiceDocType === "FCO" ||
                      movement.invoiceDocType === "FCR" ||
                      movement.invoiceDocType === "NC") &&
                    paymentStatus === "PENDIENTE";
                  const hasPendingDeletionRequest =
                    pendingDeletionRequestIds.has(movement.id);
                  const canEditZeroNC =
                    String(movement.invoiceDocType || "")
                      .trim()
                      .toUpperCase() === "NC" &&
                    Math.max(0, Math.trunc(Number(movement.amount) || 0)) ===
                      0 &&
                    paymentStatus === "PENDIENTE" &&
                    Math.max(
                      0,
                      Math.trunc(Number(movement.zeroAmountEditCount) || 0),
                    ) === 0;
                  const providerName =
                    providerNameByCode.get(movement.providerCode) ||
                    movement.providerCode;
                  const dateParts = formatMovementDateTime(
                    movement.createdAt,
                  );
                  const hasActions =
                    (movement.invoiceDocType === "FCR" && !isPaid) ||
                    canEditZeroNC ||
                    isPendingDeletionCandidate;

                  return (
                    <FacturaMobileCard
                      key={movement.id}
                      ariaLabel={`${formatInvoiceDocTypeLabel(
                        movement.invoiceDocType,
                      )} ${movement.invoiceNumber || "sin número"} de ${
                        providerName || "proveedor sin nombre"
                      }`}
                      providerName={providerName || "Proveedor sin nombre"}
                      providerCode={movement.providerCode || "-"}
                      date={dateParts.date}
                      time={dateParts.time}
                      amountLabel={amountLabel}
                      currency={movement.currency}
                      documentTypeLabel={formatInvoiceDocTypeLabel(
                        movement.invoiceDocType,
                      )}
                      statusLabel={paymentStatusLabel}
                      statusToneClassName={statusTone(paymentStatus)}
                      balanceLabel={
                        movement.invoiceDocType === "FCR" &&
                        paymentBalance > 0
                          ? paymentBalance.toLocaleString("es-CR", {
                              style: "currency",
                              currency: movement.currency,
                              minimumFractionDigits: 0,
                              maximumFractionDigits: 0,
                            })
                          : undefined
                      }
                      invoiceNumber={movement.invoiceNumber || "-"}
                      manager={movement.manager || "-"}
                      notes={movement.notes || "-"}
                      paymentTypeLabel={formatMovementType(
                        movement.paymentType,
                      )}
                      actions={
                        hasActions ? (
                          <>
                            {movement.invoiceDocType === "FCR" && !isPaid ? (
                              <button
                                type="button"
                                onClick={() => openPaymentModal(movement)}
                                disabled={pendingCierreDeCaja}
                                className={`inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border px-4 py-2 text-sm font-semibold transition-colors ${registerPaymentTone}`}
                              >
                                <CreditCard className="h-4 w-4" />
                                {pendingCierreDeCaja
                                  ? "Bloqueado"
                                  : "Registrar Abono"}
                              </button>
                            ) : canEditZeroNC ? (
                              <button
                                type="button"
                                onClick={() => openEditZeroNCModal(movement)}
                                className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border border-amber-400/45 bg-amber-500/10 px-4 py-2 text-sm font-semibold text-amber-200 transition-colors hover:bg-amber-500/20"
                              >
                                <Pencil className="h-4 w-4" />
                                Editar monto
                              </button>
                            ) : null}
                            {isAdminOrSuperAdmin &&
                              isPendingDeletionCandidate && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setDeleteTarget(movement);
                                    setDeleteConfirmOpen(true);
                                  }}
                                  disabled={deleteSubmitting}
                                  className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border border-red-400/40 bg-red-500/10 px-4 py-2 text-sm font-semibold text-red-300 transition-colors hover:bg-red-500/20 disabled:opacity-60"
                                >
                                  <Trash2 className="h-4 w-4" />
                                  Eliminar
                                </button>
                              )}
                            {!isAdminOrSuperAdmin &&
                              isPendingDeletionCandidate && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    void handleRequestInvoiceDeletion(movement)
                                  }
                                  disabled={
                                    hasPendingDeletionRequest ||
                                    deletionRequestSubmittingId === movement.id
                                  }
                                  className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border border-amber-400/45 bg-amber-500/10 px-4 py-2 text-sm font-semibold text-amber-200 transition-colors hover:bg-amber-500/20 disabled:opacity-60"
                                >
                                  <Trash2 className="h-4 w-4" />
                                  {hasPendingDeletionRequest
                                    ? "Eliminación solicitada"
                                    : deletionRequestSubmittingId === movement.id
                                      ? "Enviando"
                                      : "Solicitar eliminación"}
                                </button>
                              )}
                          </>
                        ) : undefined
                      }
                    />
                  );
                })}

            {!movementsLoading && filteredMovements.length === 0 && (
              <div className="rounded-2xl border border-dashed border-[var(--input-border)] px-4 py-10 text-center text-sm text-[var(--muted-foreground)]">
                No hay facturas para los filtros seleccionados.
              </div>
            )}
          </div>

          <div
            className="hidden overflow-x-auto sm:block"
            role="region"
            aria-label="Tabla de facturas y notas de crédito"
            tabIndex={0}
          >
            <table className="w-full min-w-[1120px] border-separate border-spacing-0 text-sm">
              <caption className="sr-only">Facturas y notas de crédito</caption>
              <thead>
                <tr className="text-left text-[11px] uppercase tracking-[0.18em] text-[var(--muted-foreground)]">
                  <th scope="col" className="border-b border-[var(--input-border)] px-4 py-3 font-semibold">
                    Fecha
                  </th>
                  <th scope="col" className="border-b border-[var(--input-border)] px-4 py-3 font-semibold">
                    Proveedor
                  </th>
                  <th scope="col" className="border-b border-[var(--input-border)] px-4 py-3 font-semibold">
                    N° Factura
                  </th>
                  <th scope="col" className="border-b border-[var(--input-border)] px-4 py-3 font-semibold">
                    Encargado
                  </th>
                  <th scope="col" className="border-b border-[var(--input-border)] px-4 py-3 font-semibold">
                    Observación
                  </th>
                  <th scope="col" className="border-b border-[var(--input-border)] px-4 py-3 font-semibold">
                    Tipo pago
                  </th>
                  <th scope="col" className="border-b border-[var(--input-border)] px-4 py-3 text-right font-semibold">
                    Monto
                  </th>
                  <th scope="col" className="border-b border-[var(--input-border)] px-4 py-3 font-semibold">
                    Estado
                  </th>
                  <th scope="col" className="border-b border-[var(--input-border)] px-4 py-3 text-right font-semibold">
                    Acción
                  </th>
                </tr>
              </thead>
              <tbody>
                {movementsLoading ? (
                  <>
                    <tr className="bg-cyan-500/5">
                      <td colSpan={9} className="px-4 py-2">
                        <div className="h-4 w-44 animate-pulse rounded bg-cyan-100/10" />
                      </td>
                    </tr>
                    {Array.from({ length: 6 }, (_, i) => i).map((row) => (
                      <tr
                        key={row}
                        className="[&>td]:border-b [&>td]:border-[var(--input-border)]/60"
                      >
                        <td className="px-4 py-4">
                          <div className="flex items-center gap-3">
                            <div className="h-10 w-10 animate-pulse rounded-xl bg-cyan-100/10" />
                            <div className="space-y-2">
                              <div className="h-4 w-20 animate-pulse rounded bg-cyan-100/10" />
                              <div className="h-3 w-14 animate-pulse rounded bg-cyan-100/5" />
                            </div>
                          </div>
                        </td>
                        <td className="px-4 py-4">
                          <div className="space-y-2">
                            <div className="h-4 w-36 animate-pulse rounded bg-cyan-100/10" />
                            <div className="h-3 w-48 animate-pulse rounded bg-cyan-100/5" />
                          </div>
                        </td>
                        <td className="px-4 py-4">
                          <div className="h-4 w-16 animate-pulse rounded bg-cyan-100/10" />
                        </td>
                        <td className="px-4 py-4">
                          <div className="h-4 w-20 animate-pulse rounded bg-cyan-100/10" />
                        </td>
                        <td className="px-4 py-4">
                          <div className="h-4 w-28 animate-pulse rounded bg-cyan-100/10" />
                        </td>
                        <td className="px-4 py-4">
                          <div className="h-6 w-24 animate-pulse rounded bg-cyan-100/10" />
                        </td>
                        <td className="px-4 py-4">
                          <div className="ml-auto h-6 w-28 animate-pulse rounded bg-cyan-100/10" />
                        </td>
                        <td className="px-4 py-4">
                          <div className="h-6 w-20 animate-pulse rounded-full bg-cyan-100/10" />
                        </td>
                        <td className="px-4 py-4">
                          <div className="ml-auto h-8 w-28 animate-pulse rounded-xl bg-cyan-100/10" />
                        </td>
                      </tr>
                    ))}
                  </>
                ) : (
                  pagedMovements.map((movement) => {
                    const amount = Math.abs(Number(movement.amount) || 0);
                    const signedAmount =
                      String(movement.invoiceDocType || "")
                        .trim()
                        .toUpperCase() === "NC"
                        ? -amount
                        : amount;
                    const amountLabel = signedAmount.toLocaleString("es-CR", {
                      style: "currency",
                      currency: movement.currency,
                      minimumFractionDigits: 0,
                      maximumFractionDigits: 0,
                    });
                    const paymentStatus = resolveFacturaStatus(movement);
                    const paymentStatusLabel =
                      resolveFacturaStatusLabel(movement);
                    const paymentBalance = resolveFacturaBalance(movement);
                    const isPaid = paymentBalance === 0;
                    const isPendingDeletionCandidate =
                      (movement.invoiceDocType === "FCO" ||
                        movement.invoiceDocType === "FCR" ||
                        movement.invoiceDocType === "NC") &&
                      paymentStatus === "PENDIENTE";
                    const hasPendingDeletionRequest =
                      pendingDeletionRequestIds.has(movement.id);
                    const canEditZeroNC =
                      String(movement.invoiceDocType || "")
                        .trim()
                        .toUpperCase() === "NC" &&
                      Math.max(0, Math.trunc(Number(movement.amount) || 0)) ===
                        0 &&
                      paymentStatus === "PENDIENTE" &&
                      Math.max(
                        0,
                        Math.trunc(Number(movement.zeroAmountEditCount) || 0),
                      ) === 0;
                    const providerName =
                      providerNameByCode.get(movement.providerCode) ||
                      movement.providerCode;
                    const dateParts = formatMovementDateTime(
                      movement.createdAt,
                    );

                    return (
                      <tr
                        key={movement.id}
                        className="transition-colors hover:bg-[var(--muted)]/15 [&>td]:border-b [&>td]:border-[var(--input-border)]/60"
                      >
                        <td className="px-4 py-4 align-top">
                          <div className="flex items-center gap-3">
                            <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-[var(--input-border)] bg-[var(--muted)]/20 text-[var(--foreground)]/90">
                              <CalendarDays className="h-4 w-4" />
                            </div>
                            <div>
                              <div className="text-sm font-medium text-[var(--foreground)]">
                                {dateParts.date}
                              </div>
                              <div className="text-xs text-[var(--muted-foreground)]">
                                {dateParts.time}
                              </div>
                            </div>
                          </div>
                        </td>
                        <td className="px-4 py-4 align-top">
                          <div className="flex items-center gap-3">
                            <div
                              className={`flex h-10 w-10 flex-shrink-0 items-center justify-center rounded-xl bg-gradient-to-br text-sm font-semibold shadow-sm ${providerTone(providerName)}`}
                            >
                              {providerInitials(providerName)}
                            </div>
                            <div className="min-w-0">
                              <div className="truncate text-sm font-medium text-[var(--foreground)]">
                                {providerName}
                              </div>
                              <div className="truncate text-xs text-[var(--muted-foreground)]">
                                {movement.providerCode}
                              </div>
                            </div>
                          </div>
                        </td>
                        <td className="px-4 py-4 align-top text-sm text-[var(--foreground)]">
                          {movement.invoiceNumber}
                        </td>
                        <td className="px-4 py-4 align-top text-sm text-[var(--foreground)]">
                          {movement.manager || '-'}
                        </td>
                        <td className="max-w-[300px] px-4 py-4 align-top text-sm text-[var(--muted-foreground)] break-words whitespace-pre-wrap">
                          {movement.notes || '-'}
                        </td>
                        <td className="px-4 py-4 align-top text-sm text-[var(--foreground)]">
                          <span className="inline-flex items-center gap-2 rounded-full border border-[var(--input-border)] bg-[var(--muted)]/18 px-3 py-1.5 font-medium">
                            <ShoppingCart className="h-3.5 w-3.5 text-cyan-300/90" />
                            {formatMovementType(movement.paymentType)}
                          </span>
                        </td>
                        <td className="px-4 py-4 align-top text-right text-sm font-semibold tabular-nums text-[var(--foreground)]">
                          {amountLabel} {movement.currency}
                        </td>
                        <td className="px-4 py-4 align-top">
                          <div className="flex flex-col gap-2">
                            <span className="inline-flex w-fit items-center rounded-full border border-[var(--input-border)] bg-[var(--muted)]/20 px-3 py-1 text-xs font-medium text-[var(--foreground)]">
                              {formatInvoiceDocTypeLabel(
                                movement.invoiceDocType,
                              )}
                            </span>
                            <span
                              className={`inline-flex w-fit items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-semibold ${statusTone(paymentStatus)}`}
                            >
                              {paymentStatus === "PAGADA" && (
                                <CheckCircle className="h-3.5 w-3.5" />
                              )}
                              {paymentStatus === "PARCIAL" && (
                                <Clock className="h-3.5 w-3.5" />
                              )}
                              {paymentStatus === "PENDIENTE" && (
                                <Clock className="h-3.5 w-3.5" />
                              )}
                              <span>{paymentStatusLabel}</span>
                            </span>
                            {movement.invoiceDocType === "FCR" &&
                              paymentBalance > 0 && (
                                <span className="inline-flex w-fit items-center gap-1.5 rounded-full border border-[var(--input-border)] bg-[var(--muted)]/20 px-3 py-1 text-xs font-semibold text-[var(--foreground)]">
                                  <CreditCard className="h-3.5 w-3.5" />
                                  Saldo:{" "}
                                  {paymentBalance.toLocaleString("es-CR", {
                                    style: "currency",
                                    currency: movement.currency,
                                    minimumFractionDigits: 0,
                                    maximumFractionDigits: 0,
                                  })}
                                </span>
                              )}
                          </div>
                        </td>
                        <td className="border-b border-[var(--input-border)]/60 px-4 py-4 align-top text-right">
                          <div className="flex flex-col items-end gap-1.5">
                            {movement.invoiceDocType === "FCR" && !isPaid ? (
                              <button
                                type="button"
                                onClick={() => openPaymentModal(movement)}
                                disabled={pendingCierreDeCaja}
                                className={`inline-flex items-center gap-2 rounded-xl border px-3.5 py-2 text-xs font-semibold transition-colors ${registerPaymentTone}`}
                              >
                                <CreditCard className="h-3.5 w-3.5" />
                                {pendingCierreDeCaja
                                  ? "Bloqueado"
                                  : "Registrar Abono"}
                              </button>
                            ) : canEditZeroNC ? (
                              <button
                                type="button"
                                onClick={() => openEditZeroNCModal(movement)}
                                className="inline-flex items-center gap-2 rounded-xl border border-amber-400/45 bg-amber-500/10 px-3.5 py-2 text-xs font-semibold text-amber-200 transition-colors hover:bg-amber-500/20"
                              >
                                <Pencil className="h-3.5 w-3.5" />
                                Editar monto
                              </button>
                            ) : null}
                            {isAdminOrSuperAdmin &&
                              isPendingDeletionCandidate && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setDeleteTarget(movement);
                                    setDeleteConfirmOpen(true);
                                  }}
                                  disabled={deleteSubmitting}
                                  className="inline-flex items-center gap-2 rounded-xl border border-red-400/40 bg-red-500/10 px-3.5 py-2 text-xs font-semibold text-red-300 transition-colors hover:bg-red-500/20 disabled:opacity-60"
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                  Eliminar
                                </button>
                              )}
                            {!isAdminOrSuperAdmin &&
                              isPendingDeletionCandidate && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    void handleRequestInvoiceDeletion(movement)
                                  }
                                  disabled={
                                    hasPendingDeletionRequest ||
                                    deletionRequestSubmittingId === movement.id
                                  }
                                  className="inline-flex items-center gap-2 rounded-xl border border-amber-400/45 bg-amber-500/10 px-3.5 py-2 text-xs font-semibold text-amber-200 transition-colors hover:bg-amber-500/20 disabled:opacity-60"
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                  {hasPendingDeletionRequest
                                    ? "Eliminacion solicitada"
                                    : deletionRequestSubmittingId === movement.id
                                    ? "Enviando"
                                    : "Solicitar eliminacion"}
                                </button>
                              )}
                            {!(
                              (movement.invoiceDocType === "FCR" && !isPaid) ||
                              canEditZeroNC ||
                              isPendingDeletionCandidate
                            ) && (
                              <span className="text-xs text-[var(--muted-foreground)]">
                                -
                              </span>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}

                {!movementsLoading && filteredMovements.length === 0 && (
                  <tr>
                    <td
                      colSpan={9}
                      className="px-4 py-10 text-center text-sm text-[var(--muted-foreground)]"
                    >
                      No hay facturas para los filtros seleccionados.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </section>

        {paymentModalOpen && paymentTarget && !manualCreditNoteOpen && (
          <ModalDialog
            open
            dismissible={!paymentSubmitting}
            onRequestClose={closePaymentModal}
            aria-labelledby="factura-payment-modal-title"
            data-backdrop-blur="true"
            className="m-auto max-h-[calc(100vh-3rem)] w-[calc(100%_-_1.5rem)] max-w-2xl overflow-y-auto rounded-2xl border border-[var(--input-border)] bg-[var(--card-bg)] p-0 shadow-2xl shadow-black/60"
          >
              <div className="flex items-start justify-between gap-4 border-b border-[var(--input-border)] px-4 py-4 sm:px-5">
                <div>
                  <div className="text-xs uppercase tracking-wide text-[var(--muted-foreground)]">
                    Pago de factura crédito
                  </div>
                  <h3 id="factura-payment-modal-title" className="mt-1 text-lg font-semibold text-[var(--foreground)]">
                    {paymentTarget.invoiceNumber}
                  </h3>
                  <p className="text-sm text-[var(--muted-foreground)]">
                    {providerNameByCode.get(paymentTarget.providerCode) ||
                      paymentTarget.providerCode}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={closePaymentModal}
                  className="rounded-full border border-[var(--input-border)] p-2 text-[var(--muted-foreground)] transition-colors hover:bg-[var(--muted)]/20 hover:text-[var(--foreground)]"
                  aria-label="Cerrar modal"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              <form
                className="space-y-4 px-4 py-4 sm:px-5"
                onSubmit={(event) => {
                  event.preventDefault();
                  void submitPayment("partial");
                }}
              >
                <div className="flex items-center gap-3 rounded-lg border border-cyan-700/20 bg-cyan-950/10 px-3 py-2">
                  <span className="text-[11px] font-semibold uppercase tracking-wide text-cyan-100/50">
                    Saldo actual
                  </span>
                  <div className="ml-auto flex items-center gap-3">
                    <span className="text-xs font-semibold text-emerald-400">
                      ₡ {paymentBalances.CRC.toLocaleString("es-CR")}
                    </span>
                    <span className="h-3 w-px bg-cyan-700/40" />
                    <span className="text-xs font-semibold text-blue-400">
                      $ {paymentBalances.USD.toLocaleString("en-US")}
                    </span>
                  </div>
                </div>

                <div className="grid gap-3 rounded-xl border border-[var(--input-border)] bg-[var(--muted)]/10 p-4 sm:grid-cols-3">
                  <div>
                    <p className="text-xs uppercase tracking-wide text-[var(--muted-foreground)]">
                      Monto total
                    </p>
                    <p className="mt-1 text-sm font-semibold text-[var(--foreground)]">
                      {Math.max(
                        0,
                        roundMoney2(paymentTarget.amount),
                      ).toLocaleString("es-CR", {
                        style: "currency",
                        currency: paymentTarget.currency,
                        minimumFractionDigits: 0,
                        maximumFractionDigits: 2,
                      })}
                    </p>
                  </div>
                  <div>
                    <p className="text-xs uppercase tracking-wide text-[var(--muted-foreground)]">
                      Pagado
                    </p>
                    <p className="mt-1 text-sm font-semibold text-[var(--foreground)]">
                      {selectedPaymentPaid.toLocaleString("es-CR", {
                        style: "currency",
                        currency: paymentTarget.currency,
                        minimumFractionDigits: 0,
                        maximumFractionDigits: 2,
                      })}
                    </p>
                  </div>
                  <div>
                    <p className="text-xs uppercase tracking-wide text-[var(--muted-foreground)]">
                      Saldo
                    </p>
                    <p className="mt-1 text-sm font-semibold text-[var(--foreground)]">
                      {selectedPaymentBalance.toLocaleString("es-CR", {
                        style: "currency",
                        currency: paymentTarget.currency,
                        minimumFractionDigits: 0,
                        maximumFractionDigits: 2,
                      })}
                    </p>
                  </div>
                </div>

                {(() => {
                  const entered = Math.max(0, roundMoney2(paymentAmount));
                  const payingFull = entered >= selectedPaymentBalance;
                  if (!payingFull || selectedPaymentBalance <= 0) return null;
                  const resolved = resolveFcrPaymentAmounts({
                    balance: selectedPaymentBalance,
                    creditNotesTotal: paymentCreditNoteResolution.total,
                    enteredAmount: entered,
                    mode: "full",
                    currency: paymentTarget.currency,
                    accountKey: paymentTarget.accountId,
                  });
                  if (resolved.roundingAbsorbed <= 0) return null;
                  return (
                    <div className="flex items-start gap-2 rounded-lg border border-amber-400/30 bg-amber-500/10 px-3 py-2 text-xs text-amber-100">
                      <RotateCcw className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                      <span>
                        Se aplicará redondeo de{" "}
                        <span className="font-semibold">
                          {resolved.roundingAbsorbed.toLocaleString("es-CR")}{" "}
                          {paymentTarget.currency}
                        </span>{" "}
                        (la factura queda saldada y el fondo se debita por{" "}
                        <span className="font-semibold">
                          {resolved.cashDebit.toLocaleString("es-CR")}{" "}
                          {paymentTarget.currency}
                        </span>
                        ).
                      </span>
                    </div>
                  );
                })()}

                <div className="grid gap-3 sm:grid-cols-2">
                  <label className="space-y-1 text-sm text-[var(--foreground)]">
                    <span className="text-xs uppercase tracking-wide text-[var(--muted-foreground)]">
                      Monto a pagar o abonar
                    </span>
                    <input
                      autoFocus
                      type="text"
                      inputMode="decimal"
                      value={
                        paymentAmount
                          ? roundMoney2(paymentAmount).toLocaleString(
                              "es-CR",
                              {
                                style: "currency",
                                currency: paymentTarget.currency,
                                minimumFractionDigits: paymentAmount.includes(".") ? 2 : 0,
                                maximumFractionDigits: 2,
                              },
                            )
                          : ""
                      }
                      onChange={(event) =>
                        setPaymentAmount(sanitizeMoneyInput(event.target.value))
                      }
                      className="w-full rounded-lg border border-[var(--input-border)] bg-[var(--card-bg)] px-3 py-2 text-sm text-[var(--foreground)] outline-none transition-colors focus:border-[var(--accent)]"
                    />
                  </label>
                  <label className="space-y-1 text-sm text-[var(--foreground)]">
                    <span className="text-xs uppercase tracking-wide text-[var(--muted-foreground)]">
                      Encargado
                    </span>
                    <select
                      value={paymentManager2}
                      onChange={(event) =>
                        setPaymentManager2(event.target.value)
                      }
                      disabled={employeesLoading}
                      className="w-full rounded-lg border border-[var(--input-border)] bg-[var(--card-bg)] px-3 py-2 text-sm text-[var(--foreground)] outline-none transition-colors focus:border-[var(--accent)] disabled:cursor-not-allowed disabled:opacity-60"
                    >
                      <option value="">Sin encargado</option>
                      {employeesLoading && (
                        <option value="">Cargando empleados...</option>
                      )}
                      {!employeesLoading &&
                        paymentEmployeeOptions.length === 0 && (
                          <option value="">No hay empleados registrados</option>
                        )}
                      {!employeesLoading &&
                        paymentEmployeeOptions.map((name) => (
                          <option key={name} value={name}>
                            {name}
                          </option>
                        ))}
                    </select>
                  </label>
                </div>

                <label className="block space-y-1 text-sm text-[var(--foreground)]">
                  <span className="text-xs uppercase tracking-wide text-[var(--muted-foreground)]">
                    Observación
                  </span>
                  <textarea
                    rows={4}
                    value={paymentNotes}
                    onChange={(event) => setPaymentNotes(event.target.value)}
                    placeholder="Agregue o edite la observación"
                    className="w-full rounded-lg border border-[var(--input-border)] bg-[var(--card-bg)] px-3 py-2 text-sm text-[var(--foreground)] outline-none transition-colors focus:border-[var(--accent)]"
                  />
                </label>

                <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 p-3">
                  <div className="mb-2 flex items-center justify-between gap-2">
                    <div className="text-xs font-semibold uppercase tracking-wide text-amber-100">
                      Notas de credito pendientes
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="text-xs font-semibold text-amber-100">
                        - {formatPaymentCurrency(
                          paymentTarget.currency === "USD" ? "USD" : "CRC",
                          paymentCreditNoteResolution.total,
                        )}
                      </span>
                      <button
                        type="button"
                        aria-label="Agregar nota de crédito manual"
                        title="Agregar nota de crédito manual"
                        onClick={openPaymentManualCreditNote}
                        disabled={paymentSubmitting || selectedPaymentBalance <= 0}
                        className="inline-flex h-8 w-8 items-center justify-center rounded border border-sky-500/40 bg-sky-500/10 text-sky-200 transition-colors hover:bg-sky-500/20 disabled:cursor-not-allowed disabled:opacity-50"
                      >
                        <Plus className="h-4 w-4" />
                      </button>
                    </div>
                  </div>

                  <div className="space-y-2">
                    {paymentAvailableCreditNotes.map((note) => {
                      const checked = paymentCreditNoteIds.includes(note.id);
                      const wouldExceed =
                        !checked &&
                        roundMoney2(
                          paymentCreditNoteResolution.requestedTotal +
                            note.balanceDue,
                        ) > selectedPaymentBalance;
                      const disabled = note.balanceDue <= 0 || wouldExceed;
                      return (
                        <label
                          key={note.id}
                          title={
                            note.balanceDue <= 0
                              ? "La NC no tiene saldo disponible"
                              : wouldExceed
                                ? "Supera el saldo disponible"
                                : undefined
                          }
                          className={`flex items-center justify-between gap-3 rounded border px-3 py-2 text-sm ${
                            checked
                              ? "border-amber-300/45 bg-amber-400/15 text-amber-50"
                              : "border-amber-500/25 bg-black/10 text-cyan-50"
                          } ${disabled ? "cursor-not-allowed opacity-45" : "cursor-pointer"}`}
                        >
                          <span className="flex min-w-0 items-center gap-2">
                            <input
                              type="checkbox"
                              checked={checked}
                              disabled={disabled}
                              onChange={() =>
                                setPaymentCreditNoteIds((current) =>
                                  current.includes(note.id)
                                    ? current.filter((id) => id !== note.id)
                                    : [...current, note.id],
                                )
                              }
                              className="h-4 w-4 accent-amber-400"
                            />
                            <span className="truncate font-semibold">
                              NC #{note.invoiceNumber || note.id}
                            </span>
                          </span>
                          <span className="shrink-0 font-semibold">
                            {formatPaymentCurrency(note.currency, note.balanceDue)}
                          </span>
                        </label>
                      );
                    })}

                    {paymentManualCreditNotes.map((note) => (
                      <div
                        key={note.id}
                        className="flex items-center justify-between gap-3 rounded border border-sky-400/35 bg-sky-500/10 px-3 py-2 text-sm text-sky-50"
                      >
                        <span className="min-w-0 truncate font-semibold">
                          NC #{note.invoiceNumber} (manual)
                        </span>
                        <span className="flex shrink-0 items-center gap-2 font-semibold">
                          {formatPaymentCurrency(
                            paymentTarget.currency === "USD" ? "USD" : "CRC",
                            note.amount,
                          )}
                          <button
                            type="button"
                            aria-label={`Quitar nota de crédito manual ${note.invoiceNumber}`}
                            onClick={() => {
                              setPaymentManualCreditNotes((current) =>
                                current.filter((item) => item.id !== note.id),
                              );
                              setPaymentCreditNoteIds((current) =>
                                current.filter((id) => id !== note.id),
                              );
                            }}
                            className="text-sky-100/70 transition-colors hover:text-red-300"
                          >
                            <X className="h-4 w-4" />
                          </button>
                        </span>
                      </div>
                    ))}

                    {paymentAvailableCreditNotes.length === 0 &&
                      paymentManualCreditNotes.length === 0 && (
                        <p className="text-xs text-amber-100/70">
                          No hay notas pendientes. Puedes agregar una manual.
                        </p>
                      )}
                  </div>
                </div>

                <div className="rounded-xl border border-cyan-700/25 bg-cyan-950/10 p-4">
                  <div className="mb-2 flex items-center justify-between gap-3">
                    <div className="text-xs font-semibold uppercase tracking-wide text-cyan-100/70">
                      Totales
                    </div>
                    <div className="text-[11px] text-cyan-100/50">
                      Resumen de pago
                    </div>
                  </div>
                  <div className="space-y-2 text-xs">
                    <div className="flex items-center justify-between">
                      <span className="text-cyan-100/70">Monto total factura</span>
                      <span className="font-semibold text-[var(--foreground)]">
                        {formatPaymentCurrency(
                          paymentTarget.currency === "USD" ? "USD" : "CRC",
                          paymentTarget.originalAmount ?? paymentTarget.amount,
                        )}
                      </span>
                    </div>
                    <div className="flex items-center justify-between">
                      <span className="text-cyan-100/70">Pagado</span>
                      <span className="font-semibold text-[var(--foreground)]">
                        - {formatPaymentCurrency(
                          paymentTarget.currency === "USD" ? "USD" : "CRC",
                          selectedPaymentPaid,
                        )}
                      </span>
                    </div>
                    {paymentCreditNoteResolution.total > 0 && (
                      <div className="flex items-center justify-between">
                        <span className="text-cyan-100/70">Notas de crédito</span>
                        <span className="font-semibold text-amber-200">
                          - {formatPaymentCurrency(
                            paymentTarget.currency === "USD" ? "USD" : "CRC",
                            paymentCreditNoteResolution.total,
                          )}
                        </span>
                      </div>
                    )}
                    <div className="flex items-center justify-between">
                      <span className="text-cyan-100/70">Redondeo aplicado</span>
                      <span className="font-semibold text-amber-200">
                        - {formatPaymentCurrency(
                          paymentTarget.currency === "USD" ? "USD" : "CRC",
                          paymentResolvedAmounts?.roundingAbsorbed ?? 0,
                        )}
                      </span>
                    </div>
                    <div className="flex items-center justify-between">
                      <span className="text-cyan-100/70">
                        Total aplicado a la factura
                      </span>
                      <span className="font-semibold text-[var(--foreground)]">
                        {formatPaymentCurrency(
                          paymentTarget.currency === "USD" ? "USD" : "CRC",
                          paymentResolvedAmounts?.totalAppliedToInvoice ?? 0,
                        )}
                      </span>
                    </div>
                    <div className="h-px bg-cyan-700/25" />
                    <div className="flex items-center justify-between text-base">
                      <span className="font-semibold text-[var(--foreground)]">
                        Total a pagar
                      </span>
                      <span className="text-xl font-bold text-cyan-50">
                        {formatPaymentCurrency(
                          paymentTarget.currency === "USD" ? "USD" : "CRC",
                          paymentResolvedAmounts?.cashDebit ?? 0,
                        )}
                      </span>
                    </div>
                  </div>
                </div>

                <div className="flex flex-col-reverse gap-2 border-t border-[var(--input-border)] pt-4 sm:flex-row sm:justify-end">
                  <button
                    type="button"
                    onClick={closePaymentModal}
                    className="inline-flex items-center justify-center rounded-lg border border-[var(--input-border)] px-4 py-2 text-sm font-semibold text-[var(--foreground)] transition-colors hover:bg-[var(--muted)]/20"
                  >
                    Cancelar
                  </button>
                  <button
                    type="button"
                    onClick={() => void submitPayment("partial")}
                    disabled={
                      paymentSubmitting ||
                      selectedPaymentBalance <= 0 ||
                      paymentCreditNoteResolution.overLimit
                    }
                    className="inline-flex items-center justify-center gap-2 rounded-lg border border-[var(--accent)] bg-[var(--accent)] px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-[var(--accent-hover)] disabled:cursor-not-allowed disabled:opacity-60"
                  >
                    <CreditCard className="h-4 w-4" />
                    {paymentSubmitting ? "Guardando..." : "Registrar Abono"}
                  </button>
                  <button
                    type="button"
                    onClick={() => void submitPayment("full")}
                    disabled={
                      paymentSubmitting ||
                      selectedPaymentBalance <= 0 ||
                      !canSubmitFullPayment ||
                      paymentCreditNoteResolution.overLimit
                    }
                    className="inline-flex items-center justify-center rounded-lg border border-emerald-500/40 bg-emerald-500/15 px-4 py-2 text-sm font-semibold text-emerald-100 transition-colors hover:bg-emerald-500/25 disabled:cursor-not-allowed disabled:opacity-60"
                  >
                    {paymentCreditNoteIds.length > 0
                      ? "Pagar"
                      : "Pagar completo"}
                  </button>
                </div>
              </form>
          </ModalDialog>
        )}

        <ManualCreditNoteDrawer
          open={manualCreditNoteOpen}
          error={manualCreditNoteError}
          target={paymentManualCreditNoteTarget}
          invoiceNumber={manualCreditNoteInvoiceNumber}
          amount={manualCreditNoteAmount}
          observation={manualCreditNoteObservation}
          saving={false}
          providersMap={providerNameByCode}
          formatByCurrency={formatPaymentCurrency}
          onClose={closePaymentManualCreditNote}
          onInvoiceNumberChange={setManualCreditNoteInvoiceNumber}
          onAmountChange={setManualCreditNoteAmount}
          onObservationChange={setManualCreditNoteObservation}
          onSubmit={savePaymentManualCreditNote}
        />

        {editZeroNCTarget && (
          <ModalDialog
            open
            dismissible={!editZeroNCSubmitting}
            onRequestClose={closeEditZeroNCModal}
            aria-labelledby="edit-zero-nc-modal-title"
            data-backdrop-blur="true"
            className="m-auto w-[calc(100%_-_1.5rem)] max-w-md rounded-2xl border border-[var(--input-border)] bg-[var(--card-bg)] p-0 shadow-2xl shadow-black/60"
          >
              <div className="flex items-start justify-between gap-4 border-b border-[var(--input-border)] px-4 py-4">
                <div>
                  <div className="text-xs uppercase tracking-wide text-[var(--muted-foreground)]">
                    Nota de credito pendiente
                  </div>
                  <h3 id="edit-zero-nc-modal-title" className="mt-1 text-lg font-semibold text-[var(--foreground)]">
                    {editZeroNCTarget.invoiceNumber}
                  </h3>
                </div>
                <button
                  type="button"
                  onClick={closeEditZeroNCModal}
                  className="rounded-full border border-[var(--input-border)] p-2 text-[var(--muted-foreground)] transition-colors hover:bg-[var(--muted)]/20 hover:text-[var(--foreground)]"
                  aria-label="Cerrar modal"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
              <form
                className="space-y-4 px-4 py-4"
                onSubmit={(event) => {
                  event.preventDefault();
                  void submitEditZeroNCAmount();
                }}
              >
                {editZeroNCError && (
                  <div className="rounded-lg border border-red-500/40 bg-red-500/10 px-3 py-2 text-sm text-red-300">
                    {editZeroNCError}
                  </div>
                )}
                <label className="block space-y-1 text-sm text-[var(--foreground)]">
                  <span className="text-xs uppercase tracking-wide text-[var(--muted-foreground)]">
                    Monto
                  </span>
                  <input
                    autoFocus
                    type="text"
                    inputMode="numeric"
                    value={editZeroNCAmount}
                    onChange={(event) =>
                      setEditZeroNCAmount(event.target.value.replace(/\D/g, ""))
                    }
                    placeholder="0"
                    disabled={editZeroNCSubmitting}
                    className="w-full rounded-lg border border-[var(--input-border)] bg-[var(--card-bg)] px-3 py-2 text-sm text-[var(--foreground)] outline-none transition-colors focus:border-[var(--accent)]"
                  />
                </label>
                <div className="flex justify-end gap-2 border-t border-[var(--input-border)] pt-4">
                  <button
                    type="button"
                    onClick={closeEditZeroNCModal}
                    disabled={editZeroNCSubmitting}
                    className="inline-flex items-center justify-center rounded-lg border border-[var(--input-border)] px-4 py-2 text-sm font-semibold text-[var(--foreground)] transition-colors hover:bg-[var(--muted)]/20 disabled:opacity-60"
                  >
                    Cancelar
                  </button>
                  <button
                    type="submit"
                    disabled={editZeroNCSubmitting}
                    className="inline-flex items-center justify-center gap-2 rounded-lg border border-[var(--accent)] bg-[var(--accent)] px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-[var(--accent-hover)] disabled:opacity-60"
                  >
                    <Save className="h-4 w-4" />
                    {editZeroNCSubmitting ? "Guardando..." : "Guardar monto"}
                  </button>
                </div>
              </form>
          </ModalDialog>
        )}

        {pendingCierreModalOpen && (
          <ConfirmModal
            open={pendingCierreModalOpen}
            title="Cierre pendiente"
            message={
              "Existe un cierre pendiente. No se pueden procesar pagos hasta que el cierre sea confirmado o eliminado desde el historial de cierres."
            }
            singleButton
            singleButtonText="Entendido"
            onCancel={closePendingCierreModal}
            onConfirm={() => {}}
          />
        )}

        {confirmZeroNCOpen && (
          <ConfirmModal
            open={confirmZeroNCOpen}
            title="Guardar NC en monto 0"
            message="La nota de credito quedara pendiente con monto 0. Luego se podra editar solo el monto una unica vez. ¿Deseas continuar?"
            confirmText="Guardar en 0"
            cancelText="Cancelar"
            onCancel={() => setConfirmZeroNCOpen(false)}
            onConfirm={() => {
              setConfirmZeroNCOpen(false);
              void submitCreateMovement(true);
            }}
          />
        )}

        {deleteConfirmOpen && deleteTarget && (
          <ConfirmModal
            open={deleteConfirmOpen}
            title="Eliminar factura"
            message={`¿Estás seguro de eliminar la factura ${deleteTarget.invoiceNumber}? Esta acción no se puede deshacer.`}
            confirmText="Eliminar"
            cancelText="Cancelar"
            actionType="delete"
            loading={deleteSubmitting}
            onCancel={() => {
              setDeleteConfirmOpen(false);
              setDeleteTarget(null);
            }}
            onConfirm={() => void executeDeleteMovement()}
          />
        )}

        {deletionRequestTarget && (
          <ModalDialog
            open
            dismissible={
              deletionRequestSubmittingId !== deletionRequestTarget.id
            }
            onRequestClose={() => {
              setDeletionRequestTarget(null);
              setDeletionRequestReason("");
              setDeletionRequestError(null);
            }}
            aria-labelledby="deletion-request-modal-title"
            className="m-auto w-[calc(100%_-_1.5rem)] max-w-md rounded-xl border border-[var(--input-border)] bg-[var(--card-bg)] p-6 text-[var(--foreground)] shadow-lg"
          >
              <div className="mb-4">
                <h2 id="deletion-request-modal-title" className="text-lg font-semibold">
                  Solicitar eliminacion
                </h2>
                <p className="mt-1 text-sm text-[var(--muted-foreground)]">
                  Factura {deletionRequestTarget.invoiceNumber} (
                  {deletionRequestTarget.invoiceDocType})
                </p>
              </div>
              <label className="block space-y-2 text-sm">
                <span className="text-xs font-semibold uppercase tracking-wide text-[var(--muted-foreground)]">
                  Motivo de eliminacion
                </span>
                <textarea
                  autoFocus
                  value={deletionRequestReason}
                  onChange={(event) => {
                    setDeletionRequestReason(event.target.value);
                    if (deletionRequestError) setDeletionRequestError(null);
                  }}
                  disabled={
                    deletionRequestSubmittingId === deletionRequestTarget.id
                  }
                  rows={4}
                  className="w-full rounded-lg border border-[var(--input-border)] bg-[var(--card-bg)] px-3 py-2 text-sm text-[var(--foreground)] outline-none transition-colors focus:border-[var(--accent)]"
                  placeholder="Indica por que se debe eliminar"
                />
              </label>
              {deletionRequestError ? (
                <div className="mt-3 rounded-lg border border-red-500/40 bg-red-500/10 px-3 py-2 text-sm text-red-300">
                  {deletionRequestError}
                </div>
              ) : null}
              <div className="mt-5 flex flex-col gap-2 sm:flex-row-reverse">
                <button
                  type="button"
                  disabled={
                    deletionRequestSubmittingId === deletionRequestTarget.id
                  }
                  onClick={() => void submitInvoiceDeletionRequest()}
                  className="inline-flex items-center justify-center rounded-md bg-amber-600 px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-amber-700 disabled:opacity-60"
                >
                  {deletionRequestSubmittingId === deletionRequestTarget.id
                    ? "Enviando..."
                    : "Enviar solicitud"}
                </button>
                <button
                  type="button"
                  disabled={
                    deletionRequestSubmittingId === deletionRequestTarget.id
                  }
                  onClick={() => {
                    setDeletionRequestTarget(null);
                    setDeletionRequestReason("");
                    setDeletionRequestError(null);
                  }}
                  className="inline-flex items-center justify-center rounded-md border border-[var(--input-border)] px-4 py-2 text-sm font-semibold text-[var(--foreground)] transition-colors hover:bg-[var(--input-border)]/10 disabled:opacity-60"
                >
                  Cancelar
                </button>
              </div>
          </ModalDialog>
        )}

        <ConfirmModal
          open={missingShiftModalOpen}
          title="Turno no asignado"
          message={
            selectedUsesConfiguredShiftHours
              ? `No se cuenta con encargados asignados al turno ${missingShiftExpectedShift} para ${missingShiftDateKey || "hoy"}. Debes asignar el turno en Control Horario para continuar.`
              : `No se cuenta con un turno (${missingShiftExpectedShift}) asignado para ${missingShiftDateKey || "hoy"}. Debes asignarlo en Control Horario para continuar.`
          }
          confirmText="Ir a Control Horario"
          cancelText="Cancelar"
          actionType="change"
          onConfirm={() => {
            setMissingShiftModalOpen(false);
            setCreateDrawerOpen(false);
            window.location.hash = "#controlhorario";
          }}
          onCancel={() => setMissingShiftModalOpen(false)}
        />

        <CreateInvoiceDrawer
          open={createDrawerOpen}
          onClose={handleCloseCreateDrawer}
          currentCompanyLabel={currentCompanyLabel}
          createFormError={createFormError}
          onSubmit={submitCreateMovement}
          createProviderCode={createProviderCode}
          setCreateProviderCode={setCreateProviderCode}
          createProviderFilter={createProviderFilter}
          setCreateProviderFilter={setCreateProviderFilter}
          createOnlyInventoryProviders={createOnlyInventoryProviders}
          setCreateOnlyInventoryProviders={setCreateOnlyInventoryProviders}
          isCreateProviderDropdownOpen={isCreateProviderDropdownOpen}
          setIsCreateProviderDropdownOpen={setIsCreateProviderDropdownOpen}
          createSubmitting={createSubmitting}
          providersLoading={providersLoading}
          filteredCreateProviders={filteredCreateProviders}
          createPaymentType={createPaymentType}
          createInvoiceNumber={createInvoiceNumber}
          setCreateInvoiceNumber={setCreateInvoiceNumber}
          createAdditionalInvoices={createAdditionalInvoices}
          setCreateAdditionalInvoices={setCreateAdditionalInvoices}
          createInvoiceDocType={createInvoiceDocType}
          setCreateInvoiceDocType={setCreateInvoiceDocType}
          createCurrency={createCurrency}
          setCreateCurrency={setCreateCurrency}
          createAmount={createAmount}
          setCreateAmount={setCreateAmount}
          createManager={createManager}
          setCreateManager={setCreateManager}
          managerSelectDisabled={createManagerLockedByShift}
          employeesLoading={employeesLoading}
          paymentEmployeeOptions={paymentEmployeeOptions}
          createNotes={createNotes}
          setCreateNotes={setCreateNotes}
          formatMovementType={formatMovementType}
        />
      </div>
    </div>
  );
}
