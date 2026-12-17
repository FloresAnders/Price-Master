import { IDBFactory } from "fake-indexeddb";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const DB_NAME = "home-menu-favorites-db";
const existingHomeOrder = {
  userKey: "user@example.com",
  order: ["home-a", "home-b"],
  updatedAt: 1,
};

function seedVersionTwoDatabase(): Promise<void> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 2);
    request.onupgradeneeded = () => {
      const db = request.result;
      db.createObjectStore("favorites", { keyPath: "compoundKey" });
      db.createObjectStore("menu-order", { keyPath: "userKey" });
    };
    request.onerror = () =>
      reject(request.error ?? new Error("No se pudo crear IndexedDB de prueba."));
    request.onsuccess = () => {
      const db = request.result;
      const transaction = db.transaction("menu-order", "readwrite");
      transaction.objectStore("menu-order").add(existingHomeOrder);
      transaction.oncomplete = () => {
        db.close();
        resolve();
      };
      transaction.onerror = () =>
        reject(
          transaction.error ?? new Error("No se pudo guardar el orden de prueba."),
        );
      transaction.onabort = () =>
        reject(
          transaction.error ?? new Error("Se canceló transacción de prueba."),
        );
    };
  });
}

describe("Home menu sidebar order IndexedDB", () => {
  beforeEach(() => {
    vi.resetModules();
    vi.stubGlobal("indexedDB", new IDBFactory());
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("adds a separate sidebar order store and preserves the Home order", async () => {
    await seedVersionTwoDatabase();

    const service = await import("@/services/homeMenuFavoritesDb");
    expect(await service.getHomeMenuOrder("USER@example.com")).toEqual([
      "home-a",
      "home-b",
    ]);

    await service.setHomeSidebarOrder("USER@example.com", [
      "sidebar-b",
      "sidebar-a",
    ]);

    expect(await service.getHomeSidebarOrder("user@example.com")).toEqual([
      "sidebar-b",
      "sidebar-a",
    ]);
    expect(await service.getHomeMenuOrder("user@example.com")).toEqual([
      "home-a",
      "home-b",
    ]);
  });
});
