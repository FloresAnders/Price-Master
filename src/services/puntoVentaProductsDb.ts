export type PuntoVentaProduct = {
  id: string;
  name: string;
  price: number;
  createdAt: number;
};

export type NewPuntoVentaProduct = {
  name: string;
  price: number;
};

export type PuntoVentaSaleType = "cash" | "credit";

export type PuntoVentaSaleItem = {
  id: string;
  name: string;
  price: number;
  quantity: number;
};

export type NewPuntoVentaSale = {
  customer: string;
  saleType: PuntoVentaSaleType;
  items: PuntoVentaSaleItem[];
  total: number;
  received: number;
  change: number;
};

export type PuntoVentaSale = NewPuntoVentaSale & {
  id: string;
  createdAt: string;
};

const DB_NAME = "punto-venta-products-db";
const DB_VERSION = 2;
const PRODUCTS_STORE_NAME = "products";
const SALES_STORE_NAME = "sales";

let dbPromise: Promise<IDBDatabase> | null = null;

function openOnce(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);

    request.onupgradeneeded = () => {
      const database = request.result;
      if (!database.objectStoreNames.contains(PRODUCTS_STORE_NAME)) {
        database.createObjectStore(PRODUCTS_STORE_NAME, { keyPath: "id" });
      }
      if (!database.objectStoreNames.contains(SALES_STORE_NAME)) {
        database.createObjectStore(SALES_STORE_NAME, { keyPath: "id" });
      }
    };
    request.onsuccess = () => {
      const database = request.result;
      database.onversionchange = () => {
        database.close();
        dbPromise = null;
      };
      database.onclose = () => {
        dbPromise = null;
      };
      resolve(database);
    };
    request.onerror = () =>
      reject(request.error ?? new Error("No se pudo abrir IndexedDB."));
    request.onblocked = () => {
      // Espera el cierre de conexiones antiguas; onversionchange las libera.
    };
  });
}

async function openPuntoVentaDb(): Promise<IDBDatabase> {
  if (typeof indexedDB === "undefined") {
    throw new Error("IndexedDB no está disponible en este dispositivo.");
  }

  if (!dbPromise) {
    dbPromise = openOnce().catch((error) => {
      dbPromise = null;
      throw error;
    });
  }

  return dbPromise;
}

function requestToPromise<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () =>
      reject(request.error ?? new Error("Falló la operación en IndexedDB."));
  });
}

function transactionDone(transaction: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    transaction.oncomplete = () => resolve();
    transaction.onerror = () =>
      reject(
        transaction.error ?? new Error("Falló la transacción en IndexedDB."),
      );
    transaction.onabort = () =>
      reject(
        transaction.error ?? new Error("Se canceló la transacción en IndexedDB."),
      );
  });
}

function createId(prefix: string): string {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) {
    return crypto.randomUUID();
  }

  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

export async function getPuntoVentaProducts(): Promise<PuntoVentaProduct[]> {
  const database = await openPuntoVentaDb();
  const transaction = database.transaction(PRODUCTS_STORE_NAME, "readonly");
  const request = transaction
    .objectStore(PRODUCTS_STORE_NAME)
    .getAll() as IDBRequest<PuntoVentaProduct[]>;
  const products = await requestToPromise(request);
  await transactionDone(transaction);

  return products.sort(
    (first, second) =>
      first.createdAt - second.createdAt ||
      first.name.localeCompare(second.name, "es"),
  );
}

export async function addPuntoVentaProduct(
  input: NewPuntoVentaProduct,
): Promise<PuntoVentaProduct> {
  const name = input.name.trim();
  const priceInCents = Math.round((input.price + Number.EPSILON) * 100);
  if (!name) {
    throw new Error("El nombre del producto es obligatorio.");
  }
  if (
    !Number.isFinite(input.price) ||
    !Number.isSafeInteger(priceInCents) ||
    priceInCents < 1
  ) {
    throw new Error("El precio debe ser mayor que cero.");
  }

  const product: PuntoVentaProduct = {
    id: createId("product"),
    name,
    price: priceInCents / 100,
    createdAt: Date.now(),
  };
  const database = await openPuntoVentaDb();
  const transaction = database.transaction(PRODUCTS_STORE_NAME, "readwrite");
  transaction.objectStore(PRODUCTS_STORE_NAME).add(product);
  await transactionDone(transaction);

  return product;
}

export async function getPuntoVentaSales(): Promise<PuntoVentaSale[]> {
  const database = await openPuntoVentaDb();
  const transaction = database.transaction(SALES_STORE_NAME, "readonly");
  const request = transaction
    .objectStore(SALES_STORE_NAME)
    .getAll() as IDBRequest<PuntoVentaSale[]>;
  const sales = await requestToPromise(request);
  await transactionDone(transaction);

  return sales.sort((first, second) =>
    second.createdAt.localeCompare(first.createdAt),
  );
}

export async function addPuntoVentaSale(
  input: NewPuntoVentaSale,
): Promise<PuntoVentaSale> {
  const customer = input.customer.trim();
  if (!customer) {
    throw new Error("El nombre del cliente es obligatorio.");
  }
  if (input.items.length === 0) {
    throw new Error("La venta debe incluir al menos un producto.");
  }

  const totalCents = Math.round((input.total + Number.EPSILON) * 100);
  if (
    !Number.isFinite(input.total) ||
    !Number.isSafeInteger(totalCents) ||
    totalCents < 1
  ) {
    throw new Error("El total de la venta no es válido.");
  }

  const sale: PuntoVentaSale = {
    ...input,
    customer,
    id: createId("sale"),
    createdAt: new Date().toISOString(),
    items: input.items.map((item) => ({ ...item })),
  };
  const database = await openPuntoVentaDb();
  const transaction = database.transaction(SALES_STORE_NAME, "readwrite");
  transaction.objectStore(SALES_STORE_NAME).add(sale);
  await transactionDone(transaction);

  return sale;
}

export async function clearPuntoVentaSales(): Promise<void> {
  const database = await openPuntoVentaDb();
  const transaction = database.transaction(SALES_STORE_NAME, "readwrite");
  transaction.objectStore(SALES_STORE_NAME).clear();
  await transactionDone(transaction);
}
