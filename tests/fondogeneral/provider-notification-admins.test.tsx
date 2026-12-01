// @vitest-environment jsdom

import React from "react";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, test, vi } from "vitest";

const ownerAdmin = {
  id: "ScVtKwdcpFE8HepSKLVQ",
  ownerId: "31bT7lMnqIgkK7so2eVb",
  name: "12",
  fullName: "12",
  email: "chavesa698@gmail.com",
  role: "admin",
  eliminate: false,
  isActive: true,
};

const companyUser = {
  id: "company-user-id",
  ownerId: ownerAdmin.id,
  ownercompanie: "ALCHACAS",
  name: "1",
  role: "user",
  eliminate: true,
  isActive: true,
  permissions: { cajaNegra: true },
};

vi.mock("@/hooks/useAuth", () => ({
  useAuth: () => ({ user: companyUser, loading: false }),
}));

vi.mock("@/hooks/useActorOwnership", () => ({
  useActorOwnership: () => ({ ownerIds: [ownerAdmin.id] }),
}));

vi.mock("@/hooks/useProviders", () => ({
  useProviders: () => ({
    providers: [],
    loading: false,
    error: null,
    addProvider: vi.fn(),
    removeProvider: vi.fn(),
    updateProvider: vi.fn(),
  }),
}));

vi.mock("@/services/empresas", () => ({
  EmpresasService: {
    getAllEmpresas: vi.fn(async () => [
      { id: "creadaPorAlchacas", name: "ALCHACAS", ownerId: ownerAdmin.id },
    ]),
  },
}));

vi.mock("@/services/users", () => ({
  UsersService: {
    findUsersByRole: vi.fn(async () => [ownerAdmin]),
    getPrimaryAdminByOwner: vi.fn(async () => ownerAdmin),
  },
}));

vi.mock("@/services/fondo-movement-types", () => ({
  FondoMovementTypesService: {
    getMovementTypesByCategoriesWithCache: vi.fn(async () => ({
      INGRESO: ["INGRESO DESDE CAJA NEGRA"],
      GASTO: [],
      EGRESO: [],
    })),
    acquireListener: vi.fn(async () => vi.fn()),
  },
}));

vi.mock("@/services/email-client", () => ({ queueEmailFromClient: vi.fn() }));
vi.mock("@/components/ui/ConfirmModal", () => ({ default: () => null }));

import { ProviderSection } from "@/app/fondogeneral/components/ProviderSection";

describe("provider notification administrators", () => {
  beforeEach(() => {
    localStorage.clear();
  });

  test("offers the direct owner admin even when that admin belongs to a parent owner", async () => {
    render(<ProviderSection />);

    fireEvent.click(await screen.findByRole("button", { name: "Agregar proveedor" }));
    fireEvent.click(await screen.findByRole("checkbox", { name: "Agregar Notificación" }));

    await waitFor(() => {
      expect(
        screen.getByRole("option", { name: "12 (chavesa698@gmail.com)" }),
      ).toBeTruthy();
    });
  });
});
