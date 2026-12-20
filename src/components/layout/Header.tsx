"use client";

import Image from "next/image";
import Link from "next/link";
import dynamic from "next/dynamic";
import {
  Settings,
  LogOut,
  Menu,
  X,
  Scan,
  Calculator,
  Languages,
  FileCode,
  Banknote,
  Clock,
  Truck,
  History,
  User,
  ChevronDown,
  Bell,
  UserPlus,
  Users,
  Shield,
  Star,
  RefreshCw,
  Trash2,
  Plus,
  Camera,
  ScanBarcode,
  QrCode,
  Landmark,
  Timer,
  BriefcaseBusiness,
  CookingPot,
  BadgeDollarSign,
  ChartNoAxesCombined,
  ClipboardPenLine,
  CircleDollarSign,
  NotebookPen,
  ReceiptText,
  Fingerprint,
  LayoutGrid,
  GripVertical,
} from "lucide-react";
import { CustomIcon } from "@/icons/icons";
import { useState, useEffect, useRef, useCallback, useMemo } from "react";
import {
  DndContext,
  KeyboardSensor,
  PointerSensor,
  closestCenter,
  useSensor,
  useSensors,
} from "@dnd-kit/core";
import {
  SortableContext,
  arrayMove,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import {
  collection,
  query as fbQuery,
  where as fbWhere,
  orderBy as fbOrderBy,
  limit as fbLimit,
  onSnapshot,
} from "firebase/firestore";
import { db } from "@/config/firebase";
import { createPortal } from "react-dom";
import { usePathname } from "next/navigation";
import { useAuth } from "../../hooks/useAuth";
import useToast from "@/hooks/useToast";
import { SolicitudesService } from "@/services/solicitudes";
//import { ThemeToggle } from "./ThemeToggle";
import { safeLocalStorage, safeWindow } from "../../utils/client";
import { normalizeUserPermissions } from "../../utils/permissions";
import FloatingSessionTimer from "../session/FloatingSessionTimer";
const EditProfileModal = dynamic(
  () => import("../edicionPerfil/EditProfileModal"),
  { ssr: false },
);
import { getLayoutPref, setLayoutPref } from "@/services/layoutPrefsDb";
import {
  getHomeSidebarOrder,
  setHomeSidebarOrder,
} from "@/services/homeMenuFavoritesDb";
import { normalizeClosingTimeExtensionCompanyKey } from "@/services/closing-time-extensions";
import { useFloatingAction } from "@/components/ui/FloatingActionsDock";
import {
  canAccessTiemposTucan,
  isFondoSectionHash,
  TIEMPOS_TUCAN_TAB_ID,
} from "@/components/layout/fondoNavigation";
const ConfigurationModal = dynamic(
  () => import("../modals/ConfigurationModal"),
  { ssr: false },
);
const CalculatorModal = dynamic(
  () => import("../modals/CalculatorModal"),
  { ssr: false },
);
const CashCounterModal = dynamic(
  () => import("../modals/CashCounterModal"),
  { ssr: false },
);
const NotificationModal = dynamic(
  () => import("../modals/NotificationModal"),
  { ssr: false },
);
const DeviceLinkModal = dynamic(
  () => import("../modals/DeviceLinkModal"),
  { ssr: false },
);
import type { UserPermissions } from "../../types/firestore";
const PasskeyManagerModal = dynamic(
  () => import("../auth/PasskeyManagerModal"),
  { ssr: false },
);
import {
  PatrioticSeptemberBadge,
  isCostaRicaIndependenceSeason,
  useTimeMasterLogoSource,
} from "@/components/celebraciones";
import type { MovementAccountKey } from "@/services/movimientos-fondos";
import { OPEN_CASH_COUNTER_EVENT } from "@/components/business/cash-counter-tabs/accountCounters";
import { useSessionListenerPreferences } from "@/contexts/SessionListenerPreferencesContext";
import { shouldSubscribePendingCompanyRequests } from "@/services/layoutPrefsDb";
import SystemAnnouncementsBanner from "@/components/announcements/SystemAnnouncementsBanner";
import { showNativeCompanyRequestNotification } from "@/lib/nativeNotifications";

const ADMIN_SIDEBAR_EXPANDED_WIDTH_PREF_KEY = "adminSidebarWidth";
const ADMIN_SIDEBAR_COLLAPSED_WIDTH_PREF_KEY = "adminSidebarCollapsedWidth";

const DEFAULT_ADMIN_SIDEBAR_EXPANDED_WIDTH = 320;
const MIN_ADMIN_SIDEBAR_EXPANDED_WIDTH = 240;
const MAX_ADMIN_SIDEBAR_EXPANDED_WIDTH = 520;

const DEFAULT_ADMIN_SIDEBAR_COLLAPSED_WIDTH = 72;
const MIN_ADMIN_SIDEBAR_COLLAPSED_WIDTH = 64;
const MAX_ADMIN_SIDEBAR_COLLAPSED_WIDTH = 120;
const defaultTruePreference = (key: string) => {
  const saved = safeLocalStorage.getItem(key);
  return saved === null ? true : saved === "true";
};

function clampNumber(value: number, min: number, max: number): number {
  if (Number.isNaN(value)) return min;
  return Math.min(max, Math.max(min, value));
}

export type ActiveTab =
  | "planimetria"
  | "scanner"
  | "calculator"
  | "converter"
  | "xml"
  | "cashcounter"
  | "recetas"
  | "agregarproducto"
  | "timingcontrol"
  | "controlhorario"
  | "empleados"
  | "funciones"
  | "calculohorasprecios"
  | "supplierorders"
  | "histoscans"
  | "scanhistory"
  | "verificarinventario"
  | "edit"
  | "solicitud"
  | "registroTucan"
  | "registroTiempos"
  | "anotaciones"
  | "fondogeneral"
  | "facturas"
  | "agregarproveedor"
  | "tiempostucan"
  | "reportes"
  | "reportessinpe"
  | "deudasinternas";

interface HeaderProps {
  activeTab?: ActiveTab | null;
  onTabChange?: (tab: ActiveTab | null) => void;
}

type SidebarTab = {
  id: ActiveTab;
  name: string;
  icon: React.ComponentType<{ className?: string }>;
  description: string;
};

function SortableSidebarTab({
  tab,
  isActive,
  isExpanded,
  reorderEnabled,
  lastDragEndAt,
  onClick,
}: {
  tab: SidebarTab;
  isActive: boolean;
  isExpanded: boolean;
  reorderEnabled: boolean;
  lastDragEndAt: number;
  onClick: () => void;
}) {
  const {
    attributes,
    listeners,
    setActivatorNodeRef,
    setNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({ id: tab.id, disabled: !reorderEnabled });
  const TabIcon = tab.icon;

  return (
    <div
      ref={setNodeRef}
      className={`group flex items-stretch rounded-xl ${isDragging ? "z-10 opacity-90 shadow-lg" : ""}`}
      style={{
        transform: CSS.Transform.toString(transform),
        transition,
      }}
    >
      <button
        type="button"
        onClick={() => {
          if (isDragging || Date.now() - lastDragEndAt < 250) return;
          onClick();
        }}
        className={`flex min-w-0 flex-1 items-center gap-2 rounded-xl py-3 text-left transition-colors ${
          reorderEnabled
            ? isExpanded
              ? "gap-2 px-2"
              : "gap-1 px-1"
            : "gap-3 px-3"
        } ${
          isActive
            ? "bg-[var(--hover-bg)] text-[var(--foreground)]"
            : "text-[var(--muted-foreground)] hover:bg-[var(--hover-bg)] hover:text-[var(--foreground)]"
        }`}
        title={tab.description}
      >
        <div
          className={`flex flex-shrink-0 items-center justify-center ${
            isExpanded
              ? "h-9 w-9"
              : reorderEnabled
                ? "h-5 w-5"
                : "h-9 w-9"
          }`}
        >
          <TabIcon className="w-4 h-4" />
        </div>

        <div
          className={`min-w-0 flex-1 ${isExpanded ? "block" : "hidden"}`}
        >
          <div className="truncate text-sm font-medium">{tab.name}</div>
          <div className="truncate text-xs text-[var(--muted-foreground)]">
            {tab.description}
          </div>
        </div>

        {isExpanded && (
          <ChevronDown className="h-4 w-4 flex-shrink-0 -rotate-90 opacity-60" />
        )}
      </button>
      {reorderEnabled && (
        <button
          ref={setActivatorNodeRef}
          type="button"
          aria-label={`Reordenar ${tab.name}`}
          title={`Arrastra para reordenar ${tab.name}`}
          className={`flex flex-shrink-0 touch-none select-none items-center justify-center rounded-xl text-[var(--muted-foreground)] hover:bg-[var(--hover-bg)] hover:text-[var(--foreground)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--accent)] active:cursor-grabbing ${
            isExpanded ? "w-8" : "w-5"
          }`}
          {...attributes}
          {...listeners}
        >
          <GripVertical aria-hidden="true" className="h-4 w-4" />
        </button>
      )}
    </div>
  );
}

export default function Header({ activeTab, onTabChange }: HeaderProps) {
  const { logout, user } = useAuth();
  const { showToast } = useToast();
  const timeMasterLogoSource = useTimeMasterLogoSource();
  const {
    preferences: sessionListenerPreferences,
    loaded: sessionListenerPreferencesLoaded,
  } = useSessionListenerPreferences();
  const userRole = user?.role;
  const userCompany = String(
    (user as any)?.ownercompanie || (user as any)?.ownerCompanie || "",
  ).trim();
  const userCompanyKey = normalizeClosingTimeExtensionCompanyKey(userCompany);
  const userRequestedBy = String((user as any)?.email || user?.id || "").trim();
  const pathname = usePathname();
  const [showLogoutConfirm, setShowLogoutConfirm] = useState(false);
  const [showMobileMenu, setShowMobileMenu] = useState(false);
  const [showMobileUserActions, setShowMobileUserActions] = useState(false);
  const [showConfigModal, setShowConfigModal] = useState(false);
  const [showEditProfileModal, setShowEditProfileModal] = useState(false);
  const [showUserDropdown, setShowUserDropdown] = useState(false);
  const [showDeviceLinkModal, setShowDeviceLinkModal] = useState(false);
  const [showPasskeyManager, setShowPasskeyManager] = useState(false);
  const [showAdminSidebar, setShowAdminSidebar] = useState(false);
  const [isAdminSidebarHovered, setIsAdminSidebarHovered] = useState(false);
  const [adminSidebarExpandedWidth, setAdminSidebarExpandedWidth] = useState(
    DEFAULT_ADMIN_SIDEBAR_EXPANDED_WIDTH,
  );
  const [adminSidebarCollapsedWidth, setAdminSidebarCollapsedWidth] = useState(
    DEFAULT_ADMIN_SIDEBAR_COLLAPSED_WIDTH,
  );
  const [isResizingAdminSidebar, setIsResizingAdminSidebar] = useState(false);
  const adminSidebarRef = useRef<HTMLElement | null>(null);
  // During a sidebar resize drag the width is written straight to the DOM (and to
  // the --admin-sidebar-width CSS var) instead of setting state, so a pointer move
  // no longer re-renders the whole global header. It is committed to state once,
  // on pointer up.
  const applyLiveAdminSidebarWidth = useCallback((width: number) => {
    const node = adminSidebarRef.current;
    if (node) node.style.width = `${width}px`;
    if (typeof document !== "undefined") {
      document.documentElement.style.setProperty(
        "--admin-sidebar-width",
        `${width}px`,
      );
    }
  }, []);
  const [showNotifModal, setShowNotifModal] = useState(false);
  const [hasNewSolicitudes, setHasNewSolicitudes] = useState(false);
  const [hasNewClosingExtensions, setHasNewClosingExtensions] = useState(false);
  const [dropdownPosition, setDropdownPosition] = useState({ top: 0, left: 0 });
  const [showSessionTimer, setShowSessionTimer] = useState(() => {
    return safeLocalStorage.getItem("show-session-timer") === "true";
  });
  const [showCalculator, setShowCalculator] = useState(() => {
    return defaultTruePreference("show-calculator");
  });
  const [showCashCounterFloating, setShowCashCounterFloating] = useState(() => {
    return defaultTruePreference("show-cash-counter");
  });
  const [showSupplierWeekInMenu, setShowSupplierWeekInMenu] = useState(() => {
    return defaultTruePreference("show-supplier-week-menu");
  });
  const [enableHomeMenuSortMobile, setEnableHomeMenuSortMobile] = useState(
    () => {
      return (
        safeLocalStorage.getItem("enable-home-menu-sort-mobile") === "true"
      );
    },
  );
  const sidebarOrderUserKey = useMemo(() => {
    const userKey = String(user?.id || user?.email || "").trim();
    return userKey || null;
  }, [user?.email, user?.id]);
  const [sidebarOrderState, setSidebarOrderState] = useState<{
    userKey: string | null;
    ids: string[];
  }>({ userKey: null, ids: [] });
  const [lastSidebarDragEndAt, setLastSidebarDragEndAt] = useState(0);
  const [homeMenuColumns, setHomeMenuColumns] = useState(() => {
    const saved = Number(safeLocalStorage.getItem("home-menu-columns"));
    return Number.isInteger(saved) && saved >= 0 && saved <= 10 ? saved : 0;
  });
  const [showCalculatorModal, setShowCalculatorModal] = useState(false);
  const [showCashCounterModal, setShowCashCounterModal] = useState(false);
  const [cashCounterAccountId, setCashCounterAccountId] =
    useState<MovementAccountKey>();
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const initializedSolicitudesRef = useRef(false);
  const knownSolicitudesRef = useRef<Set<string>>(new Set());
  const seenSolicitudesRef = useRef<Set<string>>(new Set());
  const initializedClosingExtensionsRef = useRef(false);
  const knownClosingExtensionsRef = useRef<Set<string>>(new Set());
  const initializedClosingExtensionResponsesRef = useRef(false);
  const knownClosingExtensionResponsesRef = useRef<Set<string>>(new Set());
  const initializedInvoiceDeletionRequestsRef = useRef(false);
  const knownInvoiceDeletionRequestsRef = useRef<Set<string>>(new Set());
  const initializedInvoiceDeletionResponsesRef = useRef(false);
  const knownInvoiceDeletionResponsesRef = useRef<Set<string>>(new Set());
  // Identity keys let the notification listeners detach while the tab is hidden
  // without resetting their "already seen" baselines. That way notifications
  // that arrive while hidden are still detected (and sounded once) on return,
  // and nothing is duplicated.
  const solicitudesVisibilityKeyRef = useRef<string | null>(null);
  const closingExtensionsVisibilityKeyRef = useRef<string | null>(null);
  const closingExtensionResponsesVisibilityKeyRef = useRef<string | null>(null);
  const invoiceDeletionRequestsVisibilityKeyRef = useRef<string | null>(null);
  const invoiceDeletionResponsesVisibilityKeyRef = useRef<string | null>(null);
  const [isTabVisible, setIsTabVisible] = useState(true);
  const showPendingCompanyRequestsNotification =
    sessionListenerPreferencesLoaded &&
    sessionListenerPreferences.pendingCompanyRequests &&
    hasNewSolicitudes;

  useEffect(() => {
    const updateVisibility = () => {
      setIsTabVisible(document.visibilityState === "visible");
    };
    updateVisibility();
    document.addEventListener("visibilitychange", updateVisibility);
    return () =>
      document.removeEventListener("visibilitychange", updateVisibility);
  }, []);
  const [currentHash, setCurrentHash] = useState(() => {
    if (typeof window === "undefined") return "";
    return window.location.hash || "";
  });
  const handleSolicitudesSeen = useCallback(() => {
    knownSolicitudesRef.current.forEach((id) => seenSolicitudesRef.current.add(id));
    setHasNewSolicitudes(false);
  }, []);
  const handleClosingExtensionsSeen = useCallback(() => {
    setHasNewClosingExtensions(false);
  }, []);

  const isClient = typeof window !== "undefined";
  const showCalculatorFloatingAction =
    showCalculator && activeTab !== "cashcounter";
  const showCashCounterFloatingAction =
    showCashCounterFloating && activeTab !== "cashcounter";
  const openCalculatorFloating = useCallback(() => {
    setShowCalculatorModal(true);
  }, []);
  const openCashCounterFloating = useCallback(() => {
    setCashCounterAccountId(undefined);
    setShowCashCounterModal(true);
  }, []);

  useEffect(() => {
    const handleOpenCashCounter = (event: Event) => {
      const accountId = (
        event as CustomEvent<{ accountId?: MovementAccountKey }>
      ).detail?.accountId;
      if (!accountId) return;
      setCashCounterAccountId(accountId);
      setShowCashCounterModal(true);
    };

    window.addEventListener(OPEN_CASH_COUNTER_EVENT, handleOpenCashCounter);
    return () =>
      window.removeEventListener(OPEN_CASH_COUNTER_EVENT, handleOpenCashCounter);
  }, []);

  useFloatingAction({
    id: "calculator",
    label: "Abrir calculadora",
    Icon: Calculator,
    onClick: openCalculatorFloating,
    order: 30,
    variant: "blue",
    visible: showCalculatorFloatingAction,
  });

  useFloatingAction({
    id: "cash-counter",
    label: "Abrir contador de efectivo",
    Icon: Banknote,
    onClick: openCashCounterFloating,
    order: 20,
    variant: "emerald",
    visible: showCashCounterFloatingAction,
  });

  useEffect(() => {
    if (!isClient) return;

    let cancelled = false;
    void (async () => {
      try {
        const [savedExpandedWidth, savedCollapsedWidth] = await Promise.all([
          getLayoutPref<number>(ADMIN_SIDEBAR_EXPANDED_WIDTH_PREF_KEY),
          getLayoutPref<number>(ADMIN_SIDEBAR_COLLAPSED_WIDTH_PREF_KEY),
        ]);
        if (cancelled) return;

        if (
          typeof savedExpandedWidth === "number" &&
          Number.isFinite(savedExpandedWidth)
        ) {
          setAdminSidebarExpandedWidth(
            clampNumber(
              savedExpandedWidth,
              MIN_ADMIN_SIDEBAR_EXPANDED_WIDTH,
              MAX_ADMIN_SIDEBAR_EXPANDED_WIDTH,
            ),
          );
        }

        if (
          typeof savedCollapsedWidth === "number" &&
          Number.isFinite(savedCollapsedWidth)
        ) {
          setAdminSidebarCollapsedWidth(
            clampNumber(
              savedCollapsedWidth,
              MIN_ADMIN_SIDEBAR_COLLAPSED_WIDTH,
              MAX_ADMIN_SIDEBAR_COLLAPSED_WIDTH,
            ),
          );
        }
      } catch {
        // If IndexedDB isn't available, keep default width.
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [isClient]);

  // Guardar preferencia del FloatingSessionTimer cuando cambie
  useEffect(() => {
    if (typeof window !== "undefined") {
      localStorage.setItem("show-session-timer", showSessionTimer.toString());
    }
  }, [showSessionTimer]);

  // Guardar preferencia de la calculadora cuando cambie
  useEffect(() => {
    if (typeof window !== "undefined") {
      localStorage.setItem("show-calculator", showCalculator.toString());
      window.dispatchEvent(
        new CustomEvent("timemaster:preference-change", {
          detail: { key: "show-calculator" },
        }),
      );
    }
  }, [showCalculator]);

  // Guardar preferencia del contador de efectivo flotante cuando cambie
  useEffect(() => {
    if (typeof window !== "undefined") {
      localStorage.setItem(
        "show-cash-counter",
        showCashCounterFloating.toString(),
      );
      window.dispatchEvent(
        new CustomEvent("timemaster:preference-change", {
          detail: { key: "show-cash-counter" },
        }),
      );
    }
  }, [showCashCounterFloating]);

  // Guardar preferencia de la tarjeta semanal de proveedores cuando cambie
  useEffect(() => {
    if (typeof window !== "undefined") {
      localStorage.setItem(
        "show-supplier-week-menu",
        showSupplierWeekInMenu.toString(),
      );

      // Notifica a otros componentes en la misma pestaña
      // (el evento 'storage' no se dispara en el mismo documento).
      window.dispatchEvent(
        new CustomEvent("timemaster:preference-change", {
          detail: { key: "show-supplier-week-menu" },
        }),
      );
    }
  }, [showSupplierWeekInMenu]);

  // Guardar preferencia para ordenar el HomeMenu en móvil cuando cambie
  useEffect(() => {
    if (typeof window !== "undefined") {
      localStorage.setItem(
        "enable-home-menu-sort-mobile",
        enableHomeMenuSortMobile.toString(),
      );

      window.dispatchEvent(
        new CustomEvent("timemaster:preference-change", {
          detail: { key: "enable-home-menu-sort-mobile" },
        }),
      );
    }
  }, [enableHomeMenuSortMobile]);

  useEffect(() => {
    if (!sidebarOrderUserKey) {
      setSidebarOrderState({ userKey: null, ids: [] });
      return;
    }

    let cancelled = false;
    const loadSidebarOrder = async () => {
      try {
        let order = await getHomeSidebarOrder(sidebarOrderUserKey);
        const legacyStorageKey = `timemaster:quick-access-order:${sidebarOrderUserKey}`;

        if (order.length === 0) {
          const legacyRaw = safeLocalStorage.getItem(legacyStorageKey);
          if (legacyRaw) {
            let parsedLegacyOrder: unknown;
            try {
              parsedLegacyOrder = JSON.parse(legacyRaw);
            } catch (error) {
              console.error("Error parsing legacy quick access order:", error);
              safeLocalStorage.removeItem(legacyStorageKey);
            }

            if (Array.isArray(parsedLegacyOrder)) {
              order = parsedLegacyOrder.filter(
                (id): id is string => typeof id === "string",
              );
              await setHomeSidebarOrder(sidebarOrderUserKey, order);
              safeLocalStorage.removeItem(legacyStorageKey);
            } else if (parsedLegacyOrder !== undefined) {
              console.error("Invalid legacy quick access order.");
              safeLocalStorage.removeItem(legacyStorageKey);
            }
          }
        }

        if (!cancelled) {
          setSidebarOrderState({ userKey: sidebarOrderUserKey, ids: order });
        }
      } catch (error) {
        console.error("Error loading quick access order:", error);
        if (!cancelled) {
          setSidebarOrderState({ userKey: sidebarOrderUserKey, ids: [] });
          showToast("No se pudo cargar el orden de accesos rápidos.", "error");
        }
      }
    };

    void loadSidebarOrder();
    return () => {
      cancelled = true;
    };
  }, [sidebarOrderUserKey, showToast]);

  useEffect(() => {
    if (typeof window !== "undefined") {
      localStorage.setItem("home-menu-columns", homeMenuColumns.toString());
      window.dispatchEvent(
        new CustomEvent("timemaster:preference-change", {
          detail: { key: "home-menu-columns" },
        }),
      );
    }
  }, [homeMenuColumns]);

  // Keep currentHash in sync in case some code manipulates history.hash
  useEffect(() => {
    if (typeof window === "undefined") return;
    const updateHash = () => setCurrentHash(window.location.hash || "");
    window.addEventListener("hashchange", updateHash);
    return () => window.removeEventListener("hashchange", updateHash);
  }, []);

  // Close dropdown on scroll or resize
  useEffect(() => {
    if (!showUserDropdown) return;

    const handleScrollOrResize = () => {
      setShowUserDropdown(false);
    };

    window.addEventListener("scroll", handleScrollOrResize, true);
    window.addEventListener("resize", handleScrollOrResize);

    return () => {
      window.removeEventListener("scroll", handleScrollOrResize, true);
      window.removeEventListener("resize", handleScrollOrResize);
    };
  }, [showUserDropdown]);

  // Close config modal with ESC key
  useEffect(() => {
    // If neither modal is open, nothing to do
    if (!showConfigModal && !showEditProfileModal) return;

    const handleEscKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        // Close whichever modal(s) are open
        if (showConfigModal) setShowConfigModal(false);
        if (showEditProfileModal) setShowEditProfileModal(false);
      }
    };

    document.addEventListener("keydown", handleEscKey);

    return () => {
      document.removeEventListener("keydown", handleEscKey);
    };
  }, [showConfigModal, showEditProfileModal]);

  // Real-time listener for solicitudes for the user's company (onSnapshot)
  useEffect(() => {
    const company = userCompany;
    const visibilityKey = company || "";
    if (solicitudesVisibilityKeyRef.current !== visibilityKey) {
      solicitudesVisibilityKeyRef.current = visibilityKey;
      knownSolicitudesRef.current = new Set();
      seenSolicitudesRef.current = new Set();
      initializedSolicitudesRef.current = false;
    }

    if (
      !shouldSubscribePendingCompanyRequests({
        loaded: sessionListenerPreferencesLoaded,
        enabled: sessionListenerPreferences.pendingCompanyRequests,
        company,
        tabVisible: isTabVisible,
      })
    ) {
      return;
    }

    try {
      const handleSolicitudesUpdate = (pendingDocs: any[]) => {
        const safeDocs = Array.isArray(pendingDocs) ? pendingDocs : [];

        if (initializedSolicitudesRef.current) {
          const previousIds = knownSolicitudesRef.current;
          const seenIds = seenSolicitudesRef.current;
          const hasNewPending = safeDocs.some((doc) => {
            const id = doc?.id;
            return (
              typeof id === "string" && !previousIds.has(id) && !seenIds.has(id)
            );
          });

          if (hasNewPending) {
            const player =
              audioRef.current ??
              (typeof Audio !== "undefined"
                ? new Audio("/arrival-sound.mp3")
                : null);
            if (player) {
              audioRef.current = player;
              try {
                player.currentTime = 0;
                const playPromise = player.play();
                if (playPromise && typeof playPromise.catch === "function") {
                  playPromise.catch((err) => {
                    console.warn("Unable to play notification sound:", err);
                  });
                }
              } catch (err) {
                console.warn("Unable to play notification sound:", err);
              }

              const newestRequest = safeDocs.find((doc) => {
                const id = doc?.id;
                return (
                  typeof id === "string" &&
                  !previousIds.has(id) &&
                  !seenIds.has(id)
                );
              });
              if (newestRequest?.id) {
                void showNativeCompanyRequestNotification({
                  id: newestRequest.id,
                  companyName: company || "Tu empresa",
                  requesterName:
                    typeof newestRequest.nombreSolicitante === "string"
                      ? newestRequest.nombreSolicitante
                      : typeof newestRequest.requestedBy === "string"
                        ? newestRequest.requestedBy
                        : undefined,
                }).catch((error) => {
                  console.error(
                    "Native company request notification failed:",
                    error,
                  );
                });
              }
            }
          }
        }

        knownSolicitudesRef.current = new Set(
          safeDocs
            .map((doc) => doc?.id)
            .filter((id): id is string => typeof id === "string"),
        );
        initializedSolicitudesRef.current = true;

        setHasNewSolicitudes(
          safeDocs.some((doc) => {
            const id = doc?.id;
            return typeof id === "string" && !seenSolicitudesRef.current.has(id);
          }),
        );
      };

      const unsubscribe = SolicitudesService.subscribePendingSolicitudesByEmpresa(
        company,
        handleSolicitudesUpdate,
        (err) => {
          console.error("onSnapshot error for solicitudes:", err);
        },
      );

      return () => unsubscribe();
    } catch (err) {
      console.error("Error setting up solicitudes listener:", err);
      return;
    }
  }, [
    isClient,
    userCompany,
    isTabVisible,
    sessionListenerPreferences.pendingCompanyRequests,
    sessionListenerPreferencesLoaded,
  ]);

  useEffect(() => {
    if (userRole !== "admin" && userRole !== "superadmin") return;

    const companyKey = userCompanyKey;
    const visibilityKey = `${userRole}::${companyKey || ""}`;
    if (closingExtensionsVisibilityKeyRef.current !== visibilityKey) {
      closingExtensionsVisibilityKeyRef.current = visibilityKey;
      knownClosingExtensionsRef.current = new Set();
      initializedClosingExtensionsRef.current = false;
    }

    if (!isTabVisible) return;

    try {
      const baseCollection = collection(db, "closingTimeExtensions");
      const q = companyKey
        ? fbQuery(
            baseCollection,
            fbWhere("companyKey", "==", companyKey),
            fbWhere("status", "==", "pending"),
            fbOrderBy("createdAt", "desc"),
            fbLimit(50),
          )
        : fbQuery(
            baseCollection,
            fbWhere("status", "==", "pending"),
            fbOrderBy("createdAt", "desc"),
            fbLimit(50),
          );

      const unsubscribe = onSnapshot(
        q,
        (snapshot) => {
          const docs: any[] = snapshot.docs.map((d) => ({
            id: d.id,
            ...d.data(),
          }));

          if (initializedClosingExtensionsRef.current) {
            const previousIds = knownClosingExtensionsRef.current;
            const hasNewPending = docs.some((doc) => {
              const id = doc?.id;
              return typeof id === "string" && !previousIds.has(id);
            });

            if (hasNewPending) {
              setHasNewClosingExtensions(true);
              const player =
                audioRef.current ??
                (typeof Audio !== "undefined"
                  ? new Audio("/arrival-sound.mp3")
                  : null);
              if (player) {
                audioRef.current = player;
                try {
                  player.currentTime = 0;
                  void player.play().catch((err) => {
                    console.warn("Unable to play notification sound:", err);
                  });
                } catch (err) {
                  console.warn("Unable to play notification sound:", err);
                }
              }
            }
          }

          knownClosingExtensionsRef.current = new Set(
            docs
              .map((doc) => doc?.id)
              .filter((id): id is string => typeof id === "string"),
          );
          initializedClosingExtensionsRef.current = true;
        },
        (err) => {
          console.error("onSnapshot error for closingTimeExtensions:", err);
        },
      );

      return () => unsubscribe();
    } catch (err) {
      console.error("Error setting up closingTimeExtensions listener:", err);
      return;
    }
  }, [userCompanyKey, userRole, isTabVisible]);

  useEffect(() => {
    const requestedBy = userRequestedBy;
    const visibilityKey = requestedBy || "";
    if (closingExtensionResponsesVisibilityKeyRef.current !== visibilityKey) {
      closingExtensionResponsesVisibilityKeyRef.current = visibilityKey;
      knownClosingExtensionResponsesRef.current = new Set();
      initializedClosingExtensionResponsesRef.current = false;
    }

    if (!requestedBy || !isTabVisible) {
      return;
    }

    try {
      const q = fbQuery(
        collection(db, "closingTimeExtensions"),
        fbWhere("requestedBy", "==", requestedBy),
        fbWhere("status", "in", ["approved", "rejected"]),
        fbOrderBy("updatedAt", "desc"),
        fbLimit(20),
      );

      const unsubscribe = onSnapshot(
        q,
        (snapshot) => {
          const docs: any[] = snapshot.docs.map((d) => ({
            id: d.id,
            ...d.data(),
          }));
          const unseenDocs = docs.filter((doc) => !doc?.responseSeenAt);

          if (initializedClosingExtensionResponsesRef.current) {
            const previousIds = knownClosingExtensionResponsesRef.current;
            const hasNewResponse = unseenDocs.some((doc) => {
              const id = doc?.id;
              return typeof id === "string" && !previousIds.has(id);
            });

            if (hasNewResponse) {
              setHasNewClosingExtensions(true);
              const player =
                audioRef.current ??
                (typeof Audio !== "undefined"
                  ? new Audio("/arrival-sound.mp3")
                  : null);
              if (player) {
                audioRef.current = player;
                try {
                  player.currentTime = 0;
                  void player.play().catch((err) => {
                    console.warn("Unable to play notification sound:", err);
                  });
                } catch (err) {
                  console.warn("Unable to play notification sound:", err);
                }
              }
            }
          } else if (unseenDocs.length > 0) {
            setHasNewClosingExtensions(true);
          }

          knownClosingExtensionResponsesRef.current = new Set(
            unseenDocs
              .map((doc) => doc?.id)
              .filter((id): id is string => typeof id === "string"),
          );
          initializedClosingExtensionResponsesRef.current = true;
        },
        (err) => {
          console.error("onSnapshot error for closing extension responses:", err);
        },
      );

      return () => unsubscribe();
    } catch (err) {
      console.error("Error setting up closing extension responses listener:", err);
      return;
    }
  }, [userRequestedBy, isTabVisible]);

  useEffect(() => {
    if (userRole !== "admin" && userRole !== "superadmin") return;

    const companyKey = userCompanyKey;
    const visibilityKey = `${userRole}::${companyKey || ""}`;
    if (invoiceDeletionRequestsVisibilityKeyRef.current !== visibilityKey) {
      invoiceDeletionRequestsVisibilityKeyRef.current = visibilityKey;
      knownInvoiceDeletionRequestsRef.current = new Set();
      initializedInvoiceDeletionRequestsRef.current = false;
    }

    if (!isTabVisible) return;

    try {
      const baseCollection = collection(db, "pendingInvoiceDeletionRequests");
      const q = companyKey
        ? fbQuery(
            baseCollection,
            fbWhere("companyKey", "==", companyKey),
            fbWhere("status", "==", "pending"),
            fbOrderBy("createdAt", "desc"),
            fbLimit(50),
          )
        : fbQuery(
            baseCollection,
            fbWhere("status", "==", "pending"),
            fbOrderBy("createdAt", "desc"),
            fbLimit(50),
          );

      const unsubscribe = onSnapshot(
        q,
        (snapshot) => {
          const docs: any[] = snapshot.docs.map((d) => ({
            id: d.id,
            ...d.data(),
          }));

          if (initializedInvoiceDeletionRequestsRef.current) {
            const previousIds = knownInvoiceDeletionRequestsRef.current;
            const hasNewPending = docs.some((doc) => {
              const id = doc?.id;
              return typeof id === "string" && !previousIds.has(id);
            });

            if (hasNewPending) {
              setHasNewClosingExtensions(true);
              const player =
                audioRef.current ??
                (typeof Audio !== "undefined"
                  ? new Audio("/arrival-sound.mp3")
                  : null);
              if (player) {
                audioRef.current = player;
                try {
                  player.currentTime = 0;
                  void player.play().catch((err) => {
                    console.warn("Unable to play notification sound:", err);
                  });
                } catch (err) {
                  console.warn("Unable to play notification sound:", err);
                }
              }
            }
          }

          knownInvoiceDeletionRequestsRef.current = new Set(
            docs
              .map((doc) => doc?.id)
              .filter((id): id is string => typeof id === "string"),
          );
          initializedInvoiceDeletionRequestsRef.current = true;
        },
        (err) => {
          console.error(
            "onSnapshot error for pendingInvoiceDeletionRequests:",
            err,
          );
        },
      );

      return () => unsubscribe();
    } catch (err) {
      console.error(
        "Error setting up pendingInvoiceDeletionRequests listener:",
        err,
      );
      return;
    }
  }, [userCompanyKey, userRole, isTabVisible]);

  useEffect(() => {
    const requestedBy = userRequestedBy;
    const visibilityKey = requestedBy || "";
    if (invoiceDeletionResponsesVisibilityKeyRef.current !== visibilityKey) {
      invoiceDeletionResponsesVisibilityKeyRef.current = visibilityKey;
      knownInvoiceDeletionResponsesRef.current = new Set();
      initializedInvoiceDeletionResponsesRef.current = false;
    }

    if (!requestedBy || !isTabVisible) {
      return;
    }

    try {
      const q = fbQuery(
        collection(db, "pendingInvoiceDeletionRequests"),
        fbWhere("requestedBy", "==", requestedBy),
        fbWhere("status", "in", ["approved", "rejected"]),
        fbOrderBy("updatedAt", "desc"),
        fbLimit(20),
      );

      const unsubscribe = onSnapshot(
        q,
        (snapshot) => {
          const docs: any[] = snapshot.docs.map((d) => ({
            id: d.id,
            ...d.data(),
          }));
          const unseenDocs = docs.filter((doc) => !doc?.responseSeenAt);

          if (initializedInvoiceDeletionResponsesRef.current) {
            const previousIds = knownInvoiceDeletionResponsesRef.current;
            const hasNewResponse = unseenDocs.some((doc) => {
              const id = doc?.id;
              return typeof id === "string" && !previousIds.has(id);
            });

            if (hasNewResponse) {
              setHasNewClosingExtensions(true);
              const player =
                audioRef.current ??
                (typeof Audio !== "undefined"
                  ? new Audio("/arrival-sound.mp3")
                  : null);
              if (player) {
                audioRef.current = player;
                try {
                  player.currentTime = 0;
                  void player.play().catch((err) => {
                    console.warn("Unable to play notification sound:", err);
                  });
                } catch (err) {
                  console.warn("Unable to play notification sound:", err);
                }
              }
            }
          } else if (unseenDocs.length > 0) {
            setHasNewClosingExtensions(true);
          }

          knownInvoiceDeletionResponsesRef.current = new Set(
            unseenDocs
              .map((doc) => doc?.id)
              .filter((id): id is string => typeof id === "string"),
          );
          initializedInvoiceDeletionResponsesRef.current = true;
        },
        (err) => {
          console.error(
            "onSnapshot error for pending invoice deletion responses:",
            err,
          );
        },
      );

      return () => unsubscribe();
    } catch (err) {
      console.error(
        "Error setting up pending invoice deletion responses listener:",
        err,
      );
      return;
    }
  }, [userRequestedBy, isTabVisible]);

  // Navigation tabs with permissions. Static data with stable identity so that
  // `visibleTabs` (and anything derived from it) does not see a new array on
  // every render.
  const allTabs = useMemo(
    () => [
    {
      id: "planimetria" as ActiveTab,
      name: "Planimetría",
      icon: LayoutGrid,
      description: "Zonas, categorías y productos mínimos",
      permission: "planimetria" as keyof UserPermissions,
    },
    {
      id: "fondogeneral" as ActiveTab,
      name: "Fondo General",
      icon: Landmark,
      description: "Administrar el fondo general",
      permission: "fondogeneral" as keyof UserPermissions,
    },
    {
      id: "scanner" as ActiveTab,
      name: "Escáner",
      icon: Scan,
      description: "Escanear códigos de barras",
      permission: "scanner" as keyof UserPermissions,
    },
    {
      id: "calculator" as ActiveTab,
      name: "Calculadora",
      icon: Calculator,
      description: "Calcular precios con descuentos",
      permission: "calculator" as keyof UserPermissions,
    },
    {
      id: "converter" as ActiveTab,
      name: "Conversor",
      icon: Languages,
      description: "Convertir y transformar texto",
      permission: "converter" as keyof UserPermissions,
    },
    {
      id: "xml" as ActiveTab,
      name: "XML",
      icon: FileCode,
      description: "Cargar archivos XML",
      permission: "xml" as keyof UserPermissions,
    },
    {
      id: "cashcounter" as ActiveTab,
      name: "Contador Efectivo",
      icon: Banknote,
      description: "Contar billetes y monedas (CRC/USD)",
      permission: "cashcounter" as keyof UserPermissions,
    },
    {
      id: "timingcontrol" as ActiveTab,
      name: "Control Tiempos",
      icon: Timer,
      description: "Registro de venta de tiempos",
      permission: "timingcontrol" as keyof UserPermissions,
    },
    {
      id: "controlhorario" as ActiveTab,
      name: "Control Horario",
      icon: Clock,
      description: "Registro de horarios de trabajo",
      permission: "controlhorario" as keyof UserPermissions,
    },
    {
      id: "funciones" as ActiveTab,
      name: "Funciones",
      icon: BriefcaseBusiness,
      description: "Funciones por empresa",
      permission: "notificaciones" as keyof UserPermissions,
    },
    {
      id: "empleados" as ActiveTab,
      name: "Colaboradores",
      icon: Users,
      description: "Información de colaboradores",
      permission: "empleados" as keyof UserPermissions,
    },
    {
      id: "recetas" as ActiveTab,
      name: "Recetas",
      icon: CookingPot,
      description: "Agregar y gestionar recetas",
      permission: "recetas" as keyof UserPermissions,
    },
    {
      id: "calculohorasprecios" as ActiveTab,
      name: "Cálculo precios",
      icon: BadgeDollarSign,
      description: "Cálculo de horas y precios (planilla)",
      permission: "calculohorasprecios" as keyof UserPermissions,
    },
    {
      id: "supplierorders" as ActiveTab,
      name: "Órdenes Proveedor",
      icon: Truck,
      description: "Gestión de órdenes de proveedores",
      permission: "supplierorders" as keyof UserPermissions,
    },
    {
      id: "edit" as ActiveTab,
      name: "Mantenimiento",
      icon: Settings,
      description: "Gestión y mantenimiento del sistema",
      permission: "mantenimiento" as keyof UserPermissions,
    },
    {
      id: "histoscans" as ActiveTab,
      name: "Historial de Escaneos",
      icon: History,
      description: "Ver historial de escaneos realizados",
      permission: "scanhistory" as keyof UserPermissions,
    },
    {
      id: "solicitud" as ActiveTab,
      name: "Solicitud",
      icon: ClipboardPenLine,
      description: "Solicitudes y trámites",
      permission: "solicitud" as keyof UserPermissions,
    },
    {
      id: "registroTucan" as ActiveTab,
      name: "Registro Tucan",
      icon: ClipboardPenLine,
      description: "Registro Tucan",
      permission: "registroTucan" as keyof UserPermissions,
    },
    {
      id: "registroTiempos" as ActiveTab,
      name: "Registro Tiempos",
      icon: ClipboardPenLine,
      description: "Registro Tiempos",
      permission: "registroTiempos" as keyof UserPermissions,
    },
    {
      id: "anotaciones" as ActiveTab,
      name: "Anotaciones",
      icon: NotebookPen,
      description: "En mantenimiento",
      permission: "anotaciones" as keyof UserPermissions,
    },
    ],
    [],
  );

  // Get user permissions or default if not available. Memoized so its identity is
  // stable (getDefaultPermissions returns a fresh object otherwise), which keeps
  // `visibleTabs` memoized as well.
  const userPermissions = useMemo(
    () => normalizeUserPermissions(user?.permissions, user?.role || "user"),
    [user],
  );
  const canManageFondoGeneral = Boolean(userPermissions.fondogeneral);
  const canUseFondoAccounts = Boolean(
    userPermissions.fondogeneral ||
      userPermissions.fondogeneralBCR ||
      userPermissions.fondogeneralBN ||
      userPermissions.fondogeneralBAC ||
      userPermissions.cajaNegra ||
      userPermissions.tucan ||
      userPermissions.tiempos,
  );
  const canUseTiemposTucan = canAccessTiemposTucan(userPermissions);
  const canUseInternalDebts = Boolean(userPermissions.deudasInternas);
  const canUseRecetas = Boolean(userPermissions.recetas);
  const canAgregarProducto = Boolean(userPermissions.agregarproductosdeli);
  const isFondoPrivileged =
    user?.role === "admin" || user?.role === "superadmin";
  const fondoMenuLabel = isFondoPrivileged ? "FG/Cuentas" : "Fondo General";

  const isFondoSection = isFondoSectionHash(currentHash);

  const isRecetasSection =
    currentHash === "#recetas" || currentHash === "#agregarproducto";

  // Filter tabs based on user permissions
  const visibleTabs = useMemo(
    () =>
      allTabs.filter((tab) => {
        if (tab.id === "fondogeneral") {
          return Boolean(
            canUseFondoAccounts ||
              canUseTiemposTucan ||
              canUseInternalDebts ||
              userPermissions.reportessinpe,
          );
        }
        return userPermissions[tab.permission];
      }),
    [
      allTabs,
      canUseFondoAccounts,
      canUseTiemposTucan,
      canUseInternalDebts,
      userPermissions,
    ],
  );
  const savedSidebarOrder = useMemo(
    () =>
      sidebarOrderState.userKey === sidebarOrderUserKey
        ? sidebarOrderState.ids
        : [],
    [sidebarOrderState, sidebarOrderUserKey],
  );
  const orderedVisibleTabs = useMemo(() => {
    const visibleIds = visibleTabs.map((tab) => tab.id);
    const visibleIdSet = new Set<string>(visibleIds);
    const savedIds = savedSidebarOrder.filter(
      (id): id is ActiveTab => visibleIdSet.has(id),
    );
    const missingTabs = visibleTabs.filter(
      (tab) => !savedIds.includes(tab.id),
    );
    const orderedIds = [...savedIds, ...missingTabs.map((tab) => tab.id)];
    const tabsById = new Map(visibleTabs.map((tab) => [tab.id, tab] as const));
    return orderedIds
      .map((id) => tabsById.get(id))
      .filter((tab): tab is (typeof visibleTabs)[number] => Boolean(tab));
  }, [savedSidebarOrder, visibleTabs]);
  const sidebarSensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 8 } }),
    useSensor(KeyboardSensor, {
      coordinateGetter: sortableKeyboardCoordinates,
    }),
  );

  const isHomeRoute = pathname === "/";
  const canShowFondoActions = Boolean(
    isFondoSection &&
      (canUseFondoAccounts ||
        canUseTiemposTucan ||
        canUseInternalDebts ||
        userPermissions.reportessinpe),
  );

  const canShowAdminSidebar = Boolean(
    isHomeRoute ||
    (activeTab &&
      activeTab !== "fondogeneral" &&
      activeTab !== "agregarproveedor" &&
      activeTab !== TIEMPOS_TUCAN_TAB_ID &&
      activeTab !== "reportes" &&
      activeTab !== "reportessinpe" &&
      activeTab !== "deudasinternas" &&
      activeTab !== "recetas" &&
      activeTab !== "agregarproducto" &&
      visibleTabs.length > 0),
  );

  // El sidebar inicia cerrado; el usuario lo abre manualmente.
  const isAdminSidebarExpanded = showAdminSidebar || isAdminSidebarHovered;

  useEffect(() => {
    if (typeof document === "undefined") return;

    const currentWidth = isAdminSidebarExpanded
      ? adminSidebarExpandedWidth
      : adminSidebarCollapsedWidth;

    const sidebarWidth = canShowAdminSidebar ? `${currentWidth}px` : "0px";

    document.documentElement.style.setProperty(
      "--admin-sidebar-width",
      sidebarWidth,
    );

    return () => {
      document.documentElement.style.setProperty(
        "--admin-sidebar-width",
        "0px",
      );
    };
  }, [
    adminSidebarCollapsedWidth,
    adminSidebarExpandedWidth,
    canShowAdminSidebar,
    isAdminSidebarExpanded,
  ]);

  const handleLogoutClick = () => {
    setShowLogoutConfirm(true);
  };

  const handleTabClick = (tabId: ActiveTab) => {
    if (!isClient) return;

    const resolvedTabId = tabId === "recetas" ? "agregarproducto" : tabId;
    const hashId =
      resolvedTabId === "histoscans" ? "scanhistory" : resolvedTabId;
    const targetHash = `#${hashId}`;

    // Fuera de inicio, navegar a home + hash para abrir el módulo correcto.
    if (!isHomeRoute) {
      safeWindow.location.href(`/${targetHash}`);
      return;
    }

    onTabChange?.(resolvedTabId);
    safeWindow.location.hash(targetHash);
  };

  const handleUserDropdownClick = (
    event: React.MouseEvent<HTMLButtonElement>,
  ) => {
    if (!showUserDropdown) {
      const button = event.currentTarget;
      const rect = button.getBoundingClientRect();
      setDropdownPosition({
        top: rect.bottom + 8, // 8px gap below button
        left: rect.left, // align to button's left edge
      });
    }
    setShowUserDropdown(!showUserDropdown);
  };

  const userInitials =
    user && ((user.fullName || user.name || "") as string)
      ? (
          (user.fullName || user.name || "")
            .trim()
            .split(/\s+/)
            .filter(Boolean)
            .map((p) => p[0])
            .slice(0, 2)
            .join("") || "U"
        ).toUpperCase()
      : "U";
  const roleLabel = user?.role
    ? user.role === "superadmin"
      ? "Superadmin"
      : user.role === "admin"
        ? "Administrador"
        : (user.role || "")
            .replace(/_/g, " ")
            .replace(/\b\w/g, (c) => c.toUpperCase())
    : "";

  const handleConfirmLogout = async () => {
    if (!isClient) return;

    try {
      await logout();
      // Regresar al inicio después del logout
      safeWindow.location.href("/");
    } catch (error) {
      console.error("Error during logout:", error);
    }
  };
  const isHome = pathname === "/" && window.location.hash === "";
  const showPatrioticTheme = isCostaRicaIndependenceSeason();

  return (
    <>
      <header className={`w-full border-b ${showPatrioticTheme ? "border-transparent" : "border-[var(--input-border)]"} bg-transparent backdrop-blur-sm relative overflow-hidden lg:pl-[var(--admin-sidebar-width)] transition-[padding] duration-300`}>
        {/* Main header row */}
        <div
          className="flex items-center justify-between p-4"
          suppressHydrationWarning
        >
          {/* Logo and title */}
          <div className="flex items-center">
            {!isHome && (
              <Link
                href="/#"
                onClick={(e) => {
                  // Force full navigation to home to ensure page reload and clear any hash
                  e.preventDefault();
                  window.location.href = "/#";
                }}
                className="lg:hidden inline-flex items-center justify-center rounded-md p-1 hover:bg-[var(--hover-bg)] transition-colors"
              >
                <Image
                  src={timeMasterLogoSource}
                  alt="Time Master Logo"
                  width={50}
                  height={50}
                  className="rounded"
                />
              </Link>
            )}
            {!canShowAdminSidebar && (
              <div className="hidden lg:block">
                <Link
                  href="/#"
                  onClick={(e) => {
                    // Force full navigation to home to ensure page reload and clear any hash
                    e.preventDefault();
                    window.location.href = "/#";
                  }}
                  className="flex items-center gap-3 text-xl font-bold tracking-tight text-[var(--foreground)] hover:text-[var(--tab-text-active)] transition-colors cursor-pointer bg-transparent border-none p-0"
                >
                  <Image
                    src={timeMasterLogoSource}
                    alt="Time Master Logo"
                    width={50}
                    height={50}
                    className="rounded"
                  />
                  Time Master
                </Link>
              </div>
            )}
          </div>

          {/* If we're on fondo-related sections, show quick actions in the header */}
          {canShowFondoActions && (
            <nav className="hidden lg:flex items-center gap-1">
              {/* Agregar proveedor */}
              {canUseFondoAccounts && (
                <button
                  onClick={() => {
                    safeWindow.location.hash("#agregarproveedor");
                  }}
                  className={`flex items-center gap-2 px-3 py-2 rounded-md text-sm transition-colors relative ${
                    currentHash === "#agregarproveedor"
                      ? "text-[var(--tab-text-active)] font-semibold"
                      : "text-[var(--tab-text)] hover:text-[var(--tab-hover-text)] hover:bg-[var(--hover-bg)]"
                  }`}
                  title="Agregar proveedor"
                >
                  <UserPlus className="w-4 h-4" />
                  <span className="hidden xl:inline">Agregar proveedor</span>
                  {currentHash === "#agregarproveedor" && (
                    <div className="absolute bottom-0 left-0 right-0 h-0.5 bg-[var(--tab-text-active)] rounded-full"></div>
                  )}
                </button>
              )}

              {/* Fondo */}
              {canUseFondoAccounts && (
                <button
                  onClick={() => {
                    safeWindow.location.hash("#fondogeneral");
                  }}
                  className={`flex items-center gap-2 px-3 py-2 rounded-md text-sm transition-colors relative ${
                    currentHash === "#fondogeneral"
                      ? "text-[var(--tab-text-active)] font-semibold"
                      : "text-[var(--tab-text)] hover:text-[var(--tab-hover-text)] hover:bg-[var(--hover-bg)]"
                  }`}
                  title={fondoMenuLabel}
                >
                  <Landmark className="w-4 h-4" />
                  <span className="hidden xl:inline">{fondoMenuLabel}</span>
                  {currentHash === "#fondogeneral" && (
                    <div className="absolute bottom-0 left-0 right-0 h-0.5 bg-[var(--tab-text-active)] rounded-full"></div>
                  )}
                </button>
              )}
              {/* Facturas */}
              {canManageFondoGeneral && (
                <button
                  onClick={() => {
                    safeWindow.location.hash("#facturas");
                  }}
                  className={`flex items-center gap-2 px-3 py-2 rounded-md text-sm transition-colors relative ${
                    currentHash === "#facturas"
                      ? "text-[var(--tab-text-active)] font-semibold"
                      : "text-[var(--tab-text)] hover:text-[var(--tab-hover-text)] hover:bg-[var(--hover-bg)]"
                  }`}
                  title="FC/NC"
                >
                  <ReceiptText className="w-4 h-4" />
                  <span className="hidden xl:inline">FC/NC</span>
                  {currentHash === "#facturas" && (
                    <div className="absolute bottom-0 left-0 right-0 h-0.5 bg-[var(--tab-text-active)] rounded-full"></div>
                  )}
                </button>
              )}
              {/* Reportes */}
              {isFondoPrivileged && (
                <button
                  onClick={() => {
                    safeWindow.location.hash("#reportes");
                  }}
                  className={`flex items-center gap-2 px-3 py-2 rounded-md text-sm transition-colors relative ${
                    currentHash === "#reportes"
                      ? "text-[var(--tab-text-active)] font-semibold"
                      : "text-[var(--tab-text)] hover:text-[var(--tab-hover-text)] hover:bg-[var(--hover-bg)]"
                  }`}
                  title="Reportes"
                >
                  <ChartNoAxesCombined className="w-4 h-4" />
                  <span className="hidden xl:inline">Reportes</span>
                  {currentHash === "#reportes" && (
                    <div className="absolute bottom-0 left-0 right-0 h-0.5 bg-[var(--tab-text-active)] rounded-full"></div>
                  )}
                </button>
              )}

              {/* Reportes SINPE */}
              {userPermissions.reportessinpe && (
                <button
                  onClick={() => {
                    safeWindow.location.hash("#reportessinpe");
                  }}
                  className={`flex items-center gap-2 px-3 py-2 rounded-md text-sm transition-colors relative ${
                    currentHash === "#reportessinpe"
                      ? "text-[var(--tab-text-active)] font-semibold"
                      : "text-[var(--tab-text)] hover:text-[var(--tab-hover-text)] hover:bg-[var(--hover-bg)]"
                  }`}
                  title="Reportes SINPE"
                >
                  <ChartNoAxesCombined className="w-4 h-4" />
                  <span className="hidden xl:inline">Reportes SINPE</span>
                  {currentHash === "#reportessinpe" && (
                    <div className="absolute bottom-0 left-0 right-0 h-0.5 bg-[var(--tab-text-active)] rounded-full"></div>
                  )}
                </button>
              )}
               {/* Tiempos */}
              {canUseTiemposTucan && (
                <button
                  onClick={() => {
                    safeWindow.location.hash(`#${TIEMPOS_TUCAN_TAB_ID}`);
                  }}
                  className={`flex items-center gap-2 px-3 py-2 rounded-md text-sm transition-colors relative ${
                    currentHash === `#${TIEMPOS_TUCAN_TAB_ID}`
                      ? "text-[var(--tab-text-active)] font-semibold"
                      : "text-[var(--tab-text)] hover:text-[var(--tab-hover-text)] hover:bg-[var(--hover-bg)]"
                  }`}
                  title="Reporte Tiempos"
                >
                  <Timer className="w-4 h-4" />
                  <span className="hidden xl:inline">Reporte Tiempos</span>
                  {currentHash === `#${TIEMPOS_TUCAN_TAB_ID}` && (
                    <div className="absolute bottom-0 left-0 right-0 h-0.5 bg-[var(--tab-text-active)] rounded-full"></div>
                  )}
                </button>
              )}
              {canUseInternalDebts && (
                <button
                  onClick={() => {
                    safeWindow.location.hash("#deudasinternas");
                  }}
                  className={`flex items-center gap-2 px-3 py-2 rounded-md text-sm transition-colors relative ${
                    currentHash === "#deudasinternas"
                      ? "text-[var(--tab-text-active)] font-semibold"
                      : "text-[var(--tab-text)] hover:text-[var(--tab-hover-text)] hover:bg-[var(--hover-bg)]"
                  }`}
                  title="Deudas Internas"
                >
                  <CircleDollarSign className="w-4 h-4" />
                  <span className="hidden xl:inline">Deudas Internas</span>
                  {currentHash === "#deudasinternas" && (
                    <div className="absolute bottom-0 left-0 right-0 h-0.5 bg-[var(--tab-text-active)] rounded-full"></div>
                  )}
                </button>
              )}

            </nav>
          )}

          {/* If we're on recetas-related sections, show only recetas sub-navigation in the header */}
          {isRecetasSection && canUseRecetas && (
            <nav className="hidden lg:flex items-center gap-1">
              {canAgregarProducto && (
                <button
                  onClick={() => {
                    safeWindow.location.hash("#agregarproducto");
                  }}
                  className={`flex items-center gap-2 px-3 py-2 rounded-md text-sm transition-colors relative ${
                    currentHash === "#agregarproducto"
                      ? "text-[var(--tab-text-active)] font-semibold"
                      : "text-[var(--tab-text)] hover:text-[var(--tab-hover-text)] hover:bg-[var(--hover-bg)]"
                  }`}
                  title="Agregar producto"
                >
                  <CustomIcon name="AddSquare" className="w-4 h-4" />
                  <span className="hidden xl:inline">Agregar Productos</span>
                  {currentHash === "#agregarproducto" && (
                    <div className="absolute bottom-0 left-0 right-0 h-0.5 bg-[var(--tab-text-active)] rounded-full"></div>
                  )}
                </button>
              )}
              {/* Recetas */}
              <button
                onClick={() => {
                  safeWindow.location.hash("#recetas");
                }}
                className={`flex items-center gap-2 px-3 py-2 rounded-md text-sm transition-colors relative ${
                  currentHash === "#recetas"
                    ? "text-[var(--tab-text-active)] font-semibold"
                    : "text-[var(--tab-text)] hover:text-[var(--tab-hover-text)] hover:bg-[var(--hover-bg)]"
                }`}
                title="Recetas"
              >
                  <CookingPot className="w-4 h-4" />
                <span className="hidden xl:inline">Recetas</span>
                {currentHash === "#recetas" && (
                  <div className="absolute bottom-0 left-0 right-0 h-0.5 bg-[var(--tab-text-active)] rounded-full"></div>
                )}
              </button>
            </nav>
          )}

          <SystemAnnouncementsBanner />

          <div className="flex shrink-0 items-center gap-2" suppressHydrationWarning>
            {showPatrioticTheme && <PatrioticSeptemberBadge />}
            {/* User dropdown menu - solo mostrar si hay usuario autenticado */}
            {user && (
              <div className="hidden lg:flex items-center gap-2">
                {/* User button with dropdown - solo si hay usuario autenticado */}
                {user && (
                  <div className="relative" style={{ zIndex: "auto" }}>
                    <div className="relative inline-block">
                      <button
                        onClick={handleUserDropdownClick}
                        className={`flex items-center gap-3 px-3 py-2 bg-transparent rounded-lg border border-[var(--input-border)] hover:bg-[var(--hover-bg)] transition-colors`}
                      >
                        <div
                          className="w-14 h-14 rounded-full flex items-center justify-center overflow-hidden"
                          style={{ backgroundColor: "var(--primary)" }}
                        >
                          {(user as any)?.photoUrl ? (
                            // eslint-disable-next-line @next/next/no-img-element
                            <img
                              src={(user as any).photoUrl}
                              alt="avatar"
                              className="w-full h-full object-cover"
                            />
                          ) : (
                            <span className="text-sm font-semibold text-[var(--button-text)]">
                              {userInitials}
                            </span>
                          )}
                        </div>

                        <div className="flex flex-col items-start leading-tight">
                          <span className="text-sm font-semibold text-[var(--foreground)]">
                            {user.name}
                          </span>
                          <div className="flex items-center gap-2 mt-0.5 text-xs text-[var(--muted-foreground)]">
                            {user?.role === "superadmin" ? (
                              <Star className="w-3 h-3 rainbow-star-icon" />
                            ) : user?.role === "admin" ? (
                              <Shield className="w-3 h-3 text-[var(--muted-foreground)]" />
                            ) : (
                              <User className="w-3 h-3 text-[var(--muted-foreground)]" />
                            )}
                            <span>{roleLabel}</span>
                          </div>
                        </div>

                        <ChevronDown
                          className={`w-4 h-4 text-[var(--muted-foreground)] ml-2 transition-transform ${
                            showUserDropdown ? "rotate-180" : ""
                          }`}
                        />
                      </button>
                    </div>

                    {/* Dropdown menu - rendered in portal */}
                    {showUserDropdown &&
                      isClient &&
                      createPortal(
                        <>
                          {/* Click outside to close dropdown */}
                          <div
                            className="fixed inset-0"
                            style={{ zIndex: 2147483646 }} // One less than dropdown
                            onClick={() => setShowUserDropdown(false)}
                          />

                          {/* Dropdown content */}
                          <div
                            className="min-w-[12rem] bg-transparent backdrop-blur-sm border border-[var(--input-border)] rounded-lg shadow-lg overflow-hidden"
                            style={{
                              position: "fixed",
                              top: dropdownPosition.top,
                              left: dropdownPosition.left,
                              zIndex: 2147483647,
                              isolation: "isolate",
                              transform: "translateZ(0)",
                              willChange: "transform",
                              pointerEvents: "auto",
                            }}
                          >
                            <div className="flex flex-col py-1">
                              <button
                                onClick={() => {
                                  setShowEditProfileModal(true);
                                  setShowUserDropdown(false);
                                }}
                                className="flex items-center gap-3 w-full px-4 py-2 text-sm text-[var(--foreground)] hover:bg-[var(--hover-bg)] transition-colors"
                              >
                                <User className="w-4 h-4 text-[var(--muted-foreground)]" />
                                <span className="truncate">Editar Perfil</span>
                              </button>

                              <button
                                onClick={() => {
                                  setShowConfigModal(true);
                                  setShowUserDropdown(false);
                                }}
                                className="flex items-center gap-3 w-full px-4 py-2 text-sm text-[var(--foreground)] hover:bg-[var(--hover-bg)] transition-colors"
                              >
                                <Settings className="w-4 h-4 text-[var(--muted-foreground)]" />
                                <span className="truncate">
                                  Configuración de Sesión
                                </span>
                              </button>
                              <button
                                onClick={() => {
                                  setShowPasskeyManager(true);
                                  setShowUserDropdown(false);
                                }}
                                className="flex items-center gap-3 w-full px-4 py-2 text-sm text-[var(--foreground)] hover:bg-[var(--hover-bg)] transition-colors"
                              >
                                <Fingerprint className="w-4 h-4 text-[var(--muted-foreground)]" />
                                <span className="truncate">Mis passkeys</span>
                              </button>
                              <button
                                onClick={() => {
                                  setShowUserDropdown(false);
                                  window.location.reload();
                                }}
                                className="flex items-center gap-3 w-full px-4 py-2 text-sm text-[var(--foreground)] hover:bg-[var(--hover-bg)] transition-colors"
                              >
                                <RefreshCw className="w-4 h-4 text-[var(--muted-foreground)]" />
                                <span className="truncate">Sincronizar</span>
                              </button>
                              <button
                                onClick={() => {
                                  setShowUserDropdown(false);
                                    const sessionKey = "timemaster_session";
                                    const sessionValue = localStorage.getItem(
                                      sessionKey,
                                    );
                                    localStorage.clear();
                                    if (sessionValue !== null) {
                                      localStorage.setItem(sessionKey, sessionValue);
                                    }
                                    window.location.reload();
                                }}
                                className="flex items-center gap-3 w-full px-4 py-2 text-sm text-[var(--foreground)] hover:bg-[var(--hover-bg)] transition-colors"
                              >
                                <Trash2 className="w-4 h-4 text-[var(--muted-foreground)]" />
                                <span className="truncate">Limpiar Cache</span>
                              </button>
                                <button
                                  onClick={() => {
                                    setShowUserDropdown(false);
                                    setShowDeviceLinkModal(true);
                                  }}
                                  className="flex items-center gap-3 w-full px-4 py-2 text-sm text-[var(--foreground)] hover:bg-[var(--hover-bg)] transition-colors"
                                >
                                  <QrCode className="w-4 h-4 text-[var(--muted-foreground)]" />
                                  <span className="truncate">Vincular dispositivo</span>
                                </button>
                            </div>
                          </div>
                        </>,
                        document.body,
                      )}
                  </div>
                )}

                {/* Logout button - separate from dropdown */}
                <button
                  onClick={handleLogoutClick}
                  className="p-2 rounded-md hover:bg-red-100 dark:hover:bg-red-900/30 transition-colors"
                  title="Cerrar Sesión"
                >
                  <LogOut className="w-4 h-4 text-red-600 dark:text-red-400" />
                </button>
              </div>
            )}
            {/* Mobile scanner button (only visible on mobile) */}
            <Link
              href="/#verificarinventario"
              onClick={(event) => {
                if (pathname !== "/") return;
                event.preventDefault();
                window.location.hash = "#verificarinventario";
              }}
              className="lg:hidden p-2 rounded-md hover:bg-[var(--hover-bg)] transition-colors"
              title="Verificar inventario"
            >
              <ScanBarcode className="w-5 h-5 text-[var(--foreground)]" />
            </Link>
            {/* Notification icon for small screens (left of hamburger) */}
            <button
              onClick={() => {
                setShowNotifModal(true);
              }}
              className="relative p-2 rounded-md hover:bg-[var(--hover-bg)] transition-colors"
              title="Notificaciones"
            >
              <Bell className="w-5 h-5 text-[var(--foreground)]" />
              {(showPendingCompanyRequestsNotification ||
                hasNewClosingExtensions) && (
                <span className="absolute top-0 right-0 inline-flex w-2 h-2 bg-red-500 rounded-full transform translate-x-1 -translate-y-1" />
              )}
            </button>
            {/* Mobile scanner button (only visible on mobile) */}
            <Link
              href="/mobile-scan?rpn=t"
              className="lg:hidden p-2 rounded-md hover:bg-[var(--hover-bg)] transition-colors"
              title="Escanear"
            >
              <Camera className="w-5 h-5 text-[var(--foreground)]" />
            </Link>

            {/* Mobile hamburger menu button */}
            <button
              onClick={() => {
                setShowMobileMenu(!showMobileMenu);
                if (showMobileMenu) {
                  setShowMobileUserActions(false);
                }
              }}
              className="lg:hidden p-2 rounded-md hover:bg-[var(--hover-bg)] transition-colors"
              title="Menú"
            >
              {showMobileMenu ? (
                <X className="w-5 h-5 text-[var(--foreground)]" />
              ) : (
                <Menu className="w-5 h-5 text-[var(--foreground)]" />
              )}
            </button>

            {/* <ThemeToggle /> */}
          </div>
        </div>

        {showPatrioticTheme && (
          <div
            className="h-[10px] bg-[linear-gradient(to_bottom,#002b7f_0%,#002b7f_20%,#fff_20%,#fff_35%,#ce1126_35%,#ce1126_65%,#fff_65%,#fff_80%,#002b7f_80%,#002b7f_100%)]"
            aria-hidden="true"
          />
        )}

        {/* Mobile navigation menu */}
        {showMobileMenu && (
          <div className="lg:hidden border-t border-[var(--input-border)] bg-[var(--background)] p-4 ">
            {/* Main tabs - only show when NOT in fondo sections */}
            {!isFondoSection && !isRecetasSection && (
              <div className="grid grid-cols-2 gap-2">
                {orderedVisibleTabs.map((tab) => {
                  const IconComponent = tab.icon;
                  return (
                    <button
                      key={tab.id}
                      onClick={() => {
                        handleTabClick(tab.id);
                        setShowMobileMenu(false);
                      }}
                      className={`flex items-center gap-2 p-3 rounded-md text-sm transition-colors ${
                        activeTab === tab.id
                          ? "bg-[var(--accent)] text-[var(--accent-foreground)]"
                          : "text-[var(--muted-foreground)] hover:text-[var(--foreground)] hover:bg-[var(--hover-bg)]"
                      }`}
                    >
                      <IconComponent className="w-4 h-4" />
                      <span>{tab.name}</span>
                    </button>
                  );
                })}
              </div>
            )}

            {/* Mobile fondo general navigation */}
            {canShowFondoActions && (
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                {/* Agregar proveedor */}
                {canUseFondoAccounts && (
                  <button
                    onClick={() => {
                      safeWindow.location.hash("#agregarproveedor");
                      setShowMobileMenu(false);
                    }}
                    className={`flex items-center gap-2 p-3 rounded-md text-sm transition-colors ${
                      currentHash === "#agregarproveedor"
                        ? "bg-[var(--accent)] text-[var(--accent-foreground)]"
                        : "text-[var(--muted-foreground)] hover:text-[var(--foreground)] hover:bg-[var(--hover-bg)]"
                    }`}
                    title="Agregar proveedor"
                  >
                    <UserPlus className="w-4 h-4" />
                    <span>Agregar proveedor</span>
                  </button>
                )}

                {/* Fondo */}
                {canUseFondoAccounts && (
                  <button
                    onClick={() => {
                      safeWindow.location.hash("#fondogeneral");
                      setShowMobileMenu(false);
                    }}
                    className={`flex items-center gap-2 p-3 rounded-md text-sm transition-colors ${
                      currentHash === "#fondogeneral"
                        ? "bg-[var(--accent)] text-[var(--accent-foreground)]"
                        : "text-[var(--muted-foreground)] hover:text-[var(--foreground)] hover:bg-[var(--hover-bg)]"
                    }`}
                    title={fondoMenuLabel}
                  >
                    <Landmark className="w-4 h-4" />
                    <span>{fondoMenuLabel}</span>
                  </button>
                )}

                {/* Tiempos */}
                {canUseTiemposTucan && (
                  <button
                    onClick={() => {
                      safeWindow.location.hash(`#${TIEMPOS_TUCAN_TAB_ID}`);
                      setShowMobileMenu(false);
                    }}
                    className={`flex items-center gap-2 p-3 rounded-md text-sm transition-colors ${
                      currentHash === `#${TIEMPOS_TUCAN_TAB_ID}`
                        ? "bg-[var(--accent)] text-[var(--accent-foreground)]"
                        : "text-[var(--muted-foreground)] hover:text-[var(--foreground)] hover:bg-[var(--hover-bg)]"
                    }`}
                    title="Reporte Tiempos"
                  >
                    <Timer className="w-4 h-4" />
                    <span>Reporte Tiempos</span>
                  </button>
                )}

                {/* FC/NC */}
                {canManageFondoGeneral && (
                  <button
                    onClick={() => {
                      safeWindow.location.hash("#facturas");
                      setShowMobileMenu(false);
                    }}
                    className={`flex items-center gap-2 p-3 rounded-md text-sm transition-colors ${
                      currentHash === "#facturas"
                        ? "bg-[var(--accent)] text-[var(--accent-foreground)]"
                        : "text-[var(--muted-foreground)] hover:text-[var(--foreground)] hover:bg-[var(--hover-bg)]"
                    }`}
                    title="FC/NC"
                  >
                    <ReceiptText className="w-4 h-4" />
                    <span>FC/NC</span>
                  </button>
                )}

                {/* Reportes */}
                {isFondoPrivileged && (
                  <button
                    onClick={() => {
                      safeWindow.location.hash("#reportes");
                      setShowMobileMenu(false);
                    }}
                    className={`flex items-center gap-2 p-3 rounded-md text-sm transition-colors ${
                      currentHash === "#reportes"
                        ? "bg-[var(--accent)] text-[var(--accent-foreground)]"
                        : "text-[var(--muted-foreground)] hover:text-[var(--foreground)] hover:bg-[var(--hover-bg)]"
                    }`}
                    title="Reportes"
                  >
                    <ChartNoAxesCombined className="w-4 h-4" />
                    <span>Reportes</span>
                  </button>
                )}

                {/* Reportes SINPE */}
                {userPermissions.reportessinpe && (
                  <button
                    onClick={() => {
                      safeWindow.location.hash("#reportessinpe");
                      setShowMobileMenu(false);
                    }}
                    className={`flex items-center gap-2 p-3 rounded-md text-sm transition-colors ${
                      currentHash === "#reportessinpe"
                        ? "bg-[var(--accent)] text-[var(--accent-foreground)]"
                        : "text-[var(--muted-foreground)] hover:text-[var(--foreground)] hover:bg-[var(--hover-bg)]"
                    }`}
                    title="Reportes SINPE"
                  >
                    <ChartNoAxesCombined className="w-4 h-4" />
                    <span>Reportes SINPE</span>
                  </button>
                )}
                {canUseInternalDebts && (
                  <button
                    onClick={() => {
                      safeWindow.location.hash("#deudasinternas");
                      setShowMobileMenu(false);
                    }}
                    className={`flex items-center gap-2 p-3 rounded-md text-sm transition-colors ${
                      currentHash === "#deudasinternas"
                        ? "bg-[var(--accent)] text-[var(--accent-foreground)]"
                        : "text-[var(--muted-foreground)] hover:text-[var(--foreground)] hover:bg-[var(--hover-bg)]"
                    }`}
                    title="Deudas Internas"
                  >
                    <CircleDollarSign className="w-4 h-4" />
                    <span>Deudas Internas</span>
                  </button>
                )}

              </div>
            )}

            {/* Mobile recetas navigation */}
            {isRecetasSection && canUseRecetas && (
              <div className="grid grid-cols-2 gap-2">
                {/* Recetas */}
                <button
                  onClick={() => {
                    safeWindow.location.hash("#recetas");
                    setShowMobileMenu(false);
                  }}
                  className={`flex items-center gap-2 p-3 rounded-md text-sm transition-colors ${
                    currentHash === "#recetas"
                      ? "bg-[var(--accent)] text-[var(--accent-foreground)]"
                      : "text-[var(--muted-foreground)] hover:text-[var(--foreground)] hover:bg-[var(--hover-bg)]"
                  }`}
                  title="Recetas"
                >
                  <CookingPot className="w-4 h-4" />
                  <span>Recetas</span>
                </button>

                {/* Agregar producto (en mantenimiento) */}
                {canAgregarProducto && (
                  <button
                    onClick={() => {
                      safeWindow.location.hash("#agregarproducto");
                      setShowMobileMenu(false);
                    }}
                    className={`flex items-center gap-2 p-3 rounded-md text-sm transition-colors ${
                      currentHash === "#agregarproducto"
                        ? "bg-[var(--accent)] text-[var(--accent-foreground)]"
                        : "text-[var(--muted-foreground)] hover:text-[var(--foreground)] hover:bg-[var(--hover-bg)]"
                    }`}
                    title="Agregar producto"
                  >
                    <Plus className="w-4 h-4" />
                    <span>Agregar producto</span>
                  </button>
                )}
              </div>
            )}

            {/* Mobile user section */}
            {user && (
              <div className="mt-4 pt-4 border-t border-[var(--input-border)]">
                <div className="flex items-start justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => setShowMobileUserActions((current) => !current)}
                    className="flex flex-1 items-center justify-between gap-3 rounded-lg border border-[var(--input-border)] px-3 py-2 text-left hover:bg-[var(--hover-bg)] transition-colors"
                    title="Menú de usuario"
                    aria-expanded={showMobileUserActions}
                  >
                    <div className="flex gap-3 items-center">
                      <div
                        className="w-14 h-14 rounded-full flex items-center justify-center overflow-hidden"
                        style={{ backgroundColor: "var(--primary)" }}
                      >
                        {(user as any)?.photoUrl ? (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img
                            src={(user as any).photoUrl}
                            alt="avatar"
                            className="w-full h-full object-cover"
                          />
                        ) : (
                          <span className="text-sm font-semibold text-[var(--button-text)]">
                            {userInitials}
                          </span>
                        )}
                      </div>

                      <div className="flex flex-col">
                        <span className="font-medium text-[var(--foreground)]">
                          {user.name}
                        </span>
                        <div className="flex items-center gap-2 mt-1 text-xs text-[var(--muted-foreground)]">
                          {user?.role === "superadmin" ? (
                            <Star className="w-3 h-3 text-[var(--muted-foreground)]" />
                          ) : user?.role === "admin" ? (
                            <Shield className="w-3 h-3 text-[var(--muted-foreground)]" />
                          ) : (
                            <User className="w-3 h-3 text-[var(--muted-foreground)]" />
                          )}
                          <span>{roleLabel}</span>
                        </div>
                      </div>
                    </div>

                    <ChevronDown
                      className={`w-4 h-4 shrink-0 text-[var(--muted-foreground)] transition-transform ${
                        showMobileUserActions ? "rotate-180" : ""
                      }`}
                    />
                  </button>

                  <div className="flex items-center gap-2">
                    <button
                      onClick={() => {
                        setShowEditProfileModal(true);
                        setShowMobileMenu(false);
                      }}
                      className="p-2 rounded-md hover:bg-[var(--hover-bg)] transition-colors"
                      title="Editar Perfil"
                    >
                      <User className="w-4 h-4 text-[var(--muted-foreground)]" />
                    </button>

                    <button
                      onClick={() => {
                        setShowConfigModal(true);
                        setShowMobileMenu(false);
                      }}
                      className="p-2 rounded-md hover:bg-[var(--hover-bg)] transition-colors"
                      title="Configuración de Sesión"
                    >
                      <Settings className="w-4 h-4 text-[var(--muted-foreground)]" />
                    </button>
                    <button
                      onClick={() => {
                        setShowPasskeyManager(true);
                        setShowMobileMenu(false);
                      }}
                      className="p-2 rounded-md hover:bg-[var(--hover-bg)] transition-colors"
                      title="Mis passkeys"
                    >
                      <Fingerprint className="w-4 h-4 text-[var(--muted-foreground)]" />
                    </button>
                    <button
                      onClick={() => {
                        setShowMobileMenu(false);
                        handleLogoutClick();
                      }}
                      className="p-2 rounded-md hover:bg-red-100 dark:hover:bg-red-900/30 transition-colors"
                      title="Cerrar Sesión"
                    >
                      <LogOut className="w-4 h-4 text-red-600 dark:text-red-400" />
                    </button>
                  </div>
                </div>

                {showMobileUserActions && (
                  <div className="mt-4 flex flex-col rounded-lg border border-[var(--input-border)] overflow-hidden">
                  <button
                    onClick={() => {
                      setShowEditProfileModal(true);
                      setShowMobileMenu(false);
                      setShowMobileUserActions(false);
                    }}
                    className="flex items-center gap-3 w-full px-4 py-3 text-sm text-[var(--foreground)] hover:bg-[var(--hover-bg)] transition-colors"
                  >
                    <User className="w-4 h-4 text-[var(--muted-foreground)]" />
                    <span className="truncate">Editar Perfil</span>
                  </button>

                  <button
                    onClick={() => {
                      setShowConfigModal(true);
                      setShowMobileMenu(false);
                      setShowMobileUserActions(false);
                    }}
                    className="flex items-center gap-3 w-full px-4 py-3 text-sm text-[var(--foreground)] hover:bg-[var(--hover-bg)] transition-colors"
                  >
                    <Settings className="w-4 h-4 text-[var(--muted-foreground)]" />
                    <span className="truncate">Configuración de Sesión</span>
                  </button>

                  <button
                    onClick={() => {
                      setShowPasskeyManager(true);
                      setShowMobileMenu(false);
                      setShowMobileUserActions(false);
                    }}
                    className="flex items-center gap-3 w-full px-4 py-3 text-sm text-[var(--foreground)] hover:bg-[var(--hover-bg)] transition-colors"
                  >
                    <Fingerprint className="w-4 h-4 text-[var(--muted-foreground)]" />
                    <span className="truncate">Mis passkeys</span>
                  </button>

                  <button
                    onClick={() => {
                      setShowMobileMenu(false);
                      setShowMobileUserActions(false);
                      window.location.reload();
                    }}
                    className="flex items-center gap-3 w-full px-4 py-3 text-sm text-[var(--foreground)] hover:bg-[var(--hover-bg)] transition-colors"
                  >
                    <RefreshCw className="w-4 h-4 text-[var(--muted-foreground)]" />
                    <span className="truncate">Sincronizar</span>
                  </button>

                  <button
                    onClick={() => {
                      setShowMobileMenu(false);
                      setShowMobileUserActions(false);
                      const sessionKey = "timemaster_session";
                      const sessionValue = localStorage.getItem(sessionKey);
                      localStorage.clear();
                      if (sessionValue !== null) {
                        localStorage.setItem(sessionKey, sessionValue);
                      }
                      window.location.reload();
                    }}
                    className="flex items-center gap-3 w-full px-4 py-3 text-sm text-[var(--foreground)] hover:bg-[var(--hover-bg)] transition-colors"
                  >
                    <Trash2 className="w-4 h-4 text-[var(--muted-foreground)]" />
                    <span className="truncate">Limpiar Cache</span>
                  </button>

                  <button
                    onClick={() => {
                      setShowMobileMenu(false);
                      setShowMobileUserActions(false);
                      setShowDeviceLinkModal(true);
                    }}
                    className="flex items-center gap-3 w-full px-4 py-3 text-sm text-[var(--foreground)] hover:bg-[var(--hover-bg)] transition-colors"
                  >
                    <QrCode className="w-4 h-4 text-[var(--muted-foreground)]" />
                    <span className="truncate">Vincular dispositivo</span>
                  </button>
                  </div>
                )}
              </div>
            )}
          </div>
        )}
      </header>

      {/* Logout confirmation modal */}
      {showLogoutConfirm && (
        <div className="fixed inset-0 bg-black bg-opacity-50 z-50 flex items-center justify-center">
          <div className="bg-[var(--background)] rounded-lg p-6 w-96 max-w-[90vw]">
            <h3 className="text-lg font-semibold text-[var(--foreground)] mb-4">
              Confirmar Cierre de Sesión
            </h3>
            <p className="text-[var(--muted-foreground)] mb-6">
              ¿Estás seguro de que quieres cerrar tu sesión?
            </p>
            <div className="flex gap-3 justify-end">
              <button
                onClick={() => setShowLogoutConfirm(false)}
                className="px-4 py-2 text-[var(--foreground)] hover:bg-[var(--hover-bg)] rounded-md transition-colors"
              >
                Cancelar
              </button>
              <button
                onClick={handleConfirmLogout}
                className="px-4 py-2 bg-red-600 text-white rounded-md hover:bg-red-700 transition-colors"
              >
                Cerrar Sesión
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Notification modal (small screens) - now uses NotificationModal from modals folder */}
      {showNotifModal && (
        <NotificationModal
          isOpen={showNotifModal}
          onClose={() => setShowNotifModal(false)}
          onSolicitudesSeen={handleSolicitudesSeen}
          onClosingExtensionsSeen={handleClosingExtensionsSeen}
          onSave={async () => {
            // Default behaviour for now: just log the payload. You can replace with any action.
          }}
        />
      )}

      {/* Configuration Modal */}
      {showConfigModal && (
        <ConfigurationModal
          isOpen={showConfigModal}
          onClose={() => setShowConfigModal(false)}
          showSessionTimer={showSessionTimer}
          onToggleSessionTimer={setShowSessionTimer}
          showCalculator={showCalculator}
          onToggleCalculator={setShowCalculator}
          showCashCounterFloating={showCashCounterFloating}
          onToggleCashCounterFloating={setShowCashCounterFloating}
          showSupplierWeekInMenu={showSupplierWeekInMenu}
          onToggleSupplierWeekInMenu={setShowSupplierWeekInMenu}
          enableHomeMenuSortMobile={enableHomeMenuSortMobile}
          onToggleHomeMenuSortMobile={setEnableHomeMenuSortMobile}
          homeMenuColumns={homeMenuColumns}
          onChangeHomeMenuColumns={setHomeMenuColumns}
          onLogoutClick={handleLogoutClick}
        />
      )}

      {showEditProfileModal && (
        <EditProfileModal
          isOpen={showEditProfileModal}
          onClose={() => setShowEditProfileModal(false)}
        />
      )}
      {showDeviceLinkModal && (
        <DeviceLinkModal
          isOpen={showDeviceLinkModal}
          onClose={() => setShowDeviceLinkModal(false)}
        />
      )}
      {showPasskeyManager && (
        <PasskeyManagerModal
          isOpen={showPasskeyManager}
          onClose={() => setShowPasskeyManager(false)}
        />
      )}

      {canShowAdminSidebar && (
        <aside
          ref={adminSidebarRef}
          className={`hidden lg:flex fixed left-0 top-0 z-40 h-screen flex-col border-r border-[var(--input-border)] bg-[var(--background)] shadow-lg overflow-hidden ${
            isResizingAdminSidebar
              ? "transition-none"
              : "transition-[width] duration-300 ease-in-out"
          }`}
          style={{
            width: isAdminSidebarExpanded
              ? adminSidebarExpandedWidth
              : adminSidebarCollapsedWidth,
          }}
          onMouseEnter={() => setIsAdminSidebarHovered(true)}
          onMouseLeave={() => setIsAdminSidebarHovered(false)}
        >
          {/* Drag handle when expanded */}
          <div
            role="separator"
            aria-orientation="vertical"
            title="Arrastra para ensanchar el menú (desplegado)"
            className={`absolute right-0 top-0 h-full w-2 cursor-col-resize bg-transparent hover:bg-[var(--accent)]/10 ${
              isAdminSidebarExpanded
                ? "opacity-100"
                : "opacity-0 pointer-events-none"
            }`}
            onPointerDown={(event) => {
              if (event.button !== 0) return;
              if (!isAdminSidebarExpanded) return;

              event.preventDefault();
              setIsResizingAdminSidebar(true);

              const startX = event.clientX;
              const startWidth = clampNumber(
                adminSidebarExpandedWidth,
                MIN_ADMIN_SIDEBAR_EXPANDED_WIDTH,
                MAX_ADMIN_SIDEBAR_EXPANDED_WIDTH,
              );
              let latestWidth = startWidth;
              setAdminSidebarExpandedWidth(startWidth);

              const handlePointerMove = (moveEvent: PointerEvent) => {
                latestWidth = clampNumber(
                  startWidth + (moveEvent.clientX - startX),
                  MIN_ADMIN_SIDEBAR_EXPANDED_WIDTH,
                  MAX_ADMIN_SIDEBAR_EXPANDED_WIDTH,
                );
                applyLiveAdminSidebarWidth(latestWidth);
              };

              const handlePointerUp = () => {
                window.removeEventListener("pointermove", handlePointerMove);
                window.removeEventListener("pointerup", handlePointerUp);
                setIsResizingAdminSidebar(false);
                setAdminSidebarExpandedWidth(latestWidth);
                void setLayoutPref(
                  ADMIN_SIDEBAR_EXPANDED_WIDTH_PREF_KEY,
                  latestWidth,
                );
              };

              window.addEventListener("pointermove", handlePointerMove);
              window.addEventListener("pointerup", handlePointerUp, {
                once: true,
              });
            }}
          />

          {/* Drag handle when collapsed */}
          <div
            role="separator"
            aria-orientation="vertical"
            title="Arrastra para ensanchar el menú (contraído)"
            className={`absolute right-0 top-0 h-full w-2 cursor-col-resize bg-transparent hover:bg-[var(--accent)]/10 ${
              isAdminSidebarExpanded
                ? "opacity-0 pointer-events-none"
                : "opacity-100"
            }`}
            onPointerDown={(event) => {
              if (event.button !== 0) return;
              if (isAdminSidebarExpanded) return;

              event.preventDefault();
              setIsResizingAdminSidebar(true);

              const startX = event.clientX;
              const startWidth = clampNumber(
                adminSidebarCollapsedWidth,
                MIN_ADMIN_SIDEBAR_COLLAPSED_WIDTH,
                MAX_ADMIN_SIDEBAR_COLLAPSED_WIDTH,
              );
              let latestWidth = startWidth;
              setAdminSidebarCollapsedWidth(startWidth);

              const handlePointerMove = (moveEvent: PointerEvent) => {
                latestWidth = clampNumber(
                  startWidth + (moveEvent.clientX - startX),
                  MIN_ADMIN_SIDEBAR_COLLAPSED_WIDTH,
                  MAX_ADMIN_SIDEBAR_COLLAPSED_WIDTH,
                );
                applyLiveAdminSidebarWidth(latestWidth);
              };

              const handlePointerUp = () => {
                window.removeEventListener("pointermove", handlePointerMove);
                window.removeEventListener("pointerup", handlePointerUp);
                setIsResizingAdminSidebar(false);
                setAdminSidebarCollapsedWidth(latestWidth);
                void setLayoutPref(
                  ADMIN_SIDEBAR_COLLAPSED_WIDTH_PREF_KEY,
                  latestWidth,
                );
              };

              window.addEventListener("pointermove", handlePointerMove);
              window.addEventListener("pointerup", handlePointerUp, {
                once: true,
              });
            }}
          />
          <div className="px-3 py-3">
            <Link
              href="/#"
              onClick={(e) => {
                e.preventDefault();
                window.location.href = "/#";
              }}
              className={`flex items-center gap-3 rounded-2xl transition-all ${
                isAdminSidebarExpanded ? "justify-start" : "justify-center"
              }`}
            >
              <div className="flex h-14 w-14 flex-shrink-0 items-center justify-center overflow-hidden rounded-2xl">
                <Image
                  src={timeMasterLogoSource}
                  alt="Time Master"
                  width={56}
                  height={56}
                  className="h-full w-full object-cover"
                  priority
                />
              </div>

              <div
                className={`min-w-0 ${isAdminSidebarExpanded ? "block" : "hidden"}`}
              >
                <div className="text-[10px] uppercase tracking-[0.22em] text-[var(--muted-foreground)]">
                  Navegación
                </div>
                <div className="text-sm font-semibold text-[var(--foreground)]">
                  Menú lateral
                </div>
                <div className="text-xs text-[var(--muted-foreground)]">
                  Accesos rápidos del sistema
                </div>
              </div>
            </Link>
          </div>

          <div className="flex-1 overflow-y-auto overflow-x-hidden px-2 py-3">
            <div className="space-y-1">
              <DndContext
                sensors={sidebarSensors}
                collisionDetection={closestCenter}
                onDragEnd={({ active, over }) => {
                  setLastSidebarDragEndAt(Date.now());
                  if (!over || active.id === over.id) return;

                  const visibleIds = orderedVisibleTabs.map((tab) => tab.id);
                  const oldIndex = visibleIds.indexOf(
                    String(active.id) as ActiveTab,
                  );
                  const newIndex = visibleIds.indexOf(
                    String(over.id) as ActiveTab,
                  );
                  if (oldIndex < 0 || newIndex < 0) return;

                  const reorderedVisibleIds = arrayMove(
                    visibleIds,
                    oldIndex,
                    newIndex,
                  );
                  const visibleIdSet = new Set<string>(visibleIds);
                  const completeOrder = [
                    ...savedSidebarOrder,
                    ...allTabs
                      .map((tab) => tab.id)
                      .filter((id) => !savedSidebarOrder.includes(id)),
                  ];
                  let reorderedIndex = 0;
                  const nextOrder = completeOrder.map((id) =>
                    visibleIdSet.has(id)
                      ? reorderedVisibleIds[reorderedIndex++]
                      : id,
                  );

                  setSidebarOrderState({
                    userKey: sidebarOrderUserKey,
                    ids: nextOrder,
                  });
                  if (sidebarOrderUserKey) {
                    void setHomeSidebarOrder(
                      sidebarOrderUserKey,
                      nextOrder,
                    ).catch((error) => {
                      console.error("Error saving quick access order:", error);
                      showToast(
                        "No se pudo guardar el orden de accesos rápidos.",
                        "error",
                      );
                    });
                  }
                }}
              >
                <SortableContext
                  items={orderedVisibleTabs.map((tab) => tab.id)}
                  strategy={verticalListSortingStrategy}
                >
                  {orderedVisibleTabs.map((tab) => (
                    <SortableSidebarTab
                      key={tab.id}
                      tab={tab}
                      isActive={activeTab === tab.id}
                      isExpanded={isAdminSidebarExpanded}
                      reorderEnabled={enableHomeMenuSortMobile}
                      lastDragEndAt={lastSidebarDragEndAt}
                      onClick={() => handleTabClick(tab.id)}
                    />
                  ))}
                </SortableContext>
              </DndContext>

              {isAdminSidebarExpanded && (
                <button
                  type="button"
                  onClick={handleLogoutClick}
                  className="group flex w-full items-center gap-3 rounded-xl px-3 py-3 text-left text-red-600 transition-colors hover:bg-red-100 dark:text-red-400 dark:hover:bg-red-900/30"
                  title="Cerrar sesión"
                >
                  <div className="flex h-9 w-9 flex-shrink-0 items-center justify-center">
                    <LogOut className="h-4 w-4" />
                  </div>

                  <div className="min-w-0 flex-1">
                    <div className="truncate text-sm font-medium">
                      Cerrar sesión
                    </div>
                    <div className="truncate text-xs text-[var(--muted-foreground)]">
                      Salir de la cuenta
                    </div>
                  </div>
                </button>
              )}
            </div>
          </div>

          <div className="p-2">
            <button
              type="button"
              onClick={() => {
                setIsAdminSidebarHovered(false);
                setShowAdminSidebar((prev) => !prev);
              }}
              className="flex h-10 w-full items-center justify-center rounded-xl text-[var(--foreground)] transition-colors hover:bg-[var(--hover-bg)]"
              title={showAdminSidebar ? "Colapsar menú" : "Expandir menú"}
            >
              <ChevronDown
                className={`w-5 h-5 transition-transform ${
                  showAdminSidebar ? "rotate-180" : "-rotate-90"
                }`}
              />
            </button>
          </div>
        </aside>
      )}

      {/* FloatingSessionTimer */}
      <FloatingSessionTimer
        visible={showSessionTimer}
        onToggleVisibility={() => setShowSessionTimer(false)}
        avoidOverlap={activeTab === "cashcounter"}
        sideOffsetClass={activeTab === "cashcounter" ? "right-6" : undefined}
        bottomOffsetClass={
          activeTab === "cashcounter" ? "bottom-10 md:bottom-12" : undefined
        }
      />

      {/* Global Calculator Modal */}
      {showCalculatorModal && (
        <CalculatorModal
          isOpen={showCalculatorModal}
          onClose={() => setShowCalculatorModal(false)}
        />
      )}

      {/* Global Cash Counter Modal */}
      {showCashCounterModal && (
        <CashCounterModal
          isOpen={showCashCounterModal}
          requestedAccountId={cashCounterAccountId}
          onClose={() => {
            setShowCashCounterModal(false);
            setCashCounterAccountId(undefined);
          }}
        />
      )}
    </>
  );
}
