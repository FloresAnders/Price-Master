import { getAuth } from "firebase-admin/auth";
import {
  cert,
  getApps,
  initializeApp,
  type ServiceAccount,
} from "firebase-admin/app";
import { getFirestore } from "firebase-admin/firestore";
import { resolveFirestoreDatabaseId } from "@/config/firestore-database";

export function readFirebaseServiceAccountFromEnv(
  env: Record<string, string | undefined> = process.env,
): ServiceAccount {
  const raw = env.FIREBASE_SERVICE_ACCOUNT_KEY?.trim();
  if (!raw) {
    throw new Error(
      "FIREBASE_SERVICE_ACCOUNT_KEY is required for Firebase Admin.",
    );
  }

  try {
    const parsed = JSON.parse(raw);
    const projectId = parsed.project_id || parsed.projectId;
    const clientEmail = parsed.client_email || parsed.clientEmail;
    const rawPrivateKey = parsed.private_key || parsed.privateKey;
    const privateKey =
      typeof rawPrivateKey === "string"
        ? rawPrivateKey.replace(/\\n/g, "\n")
        : undefined;

    if (!projectId || !clientEmail || !privateKey) {
      throw new Error(
        "FIREBASE_SERVICE_ACCOUNT_KEY must contain project_id, client_email, and private_key.",
      );
    }

    return {
      projectId,
      clientEmail,
      privateKey,
    };
  } catch (error) {
    if (error instanceof SyntaxError) {
      throw new Error("FIREBASE_SERVICE_ACCOUNT_KEY must be valid JSON.");
    }
    throw error;
  }
}

export function isFirebaseEmulatorEnabled(
  env: Record<string, string | undefined> = process.env,
): boolean {
  const flag = String(env.NEXT_PUBLIC_USE_FIREBASE_EMULATOR || "")
    .trim()
    .toLowerCase();
  if (flag === "true" || flag === "1") return true;
  return Boolean(
    env.FIRESTORE_EMULATOR_HOST?.trim() ||
      env.FIREBASE_AUTH_EMULATOR_HOST?.trim(),
  );
}

export function getAdminApp() {
  const existing = getApps()[0];
  if (existing) return existing;

  // Local Firebase emulators do not use real credentials.
  if (isFirebaseEmulatorEnabled()) {
    const projectId =
      process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID?.trim() ||
      "demo-pricemaster-perf";
    return initializeApp({ projectId });
  }

  const serviceAccount = readFirebaseServiceAccountFromEnv();
  return initializeApp({
    credential: cert(serviceAccount),
    projectId: serviceAccount.projectId || process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID,
  });
}

export function getAdminAuth() {
  return getAuth(getAdminApp());
}

export function resolveAdminFirestoreDatabaseId(
  env: Record<string, string | undefined> = process.env,
): string | undefined {
  // Emulators expose only the default database.
  if (isFirebaseEmulatorEnabled(env)) return undefined;

  const explicitDatabaseId = env.VERCEL_ENV
    ? env.FIRESTORE_DATABASE_ID?.trim() ||
      env.NEXT_PUBLIC_FIRESTORE_DATABASE_ID?.trim()
    : env.NEXT_PUBLIC_FIRESTORE_DATABASE_ID?.trim() ||
      env.FIRESTORE_DATABASE_ID?.trim() ||
      "restauracion";

  return resolveFirestoreDatabaseId({
    nodeEnv: env.NODE_ENV,
    explicitDatabaseId,
  });
}

export function getAdminDb() {
  const databaseId = resolveAdminFirestoreDatabaseId(process.env);
  return databaseId
    ? getFirestore(getAdminApp(), databaseId)
    : getFirestore(getAdminApp());
}
