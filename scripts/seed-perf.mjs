/**
 * Local performance seed for the Firebase emulators only.
 *
 * Usage:
 *   FIRESTORE_EMULATOR_HOST=127.0.0.1:8080 \
 *   FIREBASE_AUTH_EMULATOR_HOST=127.0.0.1:9099 \
 *   NEXT_PUBLIC_FIREBASE_PROJECT_ID=demo-pricemaster-perf \
 *   node scripts/seed-perf.mjs
 *
 * Refuses to run unless the target is a local emulator and a demo-* project.
 */
import admin from "firebase-admin";

const projectId =
  process.env.FIREBASE_EMULATOR_PROJECT_ID?.trim() ||
  process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID?.trim() ||
  "demo-pricemaster-perf";
const firestoreHost =
  process.env.FIRESTORE_EMULATOR_HOST?.trim() || "127.0.0.1:8080";
const authHost =
  process.env.FIREBASE_AUTH_EMULATOR_HOST?.trim() || "127.0.0.1:9099";

if (!projectId.startsWith("demo-")) {
  throw new Error(
    `Refusing to seed non-demo project "${projectId}". Use a demo-* emulator project.`,
  );
}
if (!/^(127\.0\.0\.1|localhost):\d+$/.test(firestoreHost)) {
  throw new Error(
    `Refusing to seed non-local Firestore host "${firestoreHost}".`,
  );
}
process.env.FIRESTORE_EMULATOR_HOST = firestoreHost;
process.env.FIREBASE_AUTH_EMULATOR_HOST = authHost;

const COMPANY_NAME = "PERF EMPRESA PRUEBA";
const OWNER_ID = "perf-owner-test";
const USER_ID = "user_perf_admin";
const USERNAME = "perfadmin";
const PASSWORD = "PerfLocal123!";
const LEDGER_DOC_ID = `movements_${COMPANY_NAME}`;
const FACTURAS_EMPRESA_ID = "PERF_EMPRESA_PRUEBA";

const TODAY_COUNT = 320;
const PREVIOUS_DAYS_COUNT = 280;

const TYPE_DEFS = [
  ["VENTAS", "INGRESO"],
  ["OTROS INGRESOS", "INGRESO"],
  ["SALARIOS", "GASTO"],
  ["ELECTRICIDAD", "GASTO"],
  ["ALQUILER LOCAL", "GASTO"],
  ["PROVEEDORES", "GASTO"],
  ["COMPRA INVENTARIO", "EGRESO"],
  ["EGRESOS VARIOS", "EGRESO"],
];

const PROVIDER_NAMES = [
  "Proveedor Prueba 01",
  "Proveedor Prueba 02",
  "Proveedor Prueba 03",
  "Proveedor Prueba 04",
  "Proveedor Prueba 05",
  "Proveedor Prueba 06",
  "Proveedor Prueba 07",
  "Proveedor Prueba 08",
  "Proveedor Prueba 09",
  "Proveedor Prueba 10",
  "Proveedor Prueba 11",
  "Proveedor Prueba 12",
];

const MANAGERS = ["Perf Encargado", "Perf Cajero 1", "Perf Cajero 2"];

let lcgState = 20261219;
const random = () => {
  lcgState = (lcgState * 1664525 + 1013904223) >>> 0;
  return lcgState / 4294967296;
};
const pick = (list) => list[Math.floor(random() * list.length)];
const round2 = (value) => Math.round(value * 100) / 100;

const app = admin.initializeApp({ projectId }, "seed-perf");
const db = admin.firestore(app);

const batchCommit = async (operations) => {
  const CHUNK = 400;
  for (let i = 0; i < operations.length; i += CHUNK) {
    const batch = db.batch();
    operations.slice(i, i + CHUNK).forEach((op) => op(batch));
    await batch.commit();
  }
};

const setOp = (ref, data) => (batch) => batch.set(ref, data);

const main = async () => {
  const now = new Date();
  const nowMs = now.getTime();

  // 1. User (plain password: the login route hashes it on first login).
  const userData = {
    name: USERNAME,
    nameNormalized: USERNAME,
    fullName: "Perf Admin",
    email: "perf-admin@example.test",
    password: PASSWORD,
    role: "admin",
    isActive: true,
    eliminate: false,
    ownerId: OWNER_ID,
    ownercompanie: COMPANY_NAME,
    sinpeNotificationsEnabled: false,
    sinpeNotificationsPreferenceLoaded: true,
    createdAt: now.toISOString(),
    updatedAt: now.toISOString(),
  };

  // 2. Empresa. The doc id must equal the company name: security rules look up
  // empresas/{company} to authorize ledger and invoice access.
  const empresaData = {
    ownerId: OWNER_ID,
    name: COMPANY_NAME,
    ubicacion: "San Jose",
    isActive: true,
    solicitarApertura: false,
    verificacionSistemas: false,
    configurarHorasTurno: false,
    unicoCierre: true,
    bloquearCierre: false,
    cierreFondoVentasMinutesBeforeEnd: 0,
    cierreFondoVentasMinutesAfterEnd: 0,
    fondoMovementIntervalSeconds: 0,
    empleados: [
      {
        Empleado: "Perf Encargado",
        hoursPerShift: 8,
        extraAmount: 0,
        ccssType: "TC",
      },
      {
        Empleado: "Perf Cajero 1",
        hoursPerShift: 8,
        extraAmount: 0,
        ccssType: "TC",
      },
      {
        Empleado: "Perf Cajero 2",
        hoursPerShift: 8,
        extraAmount: 0,
        ccssType: "TC",
      },
    ],
  };

  // 3. Movement types (client falls back to ownerId when users are not readable).
  const typeOps = [];
  for (const scopeId of [OWNER_ID, "Perf Admin"]) {
    TYPE_DEFS.forEach(([name, category], order) => {
      const ref = db.collection("fondoMovementTypesByOwner").doc(scopeId)
        .collection("types").doc(`type-${String(order + 1).padStart(2, "0")}`);
      typeOps.push(
        setOp(ref, {
          category,
          name,
          order,
          createdAt: now,
          updatedAt: now,
        }),
      );
    });
  }

  // 4. Providers.
  const providerOps = PROVIDER_NAMES.map((providerName, index) => {
    const code = `PRV-${String(index + 1).padStart(2, "0")}`;
    const type = TYPE_DEFS[index % TYPE_DEFS.length];
    const category =
      type[1] === "INGRESO"
        ? "Ingreso"
        : type[1] === "GASTO"
          ? "Gasto"
          : "Egreso";
    const ref = db.collection("proveedores").doc(COMPANY_NAME)
      .collection("items").doc(code);
    return setOp(ref, {
      code,
      name: providerName,
      company: COMPANY_NAME,
      accountId: "FondoGeneral",
      type: type[0],
      category,
      active: true,
      movementCount: 20 + index,
      createdAt: now.toISOString(),
      updatedAt: now.toISOString(),
    });
  });

  // 5. Movements: a full "today" (for daily / "Todos" views) plus older days
  // (for date-range filters).
  const todayStart = new Date(now);
  todayStart.setHours(0, 0, 0, 0);
  const todayStartMs = todayStart.getTime();
  const todaySpanMs = Math.max(5 * 60 * 1000, nowMs - todayStartMs);
  const totalMovements = TODAY_COUNT + PREVIOUS_DAYS_COUNT;

  const movements = [];
  let totalIngresoCRC = 0;
  let totalEgresoCRC = 0;
  let totalIngresoUSD = 0;
  let totalEgresoUSD = 0;

  for (let i = 0; i < totalMovements; i += 1) {
    let createdAtMs;
    if (i < TODAY_COUNT) {
      // Spread across today, newest first, all before now.
      const fraction = 1 - i / TODAY_COUNT;
      createdAtMs = todayStartMs + Math.floor(todaySpanMs * fraction * 0.98);
    } else {
      const dayOffset = 1 + Math.floor((i - TODAY_COUNT) / 10);
      const slot = (i - TODAY_COUNT) % 10;
      const date = new Date(todayStart);
      date.setDate(date.getDate() - dayOffset);
      date.setHours(8 + slot, (slot * 7) % 60, 0, 0);
      createdAtMs = date.getTime();
    }
    const createdAt = new Date(createdAtMs).toISOString();
    const type = pick(TYPE_DEFS);
    const providerIndex = Math.floor(random() * PROVIDER_NAMES.length);
    const providerCode = `PRV-${String(providerIndex + 1).padStart(2, "0")}`;
    const currency = random() < 0.8 ? "CRC" : "USD";
    const baseAmount =
      currency === "CRC"
        ? round2(1000 + random() * 180000)
        : round2(5 + random() * 2500);
    const isIngreso = type[1] === "INGRESO";
    const amountIngreso = isIngreso ? baseAmount : 0;
    const amountEgreso = isIngreso ? 0 : baseAmount;
    const amount = isIngreso ? baseAmount : -baseAmount;
    const manager = pick(MANAGERS);
    const id = `perf-mov-${String(i + 1).padStart(4, "0")}`;

    if (currency === "CRC") {
      totalIngresoCRC += amountIngreso;
      totalEgresoCRC += amountEgreso;
    } else {
      totalIngresoUSD += amountIngreso;
      totalEgresoUSD += amountEgreso;
    }

    movements.push({
      id,
      empresa: COMPANY_NAME,
      accountId: "FondoGeneral",
      providerCode,
      invoiceNumber: `F-${String(i + 1).padStart(6, "0")}`,
      invoiceDocType: "FCO",
      paymentType: type[0],
      amount,
      amountIngreso,
      amountEgreso,
      currency,
      manager,
      notes: i % 4 === 0 ? "Movimiento de prueba (emulador)" : "",
      createdAt,
      updateAt: createdAt,
      isAudit: false,
    });
  }

  const movementOps = movements.map((movement) => {
    const { id, ...data } = movement;
    const ref = db.collection("MovimientosFondos").doc(LEDGER_DOC_ID)
      .collection("movements").doc(id);
    return setOp(ref, data);
  });

  // Ledger document with balances consistent with the seeded movements.
  const initialCRC = 5000000;
  const initialUSD = 50000;
  const balancesByAccount = [
    {
      accountId: "FondoGeneral",
      currency: "CRC",
      enabled: true,
      initialBalance: initialCRC,
      currentBalance:
        initialCRC + Math.round(totalIngresoCRC - totalEgresoCRC),
    },
    {
      accountId: "FondoGeneral",
      currency: "USD",
      enabled: true,
      initialBalance: initialUSD,
      currentBalance:
        initialUSD + Math.round(totalIngresoUSD - totalEgresoUSD),
    },
    ...["BCR", "BN", "BAC", "CajaNegra", "Tucan", "Tiempos"].flatMap(
      (accountId) =>
        ["CRC", "USD"].map((currency) => ({
          accountId,
          currency,
          enabled: true,
          initialBalance: 0,
          currentBalance: 0,
        })),
    ),
  ];
  const ledgerData = {
    company: COMPANY_NAME,
    ownerId: OWNER_ID,
    configuration: {
      accounts: ["FondoGeneral", "BCR", "BN", "BAC", "CajaNegra", "Tucan", "Tiempos"].map(
        (id) => ({
          id,
          label:
            id === "FondoGeneral"
              ? "Fondo General"
              : id === "CajaNegra"
                ? "Caja Negra"
                : id,
          supportedCurrencies: ["CRC", "USD"],
        }),
      ),
      currencies: [
        { code: "CRC", enabled: true },
        { code: "USD", enabled: true },
      ],
    },
    operations: { movements: [] },
    state: {
      balancesByAccount,
      revision: 1,
      updatedAt: now.toISOString(),
    },
  };

  // 6. Facturas for the "Facturas" page (same company).
  const facturaOps = [];
  const facturaCount = 340;
  for (let i = 0; i < facturaCount; i += 1) {
    const createdAtMs =
      i < 200
        ? todayStartMs + Math.floor(todaySpanMs * (1 - i / 200) * 0.98)
        : todayStartMs - (1 + Math.floor((i - 200) / 5)) * 24 * 60 * 60 * 1000;
    const createdAt = new Date(createdAtMs).toISOString();
    const providerIndex = i % PROVIDER_NAMES.length;
    const providerCode = `PRV-${String(providerIndex + 1).padStart(2, "0")}`;
    const currency = i % 5 === 0 ? "USD" : "CRC";
    const amount =
      currency === "CRC" ? round2(2000 + random() * 150000) : round2(10 + random() * 900);
    const id = `fact-perf-${String(i + 1).padStart(4, "0")}`;
    const paid = i % 3 === 0;
    facturaOps.push(
      setOp(
        db.collection("Facturas").doc(FACTURAS_EMPRESA_ID)
          .collection("movements").doc(id),
        {
          id,
          empresa: COMPANY_NAME,
          accountId: "FondoGeneral",
          providerCode,
          invoiceNumber: `INV-${String(i + 1).padStart(6, "0")}`,
          invoiceDocType: "FCO",
          paymentType: i % 2 === 0 ? "PROVEEDORES" : "COMPRA INVENTARIO",
          amount,
          amountIngreso: 0,
          amountEgreso: amount,
          originalAmount: amount,
          amountDue: paid ? 0 : amount,
          balanceDue: paid ? 0 : amount,
          amountPayment: paid ? amount : 0,
          paidAmount: paid ? amount : 0,
          paymentStatus: paid ? "PAGADA" : "PENDIENTE",
          currency,
          manager: pick(MANAGERS),
          notes: "Factura de prueba (emulador)",
          createdAt,
          updateAt: createdAt,
          isAudit: false,
        },
      ),
    );
  }

  const versionRef = db.collection("version").doc("current");

  await batchCommit([
    setOp(db.collection("users").doc(USER_ID), userData),
    setOp(db.collection("empresas").doc(COMPANY_NAME), empresaData),
    setOp(db.collection("MovimientosFondos").doc(LEDGER_DOC_ID), ledgerData),
    setOp(versionRef, {
      versionstorage: "perf-emulator",
      maintenance: { global: { enabled: false }, activeCompanyIdentifiers: [] },
    }),
  ]);
  await batchCommit([...typeOps, ...providerOps]);
  await batchCommit(movementOps);
  await batchCommit(facturaOps);

  console.log("Seed complete (Firestore emulator only)");
  console.log({
    projectId,
    company: COMPANY_NAME,
    username: USERNAME,
    password: PASSWORD,
    movements: movements.length,
    todayMovements: TODAY_COUNT,
    facturas: facturaOps.length,
    providers: providerOps.length,
    movementTypes: typeOps.length,
  });
};

main()
  .then(() => process.exit(0))
  .catch((error) => {
    console.error("Seed failed:", error);
    process.exit(1);
  });
