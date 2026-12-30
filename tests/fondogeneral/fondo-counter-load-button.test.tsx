// @vitest-environment jsdom

import "fake-indexeddb/auto";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

import CashOpeningModal from "@/app/fondogeneral/components/modals/CashOpeningModal";
import DailyClosingModal from "@/app/fondogeneral/components/modals/DailyClosingModal";
import {
  clearCashCounterSnapshot,
  createDefaultCashCounterSnapshot,
  saveCashCounterSnapshot,
} from "@/services/cashCounterDb";

beforeAll(() => {
  HTMLDialogElement.prototype.showModal = function () { this.open = true; };
  HTMLDialogElement.prototype.close = function () { this.open = false; };
});

afterEach(async () => {
  cleanup();
  localStorage.clear();
  await clearCashCounterSnapshot();
});

function saveCounter(currency: "CRC" | "USD", bills: Record<number, number>) {
  const snapshot = createDefaultCashCounterSnapshot();
  snapshot.counters[0] = {
    ...snapshot.counters[0],
    accountId: "FondoGeneral",
    currency,
    bills,
  };
  return saveCashCounterSnapshot(snapshot);
}

const modalProps = {
  open: true,
  onClose: vi.fn(),
  onConfirm: vi.fn(),
  employees: [],
  loadingEmployees: false,
  currentBalanceCRC: 40000,
  currentBalanceUSD: 60,
};

const quantity = (label: string) =>
  screen.getByLabelText<HTMLInputElement>(`Cantidad ${label}`);

describe("Cargar contador de Fondo General", () => {
  it.each(["apertura", "cierre"])("carga solo colones en %s al pulsar el botón", async (modal) => {
    await saveCounter("CRC", { 20000: 2 });
    render(modal === "apertura" ? (
      <CashOpeningModal {...modalProps} />
    ) : (
      <DailyClosingModal
        {...modalProps}
        cierreFondoVentasMinutesBeforeEnd={0}
        cierreFondoVentasMinutesAfterEnd={0}
      />
    ));

    const button = await screen.findByText("Cargar contador");
    expect(button.closest("section")).toBe(quantity("20000 colones").closest("section"));
    expect(quantity("20000 colones").value).toBe("");
    fireEvent.change(quantity("1000 colones"), { target: { value: "4" } });
    fireEvent.change(quantity("5 dólares"), { target: { value: "7" } });
    fireEvent.click(button);

    await waitFor(() => expect(quantity("20000 colones").value).toBe("2"));
    expect(quantity("1000 colones").value).toBe("");
    expect(quantity("5 dólares").value).toBe("7");
    expect(modalProps.onConfirm).not.toHaveBeenCalled();
  });

  it("carga dólares en apertura y oculta el botón si el saldo deja de coincidir", async () => {
    const snapshot = await saveCounter("USD", { 20: 3 });
    render(<CashOpeningModal {...modalProps} />);
    const button = await screen.findByText("Cargar contador");
    expect(button.closest("section")).toBe(quantity("20 dólares").closest("section"));
    fireEvent.change(quantity("1000 colones"), { target: { value: "8" } });
    fireEvent.click(button);
    await waitFor(() => expect(quantity("20 dólares").value).toBe("3"));
    expect(quantity("1000 colones").value).toBe("8");

    await act(async () => {
      snapshot.counters[0].bills = { 20: 4 };
      await saveCashCounterSnapshot(snapshot);
    });
    expect(screen.queryByText("Cargar contador")).toBeNull();
    expect(quantity("20 dólares").value).toBe("3");
  });

  it("conserva el conteo manual si el contador desaparece antes del clic", async () => {
    const alert = vi.spyOn(window, "alert").mockImplementation(() => {});
    await saveCounter("CRC", { 20000: 2 });
    render(<CashOpeningModal {...modalProps} />);
    const button = await screen.findByText("Cargar contador");
    fireEvent.change(quantity("1000 colones"), { target: { value: "5" } });
    await clearCashCounterSnapshot();
    fireEvent.click(button);

    await waitFor(() => expect(alert).toHaveBeenCalledWith(expect.stringContaining("ya no coincide")));
    expect(quantity("1000 colones").value).toBe("5");
    expect(quantity("20000 colones").value).toBe("");
  });
});
