import { doc, getDoc, serverTimestamp, setDoc } from "firebase/firestore";
import { db } from "@/config/firebase";
import {
  DEFAULT_SEASONAL_EFFECTS_SETTINGS,
  normalizeSeasonalEffectsSettings,
  validateSeasonalEffectsSettings,
} from "@/components/celebraciones/config/festivities";
import {
  addCalendarDays,
  formatDateKey,
  getCostaRicaDateParts,
} from "@/components/celebraciones/lib/costaRicaDate";
import { resolveActiveFestivity } from "@/components/celebraciones/lib/resolveActiveFestivity";
import type {
  FestivityConfig,
  FestivityId,
  SeasonalEffectsSettings,
} from "@/components/celebraciones/types";

export const SEASONAL_EFFECTS_COLLECTION = "system_config";
export const SEASONAL_EFFECTS_DOCUMENT = "seasonal_effects";
export const SEASONAL_EFFECTS_LOCAL_CACHE_KEY =
  "timemaster:seasonal-effects:settings:v1";

export interface PersistedSeasonalEffectsSettings {
  schemaVersion: 1;
  enabled: boolean;
  festivities: Record<FestivityId, Omit<FestivityConfig, "id">>;
}

let settingsCache: SeasonalEffectsSettings | null = null;
let settingsCacheExpiresDateKey: string | null = null;
let settingsRequest: Promise<SeasonalEffectsSettings> | null = null;

const cloneSettings = (settings: SeasonalEffectsSettings): SeasonalEffectsSettings => ({
  ...settings,
  festivities: settings.festivities.map((item) => ({ ...item })),
});

const getCurrentCostaRicaDateKey = (now = new Date()) =>
  formatDateKey(getCostaRicaDateParts(now));

const isCacheValid = (expiresDateKey: string, now = new Date()) =>
  /^\d{4}-\d{2}-\d{2}$/.test(expiresDateKey) &&
  getCurrentCostaRicaDateKey(now) <= expiresDateKey;

function removeLocalSettingsCache(): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.removeItem(SEASONAL_EFFECTS_LOCAL_CACHE_KEY);
  } catch {
    // El almacenamiento local puede estar bloqueado; Firestore queda disponible.
  }
}

function getCacheExpiresDateKey(
  settings: SeasonalEffectsSettings,
  now = new Date(),
): string {
  const active = resolveActiveFestivity(now, settings);
  if (!active) return getCurrentCostaRicaDateKey(now);
  return formatDateKey(
    addCalendarDays(active.baseDate, active.config.endOffsetDays),
  );
}

function readLocalSettingsCache(): SeasonalEffectsSettings | null {
  if (typeof window === "undefined") return null;
  try {
    const serialized = window.localStorage.getItem(SEASONAL_EFFECTS_LOCAL_CACHE_KEY);
    if (!serialized) return null;
    const cached = JSON.parse(serialized) as Record<string, unknown>;
    if (
      typeof cached.expiresDateKey !== "string" ||
      !isCacheValid(cached.expiresDateKey) ||
      !cached.settings ||
      typeof cached.settings !== "object"
    ) {
      removeLocalSettingsCache();
      return null;
    }
    const settings = cached.settings as SeasonalEffectsSettings;
    if (validateSeasonalEffectsSettings(settings).length > 0) {
      removeLocalSettingsCache();
      return null;
    }
    settingsCache = cloneSettings(settings);
    settingsCacheExpiresDateKey = cached.expiresDateKey;
    return cloneSettings(settings);
  } catch {
    removeLocalSettingsCache();
    return null;
  }
}

function cacheSettingsLocally(
  settings: SeasonalEffectsSettings,
  now = new Date(),
): void {
  const expiresDateKey = getCacheExpiresDateKey(settings, now);
  settingsCache = cloneSettings(settings);
  settingsCacheExpiresDateKey = expiresDateKey;
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(
      SEASONAL_EFFECTS_LOCAL_CACHE_KEY,
      JSON.stringify({
        expiresDateKey,
        settings: cloneSettings(settings),
      }),
    );
  } catch {
    // La caché es una optimización; Firestore sigue siendo la fuente de verdad.
  }
}

export function serializeSeasonalEffectsSettings(
  settings: SeasonalEffectsSettings,
): PersistedSeasonalEffectsSettings {
  const errors = validateSeasonalEffectsSettings(settings);
  if (errors.length > 0) throw new Error(errors.join(" "));
  return {
    schemaVersion: 1,
    enabled: settings.enabled,
    festivities: Object.fromEntries(
      settings.festivities.map(({ id, ...item }) => [id, item]),
    ) as Record<FestivityId, Omit<FestivityConfig, "id">>,
  };
}

export function deserializeSeasonalEffectsSettings(
  value: unknown,
): SeasonalEffectsSettings {
  if (!value || typeof value !== "object") {
    return cloneSettings(DEFAULT_SEASONAL_EFFECTS_SETTINGS);
  }
  const raw = value as Record<string, unknown>;
  const festivities = raw.festivities;
  return normalizeSeasonalEffectsSettings({
    schemaVersion: raw.schemaVersion,
    enabled: raw.enabled,
    festivities:
      festivities && typeof festivities === "object" && !Array.isArray(festivities)
        ? Object.entries(festivities as Record<string, unknown>).map(
            ([id, config]) => ({
              ...(config && typeof config === "object" ? config : {}),
              id,
            }),
          )
        : festivities,
  });
}

export async function readSeasonalEffectsSettings(): Promise<SeasonalEffectsSettings> {
  if (
    settingsCache &&
    settingsCacheExpiresDateKey &&
    isCacheValid(settingsCacheExpiresDateKey)
  ) {
    return cloneSettings(settingsCache);
  }
  settingsCache = null;
  settingsCacheExpiresDateKey = null;
  const localSettings = readLocalSettingsCache();
  if (localSettings) return localSettings;
  if (!settingsRequest) {
    settingsRequest = getDoc(
      doc(db, SEASONAL_EFFECTS_COLLECTION, SEASONAL_EFFECTS_DOCUMENT),
    )
      .then((snapshot) =>
        snapshot.exists()
          ? deserializeSeasonalEffectsSettings(snapshot.data())
          : cloneSettings(DEFAULT_SEASONAL_EFFECTS_SETTINGS),
      )
      .then((settings) => {
        cacheSettingsLocally(settings);
        return cloneSettings(settings);
      })
      .finally(() => {
        settingsRequest = null;
      });
  }
  return settingsRequest;
}

export async function saveSeasonalEffectsSettings(
  settings: SeasonalEffectsSettings,
  actorUid: string,
): Promise<void> {
  const normalizedActor = actorUid.trim();
  if (!normalizedActor) throw new Error("No se pudo identificar al SuperAdmin.");
  const stored = serializeSeasonalEffectsSettings(settings);
  await setDoc(doc(db, SEASONAL_EFFECTS_COLLECTION, SEASONAL_EFFECTS_DOCUMENT), {
    ...stored,
    updatedAt: serverTimestamp(),
    updatedBy: normalizedActor,
  });
  cacheSettingsLocally(settings);
}

export function clearSeasonalEffectsCacheForTests(): void {
  settingsCache = null;
  settingsCacheExpiresDateKey = null;
  settingsRequest = null;
  removeLocalSettingsCache();
}
