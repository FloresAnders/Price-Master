import { pathToFileURL } from "node:url";

const DATABASE_IDS = new Set(["(default)", "restauracion"]);
const PAGE_SIZE = 200;

const normalizeEmpresaKey = (empresa) =>
  String(empresa || "")
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();

export function parseArgs(argv) {
  let databaseId;
  let apply = false;
  for (let index = 0; index < argv.length; index += 1) {
    const argument = argv[index];
    if (argument === "--database" && databaseId === undefined) {
      databaseId = argv[++index];
      continue;
    }
    if (argument === "--apply" && !apply) {
      apply = true;
      continue;
    }
    throw new Error(`Unknown or duplicate argument: ${argument}`);
  }
  if (!DATABASE_IDS.has(databaseId)) {
    throw new Error("--database must be exactly (default) or restauracion.");
  }
  return { databaseId, apply };
}

export async function backfillSolicitudes(db, { apply, FieldPath }) {
  const totals = {
    scanned: 0,
    pending: 0,
    missing: 0,
    incorrect: 0,
    invalidEmpresa: 0,
    updated: 0,
  };
  let cursor;
  while (true) {
    let query = db.collection("solicitudes")
      .select("empresa", "empresaKey", "listo")
      .orderBy(FieldPath.documentId())
      .limit(PAGE_SIZE);
    if (cursor) query = query.startAfter(cursor);
    const page = await query.get();
    if (page.empty) break;
    const changes = [];
    for (const document of page.docs) {
      totals.scanned += 1;
      const data = document.data();
      if (data.listo === false) totals.pending += 1;
      const expected = normalizeEmpresaKey(data.empresa);
      if (!expected) {
        totals.invalidEmpresa += 1;
        continue;
      }
      if (data.empresaKey === expected) continue;
      if (data.empresaKey === undefined) totals.missing += 1;
      else totals.incorrect += 1;
      changes.push({ document, expected });
    }
    if (apply && changes.length > 0) {
      const batch = db.batch();
      for (const { document, expected } of changes) {
        batch.update(
          document.ref,
          { empresaKey: expected },
          { lastUpdateTime: document.updateTime },
        );
      }
      await batch.commit();
      totals.updated += changes.length;
    }
    cursor = page.docs[page.docs.length - 1];
    if (page.size < PAGE_SIZE) break;
  }
  return totals;
}

async function main() {
  const options = parseArgs(process.argv.slice(2));
  const nextEnv = await import("@next/env");
  (nextEnv.loadEnvConfig || nextEnv.default.loadEnvConfig)(process.cwd());
  const raw = process.env.FIREBASE_SERVICE_ACCOUNT_KEY;
  if (!raw) throw new Error("FIREBASE_SERVICE_ACCOUNT_KEY is required.");
  const account = JSON.parse(raw);
  const [{ cert, initializeApp }, firestore] = await Promise.all([
    import("firebase-admin/app"),
    import("firebase-admin/firestore"),
  ]);
  const app = initializeApp({
    credential: cert({
      projectId: account.project_id || account.projectId,
      clientEmail: account.client_email || account.clientEmail,
      privateKey: String(account.private_key || account.privateKey).replace(/\\n/g, "\n"),
    }),
  }, `solicitudes-backfill-${options.databaseId}`);
  const db = options.databaseId === "(default)"
    ? firestore.getFirestore(app)
    : firestore.getFirestore(app, options.databaseId);
  const totals = await backfillSolicitudes(db, {
    apply: options.apply,
    FieldPath: firestore.FieldPath,
  });
  console.log(JSON.stringify({ databaseId: options.databaseId, mode: options.apply ? "apply" : "dry-run", ...totals }));
  if (totals.invalidEmpresa > 0) process.exitCode = 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error) => {
    console.error(`[backfill:solicitudes] ${error.message}`);
    process.exitCode = 1;
  });
}
