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

const DB_NAME = "punto-venta-products-db";
const DB_VERSION = 1;
const STORE_NAME = "products";

let dbPromise: Promise<IDBDatabase> | null = null;

function openOnce(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);

    request.onupgradeneeded = () => {
      const database = request.result;
      if (!database.objectStoreNames.contains(STORE_NAME)) {
        database.createObjectStore(STORE_NAME, { keyPath: "id" });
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

async function openPuntoVentaProductsDb(): Promise<IDBDatabase> {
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

function createProductId(): string {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) {
    return crypto.randomUUID();
  }

  return `product-${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

export async function getPuntoVentaProducts(): Promise<PuntoVentaProduct[]> {
  const database = await openPuntoVentaProductsDb();
  const transaction = database.transaction(STORE_NAME, "readonly");
  const request = transaction
    .objectStore(STORE_NAME)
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
    id: createProductId(),
    name,
    price: priceInCents / 100,
    createdAt: Date.now(),
  };
  const database = await openPuntoVentaProductsDb();
  const transaction = database.transaction(STORE_NAME, "readwrite");
  transaction.objectStore(STORE_NAME).add(product);
  await transactionDone(transaction);

  return product;
}
