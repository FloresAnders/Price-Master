import { NextRequest, NextResponse } from "next/server";
import { Timestamp } from "firebase-admin/firestore";
import { getAdminAuth, getAdminDb } from "@/lib/firebase-admin";
import { readAuthSession } from "@/lib/auth/session-store.server";
import {
  canAccessSinpeEmpresa,
  canUseSinpeReports,
} from "@/services/sinpe-access.server";
import type { Empresas } from "@/types/firestore";

export const runtime = "nodejs";

const noStore = { "Cache-Control": "private, no-store" };
const REALTIME_SESSION_MS = 55 * 60 * 1000;
const EMPRESAS_CACHE_TTL_MS = 5 * 60 * 1000;
let empresasCache: { loadedAt: number; empresas: Empresas[] } | null = null;

async function listEmpresasCached(): Promise<Empresas[]> {
  const now = Date.now();
  if (empresasCache && now - empresasCache.loadedAt < EMPRESAS_CACHE_TTL_MS) {
    return empresasCache.empresas;
  }
  const snapshot = await getAdminDb().collection("empresas").get();
  const empresas = snapshot.docs.map(
    (doc) => ({ id: doc.id, ...doc.data() }) as Empresas,
  );
  empresasCache = { loadedAt: now, empresas };
  return empresas;
}

export async function POST(request: NextRequest) {
  try {
    const authenticated = await readAuthSession(request.headers.get("cookie"));
    if (!authenticated?.user.id || !canUseSinpeReports(authenticated.user)) {
      return NextResponse.json(
        { error: "No autorizado." },
        { status: 401, headers: noStore },
      );
    }

    const empresas = (await listEmpresasCached()).filter(
      (empresa) =>
        empresa.isActive !== false &&
        canAccessSinpeEmpresa(authenticated.user, empresa),
    );
    const empresaIds = empresas
      .map((empresa) => String(empresa.id || "").trim())
      .filter(Boolean);
    const sessionExpiresAt = Number(authenticated.session.expiresAt || 0);
    const expiresAt = Math.min(
      sessionExpiresAt || Number.POSITIVE_INFINITY,
      Date.now() + REALTIME_SESSION_MS,
    );
    if (!Number.isFinite(expiresAt) || expiresAt <= Date.now()) {
      return NextResponse.json(
        { error: "La sesión expiró." },
        { status: 401, headers: noStore },
      );
    }

    await getAdminDb()
      .collection("sinpeRealtimeSessions")
      .doc(authenticated.user.id)
      .set({
        userId: authenticated.user.id,
        empresaIds,
        expiresAt: Timestamp.fromMillis(expiresAt),
        updatedAt: Timestamp.now(),
      });
    const token = await getAdminAuth().createCustomToken(
      authenticated.user.id,
      { authPurpose: "sinpe-realtime" },
    );

    return NextResponse.json(
      {
        token,
        expiresAt,
        empresas: empresas.map((empresa) => ({
          id: String(empresa.id || ""),
          name: empresa.name || empresa.ubicacion || String(empresa.id || ""),
        })),
      },
      { headers: noStore },
    );
  } catch (error) {
    console.error(
      "[sinpe-realtime] token creation failed:",
      error instanceof Error ? error.message : "unknown_error",
    );
    return NextResponse.json(
      { error: "No se pudo iniciar el canal SINPE." },
      { status: 500, headers: noStore },
    );
  }
}
