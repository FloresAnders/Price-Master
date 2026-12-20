import { initializeApp, type FirebaseApp } from "firebase/app";
import { connectAuthEmulator, getAuth } from "firebase/auth";
import {
  connectFirestoreEmulator,
  getFirestore,
  initializeFirestore,
  memoryLocalCache,
  persistentLocalCache,
  persistentMultipleTabManager,
} from "firebase/firestore";
import { getStorage } from "firebase/storage";
import {
  resolveFirestoreDatabaseId,
  toFirestoreDatabaseLabel,
} from "./firestore-database";

// Configuración de Firebase con fallbacks para producción
export const firebaseConfig = {
  apiKey: process.env.NEXT_PUBLIC_FIREBASE_API_KEY || "your-api-key-here",
  authDomain:
    process.env.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN ||
    "your-project.firebaseapp.com",
  databaseURL:
    process.env.NEXT_PUBLIC_FIREBASE_DATABASE_URL ||
    "https://your-project-default-rtdb.firebaseio.com",
  projectId: process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID || "your-project-id",
  storageBucket:
    process.env.NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET ||
    "your-project.appspot.com",
  messagingSenderId:
    process.env.NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID || "123456789",
  appId:
    process.env.NEXT_PUBLIC_FIREBASE_APP_ID ||
    "1:123456789:web:abcdef123456789",
};

// Validar que la configuración no esté vacía
const isConfigValid = Object.values(firebaseConfig).every(
  (value) => value && !value.includes("your-") && !value.includes("123456789"),
);

if (!isConfigValid) {
  console.warn(
    "⚠️ Firebase configuration contains placeholder values. Please update .env.local with your actual Firebase config.",
  );
}

// Local emulators are opt-in through a public env flag; production keeps the
// regular Firebase configuration.
const useFirebaseEmulator =
  process.env.NEXT_PUBLIC_USE_FIREBASE_EMULATOR === "true";

// Initialize Firebase
const app = initializeApp(firebaseConfig);

// Initialize Firestore
// - In browser: enable persistent cache so offline writes survive reloads (common cause of "I saved it and tomorrow it's gone").
// - In SSR / environments without IndexedDB: fallback to default (in-memory).
// Production defaults to `(default)`. Non-production defaults to
// `restauracion`. An explicit ID remains available for controlled Preview or
// local overrides; the Vercel preflight rejects unsafe production values.
const selectedFirestoreDatabaseId = useFirebaseEmulator
  ? undefined
  : resolveFirestoreDatabaseId({
      nodeEnv: process.env.NODE_ENV,
      explicitDatabaseId: process.env.NEXT_PUBLIC_FIRESTORE_DATABASE_ID,
    });
export const firestoreDatabaseId = toFirestoreDatabaseLabel(
  selectedFirestoreDatabaseId,
);

// `ignoreUndefinedProperties` lets the SDK skip `undefined` fields instead of
// throwing. This only affects raw writes that pass `undefined` directly (e.g.
// `tx.set`, `updateDoc`): they now succeed with the undefined keys omitted
// instead of failing. It does NOT replace the existing sanitizers
// (`sanitizeForFirestore`, `stripUndefinedDeep`) — those drop undefined keys and
// must stay in place, since defined values are never affected by this flag.
const baseFirestoreSettings = { ignoreUndefinedProperties: true };

export const db = (() => {
  const isBrowser = typeof window !== "undefined";
  if (!isBrowser) {
    try {
      return selectedFirestoreDatabaseId
        ? initializeFirestore(
            app,
            baseFirestoreSettings,
            selectedFirestoreDatabaseId,
          )
        : initializeFirestore(app, baseFirestoreSettings);
    } catch {
      return selectedFirestoreDatabaseId
        ? getFirestore(app, selectedFirestoreDatabaseId)
        : getFirestore(app);
    }
  }

  try {
    const settings = {
      ...baseFirestoreSettings,
      localCache: persistentLocalCache({
        tabManager: persistentMultipleTabManager(),
      }),
    };

    return selectedFirestoreDatabaseId
      ? initializeFirestore(app, settings, selectedFirestoreDatabaseId)
      : initializeFirestore(app, settings);
  } catch (err) {
    console.warn(
      "⚠️ Firestore persistent cache unavailable; falling back to memory cache.",
      err,
    );
    const settings = {
      ...baseFirestoreSettings,
      localCache: memoryLocalCache(),
    };

    return selectedFirestoreDatabaseId
      ? initializeFirestore(app, settings, selectedFirestoreDatabaseId)
      : initializeFirestore(app, settings);
  }
})();

// Initialize Storage
export const storage = getStorage(app);

const firestoreEmulatorHost =
  process.env.NEXT_PUBLIC_FIRESTORE_EMULATOR_HOST?.trim() || "127.0.0.1";
const firestoreEmulatorPortRaw = Number(
  process.env.NEXT_PUBLIC_FIRESTORE_EMULATOR_PORT || "8080",
);
const firestoreEmulatorPort = Number.isFinite(firestoreEmulatorPortRaw)
  ? firestoreEmulatorPortRaw
  : 8080;
const authEmulatorUrl = (() => {
  const authHost =
    process.env.NEXT_PUBLIC_FIREBASE_AUTH_EMULATOR_HOST?.trim() || "127.0.0.1";
  const authPortRaw = Number(
    process.env.NEXT_PUBLIC_FIREBASE_AUTH_EMULATOR_PORT || "9099",
  );
  const authPort = Number.isFinite(authPortRaw) ? authPortRaw : 9099;
  return `http://${authHost}:${authPort}`;
})();

if (useFirebaseEmulator && typeof window !== "undefined") {
  connectFirestoreEmulator(db, firestoreEmulatorHost, firestoreEmulatorPort);
  connectAuthEmulator(getAuth(app), authEmulatorUrl, {
    disableWarnings: true,
  });
}

/**
 * Dev-only helper for secondary Firebase apps (for example the SINPE realtime
 * client) so they also stay on the local emulators when the flag is enabled.
 */
export function connectFirebaseAppToEmulators(targetApp: FirebaseApp): void {
  if (!useFirebaseEmulator || typeof window === "undefined") return;
  connectFirestoreEmulator(
    getFirestore(targetApp),
    firestoreEmulatorHost,
    firestoreEmulatorPort,
  );
  connectAuthEmulator(getAuth(targetApp), authEmulatorUrl, {
    disableWarnings: true,
  });
}

export default app;
