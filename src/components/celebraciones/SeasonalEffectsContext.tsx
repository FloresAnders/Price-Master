"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import { useAuth } from "@/hooks/useAuth";
import {
  DEFAULT_SEASONAL_EFFECTS_SETTINGS,
  validateSeasonalEffectsSettings,
} from "./config/festivities";
import {
  readSeasonalEffectsSettings,
  saveSeasonalEffectsSettings,
} from "@/services/seasonal-effects";
import { getNextCostaRicaMidnightTimestamp } from "./lib/costaRicaDate";
import { resolveActiveFestivity } from "./lib/resolveActiveFestivity";
import type {
  FestivityId,
  SeasonalEffectsSettings,
} from "./types";

const STANDARD_TIME_MASTER_LOGO = "/Logos/LogoBlanco2.png";
const CHRISTMAS_TIME_MASTER_LOGO = "/Logos/LogoBlanco2NV.png";

interface SeasonalEffectsAuth {
  authenticated: boolean;
  ready: boolean;
  uid: string;
  role: string;
}

interface SeasonalEffectsContextValue {
  settings: SeasonalEffectsSettings;
  loading: boolean;
  error: string | null;
  previewId: FestivityId | null;
  activeFestivityId: FestivityId | null;
  setPreviewId: (id: FestivityId | null) => void;
  saveSettings: (settings: SeasonalEffectsSettings) => Promise<void>;
}

interface StateProviderProps {
  auth: SeasonalEffectsAuth;
  children: ReactNode;
  loadSettings?: () => Promise<SeasonalEffectsSettings>;
  persistSettings?: (
    settings: SeasonalEffectsSettings,
    actorUid: string,
  ) => Promise<void>;
}

const SeasonalEffectsContext = createContext<SeasonalEffectsContextValue | null>(null);

const cloneDefaults = (): SeasonalEffectsSettings => ({
  ...DEFAULT_SEASONAL_EFFECTS_SETTINGS,
  festivities: DEFAULT_SEASONAL_EFFECTS_SETTINGS.festivities.map((item) => ({
    ...item,
  })),
});

export function SeasonalEffectsStateProvider({
  auth,
  children,
  loadSettings = readSeasonalEffectsSettings,
  persistSettings = saveSeasonalEffectsSettings,
}: StateProviderProps) {
  const [settings, setSettings] = useState<SeasonalEffectsSettings>(cloneDefaults);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [previewId, setPreviewId] = useState<FestivityId | null>(null);
  const [now, setNow] = useState(() => new Date());

  useEffect(() => {
    const refresh = () => setNow(new Date());
    const onVisibility = () => {
      if (document.visibilityState === "visible") refresh();
    };
    const delay = Math.max(
      1,
      getNextCostaRicaMidnightTimestamp(now) - Date.now() + 25,
    );
    const timer = window.setTimeout(refresh, Math.min(2_147_000_000, delay));
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [now]);

  useEffect(() => {
    let active = true;
    if (!auth.authenticated || !auth.ready || !auth.uid) {
      const timer = window.setTimeout(() => {
        if (!active) return;
        setSettings(cloneDefaults());
        setLoading(!auth.ready);
        setError(null);
      }, 0);
      return () => {
        active = false;
        window.clearTimeout(timer);
      };
    }
    void Promise.resolve()
      .then(() => {
        if (active) setLoading(true);
        return loadSettings();
      })
      .then((loaded) => {
        if (!active) return;
        setSettings(loaded);
        setError(null);
      })
      .catch((loadError) => {
        if (!active) return;
        console.warn("No se pudo cargar la configuración de celebraciones", loadError);
        setSettings(cloneDefaults());
        setError("No se pudo cargar la configuración de celebraciones. Se usan valores seguros.");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [auth.authenticated, auth.ready, auth.uid, loadSettings]);

  const saveSettings = useCallback(
    async (nextSettings: SeasonalEffectsSettings) => {
      if (
        auth.role !== "superadmin" ||
        !auth.authenticated ||
        !auth.ready ||
        !auth.uid
      ) {
        throw new Error("Solo SuperAdmin puede guardar celebraciones.");
      }
      const validationErrors = validateSeasonalEffectsSettings(nextSettings);
      if (validationErrors.length > 0) {
        throw new Error(validationErrors.join(" "));
      }
      await persistSettings(nextSettings, auth.uid);
      setSettings({
        ...nextSettings,
        festivities: nextSettings.festivities.map((item) => ({ ...item })),
      });
      setError(null);
    },
    [auth.authenticated, auth.ready, auth.role, auth.uid, persistSettings],
  );

  const activeFestivityId = useMemo(
    () => previewId ?? resolveActiveFestivity(now, settings)?.config.id ?? null,
    [now, previewId, settings],
  );

  const value = useMemo<SeasonalEffectsContextValue>(
    () => ({
      settings,
      loading,
      error,
      previewId,
      activeFestivityId,
      setPreviewId,
      saveSettings,
    }),
    [activeFestivityId, error, loading, previewId, saveSettings, settings],
  );

  return (
    <SeasonalEffectsContext.Provider value={value}>
      {children}
    </SeasonalEffectsContext.Provider>
  );
}

export function SeasonalEffectsProvider({ children }: { children: ReactNode }) {
  const { user, isAuthenticated, firebaseAuthReady } = useAuth();
  return (
    <SeasonalEffectsStateProvider
      auth={{
        authenticated: isAuthenticated,
        ready: firebaseAuthReady,
        uid: String(user?.id || ""),
        role: String(user?.role || "user"),
      }}
    >
      {children}
    </SeasonalEffectsStateProvider>
  );
}

// Valor seguro para cuando el provider no está montado (por ejemplo, si un
// árbol de despliegue queda desalineado). Un efecto decorativo nunca debe
// tumbar la aplicación: sin provider, las celebraciones quedan apagadas.
const fallbackContextValue: SeasonalEffectsContextValue = {
  settings: DEFAULT_SEASONAL_EFFECTS_SETTINGS,
  loading: false,
  error: null,
  previewId: null,
  activeFestivityId: null,
  setPreviewId: () => {},
  saveSettings: async () => {
    throw new Error("La configuración de celebraciones no está disponible.");
  },
};

export function useSeasonalEffects(): SeasonalEffectsContextValue {
  const context = useContext(SeasonalEffectsContext);
  if (!context) {
    if (typeof window !== "undefined") {
      console.warn(
        "useSeasonalEffects se usó sin SeasonalEffectsProvider; se aplican valores seguros.",
      );
    }
    return fallbackContextValue;
  }
  return context;
}

export function useTimeMasterLogoSource(): string {
  const { activeFestivityId } = useSeasonalEffects();
  return activeFestivityId === "christmas"
    ? CHRISTMAS_TIME_MASTER_LOGO
    : STANDARD_TIME_MASTER_LOGO;
}
