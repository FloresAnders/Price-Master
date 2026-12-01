// @vitest-environment jsdom

import React from "react";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, test, vi } from "vitest";

const superadmin = {
  id: "superadmin-id",
  name: "SUPERADMIN",
  fullName: "Super Admin",
  role: "superadmin",
  eliminate: false,
  permissions: { mantenimiento: true },
};

const admin12 = {
  id: "ScVtKwdcpFE8HepSKLVQ",
  ownerId: "31bT7lMnqIgkK7so2eVb",
  name: "12",
  fullName: "12",
  role: "admin",
  eliminate: false,
  permissions: { mantenimiento: true },
};

vi.mock("@/hooks/useAuth", () => ({
  useAuth: () => ({ user: superadmin }),
}));

vi.mock("@/hooks/useToast", () => ({
  default: () => ({ showToast: vi.fn() }),
}));

vi.mock("@/services/empresas", () => ({
  EmpresasService: {
    getAllEmpresas: vi.fn(async () => [
      {
        id: "creadaPorAlchacas",
        name: "ALCHACAS",
        ownerId: admin12.id,
      },
    ]),
  },
}));

vi.mock("@/services/sorteos", () => ({
  SorteosService: { getAllSorteos: vi.fn(async () => []) },
}));

vi.mock("@/services/users", () => ({
  UsersService: {
    getAllUsers: vi.fn(async () => [admin12]),
    ensureAllPermissions: vi.fn(async () => undefined),
    getUserById: vi.fn(async (id: string) =>
      id === admin12.id ? admin12 : null,
    ),
  },
}));

vi.mock("@/services/ccss-config", () => ({
  CcssConfigService: { getAllCcssConfigsByOwner: vi.fn(async () => []) },
}));

vi.mock("@/services/fondo-movement-types", () => ({
  FondoMovementTypesService: {
    getTypesFromCacheOrDB: vi.fn(async () => []),
    acquireListener: vi.fn(async () => vi.fn()),
  },
}));

vi.mock("@/components/business/ScheduleReportTab", () => ({ default: () => null }));
vi.mock("@/components/ui/ConfirmModal", () => ({ default: () => null }));
vi.mock("@/edit/components/EmpresasEditorSection", () => ({ default: () => null }));
vi.mock("@/edit/components/SorteosEditorSection", () => ({ default: () => null }));
vi.mock("@/edit/components/FondoTypesEditorSection", () => ({ default: () => null }));
vi.mock("@/edit/components/UsersEditorSection", () => ({ default: () => null }));
vi.mock("@/edit/components/CcssEditorSection", () => ({ default: () => null }));
vi.mock("@/edit/components/FuncionesEditorSection", () => ({ default: () => null }));
vi.mock("@/edit/components/MaintenanceEditorSection", () => ({ default: () => null }));
vi.mock("@/edit/components/AnnouncementsEditorSection", () => ({ default: () => null }));
vi.mock("@/edit/components/SeasonalEffectsEditorSection", () => ({ default: () => null }));

import DataEditor from "@/edit/DataEditor";

describe("DataEditor company ownership", () => {
  beforeEach(() => {
    localStorage.clear();
  });

  test("shows companies owned directly by the selected child admin", async () => {
    render(<DataEditor />);

    const selector = await screen.findByRole("combobox");
    await waitFor(() => expect(screen.getByRole("option", { name: "12" })).toBeTruthy());
    fireEvent.change(selector, { target: { value: admin12.id } });

    await waitFor(() => {
      expect(screen.getByRole("button", { name: /Empresas \(1\)/ })).toBeTruthy();
    });
  });
});
