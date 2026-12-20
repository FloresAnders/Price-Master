"use client";

import {
  createContext,
  createElement,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import type { User } from "@/types/firestore";
import { SESSION_DURATION_HOURS } from "@/lib/auth/session-policy";
import {
  claimSessionHeartbeatLease,
  releaseSessionHeartbeatLease,
} from "@/lib/auth/session-heartbeat";
import { normalizeUserPermissions } from "@/utils/permissions";
import { subscribeToVersionDoc } from "@/services/version-doc";
import { clearFondoCacheForUser } from "@/services/fondo-cache";
import { FondoMovementTypesService } from "@/services/fondo-movement-types";
import { subscribeToSinpeNotificationPreference } from "@/services/sinpe-notification-preferences.client";
import { subscribeToUserStatus } from "@/services/user-status.client";
import { createUserStatusRefreshController } from "@/lib/auth/user-status-refresh";
import {
  clearFirebaseCustomTokenAuth,
  ensureFirebaseCustomTokenAuth,
} from "@/lib/firebase/auth-bridge";

const AUTH_STATE_EVENT = "timemaster-auth-state";
const AUTH_SYNC_STORAGE_KEY = "timemaster_auth_sync";
const STORAGE_VERSION_KEY = "timemaster_storage_version";
const OFFLINE_AUTH_STATE_KEY = "timemaster_offline_auth_state";

interface ServerSessionPayload {
  ok: boolean;
  user?: User;
  session?: {
    authMethod?: "password" | "passkey";
    expiresAt?: number;
    userSourceUpdateTime?: string | null;
  };
}

interface AuthStateDetail {
  user: User | null;
  expiresAt: number | null;
}

interface ServerSessionResult {
  ok: boolean;
  status: number;
  payload: ServerSessionPayload | null;
}

function normalizedUser(user: User): User {
  return {
    ...user,
    ownerId: user.ownerId || "",
    eliminate: user.eliminate ?? false,
    permissions: normalizeUserPermissions(
      user.permissions,
      user.role || "user",
    ),
  };
}

function withPendingSinpeNotificationPreference(user: User): User {
  if (user.role !== "admin" && user.role !== "superadmin") return user;
  return {
    ...user,
    sinpeNotificationsEnabled: undefined,
    sinpeNotificationsPreferenceLoaded: false,
  };
}

function buildFirebaseAuthClaimsKey(user: User | null): string {
  if (!user?.id) return "";

  const permissions = normalizeUserPermissions(
    user.permissions,
    user.role || "user",
  );

  return JSON.stringify({
    id: user.id,
    role: user.role || "user",
    ownerId: user.ownerId || "",
    ownercompanie: user.ownercompanie || "",
    eliminate: user.eliminate === true,
    permissions: {
      anotaciones: permissions.anotaciones === true,
      fondogeneral: permissions.fondogeneral === true,
      fondogeneralBCR: permissions.fondogeneralBCR === true,
      fondogeneralBN: permissions.fondogeneralBN === true,
      fondogeneralBAC: permissions.fondogeneralBAC === true,
      cajaNegra: permissions.cajaNegra === true,
      tucan: permissions.tucan === true,
      tiempos: permissions.tiempos === true,
      registroTiempos: permissions.registroTiempos === true,
      deudasInternas: permissions.deudasInternas === true,
      planimetria: permissions.planimetria === true,
    },
  });
}

function clearLegacyAuthState(): void {
  localStorage.removeItem("timemaster_session");
  localStorage.removeItem("timemaster_session_id");
  localStorage.removeItem("timemaster_token_session");
}

function publishAuthState(detail: AuthStateDetail): void {
  window.dispatchEvent(
    new CustomEvent<AuthStateDetail>(AUTH_STATE_EVENT, { detail }),
  );
}

function publishAuthSync(
  message:
    | { type: "logout" }
    | { type: "heartbeat"; expiresAt: number | null },
): void {
  try {
    localStorage.setItem(
      AUTH_SYNC_STORAGE_KEY,
      JSON.stringify({
        ...message,
        nonce:
          globalThis.crypto?.randomUUID?.() ||
          `${Date.now()}-${Math.random().toString(36).slice(2)}`,
      }),
    );
  } catch {
    // La sincronización local es auxiliar; la cookie sigue siendo la autoridad.
  }
}

function cacheOfflineAuthState(detail: AuthStateDetail): void {
  try {
    if (detail.user) {
      localStorage.setItem(
        OFFLINE_AUTH_STATE_KEY,
        JSON.stringify({
          user: detail.user,
          expiresAt: detail.expiresAt,
        }),
      );
    } else {
      localStorage.removeItem(OFFLINE_AUTH_STATE_KEY);
    }
  } catch {
    // Offline auth cache is auxiliary.
  }
}

function readOfflineAuthState(): AuthStateDetail | null {
  try {
    const parsed = JSON.parse(
      localStorage.getItem(OFFLINE_AUTH_STATE_KEY) || "null",
    ) as { user?: User; expiresAt?: number } | null;
    if (!parsed?.user) return null;
    return {
      user: normalizedUser(parsed.user),
      expiresAt: Number(parsed.expiresAt || 0) || null,
    };
  } catch {
    return null;
  }
}

function useAuthState() {
  const sessionCheckGeneration = useRef(0);
  const sessionRequestInFlight = useRef<Promise<ServerSessionResult> | null>(
    null,
  );
  const heartbeatOwnerId = useRef(
    globalThis.crypto?.randomUUID?.() ||
      `heartbeat-${Date.now()}-${Math.random().toString(36).slice(2)}`,
  );
  const sessionUserSourceUpdateTime = useRef<string | null | undefined>(undefined);
  const initialOfflineAuth = typeof window !== "undefined"
    ? readOfflineAuthState()
    : null;
  const [user, setUser] = useState<User | null>(initialOfflineAuth?.user || null);
  const [isAuthenticated, setIsAuthenticated] = useState(Boolean(initialOfflineAuth?.user));
  const [loading, setLoading] = useState(true);
  const [sessionExpiresAt, setSessionExpiresAt] = useState<number | null>(
    initialOfflineAuth?.expiresAt || null,
  );
  const expiresAtRef = useRef<number | null>(
    initialOfflineAuth?.expiresAt || null,
  );
  const [sessionWarning, setSessionWarning] = useState(false);
  const [firebaseAuthReady, setFirebaseAuthReady] = useState(false);
  const firebaseAuthClaimsKey = buildFirebaseAuthClaimsKey(user);

  const applyAuthState = useCallback(
    (
      detail: AuthStateDetail,
      options?: {
        preserveSinpePreference?: boolean;
        deferExpiresState?: boolean;
      },
    ) => {
      const incomingUser = detail.user;
      setUser((current) => {
        if (!incomingUser) return current === null ? current : null;
        let nextUser = incomingUser;
        if (current && options?.preserveSinpePreference) {
          nextUser = {
            ...nextUser,
            sinpeNotificationsEnabled: current.sinpeNotificationsEnabled,
            sinpeNotificationsPreferenceLoaded:
              current.sinpeNotificationsPreferenceLoaded,
          };
        }
        if (current && JSON.stringify(current) === JSON.stringify(nextUser)) {
          return current;
        }
        return nextUser;
      });
      setIsAuthenticated((current) => {
        const next = Boolean(incomingUser);
        return current === next ? current : next;
      });
      expiresAtRef.current = detail.expiresAt;
      if (!options?.deferExpiresState) {
        setSessionExpiresAt((current) =>
          current === detail.expiresAt ? current : detail.expiresAt,
        );
      }
      if (!incomingUser) setSessionWarning(false);
      cacheOfflineAuthState(detail);
    },
    [],
  );

  const updateCurrentUser = useCallback((updates: Partial<User>) => {
    setUser((current) =>
      current ? normalizedUser({ ...current, ...updates }) : current,
    );
  }, []);

  const invalidateSessionChecks = useCallback(() => {
    sessionCheckGeneration.current += 1;
    sessionRequestInFlight.current = null;
  }, []);

  const clearClientSession = useCallback((broadcast = true) => {
    invalidateSessionChecks();
    sessionUserSourceUpdateTime.current = undefined;
    FondoMovementTypesService.stopListener();
    releaseSessionHeartbeatLease(localStorage, heartbeatOwnerId.current);
    clearLegacyAuthState();
    localStorage.removeItem("timemaster_user_phash");
    setFirebaseAuthReady(false);
    void clearFirebaseCustomTokenAuth();
    const next = { user: null, expiresAt: null };
    applyAuthState(next);
    publishAuthState(next);
    if (broadcast) publishAuthSync({ type: "logout" });
    setLoading(false);
  }, [applyAuthState, invalidateSessionChecks]);

  const requestServerSession = useCallback((): Promise<ServerSessionResult> => {
    if (!sessionRequestInFlight.current) {
      const request = fetch("/api/auth/session", {
        method: "GET",
        credentials: "same-origin",
        cache: "no-store",
      }).then(async (response) => ({
        ok: response.ok,
        status: response.status,
        payload: (await response.json().catch(() => null)) as
          | ServerSessionPayload
          | null,
      }));

      sessionRequestInFlight.current = request;
      void request.then(
        () => {
          if (sessionRequestInFlight.current === request) {
            sessionRequestInFlight.current = null;
          }
        },
        () => {
          if (sessionRequestInFlight.current === request) {
            sessionRequestInFlight.current = null;
          }
        },
      );
    }

    return sessionRequestInFlight.current;
  }, []);

  const checkExistingSession = useCallback(async () => {
    const requestGeneration = ++sessionCheckGeneration.current;
    try {
      const { ok, payload } = await requestServerSession();
      if (requestGeneration !== sessionCheckGeneration.current) return;
      clearLegacyAuthState();

      if (!ok || !payload?.ok || !payload.user) {
        applyAuthState({ user: null, expiresAt: null });
        return;
      }

      applyAuthState({
        user: withPendingSinpeNotificationPreference(
          normalizedUser(payload.user),
        ),
        expiresAt: Number(payload.session?.expiresAt || 0) || null,
      });
      sessionUserSourceUpdateTime.current = payload.session?.userSourceUpdateTime;
    } catch (error) {
      if (requestGeneration !== sessionCheckGeneration.current) return;
      console.warn("No se pudo verificar la sesión del servidor", error);
      const offlineAuth = readOfflineAuthState();
      if (navigator.onLine === false && offlineAuth) {
        applyAuthState(offlineAuth);
      } else {
        applyAuthState({ user: null, expiresAt: null });
      }
    } finally {
      if (requestGeneration === sessionCheckGeneration.current) {
        setLoading(false);
      }
    }
  }, [applyAuthState, requestServerSession]);

  const checkSessionHeartbeat = useCallback(async () => {
    try {
      const response = await fetch("/api/auth/session/heartbeat", {
        method: "GET",
        credentials: "same-origin",
        cache: "no-store",
      });
      const payload = (await response.json().catch(() => null)) as
        | ServerSessionPayload
        | null;
      if (response.status === 401) {
        clearClientSession();
        return;
      }
      if (!response.ok || !payload?.ok) {
        releaseSessionHeartbeatLease(localStorage, heartbeatOwnerId.current);
        console.warn("El servidor no pudo renovar la sesión temporalmente");
        return;
      }
      const expiresAt = Number(payload.session?.expiresAt || 0) || null;
      expiresAtRef.current = expiresAt;
      setSessionExpiresAt((current) => {
        if (current === null) return expiresAt;
        if (expiresAt === null) return null;
        // Routine heartbeat extensions do not need a global provider re-render.
        return Math.abs(expiresAt - current) >= 5 * 60 * 1000
          ? expiresAt
          : current;
      });
      if (payload.user) {
        applyAuthState(
          {
            user: withPendingSinpeNotificationPreference(
              normalizedUser(payload.user),
            ),
            expiresAt,
          },
          { preserveSinpePreference: true, deferExpiresState: true },
        );
        sessionUserSourceUpdateTime.current =
          payload.session?.userSourceUpdateTime;
      }
      publishAuthSync({ type: "heartbeat", expiresAt });
    } catch (error) {
      releaseSessionHeartbeatLease(localStorage, heartbeatOwnerId.current);
      console.warn("No se pudo renovar la sesión del servidor", error);
    }
  }, [applyAuthState, clearClientSession]);

  useEffect(() => {
    const heartbeatOwner = heartbeatOwnerId.current;
    void checkExistingSession();
    claimSessionHeartbeatLease(
      localStorage,
      heartbeatOwner,
      Date.now(),
    );
    const refresh = () => {
      if (document.visibilityState === "hidden") return;
      if (
        !claimSessionHeartbeatLease(
          localStorage,
          heartbeatOwner,
          Date.now(),
        )
      ) {
        return;
      }
      void checkSessionHeartbeat();
    };
    const handleVisibility = () => {
      if (document.visibilityState === "visible") refresh();
    };
    const interval = window.setInterval(refresh, 60_000);
    window.addEventListener("focus", refresh);
    document.addEventListener("visibilitychange", handleVisibility);
    return () => {
      sessionCheckGeneration.current += 1;
      window.clearInterval(interval);
      window.removeEventListener("focus", refresh);
      document.removeEventListener("visibilitychange", handleVisibility);
      releaseSessionHeartbeatLease(localStorage, heartbeatOwner);
    };
  }, [checkExistingSession, checkSessionHeartbeat]);

  // Bridge the server session into Firebase Auth so Firestore rules apply.
  useEffect(() => {
    if (!isAuthenticated || !user?.id) {
      setFirebaseAuthReady(false);
      return;
    }
    let cancelled = false;
    setFirebaseAuthReady(false);
    void ensureFirebaseCustomTokenAuth(user.id).then(
      (ready) => {
        if (!cancelled) setFirebaseAuthReady(ready);
      },
      () => {
        if (!cancelled) setFirebaseAuthReady(false);
      },
    );
    return () => {
      cancelled = true;
    };
  }, [firebaseAuthClaimsKey, isAuthenticated, user?.id]);

  useEffect(() => {
    const handleAuthState = (event: Event) => {
      invalidateSessionChecks();
      applyAuthState((event as CustomEvent<AuthStateDetail>).detail);
      setLoading(false);
    };
    window.addEventListener(AUTH_STATE_EVENT, handleAuthState);
    return () => window.removeEventListener(AUTH_STATE_EVENT, handleAuthState);
  }, [applyAuthState, invalidateSessionChecks]);

  useEffect(() => {
    const handleAuthSync = (event: StorageEvent) => {
      if (event.key !== AUTH_SYNC_STORAGE_KEY || !event.newValue) return;
      try {
        const message = JSON.parse(event.newValue) as {
          type?: string;
          expiresAt?: unknown;
        };
        if (message.type === "logout") {
          clearClientSession(false);
          return;
        }
        if (message.type === "heartbeat") {
          const expiresAt = Number(message.expiresAt || 0) || null;
          expiresAtRef.current = expiresAt;
          setSessionExpiresAt((current) => {
            if (current === null) return expiresAt;
            if (expiresAt === null) return null;
            return Math.abs(expiresAt - current) >= 5 * 60 * 1000
              ? expiresAt
              : current;
          });
        }
      } catch {
        // Ignorar mensajes corruptos o escritos por versiones antiguas.
      }
    };
    window.addEventListener("storage", handleAuthSync);
    return () => window.removeEventListener("storage", handleAuthSync);
  }, [clearClientSession]);

  useEffect(() => {
    if (!isAuthenticated || !user?.id || !firebaseAuthReady) return;
    const controller = createUserStatusRefreshController({
      refresh: async () => {
        const result = await requestServerSession();
        return {
          status: result.status,
          user: result.ok && result.payload?.ok ? result.payload.user : undefined,
          expiresAt: Number(result.payload?.session?.expiresAt || 0) || undefined,
          sourceUpdateTime: result.payload?.session?.userSourceUpdateTime,
        };
      },
      apply: (result) => {
        const refreshedUser = result.user;
        if (!refreshedUser) return;
        sessionUserSourceUpdateTime.current = result.sourceUpdateTime;
        setUser((current) =>
          normalizedUser({
            ...refreshedUser,
            sinpeNotificationsEnabled:
              current?.sinpeNotificationsEnabled,
            sinpeNotificationsPreferenceLoaded:
              current?.sinpeNotificationsPreferenceLoaded,
          }),
        );
        if (result.expiresAt) {
          expiresAtRef.current = result.expiresAt;
          setSessionExpiresAt(result.expiresAt);
        }
      },
      logout: () => {
        clearClientSession();
        void fetch("/api/auth/logout", {
          method: "POST",
          credentials: "same-origin",
          keepalive: true,
        }).catch(() => undefined);
      },
      warn: (error) =>
        console.warn("No se pudo actualizar el usuario autenticado", error),
      baselineSourceUpdateTime: sessionUserSourceUpdateTime.current,
    });
    const inheritanceSourceId =
      user.accountType === "collaborator" &&
      typeof user.inheritedFromUserId === "string" &&
      user.inheritedFromUserId.trim()
        ? user.inheritedFromUserId.trim()
        : user.id;
    const unsubscribe = subscribeToUserStatus(
      inheritanceSourceId,
      controller.observe,
      (error) =>
        console.warn("No se pudo escuchar el estado del usuario autenticado", error),
    );
    const handleOnline = () => controller.retryPending();
    window.addEventListener("online", handleOnline);
    return () => {
      window.removeEventListener("online", handleOnline);
      controller.dispose();
      unsubscribe();
    };
  }, [
    clearClientSession,
    firebaseAuthReady,
    isAuthenticated,
    requestServerSession,
    user?.id,
  ]);

  useEffect(() => {
    if (
      !isAuthenticated ||
      !firebaseAuthReady ||
      !user?.id ||
      (user.role !== "admin" && user.role !== "superadmin")
    ) {
      return;
    }
    return subscribeToSinpeNotificationPreference(
      user.id,
      (enabled) => {
        updateCurrentUser({
          sinpeNotificationsEnabled: enabled,
          sinpeNotificationsPreferenceLoaded: true,
        });
      },
      (error) =>
        console.warn(
          "No se pudo sincronizar la preferencia de notificaciones SINPE",
          error,
        ),
    );
  }, [
    firebaseAuthReady,
    isAuthenticated,
    updateCurrentUser,
    user?.id,
    user?.role,
  ]);

  const logout = useCallback(async (_reason?: string) => {
    void _reason;
    const cacheUserId = String(user?.id || user?.email || "").trim();
    if (cacheUserId) void clearFondoCacheForUser(cacheUserId);
    clearClientSession();
    try {
      await fetch("/api/auth/logout", {
        method: "POST",
        credentials: "same-origin",
        keepalive: true,
      });
    } catch {
      // El estado local se limpia aunque la red falle; la cookie sigue siendo
      // la autoridad y se volverá a comprobar en la siguiente carga.
    }
  }, [clearClientSession, user?.email, user?.id]);

  useEffect(() => {
    if (!firebaseAuthReady) return;
    return subscribeToVersionDoc((snapshot) => {
      const nextVersion = snapshot?.versionstorage?.trim();
      if (!nextVersion) return;
      const previousVersion = localStorage.getItem(STORAGE_VERSION_KEY);
      if (!previousVersion) {
        localStorage.setItem(STORAGE_VERSION_KEY, nextVersion);
        return;
      }
      if (previousVersion !== nextVersion) {
        localStorage.setItem(STORAGE_VERSION_KEY, nextVersion);
        void logout("storage_version_changed").finally(() => {
          window.location.reload();
        });
      }
    });
  }, [firebaseAuthReady, logout]);

  useEffect(() => {
    const updateWarning = () => {
      const expiresAt = expiresAtRef.current;
      const timeLeft = expiresAt ? expiresAt - Date.now() : 0;
      const nextWarning = Boolean(
        user?.role === "superadmin" &&
          timeLeft > 0 &&
          timeLeft <= 30 * 60 * 1000,
      );
      setSessionWarning((current) =>
        current === nextWarning ? current : nextWarning,
      );
    };
    updateWarning();
    const interval = window.setInterval(updateWarning, 60_000);
    return () => window.clearInterval(interval);
  }, [sessionExpiresAt, user?.role]);

  const login = useCallback(
    (userData: User, _keepActive = false, _useTokens = false) => {
      void _keepActive;
      void _useTokens;
      invalidateSessionChecks();
      sessionUserSourceUpdateTime.current = undefined;
      clearLegacyAuthState();
      const safeUser = withPendingSinpeNotificationPreference(
        normalizedUser(userData),
      );
      const role = safeUser.role || "user";
      const expiresAt =
        Date.now() + SESSION_DURATION_HOURS[role] * 60 * 60 * 1000;
      const next = { user: safeUser, expiresAt };
      applyAuthState(next);
      publishAuthState(next);
      setLoading(false);
    },
    [applyAuthState, invalidateSessionChecks],
  );

  const getSessionTimeLeft = useCallback(() => {
    const expiresAt = expiresAtRef.current;
    if (!user || !isAuthenticated || !expiresAt) return 0;
    return Math.max(0, (expiresAt - Date.now()) / (1000 * 60 * 60));
  }, [isAuthenticated, user]);

  const getFormattedTimeLeft = useCallback(() => {
    const totalMinutes = Math.floor(getSessionTimeLeft() * 60);
    if (totalMinutes <= 0) return "Sesión expirada";
    const days = Math.floor(totalMinutes / (24 * 60));
    const hours = Math.floor((totalMinutes % (24 * 60)) / 60);
    const minutes = totalMinutes % 60;
    if (days > 0) return `${days}d ${hours}h`;
    if (hours > 0) return `${hours}h ${minutes}m`;
    return `${minutes}m`;
  }, [getSessionTimeLeft]);

  const isAdmin = useCallback(
    () => user?.role === "admin" || user?.role === "superadmin",
    [user?.role],
  );
  const isSuperAdmin = useCallback(
    () => user?.role === "superadmin",
    [user?.role],
  );
  const canChangeOwnercompanie = isAdmin;
  const requiresTwoFactor = isAdmin;
  const updateActivity = useCallback(() => undefined, []);
  const getSessionType = useCallback(() => "server", []);

  return useMemo(
    () => ({
      user,
      isAuthenticated,
      loading,
      firebaseAuthReady,
      sessionWarning,
      useTokenAuth: false as const,
      login,
      logout,
      updateCurrentUser,
      isAdmin,
      isSuperAdmin,
      canChangeOwnercompanie,
      requiresTwoFactor,
      getSessionTimeLeft,
      updateActivity,
      getSessionType,
      getFormattedTimeLeft,
    }),
    [
      canChangeOwnercompanie,
      firebaseAuthReady,
      getFormattedTimeLeft,
      getSessionTimeLeft,
      getSessionType,
      isAdmin,
      isAuthenticated,
      isSuperAdmin,
      loading,
      login,
      logout,
      requiresTwoFactor,
      sessionWarning,
      updateActivity,
      updateCurrentUser,
      user,
    ],
  );
}

type AuthContextValue = ReturnType<typeof useAuthState>;

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const auth = useAuthState();
  return createElement(AuthContext.Provider, { value: auth }, children);
}

export function useAuth(): AuthContextValue {
  const auth = useContext(AuthContext);
  if (!auth) {
    throw new Error("useAuth must be used within an AuthProvider");
  }
  return auth;
}
