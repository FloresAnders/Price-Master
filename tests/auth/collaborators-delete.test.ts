import { NextRequest } from "next/server";
import { beforeEach, expect, it, vi } from "vitest";
import { DELETE } from "@/app/api/collaborators/route";

vi.mock("@/lib/auth/session-store.server", () => ({
  readAuthSession: async () => ({ user: { id: "owner", role: "admin", eliminate: false } }),
}));
vi.mock("@/lib/auth/password.server", () => ({}));
vi.mock("@/lib/firebase-admin", () => ({ getAdminDb: () => db }));

const employee = { accessAccountId: "old", accessEmployeeId: "emp", accessEnabled: true };
const account = {
  accountType: "collaborator", collaboratorEmpresaId: "shop",
  collaboratorEmployeeId: "emp", ownerId: "owner", isActive: true,
};
const records = new Map<string, Record<string, unknown>>();
const db = {
  collection: (name: string) => ({
    doc: (id: string) => {
      const path = name + "/" + id;
      return {
        id,
        get: async () => ({ id, ref: db.collection(name).doc(id), exists: records.has(path), data: () => records.get(path) }),
        set: (patch: object) => records.set(path, { ...records.get(path), ...patch }),
      };
    },
    where: (key: string, op: string, value: string) => ({
      get: async () => ({
        docs: await Promise.all([...records].filter(([path, data]) =>
          path.startsWith(name + "/") && op === "==" && data[key] === value,
        ).map(([path]) => db.collection(name).doc(path.split("/")[1]).get())),
      }),
    }),
  }),
  runTransaction: async (run: (tx: unknown) => Promise<unknown>) => run({
    get: (ref: { get: () => unknown }) => ref.get(),
    update: (ref: { set: (patch: object) => void }, patch: object) => ref.set(patch),
  }),
};

beforeEach(() => {
  records.clear();
  records.set("empresas/shop", { ownerId: "owner", empleados: [employee] });
});

function disable() {
  return DELETE(new NextRequest("https://example.org/api/collaborators", {
    method: "DELETE",
    body: JSON.stringify({ empresaId: "shop", accountId: "old", employeeId: "emp" }),
  }));
}

it("disables and relinks the unique replacement for a deleted account", async () => {
  records.set("users/new", account);
  records.set("users/other", { ...account, collaboratorEmpresaId: "other" });
  const response = await disable();
  expect(response.status).toBe(200);
  expect(await response.json()).toMatchObject({ ok: true, accountId: "new" });
  expect(records.get("users/new")?.isActive).toBe(false);
  expect(records.get("users/other")?.isActive).toBe(true);
  expect(records.get("empresas/shop")?.empleados).toEqual([
    { ...employee, accessAccountId: "new", accessEnabled: false },
  ]);
});

it("clears a dangling link without recreating a deleted user", async () => {
  expect((await disable()).status).toBe(200);
  expect(records.has("users/old")).toBe(false);
  expect(records.get("empresas/shop")?.empleados).toEqual([
    { accessEmployeeId: "emp", accessEnabled: false },
  ]);
});

it("rejects ambiguous replacements", async () => {
  records.set("users/a", account);
  records.set("users/b", account);
  expect((await disable()).status).toBe(409);
  expect(records.get("empresas/shop")?.empleados).toEqual([employee]);
  expect(records.get("users/a")?.isActive).toBe(true);
  expect(records.get("users/b")?.isActive).toBe(true);
});

it("rejects a replacement already assigned to another employee", async () => {
  const other = { accessAccountId: "new", accessEmployeeId: "other", accessEnabled: true };
  records.set("empresas/shop", { ownerId: "owner", empleados: [employee, other] });
  records.set("users/new", account);
  expect((await disable()).status).toBe(409);
  expect(records.get("users/new")?.isActive).toBe(true);
  expect(records.get("empresas/shop")?.empleados).toEqual([employee, other]);
});

it("does not use an unlinked ID to revoke access by employee ID alone", async () => {
  records.set("empresas/shop", { ownerId: "owner", empleados: [] });
  records.set("users/new", account);
  expect((await disable()).status).toBe(404);
  expect(records.get("users/new")?.isActive).toBe(true);
});

it("keeps ownership checks for replacement accounts", async () => {
  records.set("users/new", { ...account, ownerId: "other" });
  expect((await disable()).status).toBe(409);
  expect(records.get("users/new")?.isActive).toBe(true);
});

it("disables the linked account directly", async () => {
  records.set("users/old", account);
  expect((await disable()).status).toBe(200);
  expect(records.get("users/old")?.isActive).toBe(false);
  expect(records.get("empresas/shop")?.empleados).toEqual([{ ...employee, accessEnabled: false }]);
});
