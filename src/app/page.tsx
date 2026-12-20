// app/page.tsx
"use client";

import React, { useState, useEffect, useCallback } from "react";
import dynamic from "next/dynamic";
import { useAuth } from "@/hooks/useAuth";
/*import { Calculator, Smartphone, Type, Banknote, Scan, Clock, Truck, Settings, History, } from lucide-react'*/
import type { ScanHistoryEntry } from "@/types/barcode";
import ClientOnlyHomeMenu from "@/components/layout/ClientOnlyHomeMenu";
import { ScanningService } from "@/services/scanning";
import { safeLocalStorage, safeWindow } from "@/utils/client";
import { getDefaultPermissions } from "@/utils/permissions";
import {
  canAccessTiemposTucan,
  isHomeTabId,
  TIEMPOS_TUCAN_TAB_ID,
} from "@/components/layout/fondoNavigation";
import { useNetworkStatus } from "@/hooks/useNetworkStatus";

// Dynamic imports for code splitting
const BarcodeScanner = dynamic(
  () =>
    import("@/components/scanner").then((mod) => ({
      default: mod.BarcodeScanner,
    })),
  { ssr: false },
);
const ScreenCropScanner = dynamic(
  () =>
    import("@/components/scanner").then((mod) => ({
      default: mod.ScreenCropScanner,
    })),
  { ssr: false },
);
const PriceCalculator = dynamic(
  () =>
    import("@/components/calculator").then((mod) => ({
      default: mod.PriceCalculator,
    })),
  { ssr: false },
);
const TextConversion = dynamic(
  () =>
    import("@/components/calculator").then((mod) => ({
      default: mod.TextConversion,
    })),
  { ssr: false },
);
const CashCounterTabs = dynamic(
  () =>
    import("@/components/business/cash-counter-tabs").then((mod) => ({
      default: mod.CashCounterTabs,
    })),
  { ssr: false },
);
const ControlHorario = dynamic(
  () =>
    import("@/components/business/control-horario").then((mod) => ({
      default: mod.ControlHorario,
    })),
  { ssr: false },
);
const TimingControl = dynamic(
  () =>
    import("@/components/business/TimingControl").then((mod) => ({
      default: mod.default,
    })),
  { ssr: false },
);
const CalculoHorasPrecios = dynamic(
  () =>
    import("@/components/business/CalculoHorasPrecios").then((mod) => ({
      default: mod.default,
    })),
  { ssr: false },
);
const EmpleadosProximamente = dynamic(
  () =>
    import("@/components/business/EmpleadosProximamente").then((mod) => ({
      default: mod.default,
    })),
  { ssr: false },
);
const SupplierOrders = dynamic(
  () =>
    import("@/components/business/SupplierOrders").then((mod) => ({
      default: mod.default,
    })),
  { ssr: false },
);
const Mantenimiento = dynamic(
  () =>
    import("@/components/admin").then((mod) => ({
      default: mod.Mantenimiento,
    })),
  { ssr: false },
);
const ScanHistoryTable = dynamic(
  () =>
    import("@/components/scanner").then((mod) => ({
      default: mod.ScanHistoryTable,
    })),
  { ssr: false },
);
const FuncionesTab = dynamic(
  () =>
    import("@/components/funciones/FuncionesTab").then((mod) => ({
      default: mod.FuncionesTab,
    })),
  { ssr: false },
);
const FondoPage = dynamic(
  () => import("@/app/fondogeneral/page"),
  { ssr: false },
);
const AgregarProveedorPage = dynamic(
  () => import("@/app/fondogeneral/agregarproveedor/page"),
  { ssr: false },
);
const ReportesPage = dynamic(() => import("@/app/fondogeneral/reportes/PageReporteMovimientosOlap"), {
  ssr: false,
});
const ReportesSinpePage = dynamic(
  () => import("@/app/fondogeneral/reportessinpe/page"),
  { ssr: false },
);
const FacturasPage = dynamic(
  () => import("@/app/fondogeneral/facturas/FacturasPage"),
  { ssr: false },
);
const InternalDebtsPage = dynamic(
  () => import("@/app/fondogeneral/deudasinternas/page"),
  { ssr: false },
);
const SolicitudForm = dynamic(
  () => import("@/components/solicitud/SolicitudForm"),
  { ssr: false },
);
const XmlPage = dynamic(() => import("@/components/xml/XmlPage"), {
  ssr: false,
});
const RecetasTab = dynamic(
  () =>
    import("../components/recetas/RecetasTab").then((mod) => ({
      default: mod.RecetasTab,
    })),
  { ssr: false },
);
const AgregarProductoTab = dynamic(
  () =>
    import("../components/recetas/AgregarProductoTab").then((mod) => ({
      default: mod.AgregarProductoTab,
    })),
  { ssr: false },
);
const RegistroTucan = dynamic(
  () => import("@/components/business/RegistroTucan"),
  { ssr: false },
);
const RegistroTiempos = dynamic(
  () => import("@/components/business/RegistroTiempos"),
  { ssr: false },
);
const AnotacionesPage = dynamic(
  () => import("@/components/anotaciones/AnotacionesPage"),
  { ssr: false },
);
const VerificarInventarioPage = dynamic(
  () => import("@/app/verificarInventario/VerificarInventarioPage"),
  { ssr: false },
);
const PlanimetriaClient = dynamic(
  () => import("@/app/planimetria/PlanimetriaClient"),
  { ssr: false },
);
// These two are rendered only on specific tabs (Tiempos Tucán / admin test area),
// so they follow the same lazy pattern as every other tab component above instead
// of being pulled into the initial bundle of the landing route.
const TiemposTucanSection = dynamic(
  () =>
    import("@/app/fondogeneral/components/TiemposTucanSection").then((mod) => ({
      default: mod.TiemposTucanSection,
    })),
  { ssr: false },
);
const Pruebas = dynamic(() => import("@/components/xpruebas/Pruebas"), {
  ssr: false,
});

// 1) Ampliamos ActiveTab para incluir "cashcounter", "controlhorario", "supplierorders", "edit", "scanhistory", "solicitud", "agregarproveedor", "reportes"
type ActiveTab =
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
  | "scanhistory"
  | "verificarinventario"
  | "edit"
  | "solicitud"
  | "registroTucan"
  | "registroTiempos"
  | "anotaciones"
  | "fondogeneral"
  | "agregarproveedor"
  | "tiempostucan"
  | "facturas"
  | "reportes"
  | "reportessinpe"
  | "deudasinternas"
  | "pruebas";

export default function HomePage() {
  // Hook para obtener el usuario autenticado
  const { user } = useAuth();
  const { isOnline } = useNetworkStatus();

  // 2) Estado para la pestaña activa - now managed by URL hash only
  const [activeTab, setActiveTab] = useState<ActiveTab | null>(null);
  const [scanHistory, setScanHistory] = useState<ScanHistoryEntry[]>(() => {
    const stored = safeLocalStorage.getItem("scanHistory");
    if (!stored) return [];
    try {
      const parsed = JSON.parse(stored);
      return Array.isArray(parsed) ? (parsed as ScanHistoryEntry[]) : [];
    } catch {
      return [];
    }
  });
  // Helper function to get tab info
  // LocalStorage: save on change
  useEffect(() => {
    safeLocalStorage.setItem("scanHistory", JSON.stringify(scanHistory));
  }, [scanHistory]);

  // Reuses the shared Storage filename cache instead of listing all files per code.
  const checkCodeHasImages = useCallback(
    async (barcodeCode: string): Promise<boolean> => {
      if (!isOnline) return false;
      try {
        return await ScanningService.checkCodeHasImages(barcodeCode);
      } catch (error) {
        console.error("Error checking if code has images:", error);
        return false;
      }
    },
    [isOnline],
  );

  // Función para manejar códigos detectados por el escáner
  const handleCodeDetected = useCallback(
    async (code: string, productName?: string) => {
      // Check if code has images
      const hasImages = await checkCodeHasImages(code);

      setScanHistory((prev) => {
        if (prev[0]?.code === code) return prev;
        // Si ya existe, lo sube al tope pero mantiene el nombre existente o usa el nuevo
        const existing = prev.find((e) => e.code === code);
        const newEntry: ScanHistoryEntry = existing
          ? { ...existing, code, name: productName || existing.name, hasImages }
          : { code, name: productName, hasImages };
        const filtered = prev.filter((e) => e.code !== code);
        return [newEntry, ...filtered].slice(0, 20);
      });
    },
    [checkCodeHasImages],
  );

  // Effect to check if existing codes in history have images (one batched check).
  useEffect(() => {
    if (!isOnline) return;
    const pendingEntries = scanHistory.filter(
      (entry) => entry.hasImages === undefined,
    );
    if (pendingEntries.length === 0) return;

    let cancelled = false;
    const updateHistoryWithImages = async () => {
      try {
        const imageStatusMap =
          await ScanningService.checkMultipleCodesHaveImages(
            pendingEntries.map((entry) => entry.code),
          );
        if (cancelled) return;
        setScanHistory((current) => {
          let changed = false;
          const updated = current.map((entry) => {
            if (entry.hasImages !== undefined) return entry;
            const hasImages = imageStatusMap.get(entry.code) ?? false;
            if (hasImages === entry.hasImages) return entry;
            changed = true;
            return { ...entry, hasImages };
          });
          return changed ? updated : current;
        });
      } catch (error) {
        console.error("Error checking history images:", error);
      }
    };

    void updateHistoryWithImages();
    return () => {
      cancelled = true;
    };
  }, [isOnline, scanHistory]);

  const isSuperAdmin = user?.role === "superadmin";
  const resolvedPermissions = user
    ? user.permissions || getDefaultPermissions(user.role || "user")
    : null;
  const canAccessRegistroTucan = Boolean(resolvedPermissions?.registroTucan);
  const canAccessRegistroTiempos = Boolean(
    resolvedPermissions?.registroTiempos,
  );
  const canAccessAnotaciones = Boolean(resolvedPermissions?.anotaciones);
  const canUseTiemposTucan = canAccessTiemposTucan(resolvedPermissions);

  // 4) Al montar, leemos el hash de la URL y marcamos la pestaña correspondiente
  useEffect(() => {
    const checkAndSetTab = () => {
      if (typeof window !== "undefined") {
        const hash = safeWindow.location
          .getHash()
          .replace("#", "") as ActiveTab;

        if (hash === "pruebas" && !isSuperAdmin) {
          safeWindow.location.hash("");
          setActiveTab(null);
          return;
        }

        if (hash === "registroTucan" && user && !canAccessRegistroTucan) {
          safeWindow.location.hash("");
          setActiveTab(null);
          return;
        }

        if (
          hash === "registroTiempos" &&
          user &&
          !canAccessRegistroTiempos
        ) {
          safeWindow.location.hash("");
          setActiveTab(null);
          return;
        }

        if (hash === "anotaciones" && user && !canAccessAnotaciones) {
          safeWindow.location.hash("");
          setActiveTab(null);
          return;
        }

        if (
          hash === TIEMPOS_TUCAN_TAB_ID &&
          user &&
          !canUseTiemposTucan
        ) {
          safeWindow.location.hash("");
          setActiveTab(null);
          return;
        }

        if (isHomeTabId(hash, isSuperAdmin)) {
          setActiveTab(hash);
        } else {
          setActiveTab(null); // Si no hay hash válido, mostrar HomeMenu
        }
      }
    };
    checkAndSetTab();
    const timeout = setTimeout(checkAndSetTab, 100);
    return () => clearTimeout(timeout);
  }, [
    isSuperAdmin,
    user,
    canAccessRegistroTucan,
    canAccessRegistroTiempos,
    canAccessAnotaciones,
    canUseTiemposTucan,
  ]);

  // 6) Escuchar cambios en el hash para actualizar la pestaña activa
  useEffect(() => {
    if (typeof window !== "undefined") {
      const handleHashChange = () => {
        const hash = safeWindow.location
          .getHash()
          .replace("#", "") as ActiveTab;

        if (hash === "pruebas" && !isSuperAdmin) {
          safeWindow.location.hash("");
          setActiveTab(null);
          return;
        }

        if (hash === "registroTucan" && user && !canAccessRegistroTucan) {
          safeWindow.location.hash("");
          setActiveTab(null);
          return;
        }

        if (
          hash === "registroTiempos" &&
          user &&
          !canAccessRegistroTiempos
        ) {
          safeWindow.location.hash("");
          setActiveTab(null);
          return;
        }

        if (hash === "anotaciones" && user && !canAccessAnotaciones) {
          safeWindow.location.hash("");
          setActiveTab(null);
          return;
        }

        if (
          hash === TIEMPOS_TUCAN_TAB_ID &&
          user &&
          !canUseTiemposTucan
        ) {
          safeWindow.location.hash("");
          setActiveTab(null);
          return;
        }

        if (isHomeTabId(hash, isSuperAdmin)) {
          setActiveTab(hash);
        } else {
          setActiveTab(null);
        }
      };
      window.addEventListener("hashchange", handleHashChange);
      return () => {
        window.removeEventListener("hashchange", handleHashChange);
      };
    }
  }, [
    isSuperAdmin,
    user,
    canAccessRegistroTucan,
    canAccessRegistroTiempos,
    canAccessAnotaciones,
    canUseTiemposTucan,
  ]);
  return (
    <>
      <div className="flex-1 max-w-full mx-auto px-4 sm:px-6 lg:px-8 py-8">
        {/* notifications are rendered globally by ToastProvider */}
        {activeTab === null ? (
          <ClientOnlyHomeMenu />
        ) : (
          <>
            {/*TODO: DESCOMENTAR LO SIGUIENTE SI SE QUIERE LAS DESCRIPCIONES EN LAS PESTAÑAS */}
            {/* Page title for active tab 
            <div className="mb-6 text-center">
              <h2 className="text-2xl font-bold mb-2">
                {getTabInfo(activeTab)?.name}
              </h2>
              <p className="text-[var(--tab-text)]">
                {getTabInfo(activeTab)?.description}
              </p>
            </div>*/}

            {/* Contenido de las pestañas */}
            <div className="space-y-8">
              {/* SCANNER */}
              {activeTab === "planimetria" && <PlanimetriaClient />}

              {activeTab === "scanner" && (
                <>
                  <div className="max-w-7xl mx-auto bg-[var(--card-bg)] rounded-lg shadow p-6">
                    <div className="mx-auto max-w-5xl">
                      <BarcodeScanner onDetect={handleCodeDetected} />
                    </div>
                  </div>
                  <ScreenCropScanner
                    onDetect={(code) => {
                      void handleCodeDetected(code);
                    }}
                  />
                </>
              )}

              {/* CALCULATOR */}
              {activeTab === "calculator" && <PriceCalculator />}

              {/* CONVERTER */}
              {activeTab === "converter" && <TextConversion />}

              {/* XML */}
              {activeTab === "xml" && <XmlPage />}

              {/* CASHCOUNTER (Contador Efectivo) */}
              {activeTab === "cashcounter" && <CashCounterTabs />}

              {activeTab === "recetas" && <RecetasTab />}
              {activeTab === "agregarproducto" && <AgregarProductoTab />}

              {/* CONTROL TIEMPOS */}
              {activeTab === "timingcontrol" && (
                <div className="max-w-7xl mx-auto bg-[var(--card-bg)] rounded-lg shadow p-6">
                  <TimingControl />
                </div>
              )}

              {/* CONTROL HORARIO */}
              {activeTab === "controlhorario" && (
                <ControlHorario currentUser={user} />
              )}

              {/* EMPLEADOS (próximamente) */}
              {activeTab === "empleados" && <EmpleadosProximamente />}

              {/* FUNCIONES */}
              {activeTab === "funciones" && <FuncionesTab />}

              {/* CALCULO HORAS PRECIOS */}
              {activeTab === "calculohorasprecios" && <CalculoHorasPrecios />}

              {/* SUPPLIER ORDERS */}
              {activeTab === "supplierorders" && <SupplierOrders />}

              {/* HISTORIAL DE ESCANEOS */}
              {activeTab === "scanhistory" && <ScanHistoryTable />}

              {/* VERIFICAR INVENTARIO */}
              {activeTab === "verificarinventario" && (
                <VerificarInventarioPage />
              )}

              {/* FONDO GENERAL */}
              {activeTab === "fondogeneral" && <FondoPage />}

              {/* AGREGAR PROVEEDOR */}
              {activeTab === "agregarproveedor" && <AgregarProveedorPage />}

              {/* TIEMPOS */}
              {activeTab === TIEMPOS_TUCAN_TAB_ID &&
                canUseTiemposTucan && <TiemposTucanSection />}

              {/* FACTURAS */}
              {activeTab === "facturas" && <FacturasPage />}

              {/* REPORTES */}
              {activeTab === "reportes" && <ReportesPage />}

              {/* REPORTES SINPE */}
              {activeTab === "reportessinpe" && <ReportesSinpePage />}

              {/* DEUDAS INTERNAS */}
              {activeTab === "deudasinternas" && <InternalDebtsPage />}

              {/* SOLICITUD */}
              {activeTab === "solicitud" && <SolicitudForm />}

              {/* REGISTRO TUCAN */}
              {activeTab === "registroTucan" && canAccessRegistroTucan && (
                <RegistroTucan />
              )}

              {/* REGISTRO TIEMPOS */}
              {activeTab === "registroTiempos" &&
                canAccessRegistroTiempos && <RegistroTiempos />}

              {/* ANOTACIONES */}
              {activeTab === "anotaciones" && canAccessAnotaciones && (
                <AnotacionesPage />
              )}

              {/* EDIT / MANTENIMIENTO */}
              {activeTab === "edit" && <Mantenimiento />}

              {/* ÁREA DE PRUEBAS */}
              {activeTab === "pruebas" && isSuperAdmin && <Pruebas />}
            </div>
          </>
        )}
      </div>
    </>
  );
}
