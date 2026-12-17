"use client";
import Image from "next/image";
import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  DndContext,
  KeyboardSensor,
  PointerSensor,
  TouchSensor,
  closestCenter,
  useSensor,
  useSensors,
} from "@dnd-kit/core";
import {
  SortableContext,
  arrayMove,
  rectSortingStrategy,
  sortableKeyboardCoordinates,
  useSortable,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import {
  Scan,
  ScanBarcode,
  Calculator,
  Languages,
  FileCode,
  Banknote,
  Clock,
  Truck,
  Settings,
  History,
  Users,
  Star,
  Plus,
  ArrowRight,
  Landmark,
  Timer,
  BriefcaseBusiness,
  CookingPot,
  BadgeDollarSign,
  ChartNoAxesCombined,
  CircleDollarSign,
  ClipboardPenLine,
  NotebookPen,
  LayoutGrid,
} from "lucide-react";
import AnimatedStickman from "../ui/AnimatedStickman";
import { User, UserPermissions } from "../../types/firestore";
import { normalizeUserPermissions } from "../../utils/permissions";
import { useProviders } from "../../hooks/useProviders";
import { useControlPedido } from "../../hooks/useControlPedido";
import { MovimientosFondosService } from "../../services/movimientos-fondos";
import { EmpresasService } from "../../services/empresas";
import { getMenuCardTheme } from "../../config/menu-themes";
import type { ControlPedidoEntry } from "../../services/controlpedido";
import {
  addDays,
  dateToKey,
  visitDayFromDate,
  weekStartKeyFromDateKey,
} from "../../utils/dateKey";
import { SupplierWeekSection } from "../business/SupplierWeekSection";
import {
  getAccessibleHomeMenuFavoriteOptions,
  HomeMenuFavoriteOption,
  HomeMenuFavoriteGroup,
} from "./homeMenuFavoritesCatalog";
import {
  addHomeMenuFavorite,
  getHomeMenuFavorites,
  getHomeMenuOrder,
  removeHomeMenuFavorite,
  setHomeMenuOrder,
} from "../../services/homeMenuFavoritesDb";
import { useNetworkStatus } from "../../hooks/useNetworkStatus";
import { INTERNET_REQUIRED_HASHES } from "../OfflineStatusOverlay";
import { useTimeMasterLogoSource } from "@/components/celebraciones";

const MAINTENANCE_TAB_STORAGE_KEY = "timemaster:maintenance-active-tab";
const MAINTENANCE_TAB_EVENT = "timemaster:maintenance-tab-change";

const HOME_GREETINGS = [
  "Todo lo que necesitas, aquí",
  "Tu negocio, simplificado",
  "Gestiona. Controla. Crece.",
  "La información que importa",
  "Decisiones más rápidas",
  "Trabaja de forma inteligente",
] as const;

const menuItems = [
  {
    id: "scanner",
    name: "Escáner",
    icon: Scan,
    description: "Escanear códigos de barras",
    permission: "scanner" as keyof UserPermissions,
  },
  {
    id: "verificarInventario",
    name: "Verificar Inventario",
    icon: ScanBarcode,
    description: "Cargar y verificar inventario",
    permission: "scanner" as keyof UserPermissions,
    desktopOnly: true,
  },
  {
    id: "calculator",
    name: "Calculadora",
    icon: Calculator,
    description: "Calcular precios con descuentos",
    permission: "calculator" as keyof UserPermissions,
  },
  {
    id: "converter",
    name: "Conversor",
    icon: Languages,
    description: "Convertir y transformar texto",
    permission: "converter" as keyof UserPermissions,
  },
  {
    id: "xml",
    name: "XML",
    icon: FileCode,
    description: "Cargar archivos XML",
    permission: "xml" as keyof UserPermissions,
  },
  {
    id: "cashcounter",
    name: "Contador Efectivo",
    icon: Landmark,
    description: "Contar billetes y monedas (CRC/USD)",
    permission: "cashcounter" as keyof UserPermissions,
  },
  {
    id: "fondogeneral",
    name: "Fondo General",
    icon: Banknote,
    description: "Administrar el fondo general",
    permission: "fondogeneral" as keyof UserPermissions,
  },
  {
    id: "planimetria",
    name: "Planimetría",
    icon: LayoutGrid,
    description: "Consulta y gestión de zonas, categorías y productos mínimos",
    permission: "planimetria" as keyof UserPermissions,
  },
  {
    id: "timingcontrol",
    name: "Control Tiempos",
    icon: Timer,
    description: "Registro de venta de tiempos",
    permission: "timingcontrol" as keyof UserPermissions,
  },
  {
    id: "controlhorario",
    name: "Control Horario",
    icon: BriefcaseBusiness,
    description: "Registro de horarios de trabajo",
    permission: "controlhorario" as keyof UserPermissions,
  },
  {
    id: "empleados",
    name: "Colaboradores",
    icon: Users,
    description: "Información de colaboradores",
    permission: "empleados" as keyof UserPermissions,
  },
  {
    id: "funciones",
    name: "Funciones",
    icon: Clock,
    description: "Ver funciones por empresa",
    permission: "notificaciones" as keyof UserPermissions,
  },
  {
    id: "recetas",
    name: "Recetas",
    icon: CookingPot,
    description: "Crear y editar recetas",
    permission: "recetas" as keyof UserPermissions,
  },
  {
    id: "calculohorasprecios",
    name: "Cálculo Horas Precios",
    icon: BadgeDollarSign,
    description: "Cálculo de horas y precios (planilla)",
    permission: "calculohorasprecios" as keyof UserPermissions,
  },
  {
    id: "supplierorders",
    name: "Órdenes Proveedor",
    icon: Truck,
    description: "Gestión de órdenes de proveedores",
    permission: "supplierorders" as keyof UserPermissions,
  },
  {
    id: "reportessinpe",
    name: "Reportes SINPE",
    icon: ChartNoAxesCombined,
    description: "Generar reportes de transacciones SINPE",
    permission: "reportessinpe" as keyof UserPermissions,
  },
  {
    id: "deudasinternas",
    name: "Deudas Internas",
    icon: CircleDollarSign,
    description: "Administrar deudas entre empresas y personas",
    permission: "deudasInternas" as keyof UserPermissions,
  },
  {
    id: "scanhistory",
    name: "Historial de Escaneos",
    icon: History,
    description: "Ver historial completo de escaneos",
    permission: "scanhistory" as keyof UserPermissions,
  },
  {
    id: "solicitud",
    name: "Solicitud",
    icon: ClipboardPenLine,
    description: "Solicitudes y trámites",
    permission: "solicitud" as keyof UserPermissions,
  },
  {
    id: "registroTucan",
    name: "Registro Tucan",
    icon: ClipboardPenLine,
    description: "Registro Tucan",
    permission: "registroTucan" as keyof UserPermissions,
  },
  {
    id: "registroTiempos",
    name: "Registro Tiempos",
    icon: ClipboardPenLine,
    description: "Registro Tiempos",
    permission: "registroTiempos" as keyof UserPermissions,
  },
  {
    id: "anotaciones",
    name: "Anotaciones",
    icon: NotebookPen,
    description: "En mantenimiento",
    permission: "anotaciones" as keyof UserPermissions,
  },
  {
    id: "edit",
    name: "Mantenimiento",
    icon: Settings,
    description: "Gestión y mantenimiento del sistema",
    permission: "mantenimiento" as keyof UserPermissions,
  },
];

interface HomeMenuProps {
  currentUser?: User | null;
}

function arraysEqual(a: string[], b: string[]) {
  if (a === b) return true;
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}

function SortableHomeMenuCard({
  id,
  onClick,
  lastDragEndAt,
  className,
  style,
  children,
  disabled = false,
}: {
  id: string;
  onClick: () => void;
  lastDragEndAt: number;
  className: string;
  style?: React.CSSProperties;
  children: React.ReactNode;
  disabled?: boolean;
}) {
  const {
    attributes,
    listeners,
    setNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({ id });

  const mergedStyle: React.CSSProperties = {
    ...style,
    transform: CSS.Transform.toString(transform),
    transition,
    opacity: isDragging ? 0.9 : undefined,
    touchAction: "none",
  };

  return (
    <button
      ref={setNodeRef}
      type="button"
      disabled={disabled}
      onClick={() => {
        if (isDragging) return;
        if (lastDragEndAt && Date.now() - lastDragEndAt < 250) return;
        onClick();
      }}
      className={className}
      style={mergedStyle}
      {...attributes}
      {...listeners}
    >
      {children}
    </button>
  );
}

export default function HomeMenu({ currentUser }: HomeMenuProps) {
  const { isOnline } = useNetworkStatus();
  const timeMasterLogoSource = useTimeMasterLogoSource();
  const [homeGreeting, setHomeGreeting] = useState<string>(HOME_GREETINGS[0]);
  const [hovered, setHovered] = useState(false);
  const [clickCount, setClickCount] = useState(0);
  const [showStickman, setShowStickman] = useState(false);
  const [showSupplierWeekInMenu, setShowSupplierWeekInMenu] = useState(true);
  const [enableHomeMenuSortMobile, setEnableHomeMenuSortMobile] =
    useState(false);
  const [homeMenuColumns, setHomeMenuColumns] = useState(0);
  const [showFavoritesView, setShowFavoritesView] = useState(false);
  const [isDesktopViewport, setIsDesktopViewport] = useState(false);
  const [favoritesPreferenceHydrated, setFavoritesPreferenceHydrated] =
    useState(false);
  const [favoriteMenuIds, setFavoriteMenuIds] = useState<string[]>([]);
  const [showAddFavoriteModal, setShowAddFavoriteModal] = useState(false);
  const [favoritesLoading, setFavoritesLoading] = useState(false);
  const [currentHash, setCurrentHash] = useState("");
  const [supplierWeekAnchorKey, setSupplierWeekAnchorKey] = useState<number>(
    () => dateToKey(new Date()),
  );
  const [selectedCreateDateKey, setSelectedCreateDateKey] = useState<
    number | null
  >(null);
  const [selectedProviderCode, setSelectedProviderCode] = useState<string>("");
  const [selectedReceiveDateKey, setSelectedReceiveDateKey] = useState<
    number | null
  >(null);
  const [orderAmount, setOrderAmount] = useState<string>("");
  const [orderSaving, setOrderSaving] = useState(false);
  const [fondoGeneralBalanceCRC, setFondoGeneralBalanceCRC] = useState<
    number | null
  >(null);

  const fireworksRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setHomeGreeting(
      HOME_GREETINGS[Math.floor(Math.random() * HOME_GREETINGS.length)],
    );
  }, []);

  useEffect(() => {
    if (typeof window.matchMedia !== "function") return;

    const desktopQuery = window.matchMedia("(min-width: 1024px)");
    const syncDesktopViewport = () => setIsDesktopViewport(desktopQuery.matches);

    syncDesktopViewport();
    desktopQuery.addEventListener("change", syncDesktopViewport);
    return () =>
      desktopQuery.removeEventListener("change", syncDesktopViewport);
  }, []);

  // Resolve user permissions once for reuse. Memoized so the values derived from
  // it below keep stable identities across renders; otherwise `visibleMenuItems`
  // would be a new array every render and silently invalidate the `useMemo`s and
  // the auto-sync `useEffect` that depend on it (React Compiler is not enabled).
  const resolvedPermissions: UserPermissions | null = useMemo(() => {
    if (!currentUser) return null;
    return normalizeUserPermissions(
      currentUser.permissions,
      currentUser.role || "user",
    );
  }, [currentUser]);

  const hasAnyFondoAccountAccess = useMemo(
    () =>
      Boolean(
        resolvedPermissions?.fondogeneral ||
          resolvedPermissions?.fondogeneralBCR ||
          resolvedPermissions?.fondogeneralBN ||
          resolvedPermissions?.fondogeneralBAC ||
          resolvedPermissions?.cajaNegra ||
          resolvedPermissions?.tucan ||
          resolvedPermissions?.tiempos ||
          resolvedPermissions?.reportetiempos,
      ),
    [resolvedPermissions],
  );

  // Filter menu items based on user permissions
  const visibleMenuItems = useMemo((): typeof menuItems => {
    if (!currentUser || !resolvedPermissions) {
      // If no user is logged in, show no items for security
      return [];
    }

    return menuItems.filter((item) => {
      if (item.id === "verificarInventario") {
        return (
          currentUser.role !== "admin" && currentUser.role !== "superadmin"
        );
      }
      if (item.id === "fondogeneral") return hasAnyFondoAccountAccess;
      return resolvedPermissions[item.permission] === true;
    });
  }, [currentUser, resolvedPermissions, hasAnyFondoAccountAccess]);

  const responsiveVisibleMenuItems = useMemo(
    () =>
      visibleMenuItems.filter(
        (item) => !item.desktopOnly || isDesktopViewport,
      ),
    [visibleMenuItems, isDesktopViewport],
  );

  const homeMenuUserKey = useMemo(() => {
    if (!currentUser) return null;
    return (currentUser.id || currentUser.email || "anonymous").trim();
  }, [currentUser]);

  const [savedMenuOrder, setSavedMenuOrder] = useState<string[]>([]);

  // Preference: allow HomeMenu reordering on mobile
  useEffect(() => {
    if (typeof window === "undefined") return;

    const readPreference = () => {
      const savedPreference = localStorage.getItem(
        "enable-home-menu-sort-mobile",
      );
      setEnableHomeMenuSortMobile(savedPreference === "true");
    };

    readPreference();
    const handleStorage = (e: StorageEvent) => {
      if (e.key === "enable-home-menu-sort-mobile") readPreference();
    };

    const handlePrefChange = (e: Event) => {
      const key = (e as CustomEvent)?.detail?.key;
      if (key === "enable-home-menu-sort-mobile") readPreference();
    };

    window.addEventListener("storage", handleStorage);
    window.addEventListener("timemaster:preference-change", handlePrefChange);
    return () => {
      window.removeEventListener("storage", handleStorage);
      window.removeEventListener(
        "timemaster:preference-change",
        handlePrefChange,
      );
    };
  }, []);

  useEffect(() => {
    if (typeof window === "undefined") return;

    const readColumns = () => {
      const savedColumns = Number(
        localStorage.getItem("home-menu-columns"),
      );
      setHomeMenuColumns(
        Number.isInteger(savedColumns) && savedColumns >= 0 && savedColumns <= 10
          ? savedColumns
          : 0,
      );
    };

    readColumns();
    const handleStorage = (event: StorageEvent) => {
      if (event.key === "home-menu-columns") readColumns();
    };
    const handlePreferenceChange = (event: Event) => {
      if (
        (event as CustomEvent)?.detail?.key === "home-menu-columns"
      ) {
        readColumns();
      }
    };

    window.addEventListener("storage", handleStorage);
    window.addEventListener(
      "timemaster:preference-change",
      handlePreferenceChange,
    );
    return () => {
      window.removeEventListener("storage", handleStorage);
      window.removeEventListener(
        "timemaster:preference-change",
        handlePreferenceChange,
      );
    };
  }, []);

  // Guardar preferencia de vista favoritos del HomeMenu
  useEffect(() => {
    if (typeof window !== "undefined") {
      if (!favoritesPreferenceHydrated) return;

      localStorage.setItem(
        "timemaster:home-menu-show-favorites",
        showFavoritesView.toString(),
      );

      window.dispatchEvent(
        new CustomEvent("timemaster:preference-change", {
          detail: { key: "timemaster:home-menu-show-favorites" },
        }),
      );
    }
  }, [showFavoritesView, favoritesPreferenceHydrated]);

  // Cargar preferencia para vista de favoritos en HomeMenu
  useEffect(() => {
    if (typeof window !== "undefined") {
      const savedPreference = localStorage.getItem(
        "timemaster:home-menu-show-favorites",
      );
      setShowFavoritesView(savedPreference === "true");
      setFavoritesPreferenceHydrated(true);
    }
  }, []);

  useEffect(() => {
    if (typeof window === "undefined") return;

    const readFavoritesViewPreference = () => {
      const savedPreference = localStorage.getItem(
        "timemaster:home-menu-show-favorites",
      );
      setShowFavoritesView(savedPreference === "true");
    };

    const handleStorage = (e: StorageEvent) => {
      if (e.key === "timemaster:home-menu-show-favorites") {
        readFavoritesViewPreference();
      }
    };

    const handlePrefChange = (e: Event) => {
      const key = (e as CustomEvent)?.detail?.key;
      if (key === "timemaster:home-menu-show-favorites") {
        readFavoritesViewPreference();
      }
    };

    window.addEventListener("storage", handleStorage);
    window.addEventListener("timemaster:preference-change", handlePrefChange);

    return () => {
      window.removeEventListener("storage", handleStorage);
      window.removeEventListener(
        "timemaster:preference-change",
        handlePrefChange,
      );
    };
  }, []);

  const accessibleFavoriteOptions = useMemo(
    () => getAccessibleHomeMenuFavoriteOptions(currentUser),
    [currentUser],
  );

  const accessibleFavoriteOptionsById = useMemo(() => {
    return new Map(
      accessibleFavoriteOptions.map((item) => [item.id, item] as const),
    );
  }, [accessibleFavoriteOptions]);

  const favoriteMenuItems = useMemo(() => {
    return favoriteMenuIds
      .map((id) => accessibleFavoriteOptionsById.get(id))
      .filter(Boolean) as HomeMenuFavoriteOption[];
  }, [favoriteMenuIds, accessibleFavoriteOptionsById]);

  const favoriteGroupOrder: HomeMenuFavoriteGroup[] = [
    "Herramientas",
    "Recetas",
    "Fondo General",
    "Mantenimiento",
  ];

  const favoriteOptionsByGroup = useMemo(() => {
    return favoriteGroupOrder.reduce(
      (acc, group) => {
        acc[group] = accessibleFavoriteOptions.filter(
          (item) => item.group === group,
        );
        return acc;
      },
      {} as Record<HomeMenuFavoriteGroup, HomeMenuFavoriteOption[]>,
    );
  }, [accessibleFavoriteOptions]);

  useEffect(() => {
    if (!homeMenuUserKey) {
      setFavoriteMenuIds([]);
      return;
    }

    let cancelled = false;
    setFavoritesLoading(true);

    const loadFavorites = async () => {
      try {
        const ids = await getHomeMenuFavorites(homeMenuUserKey);
        if (!cancelled) {
          setFavoriteMenuIds(ids);
        }
      } catch (error) {
        console.error("Error loading HomeMenu favorites:", error);
        if (!cancelled) {
          setFavoriteMenuIds([]);
        }
      } finally {
        if (!cancelled) {
          setFavoritesLoading(false);
        }
      }
    };

    void loadFavorites();

    return () => {
      cancelled = true;
    };
  }, [homeMenuUserKey]);

  useEffect(() => {
    if (typeof window === "undefined") return;
    if (!homeMenuUserKey) {
      setSavedMenuOrder([]);
      return;
    }

    let cancelled = false;
    const loadOrder = async () => {
      try {
        let order = await getHomeMenuOrder(homeMenuUserKey);

        // Migración única: el orden solía guardarse en localStorage.
        if (order.length === 0) {
          try {
            const legacyStorageKey = `timemaster:home-menu-order:${homeMenuUserKey}`;
            const legacyRaw = localStorage.getItem(legacyStorageKey);
            if (legacyRaw) {
              const parsed = JSON.parse(legacyRaw);
              if (Array.isArray(parsed)) {
                order = parsed.filter((v) => typeof v === "string");
                await setHomeMenuOrder(homeMenuUserKey, order);
                localStorage.removeItem(legacyStorageKey);
              }
            }
          } catch {
            // ignore
          }
        }

        if (!cancelled) setSavedMenuOrder(order);
      } catch (error) {
        console.error("Error loading HomeMenu order:", error);
        if (!cancelled) setSavedMenuOrder([]);
      }
    };

    void loadOrder();
    return () => {
      cancelled = true;
    };
  }, [homeMenuUserKey]);

  useEffect(() => {
    if (typeof window === "undefined") return;
    if (!homeMenuUserKey) {
      setFavoriteMenuIds([]);
      return;
    }

    try {
      const raw = localStorage.getItem(homeMenuUserKey);
      if (!raw) {
        setFavoriteMenuIds([]);
        return;
      }

      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        setFavoriteMenuIds(parsed.filter((v) => typeof v === "string"));
      } else {
        setFavoriteMenuIds([]);
      }
    } catch {
      setFavoriteMenuIds([]);
    }
  }, [homeMenuUserKey]);

  const orderedVisibleMenuItemIds = useMemo(() => {
    const currentIds = visibleMenuItems.map((item) => item.id);
    if (currentIds.length === 0) return [];

    const saved = savedMenuOrder.filter((id) => currentIds.includes(id));
    const missing = currentIds.filter((id) => !saved.includes(id));
    return [...saved, ...missing];
  }, [visibleMenuItems, savedMenuOrder]);

  // If new menu items appear, append them and persist for next reload.
  useEffect(() => {
    if (typeof window === "undefined") return;
    if (!homeMenuUserKey) return;
    if (orderedVisibleMenuItemIds.length === 0) return;

    // Only auto-sync when there's already a saved order (avoid writing defaults).
    if (savedMenuOrder.length === 0) return;
    if (arraysEqual(orderedVisibleMenuItemIds, savedMenuOrder)) return;

    setSavedMenuOrder(orderedVisibleMenuItemIds);
    void setHomeMenuOrder(homeMenuUserKey, orderedVisibleMenuItemIds).catch(
      () => {
        // ignore
      },
    );
  }, [homeMenuUserKey, orderedVisibleMenuItemIds, savedMenuOrder]);

  const orderedVisibleMenuItems = useMemo(() => {
    const byId = new Map(
      visibleMenuItems.map((item) => [item.id, item] as const),
    );
    return orderedVisibleMenuItemIds
      .map((id) => byId.get(id))
      .filter(Boolean) as typeof visibleMenuItems;
  }, [visibleMenuItems, orderedVisibleMenuItemIds]);

  const favoriteVisibleMenuItems = useMemo(() => {
    if (favoriteMenuIds.length === 0) return [];
    const byId = new Map(
      visibleMenuItems.map((item) => [item.id, item] as const),
    );
    return favoriteMenuIds
      .map((id) => byId.get(id))
      .filter(Boolean) as typeof visibleMenuItems;
  }, [favoriteMenuIds, visibleMenuItems]);

  const displayedMenuItems = (
    showFavoritesView ? favoriteVisibleMenuItems : orderedVisibleMenuItems
  ).filter((item) => !item.desktopOnly || isDesktopViewport);
  const reorderEnabled = enableHomeMenuSortMobile;

  const sensors = useSensors(
    useSensor(PointerSensor, {
      activationConstraint: {
        distance: 50,
      },
    }),
    useSensor(KeyboardSensor, {
      coordinateGetter: sortableKeyboardCoordinates,
    }),
    useSensor(TouchSensor, {
      activationConstraint: {
        delay: 200,
        tolerance: 8,
      },
    }),
  );

  const [lastDragEndAt, setLastDragEndAt] = useState(0);

  const hasSupplierWeekPermission = Boolean(
    resolvedPermissions?.supplierorders || resolvedPermissions?.fondogeneral,
  );
  const isSupplierWeekRoute = currentHash === "#SupplierWeek";
  const shouldShowSupplierWeekCard =
    hasSupplierWeekPermission &&
    (!showFavoritesView || isSupplierWeekRoute) &&
    (isSupplierWeekRoute || showSupplierWeekInMenu);
  const showOnlySupplierWeek = isSupplierWeekRoute && hasSupplierWeekPermission;
  const showExpandedSupplierWeek =
    hasSupplierWeekPermission && isSupplierWeekRoute;

  const canChangeSupplierWeekCompany =
    currentUser?.role === "admin" || currentUser?.role === "superadmin";

  const assignedCompanyForProviders = (currentUser?.ownercompanie || "").trim();
  const [supplierWeekCompanySelection, setSupplierWeekCompanySelection] =
    useState<string>(() => assignedCompanyForProviders);
  const [supplierWeekCompany, setSupplierWeekCompany] = useState<string>(
    () => assignedCompanyForProviders,
  );
  const [supplierWeekCompanyOptions, setSupplierWeekCompanyOptions] = useState<
    Array<{ label: string; value: string }>
  >([]);
  const [
    supplierWeekCompanyOptionsLoading,
    setSupplierWeekCompanyOptionsLoading,
  ] = useState(false);

  // When the supplier week card is shown in the Home menu, it must always reflect the current week.
  useEffect(() => {
    if (showSupplierWeekInMenu && !isSupplierWeekRoute) {
      setSupplierWeekAnchorKey(dateToKey(new Date()));
    }
  }, [showSupplierWeekInMenu, isSupplierWeekRoute]);

  useEffect(() => {
    if (typeof window === "undefined") return;

    const updateHash = () => setCurrentHash(window.location.hash || "");
    updateHash();
    window.addEventListener("hashchange", updateHash);
    return () => window.removeEventListener("hashchange", updateHash);
  }, []);

  useEffect(() => {
    if (typeof window === "undefined") return;

    const readPreference = () => {
      const savedPreference = localStorage.getItem("show-supplier-week-menu");
      setShowSupplierWeekInMenu(
        savedPreference === null ? true : savedPreference === "true",
      );
    };

    readPreference();
    const handleStorage = (e: StorageEvent) => {
      if (e.key === "show-supplier-week-menu") readPreference();
    };

    const handlePrefChange = (e: Event) => {
      const key = (e as CustomEvent)?.detail?.key;
      if (key === "show-supplier-week-menu") readPreference();
    };

    window.addEventListener("storage", handleStorage);
    window.addEventListener("timemaster:preference-change", handlePrefChange);
    return () => {
      window.removeEventListener("storage", handleStorage);
      window.removeEventListener(
        "timemaster:preference-change",
        handlePrefChange,
      );
    };
  }, []);

  useEffect(() => {
    // Mantener la empresa sincronizada con la asignada al usuario.
    // - rol user: forzar siempre a su empresa
    // - otros roles: si no hay selección aún, usar la asignada como default
    if (!currentUser) return;
    if (currentUser.role === "user") {
      setSupplierWeekCompanySelection(assignedCompanyForProviders);
      setSupplierWeekCompany(assignedCompanyForProviders);
      return;
    }
    setSupplierWeekCompanySelection((prev) =>
      prev ? prev : assignedCompanyForProviders,
    );
    setSupplierWeekCompany((prev) =>
      prev ? prev : assignedCompanyForProviders,
    );
  }, [currentUser, assignedCompanyForProviders]);

  useEffect(() => {
    // Cargar opciones de empresas para selector (solo admin/superadmin)
    // Nota: solo se necesita en la ruta (no en el card del menú).
    if (!isSupplierWeekRoute) return;
    if (!showExpandedSupplierWeek) return;
    if (!canChangeSupplierWeekCompany) return;
    if (!currentUser) return;

    let cancelled = false;
    const load = async () => {
      setSupplierWeekCompanyOptionsLoading(true);
      try {
        const allEmpresas = await EmpresasService.getAllEmpresas();

        let owned: typeof allEmpresas = [];
        if (currentUser.role === "superadmin") {
          owned = allEmpresas || [];
        } else {
          const resolvedOwnerId =
            currentUser.ownerId ||
            (currentUser.eliminate === false ? currentUser.id : "") ||
            "";

          owned = (allEmpresas || []).filter((e: any) => {
            if (!e) return false;
            const ownerId = e.ownerId || "";

            const ownerIdMatch =
              ownerId && String(ownerId) === String(resolvedOwnerId);

            const name = e.name || "";
            const ubicacion = e.ubicacion || "";
            const ownerCompanieMatch =
              currentUser.ownercompanie &&
              (String(name) === String(currentUser.ownercompanie) ||
                String(ubicacion) === String(currentUser.ownercompanie));

            return !!ownerIdMatch || !!ownerCompanieMatch;
          });
        }

        const mapped = (owned || [])
          .map((e: any) => {
            const label = e.name || e.ubicacion || e.id || "Empresa";
            const value = e.ubicacion || e.name || e.id || "";
            return { label: String(label), value: String(value) };
          })
          .filter((x) => x.value.trim().length > 0)
          .sort((a, b) =>
            a.label.localeCompare(b.label, "es", { sensitivity: "base" }),
          );

        if (cancelled) return;
        setSupplierWeekCompanyOptions(mapped);

        // Si aún no hay empresa seleccionada, resolver la asignada al value disponible
        setSupplierWeekCompanySelection((prev) => {
          if (prev && prev.trim()) return prev;
          const assignedStr = String(assignedCompanyForProviders || "").trim();
          if (!assignedStr) return "";
          const assignedLower = assignedStr.toLowerCase();
          const resolved = mapped.find((m) => {
            const mv = String(m.value || "").toLowerCase();
            const ml = String(m.label || "").toLowerCase();
            return (
              mv === assignedLower ||
              ml === assignedLower ||
              ml.includes(assignedLower) ||
              assignedLower.includes(mv)
            );
          });
          return resolved ? String(resolved.value) : assignedStr;
        });

        setSupplierWeekCompany((prev) => {
          if (prev && prev.trim()) return prev;
          const assignedStr = String(assignedCompanyForProviders || "").trim();
          if (!assignedStr) return "";
          const assignedLower = assignedStr.toLowerCase();
          const resolved = mapped.find((m) => {
            const mv = String(m.value || "").toLowerCase();
            const ml = String(m.label || "").toLowerCase();
            return (
              mv === assignedLower ||
              ml === assignedLower ||
              ml.includes(assignedLower) ||
              assignedLower.includes(mv)
            );
          });
          return resolved ? String(resolved.value) : assignedStr;
        });
      } catch (err) {
        console.error("Error loading empresas for SupplierWeek selector:", err);
        if (!cancelled) setSupplierWeekCompanyOptions([]);
      } finally {
        if (!cancelled) setSupplierWeekCompanyOptionsLoading(false);
      }
    };

    void load();
    return () => {
      cancelled = true;
    };
  }, [
    showExpandedSupplierWeek,
    canChangeSupplierWeekCompany,
    currentUser,
    assignedCompanyForProviders,
    isSupplierWeekRoute,
  ]);

  const companyForProviders = supplierWeekCompany;
  const {
    providers: weeklyProviders,
    loading: weeklyProvidersLoading,
    error: weeklyProvidersError,
  } = useProviders(showExpandedSupplierWeek ? companyForProviders : undefined);

  useEffect(() => {
    // Fallback: si el admin selecciona una empresa y no hay proveedores bajo el "value",
    // intentar cargar usando el label (nombre) como key alternativo.
    // Nota: solo tiene sentido en la ruta (donde hay selector de empresa).
    if (!isSupplierWeekRoute) return;
    if (!showExpandedSupplierWeek) return;
    if (!canChangeSupplierWeekCompany) return;
    if (weeklyProvidersLoading) return;
    if (weeklyProvidersError) return;

    const selectedValue = (supplierWeekCompanySelection || "").trim();
    const activeKey = (supplierWeekCompany || "").trim();
    if (!selectedValue || !activeKey) return;

    // Solo intentar fallback cuando todavía estamos usando el value seleccionado.
    if (activeKey !== selectedValue) return;

    const hasAnyProviders = (weeklyProviders || []).length > 0;
    if (hasAnyProviders) return;

    const option = supplierWeekCompanyOptions.find(
      (o) => o.value === selectedValue,
    );
    const alt = (option?.label || "").trim();
    if (!alt || alt === activeKey) return;

    setSupplierWeekCompany(alt);
  }, [
    showExpandedSupplierWeek,
    canChangeSupplierWeekCompany,
    isSupplierWeekRoute,
    weeklyProvidersLoading,
    weeklyProvidersError,
    weeklyProviders,
    supplierWeekCompanySelection,
    supplierWeekCompany,
    supplierWeekCompanyOptions,
  ]);

  useEffect(() => {
    if (typeof window === "undefined") return;

    if (!showExpandedSupplierWeek) {
      setFondoGeneralBalanceCRC(null);
      return;
    }

    const normalizedCompany = (companyForProviders || "").trim();
    if (normalizedCompany.length === 0) {
      setFondoGeneralBalanceCRC(null);
      return;
    }

    let cancelled = false;
    const load = async () => {
      const companyKey =
        MovimientosFondosService.buildCompanyMovementsKey(normalizedCompany);

      let resolved = null as Awaited<
        ReturnType<typeof MovimientosFondosService.getDocument>
      >;

      // In menu mode, prefer local cache and avoid hitting Firestore.
      if (isSupplierWeekRoute) {
        try {
          resolved = await MovimientosFondosService.getDocument(companyKey);
        } catch (err) {
          console.error("Error reading Fondo General balances:", err);
        }
      }

      if (!resolved) {
        try {
          const raw = window.localStorage.getItem(companyKey);
          if (raw) {
            const parsed = JSON.parse(raw);
            resolved = MovimientosFondosService.ensureMovementStorageShape(
              parsed,
              normalizedCompany,
            );
          }
        } catch (err) {
          console.error(
            "Error reading Fondo General balances from cache:",
            err,
          );
        }
      }

      if (cancelled) return;

      if (!resolved) {
        setFondoGeneralBalanceCRC(null);
        return;
      }

      const crcBalance =
        resolved.state.balancesByAccount.find(
          (b) => b.accountId === "FondoGeneral" && b.currency === "CRC",
        )?.currentBalance ?? 0;

      setFondoGeneralBalanceCRC(crcBalance);
    };

    load();
    return () => {
      cancelled = true;
    };
  }, [showExpandedSupplierWeek, companyForProviders, isSupplierWeekRoute]);

  type VisitDay = "D" | "L" | "M" | "MI" | "J" | "V" | "S";
  const WEEK_DAY_CODES: VisitDay[] = ["D", "L", "M", "MI", "J", "V", "S"];
  const WEEK_DAY_LABELS: Record<VisitDay, string> = {
    D: "Domingo",
    L: "Lunes",
    M: "Martes",
    MI: "Miércoles",
    J: "Jueves",
    V: "Viernes",
    S: "Sábado",
  };

  const nextMatchingVisitDay = useCallback(
    (
      baseDate: Date,
      allowed: VisitDay[],
      includeSameDay: boolean,
    ): Date | null => {
      if (!Array.isArray(allowed) || allowed.length === 0) return null;
      let candidate = new Date(baseDate);
      candidate.setHours(0, 0, 0, 0);

      if (includeSameDay) {
        const c = visitDayFromDate(candidate) as VisitDay;
        if (allowed.includes(c)) return candidate;
      }

      for (let i = 0; i < 14; i++) {
        candidate = addDays(candidate, 1);
        const c = visitDayFromDate(candidate) as VisitDay;
        if (allowed.includes(c)) return candidate;
      }

      return null;
    },
    [],
  );

  const weekModel = (() => {
    const todayKey = dateToKey(new Date());

    const weekStartKey = weekStartKeyFromDateKey(supplierWeekAnchorKey);
    const start = new Date(weekStartKey);

    const MS_PER_WEEK = 7 * 24 * 60 * 60 * 1000;
    const intervalWeeksForFrequency = (frequencyRaw: unknown): number => {
      const freq =
        typeof frequencyRaw === "string"
          ? frequencyRaw.trim().toUpperCase()
          : "SEMANAL";
      if (freq === "QUINCENAL") return 2;
      if (freq === "22 DIAS") return 3; // cada ~3 semanas
      if (freq === "MENSUAL") return 4;
      return 1;
    };

    const providerAppliesToWeek = (
      visit: any,
      targetWeekStartKey: number,
    ): boolean => {
      if (!visit) return false;
      const interval = intervalWeeksForFrequency(visit.frequency);
      if (interval <= 1) return true;
      const startDateKey = visit.startDateKey;
      if (typeof startDateKey !== "number" || !Number.isFinite(startDateKey)) {
        // Backward compatible: if no anchor configured, show every week.
        return true;
      }
      const anchorWeekStart = weekStartKeyFromDateKey(startDateKey);
      const diffWeeks = Math.round(
        (targetWeekStartKey - anchorWeekStart) / MS_PER_WEEK,
      );
      const mod = ((diffWeeks % interval) + interval) % interval;
      return mod === 0;
    };

    const days = Array.from({ length: 7 }, (_, idx) => {
      const date = new Date(start);
      date.setDate(start.getDate() + idx);
      const code = WEEK_DAY_CODES[idx];
      const dateKey = dateToKey(date);
      return {
        idx,
        code,
        label: WEEK_DAY_LABELS[code],
        date,
        dateKey,
        isToday: dateKey === todayKey,
      };
    });

    type ProviderRef = { code: string; name: string };
    const visitProviders = (weeklyProviders || []).filter((p) => {
      if (p.active === false) return false;
      const type = (p.type || "").toUpperCase();
      return (
        type === "COMPRA INVENTARIO" &&
        !!p.visit &&
        providerAppliesToWeek((p as any).visit, weekStartKey)
      );
    });

    const createByCode = new Map<VisitDay, ProviderRef[]>();
    const receiveByCode = new Map<VisitDay, ProviderRef[]>();
    WEEK_DAY_CODES.forEach((c) => {
      createByCode.set(c, []);
      receiveByCode.set(c, []);
    });

    const isDateWithinWeek = (date: Date, weekStart: Date): boolean => {
      const startKey = dateToKey(weekStart);
      const endKey = dateToKey(addDays(weekStart, 6));
      const key = dateToKey(date);
      return key >= startKey && key <= endKey;
    };

    // Avoid duplicates when a provider has multiple day combinations.
    const createSeen = new Map<VisitDay, Set<string>>();
    const receiveSeen = new Map<VisitDay, Set<string>>();
    WEEK_DAY_CODES.forEach((c) => {
      createSeen.set(c, new Set());
      receiveSeen.set(c, new Set());
    });

    // CREATE: providers that place orders in THIS week.
    visitProviders.forEach((p) => {
      const name = p.name;
      const code = p.code;
      const visit = p.visit;
      if (!visit) return;

      (visit.createOrderDays || []).forEach((d) => {
        const key = d as VisitDay;
        const set = createSeen.get(key);
        if (!createByCode.has(key) || !set) return;
        if (set.has(code)) return;
        set.add(code);
        createByCode.get(key)!.push({ code, name });
      });
    });

    // RECEIVE: providers that will deliver in THIS week.
    // Deliveries can come from orders created this week OR from the previous week
    // (e.g. create Friday -> receive Tuesday of next week).
    (weeklyProviders || []).forEach((p) => {
      if (p.active === false) return;
      const type = (p.type || "").toUpperCase();
      if (type !== "COMPRA INVENTARIO") return;
      const visit = (p as any).visit;
      if (!visit) return;

      const createDays: VisitDay[] = Array.isArray(visit.createOrderDays)
        ? visit.createOrderDays
        : [];
      const receiveDays: VisitDay[] = Array.isArray(visit.receiveOrderDays)
        ? visit.receiveOrderDays
        : [];
      if (createDays.length === 0 || receiveDays.length === 0) return;

      const providerCode = String(p.code || "");
      const providerName = String(p.name || "");
      if (!providerCode || !providerName) return;

      // Check cycles that could land a delivery inside this week.
      // offsetWeeks=0: create happens this week (delivery could still be this week)
      // offsetWeeks=-1: create happened last week (delivery could land this week)
      const offsets = [0, -1];
      for (const offsetWeeks of offsets) {
        const createWeekStartDate = addDays(
          new Date(weekStartKey),
          offsetWeeks * 7,
        );
        createWeekStartDate.setHours(0, 0, 0, 0);
        const createWeekStartKey = dateToKey(createWeekStartDate);

        if (!providerAppliesToWeek(visit, createWeekStartKey)) continue;

        for (const createDayCode of createDays) {
          const idx = WEEK_DAY_CODES.indexOf(createDayCode);
          if (idx < 0) continue;

          const createDate = addDays(createWeekStartDate, idx);
          const includeSameDay = receiveDays.includes(
            visitDayFromDate(createDate) as VisitDay,
          );
          const deliveryDate = nextMatchingVisitDay(
            createDate,
            receiveDays,
            includeSameDay,
          );
          if (!deliveryDate) continue;

          if (!isDateWithinWeek(deliveryDate, start)) continue;

          const receiveCode = visitDayFromDate(deliveryDate) as VisitDay;
          const set = receiveSeen.get(receiveCode);
          if (!receiveByCode.has(receiveCode) || !set) continue;
          if (set.has(providerCode)) continue;
          set.add(providerCode);
          receiveByCode
            .get(receiveCode)!
            .push({ code: providerCode, name: providerName });
        }
      }
    });

    const sortProviders = (list: ProviderRef[]) =>
      list
        .map((p) => ({ code: p.code.trim(), name: p.name.trim() }))
        .filter((p) => p.code && p.name)
        .sort((a, b) =>
          a.name.localeCompare(b.name, "es", { sensitivity: "base" }),
        );

    WEEK_DAY_CODES.forEach((c) => {
      createByCode.set(c, sortProviders(createByCode.get(c) || []));
      receiveByCode.set(c, sortProviders(receiveByCode.get(c) || []));
    });

    return {
      weekStartKey,
      days,
      createByCode,
      receiveByCode,
      visitProviders,
    };
  })();

  const supplierWeekRangeLabel = (() => {
    if (!weekModel.days || weekModel.days.length === 0) return "";
    const start = weekModel.days[0].date;
    const end = weekModel.days[weekModel.days.length - 1].date;
    const days = ["Dom", "Lun", "Mar", "Mié", "Jue", "Vie", "Sáb"];
    const fmt = (d: Date) =>
      `${days[d.getDay()]}: ${d.getDate()}/${d.getMonth() + 1}`;
    return `${fmt(start)} – ${fmt(end)}`;
  })();

  // ControlPedido: avoid a live Firestore subscription unless we're on the SupplierWeek route.
  const controlPedidoEnabled = showExpandedSupplierWeek && isSupplierWeekRoute;

  const controlPedidoCacheKey = useMemo(() => {
    if (typeof window === "undefined") return null;
    const c = (companyForProviders || "").trim();
    if (!c) return null;
    const wk = weekModel.weekStartKey;
    if (!Number.isFinite(wk)) return null;
    return `timemaster:controlpedido:${c}__${wk}`;
  }, [companyForProviders, weekModel.weekStartKey]);

  const [cachedControlEntries, setCachedControlEntries] = useState<
    ControlPedidoEntry[]
  >([]);

  const {
    entries: controlEntries,
    loading: controlLoading,
    error: controlError,
    addOrder,
    deleteOrdersForProviderReceiveDay,
  } = useControlPedido(
    controlPedidoEnabled ? companyForProviders : undefined,
    controlPedidoEnabled ? weekModel.weekStartKey : undefined,
    controlPedidoEnabled,
  );

  // Persist latest control entries to localStorage (for menu mode display) and keep in-memory cache.
  useEffect(() => {
    if (typeof window === "undefined") return;
    if (!controlPedidoCacheKey) return;
    if (!controlPedidoEnabled) return;

    const next = controlEntries || [];
    if (next === cachedControlEntries) return;
    setCachedControlEntries(next);

    try {
      const safe = (controlEntries || []).map((e) => ({
        id: String(e.id || ""),
        providerCode: String(e.providerCode || "").trim(),
        providerName: String(e.providerName || "").trim(),
        createDateKey: Number(e.createDateKey),
        receiveDateKey: Number(e.receiveDateKey),
        amount: Number(e.amount),
      }));
      window.localStorage.setItem(controlPedidoCacheKey, JSON.stringify(safe));
    } catch {
      // ignore
    }
  }, [controlPedidoCacheKey, controlPedidoEnabled, controlEntries]);

  // In menu mode (not route), read cached entries from localStorage to avoid Firestore reads.
  useEffect(() => {
    if (typeof window === "undefined") return;
    if (controlPedidoEnabled) return;
    if (!showExpandedSupplierWeek) {
      setCachedControlEntries([]);
      return;
    }
    if (!controlPedidoCacheKey) {
      setCachedControlEntries([]);
      return;
    }

    try {
      const raw = window.localStorage.getItem(controlPedidoCacheKey);
      if (!raw) {
        setCachedControlEntries([]);
        return;
      }
      const parsed = JSON.parse(raw);
      if (!Array.isArray(parsed)) {
        setCachedControlEntries([]);
        return;
      }
      const normalized: ControlPedidoEntry[] = parsed
        .map((e: any) => {
          const providerCode = String(e?.providerCode || "").trim();
          const providerName = String(e?.providerName || "").trim();
          const createDateKey = Number(e?.createDateKey);
          const receiveDateKey = Number(e?.receiveDateKey);
          const amount = Number(e?.amount);
          if (!providerCode || !providerName) return null;
          if (
            !Number.isFinite(createDateKey) ||
            !Number.isFinite(receiveDateKey) ||
            !Number.isFinite(amount)
          )
            return null;
          return {
            id: String(e?.id || `${providerCode}__${receiveDateKey}`),
            providerCode,
            providerName,
            createDateKey,
            receiveDateKey,
            amount,
            createdAt: undefined,
          } as ControlPedidoEntry;
        })
        .filter(Boolean) as ControlPedidoEntry[];

      setCachedControlEntries(normalized);
    } catch {
      setCachedControlEntries([]);
    }
  }, [controlPedidoCacheKey, controlPedidoEnabled, showExpandedSupplierWeek, isSupplierWeekRoute]);

  // weekModel is computed above (needs weeklyProviders)

  useEffect(() => {
    // Reset selection when leaving SupplierWeek route
    if (!isSupplierWeekRoute) {
      setSelectedCreateDateKey(null);
      setSelectedProviderCode("");
      setSelectedReceiveDateKey(null);
      setOrderAmount("");
    }
  }, [isSupplierWeekRoute]);

  useEffect(() => {
    // Reset selection when changing week
    setSelectedCreateDateKey(null);
    setSelectedProviderCode("");
    setSelectedReceiveDateKey(null);
    setOrderAmount("");
  }, [weekModel.weekStartKey]);

  useEffect(() => {
    // Reset selection when changing company
    if (!showExpandedSupplierWeek) return;
    setSelectedCreateDateKey(null);
    setSelectedProviderCode("");
    setSelectedReceiveDateKey(null);
    setOrderAmount("");
  }, [showExpandedSupplierWeek, companyForProviders, isSupplierWeekRoute]);

  const selectedDay = selectedCreateDateKey
    ? weekModel.days.find((d) => d.dateKey === selectedCreateDateKey) || null
    : null;

  const eligibleProviders = (() => {
    if (!selectedDay) return [];
    const dayCode = selectedDay.code as VisitDay;
    return (weekModel.visitProviders || [])
      .filter((p) => (p.visit?.createOrderDays || []).includes(dayCode))
      .sort((a, b) =>
        a.name.localeCompare(b.name, "es", { sensitivity: "base" }),
      );
  })();

  const selectedProvider = selectedProviderCode
    ? eligibleProviders.find((p) => p.code === selectedProviderCode) || null
    : null;

  const isImmediateDeliveryProvider = Boolean(
    selectedProvider &&
    selectedDay &&
    (selectedProvider.visit?.receiveOrderDays || []).includes(
      selectedDay.code as VisitDay,
    ),
  );

  useEffect(() => {
    const computeDefaultReceiveDateKey = (
      providerCode: string,
      createDate: Date,
    ): number => {
      const provider = (weekModel.visitProviders || []).find(
        (p) => p.code === providerCode,
      );
      const receiveDays = provider?.visit?.receiveOrderDays || [];

      if (!provider || receiveDays.length === 0) return dateToKey(createDate);

      const createCode = visitDayFromDate(createDate) as VisitDay;
      const deliveryDate = nextMatchingVisitDay(
        createDate,
        receiveDays,
        receiveDays.includes(createCode),
      );

      return dateToKey(deliveryDate ?? createDate);
    };

    if (!selectedDay || !selectedProviderCode) {
      setSelectedReceiveDateKey(null);
      return;
    }

    if (isImmediateDeliveryProvider) {
      setSelectedReceiveDateKey(selectedDay.dateKey);
      return;
    }

    setSelectedReceiveDateKey(
      computeDefaultReceiveDateKey(selectedProviderCode, selectedDay.date),
    );
  }, [
    selectedDay,
    selectedDay?.dateKey,
    selectedProviderCode,
    isImmediateDeliveryProvider,
    weekModel,
    nextMatchingVisitDay,
  ]);

  const formatAmount = (amount: number) => {
    if (!Number.isFinite(amount)) return String(amount);
    return amount.toLocaleString("es-CR", {
      maximumFractionDigits: 2,
    });
  };

  const effectiveControlEntries = controlPedidoEnabled
    ? controlEntries
    : cachedControlEntries;

  const receiveAmountsByDateKey = useMemo(() => {
    const byDateKey = new Map<number, Map<string, number>>();
    for (const entry of effectiveControlEntries || []) {
      const receiveDateKey = entry.receiveDateKey;
      if (!Number.isFinite(receiveDateKey)) continue;

      const providerCode = String(entry.providerCode || "").trim();
      if (!providerCode) continue;

      const amount = Number(entry.amount);
      if (!Number.isFinite(amount) || amount <= 0) continue;

      let byProvider = byDateKey.get(receiveDateKey);
      if (!byProvider) {
        byProvider = new Map<string, number>();
        byDateKey.set(receiveDateKey, byProvider);
      }

      byProvider.set(
        providerCode,
        (byProvider.get(providerCode) || 0) + amount,
      );
    }
    return byDateKey;
  }, [effectiveControlEntries]);

  const receiveAmountByProviderCodeForDay = useCallback(
    (dateKey: number) =>
      receiveAmountsByDateKey.get(dateKey) || new Map<string, number>(),
    [receiveAmountsByDateKey],
  );

  const handleSaveControlPedido = async () => {
    if (!isSupplierWeekRoute) return;
    if (!companyForProviders) return;
    if (!selectedDay) return;
    const provider = eligibleProviders.find(
      (p) => p.code === selectedProviderCode,
    );
    if (!provider) return;

    const parsedAmount = Number(orderAmount);
    if (!Number.isFinite(parsedAmount) || parsedAmount <= 0) return;

    if (!selectedReceiveDateKey || !Number.isFinite(selectedReceiveDateKey)) {
      return;
    }

    setOrderSaving(true);
    try {
      await addOrder({
        providerCode: provider.code,
        providerName: provider.name,
        createDateKey: selectedDay.dateKey,
        receiveDateKey: selectedReceiveDateKey,
        amount: parsedAmount,
      });
      setOrderAmount("");
      setSelectedProviderCode("");
      setSelectedReceiveDateKey(null);
    } finally {
      setOrderSaving(false);
    }
  };

  const handleDeleteControlPedido = async () => {
    if (!isSupplierWeekRoute) return;
    if (!companyForProviders) return;
    if (!selectedProviderCode) return;
    if (!selectedReceiveDateKey || !Number.isFinite(selectedReceiveDateKey))
      return;

    setOrderSaving(true);
    try {
      await deleteOrdersForProviderReceiveDay(
        selectedProviderCode,
        selectedReceiveDateKey,
      );
      setOrderAmount("");
    } finally {
      setOrderSaving(false);
    }
  };

  const handleNavigate = (id: string) => {
    if (!isOnline && INTERNET_REQUIRED_HASHES.has(id)) return;
    if (typeof window !== "undefined") {
      if (id === "verificarInventario") {
        window.location.href = "/#verificarinventario";
        return;
      }

      if (id === "planimetria") {
        window.location.href = "/#planimetria";
        return;
      }

      // Redirigir a la ruta específica para la herramienta usando hash navigation
      // Nota: al entrar a "Recetas" se debe ir primero a "Agregar Producto".
      const target = id === "recetas" ? "agregarproducto" : id;
      window.location.hash = `#${target}`;
    }
  };

  const handleNavigateFavorite = (favorite: HomeMenuFavoriteOption) => {
    if (!isOnline && (
      INTERNET_REQUIRED_HASHES.has(favorite.hash) ||
      favorite.id === "supplierweek"
    )) return;
    if (typeof window === "undefined") return;

    if (favorite.maintenanceTab) {
      window.localStorage.setItem(
        MAINTENANCE_TAB_STORAGE_KEY,
        favorite.maintenanceTab,
      );
      window.dispatchEvent(
        new CustomEvent(MAINTENANCE_TAB_EVENT, {
          detail: { tab: favorite.maintenanceTab },
        }),
      );
      window.location.hash = "#edit";
      return;
    }

    window.location.hash = `#${favorite.hash}`;
  };

  const handleToggleFavorite = async (favorite: HomeMenuFavoriteOption) => {
    if (!homeMenuUserKey) return;

    const isActive = favoriteMenuIds.includes(favorite.id);
    const nextIds = isActive
      ? favoriteMenuIds.filter((id) => id !== favorite.id)
      : [...favoriteMenuIds, favorite.id];

    setFavoriteMenuIds(nextIds);

    try {
      if (isActive) {
        await removeHomeMenuFavorite(homeMenuUserKey, favorite.id);
      } else {
        await addHomeMenuFavorite(homeMenuUserKey, favorite.id);
      }

      window.dispatchEvent(
        new CustomEvent("timemaster:home-favorites-change", {
          detail: { userKey: homeMenuUserKey },
        }),
      );
    } catch (error) {
      console.error("Error updating HomeMenu favorites:", error);
      try {
        const ids = await getHomeMenuFavorites(homeMenuUserKey);
        setFavoriteMenuIds(ids);
      } catch {
        // ignore secondary errors
      }
    }
  };

  const handleLogoClick = () => {
    const newCount = clickCount + 1;
    setClickCount(newCount);
    setHovered((h) => !h);

    if (newCount >= 5) {
      setShowStickman(true);
    }
  };

  // Mostrar fuegos artificiales automáticamente al ingresar al HomeMenu durante 6 segundos
  {
    /*useEffect(() => {
    if (fireworksRef.current && !fireworksInstance) {
      const fw = new Fireworks(fireworksRef.current);
      fw.start();
      setFireworksInstance(fw);

      const timer = setTimeout(() => {
        fw.stop();
        setFireworksInstance(null);
      }, 86400); // 6 segundos

      return () => clearTimeout(timer);
    }
  }, []); // Se ejecuta solo al montar el componente
  */
  }

  // Ocultar el AnimatedStickman después de 10 segundos
  useEffect(() => {
    if (showStickman) {
      const timer = setTimeout(() => {
        setShowStickman(false);
      }, 10000); // 10 segundos

      return () => clearTimeout(timer);
    }
  }, [showStickman]);

  return (
    <div className="relative flex min-h-[60vh] flex-col items-center justify-start py-4 sm:justify-center sm:py-8">
      <div
        ref={fireworksRef}
        className="fixed inset-0 pointer-events-none z-40"
      />
      <div className="mb-1 flex items-center justify-center relative sm:mb-2">
        <Image
          src={timeMasterLogoSource}
          alt="Time Master logo"
          className={`h-20 w-20 transition-transform duration-300 sm:h-28 sm:w-28 ${
            hovered ? "scale-110 rotate-12" : "scale-100"
          }`}
          width={56}
          height={56}
          onMouseEnter={() => setHovered(true)}
          onMouseLeave={() => setHovered(false)}
          onClick={handleLogoClick}
          style={{
            cursor: "pointer",
            filter: hovered ? "drop-shadow(0 0 8px var(--foreground))" : "none",
          }}
        />
      </div>
      <div className="relative mb-6 w-full max-w-screen-xl px-12 text-center sm:mb-8 sm:px-16">
        <h1 className="text-balance text-2xl font-extrabold leading-tight tracking-tight sm:text-4xl lg:text-5xl">
          <span className="bg-gradient-to-r from-cyan-400 via-blue-500 to-fuchsia-500 bg-clip-text text-transparent">
            {homeGreeting}
            {currentUser ? ", " : ""}
            {currentUser
              ? (currentUser.name ?? currentUser.email ?? "Usuario")
              : ""}
          </span>
        </h1>
        <p className="mx-auto mt-3 max-w-2xl text-sm text-[var(--muted-foreground)] sm:mt-4 sm:text-lg">
          Todo lo que necesitas, en un solo lugar.
        </p>
        <div
          aria-hidden="true"
          className="mx-auto mt-4 h-px w-28 bg-gradient-to-r from-transparent via-fuchsia-500 to-transparent sm:mt-5 sm:w-44"
        />
        <button
          type="button"
          onClick={() => setShowFavoritesView((prev) => !prev)}
          className={`absolute right-1 top-1/2 -translate-y-1/2 rounded-md border border-[var(--input-border)] p-2 transition-colors sm:right-4 ${
            showFavoritesView
              ? "bg-[var(--hover-bg)] text-amber-500"
              : "text-[var(--muted-foreground)] hover:bg-[var(--hover-bg)]"
          }`}
          title={showFavoritesView ? "Ver menú normal" : "Ver favoritos"}
          aria-label={
            showFavoritesView ? "Cambiar a menú normal" : "Cambiar a favoritos"
          }
        >
          <Star
            className={`w-5 h-5 ${showFavoritesView ? "fill-current" : ""}`}
          />
        </button>
      </div>

      {responsiveVisibleMenuItems.length === 0 ? (
        <div className="text-center py-12">
          <div className="bg-[var(--card-bg)] border border-[var(--input-border)] rounded-xl p-8 max-w-md mx-auto">
            <Settings className="w-16 h-16 mx-auto mb-4 text-[var(--primary)]" />
            <h3 className="text-xl font-semibold mb-2 text-[var(--foreground)]">
              Sin herramientas disponibles
            </h3>
            <p className="text-[var(--muted-foreground)] mb-4">
              No tienes permisos para acceder a ninguna herramienta en este
              momento.
            </p>
            <p className="text-sm text-[var(--muted-foreground)]">
              Contacta a tu administrador para obtener acceso a las
              funcionalidades que necesitas.
            </p>
          </div>
        </div>
      ) : (
        <div
          className="grid w-full max-w-screen-xl gap-2 px-1 pt-2 sm:gap-6 sm:px-4 sm:pt-4"
          style={{
            gridTemplateColumns: `repeat(${
              homeMenuColumns === 0
                ? isDesktopViewport
                  ? 5
                  : 2
                : homeMenuColumns
            }, minmax(0, 1fr))`,
          }}
        >
          {shouldShowSupplierWeekCard && (
            <SupplierWeekSection
              isSupplierWeekRoute={isSupplierWeekRoute}
              showSupplierWeekInMenu={showSupplierWeekInMenu}
              companyForProviders={companyForProviders}
              companySelectorValue={supplierWeekCompanySelection}
              canChangeCompanyForProviders={
                canChangeSupplierWeekCompany &&
                !supplierWeekCompanyOptionsLoading
              }
              companyOptionsForProviders={supplierWeekCompanyOptions}
              onCompanyForProvidersChange={(value) => {
                if (!canChangeSupplierWeekCompany) return;
                setSupplierWeekCompanySelection(value);
                setSupplierWeekCompany(value);
              }}
              weeklyProvidersLoading={weeklyProvidersLoading}
              weeklyProvidersError={weeklyProvidersError}
              weekModel={weekModel}
              supplierWeekRangeLabel={supplierWeekRangeLabel}
              fondoGeneralBalanceCRC={fondoGeneralBalanceCRC}
              onNavigateSupplierWeek={() => handleNavigate("SupplierWeek")}
              onPrevWeek={() =>
                setSupplierWeekAnchorKey((prev) =>
                  dateToKey(addDays(new Date(prev), -7)),
                )
              }
              onNextWeek={() =>
                setSupplierWeekAnchorKey((prev) =>
                  dateToKey(addDays(new Date(prev), 7)),
                )
              }
              selectedDay={selectedDay}
              selectedProviderCode={selectedProviderCode}
              selectedReceiveDateKey={selectedReceiveDateKey}
              eligibleProviders={eligibleProviders.map((p) => ({
                code: p.code,
                name: p.name,
              }))}
              orderAmount={orderAmount}
              orderSaving={orderSaving}
              controlLoading={controlLoading}
              controlError={controlError}
              formatAmount={formatAmount}
              receiveAmountByProviderCodeForDay={
                receiveAmountByProviderCodeForDay
              }
              setSelectedCreateDateKey={setSelectedCreateDateKey}
              setSelectedProviderCode={setSelectedProviderCode}
              setSelectedReceiveDateKey={setSelectedReceiveDateKey}
              setOrderAmount={setOrderAmount}
              handleSaveControlPedido={handleSaveControlPedido}
              handleDeleteControlPedido={handleDeleteControlPedido}
            />
          )}

          {!showOnlySupplierWeek &&
            !showFavoritesView &&
            displayedMenuItems.length > 0 &&
            (reorderEnabled ? (
              <DndContext
                sensors={sensors}
                collisionDetection={closestCenter}
                onDragEnd={(event) => {
                  setLastDragEndAt(Date.now());
                  const { active, over } = event;
                  if (!over) return;
                  if (active.id === over.id) return;

                  const draggableIds = displayedMenuItems.map((item) => item.id);
                  const oldIndex = draggableIds.indexOf(String(active.id));
                  const newIndex = draggableIds.indexOf(String(over.id));
                  if (oldIndex < 0 || newIndex < 0) return;

                  const reorderedDraggableIds = arrayMove(
                    draggableIds,
                    oldIndex,
                    newIndex,
                  );
                  const draggableIdSet = new Set(draggableIds);
                  let reorderedIndex = 0;
                  const nextOrder = orderedVisibleMenuItemIds.map((id) =>
                    draggableIdSet.has(id)
                      ? reorderedDraggableIds[reorderedIndex++]
                      : id,
                  );
                  setSavedMenuOrder(nextOrder);
                  if (!homeMenuUserKey) return;
                  void setHomeMenuOrder(homeMenuUserKey, nextOrder).catch(
                    () => {
                      // ignore
                    },
                  );
                }}
              >
                <SortableContext
                  items={displayedMenuItems.map((item) => item.id)}
                  strategy={rectSortingStrategy}
                >
                  {displayedMenuItems.map((item) => {
                    const theme = getMenuCardTheme(item.id);
                    return (
                      <SortableHomeMenuCard
                        key={item.id}
                        id={item.id}
                        onClick={() => handleNavigate(item.id)}
                        lastDragEndAt={lastDragEndAt}
                        disabled={!isOnline && INTERNET_REQUIRED_HASHES.has(item.id)}
                        className={`home-menu-card ${theme.ring} ${item.desktopOnly ? "hidden lg:block" : ""} ${!isOnline && INTERNET_REQUIRED_HASHES.has(item.id) ? "opacity-50 cursor-not-allowed" : ""}`}
                      >
                        <div className={`home-menu-card-glow bg-gradient-to-br ${theme.glow}`} />
                        <div className="home-menu-card-body">
                          <div className="home-menu-card-header">
                            <div className={`home-menu-card-icon ${theme.iconBg}`}>
                              <item.icon className={`h-5 w-5 ${theme.iconText}`} />
                            </div>
                            <ArrowRight className={`home-menu-card-arrow ${theme.arrow}`} />
                          </div>
                          <span className="home-menu-card-title">{item.name}</span>
                          <span className="home-menu-card-desc">{item.description}</span>
                        </div>
                      </SortableHomeMenuCard>
                    );
                  })}
                </SortableContext>
              </DndContext>
            ) : (
              <>
                {displayedMenuItems.map((item) => {
                  const theme = getMenuCardTheme(item.id);
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => handleNavigate(item.id)}
                      disabled={!isOnline && INTERNET_REQUIRED_HASHES.has(item.id)}
                      aria-disabled={!isOnline && INTERNET_REQUIRED_HASHES.has(item.id)}
                      className={`home-menu-card ${theme.ring} ${item.desktopOnly ? "hidden lg:block" : ""} ${!isOnline && INTERNET_REQUIRED_HASHES.has(item.id) ? "opacity-50 cursor-not-allowed" : ""}`}
                    >
                      <div className={`home-menu-card-glow bg-gradient-to-br ${theme.glow}`} />
                      <div className="home-menu-card-body">
                        <div className="home-menu-card-header">
                          <div className={`home-menu-card-icon ${theme.iconBg}`}>
                            <item.icon className={`h-5 w-5 ${theme.iconText}`} />
                          </div>
                          <ArrowRight className={`home-menu-card-arrow ${theme.arrow}`} />
                        </div>
                        <span className="home-menu-card-title">{item.name}</span>
                        <span className="home-menu-card-desc">{item.description}</span>
                      </div>
                    </button>
                  );
                })}
              </>
            ))}

          {!showOnlySupplierWeek && showFavoritesView && (
            <>
              <div className="col-span-full flex items-center justify-between gap-3">
                <div>
                  <h2 className="text-xl font-semibold text-[var(--foreground)]">
                    Favoritos
                  </h2>
                </div>
              </div>

              {favoritesLoading ? (
                <div className="col-span-full rounded-xl border border-[var(--input-border)] bg-[var(--card-bg)] p-6 text-center text-[var(--muted-foreground)]">
                  Cargando favoritos...
                </div>
              ) : favoriteMenuItems.length > 0 ? (
                <>
                  {favoriteMenuItems.map((item) => {
                    const IconComponent = item.icon;
                    const theme = getMenuCardTheme(item.id);
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => handleNavigateFavorite(item)}
                         disabled={!isOnline && (INTERNET_REQUIRED_HASHES.has(item.hash) || item.id === "supplierweek")}
                         aria-disabled={!isOnline && (INTERNET_REQUIRED_HASHES.has(item.hash) || item.id === "supplierweek")}
                         className={`home-menu-card ${theme.ring} ${!isOnline && (INTERNET_REQUIRED_HASHES.has(item.hash) || item.id === "supplierweek") ? "opacity-50 cursor-not-allowed" : ""}`}
                      >
                        <div className={`home-menu-card-glow bg-gradient-to-br ${theme.glow}`} />
                        <div className="home-menu-card-body">
                          <div className="home-menu-card-header">
                            <div className={`home-menu-card-icon ${theme.iconBg}`}>
                              <IconComponent className={`h-5 w-5 ${theme.iconText}`} />
                            </div>
                            <ArrowRight className={`home-menu-card-arrow ${theme.arrow}`} />
                          </div>
                          <span className="home-menu-card-title">{item.label}</span>
                          <span className="home-menu-card-desc">{item.description}</span>
                        </div>
                      </button>
                    );
                  })}

                  <button
                    type="button"
                    onClick={() => setShowAddFavoriteModal(true)}
                    className="home-menu-card home-menu-card-add border-dashed border-[var(--input-border)]"
                  >
                    <div className="home-menu-card-header w-full">
                      <div className="home-menu-card-icon bg-cyan-500/20 text-cyan-100">
                        <Plus className="h-5 w-5" />
                      </div>
                      <ArrowRight className="home-menu-card-arrow text-cyan-100" />
                    </div>
                    <span className="home-menu-card-title">Agregar favorito</span>
                    <span className="home-menu-card-desc">Selecciona accesos rápidos frecuentes</span>
                  </button>
                </>
              ) : (
                <div className="col-span-full rounded-[26px] border border-[var(--input-border)] bg-[#0d1117] p-6 text-center space-y-3" style={{ boxShadow: "0 16px 50px rgba(2,6,23,0.22)" }}>
                  <Star className="mx-auto h-10 w-10 text-amber-300" />
                  <div>
                    <p className="font-semibold text-white">No tienes favoritos aún</p>
                    <p className="mt-1 text-sm text-slate-300">
                      Usa la tarjeta {"Agregar favorito"} para configurarlos.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setShowAddFavoriteModal(true)}
                    className="rounded-xl bg-cyan-400/15 px-4 py-2 text-cyan-100 transition hover:bg-cyan-400/25"
                  >
                    Agregar favorito
                  </button>
                </div>
              )}
            </>
          )}
        </div>
      )}

      {/* AnimatedStickman aparece solo después de 5 clicks */}
      {showStickman && (
        <div className="fixed inset-0 pointer-events-none z-50">
          <AnimatedStickman />
        </div>
      )}

      {showAddFavoriteModal && (
        <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4">
          <div className="w-full max-w-5xl max-h-[90vh] overflow-hidden bg-[var(--background)] border border-[var(--input-border)] rounded-xl shadow-2xl flex flex-col">
            <div className="flex items-center justify-between gap-3 border-b border-[var(--input-border)] px-6 py-4">
              <div>
                <h3 className="text-lg font-semibold text-[var(--foreground)]">
                  Agregar favorito
                </h3>
                <p className="text-sm text-[var(--muted-foreground)]">
                  Selecciona una tarjeta para agregarla o quitarla de tus
                  favoritos.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowAddFavoriteModal(false)}
                className="px-3 py-2 rounded-md hover:bg-[var(--hover-bg)] text-[var(--foreground)] transition-colors"
              >
                Cerrar
              </button>
            </div>

            <div className="overflow-y-auto p-6 space-y-8">
              <div className="rounded-xl border border-[var(--input-border)] bg-[var(--card-bg)] p-4">
                <p className="text-sm text-[var(--muted-foreground)]">
                  Favoritos activos: {favoriteMenuIds.length}
                </p>
              </div>

              {favoriteGroupOrder.map((group) => {
                const items = favoriteOptionsByGroup[group];
                if (!items || items.length === 0) return null;

                return (
                  <section key={group} className="space-y-3">
                    <div className="flex items-center justify-between">
                      <h4 className="text-base font-semibold text-[var(--foreground)]">
                        {group}
                      </h4>
                      <span className="text-xs text-[var(--muted-foreground)]">
                        {items.length} opción{items.length === 1 ? "" : "es"}
                      </span>
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
                      {items.map((item) => {
                        const IconComponent = item.icon;
                        const isActive = favoriteMenuIds.includes(item.id);

                        return (
                          <button
                            key={item.id}
                            type="button"
                            onClick={() => void handleToggleFavorite(item)}
                            className={`text-left rounded-xl border p-4 transition-all hover:scale-[1.02] focus:outline-none focus:ring-2 focus:ring-[var(--primary)] ${
                              isActive
                                ? "border-amber-400 bg-amber-500/10"
                                : "border-[var(--input-border)] bg-[var(--card-bg)]"
                            }`}
                          >
                            <div className="flex items-start gap-3">
                              <div
                                className={`flex h-10 w-10 items-center justify-center rounded-lg ${isActive ? "bg-amber-500/20 text-amber-500" : "bg-[var(--hover-bg)] text-[var(--primary)]"}`}
                              >
                                <IconComponent className="w-5 h-5" />
                              </div>

                              <div className="flex-1 min-w-0">
                                <div className="flex items-center justify-between gap-2">
                                  <h5 className="font-semibold text-[var(--foreground)] truncate">
                                    {item.label}
                                  </h5>
                                  <span
                                    className={`text-xs font-medium ${isActive ? "text-amber-500" : "text-[var(--muted-foreground)]"}`}
                                  >
                                    {isActive ? "Agregado" : "Disponible"}
                                  </span>
                                </div>
                                <p className="text-sm text-[var(--muted-foreground)] mt-1">
                                  {item.description}
                                </p>
                              </div>
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  </section>
                );
              })}

              {favoriteGroupOrder.every(
                (group) =>
                  !favoriteOptionsByGroup[group] ||
                  favoriteOptionsByGroup[group].length === 0,
              ) && (
                <div className="rounded-xl border border-[var(--input-border)] bg-[var(--card-bg)] p-6 text-center text-[var(--muted-foreground)]">
                  No hay opciones disponibles para tu rol.
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
