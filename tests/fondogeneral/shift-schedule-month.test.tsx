// @vitest-environment jsdom

import { act, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { useShiftScheduleResolver } from "@/app/fondogeneral/hooks/useShiftScheduleResolver";
import { SchedulesService, type ScheduleEntry } from "@/services/schedules";
import type { Empresas, ProviderEntry } from "@/types/firestore";
import { ProvidersService } from "@/services/providers";
import * as serverTime from "@/utils/serverTime";
import * as closingGuards from "@/app/fondogeneral/utils/closing/closingGuards";
import * as openingRequirement from "@/app/fondogeneral/utils/fondo/openingRequirement";
import { handleSubmitFondo } from "@/app/fondogeneral/utils/submitFondo";
import {
  getCashOpeningAvailabilityAfterDailyClosing,
  resolveManagerFromControlHorario,
} from "@/utils/controlHorarioManager";
import type { FondoEntry } from "@/app/fondogeneral/types";
import { resolveOperationalDateKeyForSave, type DailyClosingRecord } from "@/services/daily-closings";
import {
  buildPendingNightDailyClosing,
  getPendingNightClosingDate,
  getSalesClosingOperationalDateKey,
  resolveMorningSalesClosing,
} from "@/app/fondogeneral/utils/closing/pendingNightDailyClosing";

describe("cierre nocturno pendiente de DELIFOOD", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  const empresa = {
    id: "DELIFOOD", name: "DELIFOOD", ubicacion: "DELIFOOD",
    horarioApertura: "10:00", horarioCierre: "23:00",
    configurarHorasTurno: true, horasTurnoD: 7, horasTurnoN: 6,
    cierreFondoVentasMinutesAfterEnd: 90, unicoCierre: false,
  } as Empresas;
  const dayClosing = {
    turno: "D", closingDate: "2026-12-31T16:57:43-06:00",
    createdAt: "2026-12-31T17:00:20-06:00",
  } as DailyClosingRecord;
  const opening = {
    id: "apertura-n", accountId: "FondoGeneral", providerCode: "APERTURA DE FONDO",
    createdAt: "2026-12-31T17:10:55-06:00",
  } as FondoEntry;
  const morning = "2027-01-01T11:16:08-06:00";
  const resolve = async (
    nowISO: string, movements = [opening], latestClosing = dayClosing,
  ) => resolveMorningSalesClosing({
    nowISO, empresa, providerCode: "0010",
    validation: await openingRequirement.validateFondoGeneralOpeningRequirement({
      company: "DELIFOOD", accountKey: "FondoGeneral",
      loadLatestClosing: async () => latestClosing,
      loadMovementsAfterLatestClosing: async () => movements,
    }),
  });

  it.each(["09:15", "10:00", "11:59"])("recupera N de ayer a las %s si el fondo sigue abierto", async (hour) => {
    expect(await resolve(`2027-01-01T${hour}:00-06:00`)).toMatchObject({
      operationalDateKey: "2026-12-31", openingId: "apertura-n", invoiceNumber: "3112",
    });
  });

  it("revalida al guardar y descarta el formulario si ya se abrió hoy", async () => {
    const recovery = await resolve(morning);
    const nowISO = new Date(morning).toISOString();
    const provider = { code: "0010", name: "CIERRE FONDO VENTAS", type: "VENTAS" } as ProviderEntry;
    vi.spyOn(serverTime, "getAuthoritativeNowISO").mockResolvedValue(nowISO);
    vi.spyOn(ProvidersService, "incrementMovementCount").mockResolvedValue(provider);
    vi.spyOn(closingGuards, "acquireClosingGuard").mockResolvedValue({
      ok: true, token: "test", docId: "test",
    });
    vi.spyOn(closingGuards, "releaseClosingGuard").mockResolvedValue(undefined);
    const validate = vi.spyOn(openingRequirement, "validateFondoGeneralOpeningRequirement");
    validate.mockResolvedValue({
      allowed: true, latestClosing: dayClosing, movementsSinceClosing: [opening],
    });
    const persistCreatedMovement = vi.fn(async (_entry: FondoEntry) => true);
    const deps = {
      company: "DELIFOOD", accountKey: "FondoGeneral", namespace: "fg",
      isRegularUser: true, user: { id: "test" }, activeEmpresaForCompany: empresa,
      configurarHorasTurno: true, morningSalesClosing: recovery, manager: "Noche",
      resolveShiftEmployeesForNow: vi.fn(async () => ({ mode: "available", employees: ["Noche"] })),
      providers: [provider], movementProviders: [provider], selectedProvider: "0010",
      selectedProviderExists: true, paymentType: "VENTAS", invoiceDocType: "FCO",
      invoiceNumber: "0101", isIngreso: true, ingreso: "15000", movementCurrency: "CRC",
      notes: "", fondoEntries: [], selectedAppliedCreditNoteIds: [],
      pendingClosingCreditInvoices: [], selectedPendingCreditInvoiceIds: [],
      selectedProviderPendingCreditInvoices: [], selectedProviderPendingCreditNotes: [],
      movementSubmitInProgressRef: { current: false }, lastMovementDedupeRef: { current: null },
      lastMovementCreatedAtRef: { current: 0 }, editingInProgressRef: { current: false },
      setProviderError: vi.fn(), setInvoiceError: vi.fn(), setManagerError: vi.fn(),
      setManager2Error: vi.fn(), setConfiguredShiftEmployees: vi.fn(), setAmountError: vi.fn(),
      setIsSaving: vi.fn(), showToast: vi.fn(), persistCreatedMovement,
    };
    await handleSubmitFondo(deps);
    expect(deps.resolveShiftEmployeesForNow).toHaveBeenCalledWith(nowISO, "2026-12-31");
    expect(persistCreatedMovement.mock.calls[0]?.[0]).toMatchObject({
      turno: "N", manager: "Noche", createdAt: nowISO, invoiceNumber: "3112",
      pendingNightDailyClosing: { operationalDateKey: "2026-12-31", recoveredOpeningId: opening.id },
    });

    validate.mockResolvedValue({
      allowed: true, latestClosing: dayClosing,
      movementsSinceClosing: [{ ...opening, id: "hoy", createdAt: "2027-01-01T10:05:00-06:00" }, opening],
    });
    await handleSubmitFondo(deps);
    expect(persistCreatedMovement).toHaveBeenCalledTimes(1);
    expect(deps.showToast).toHaveBeenCalledWith(
      expect.stringContaining("ya no está disponible"), "warning", expect.any(Number),
    );
  });

  it("descarta un cierre vencido, duplicado o sin apertura vigente", async () => {
    expect(await resolve("2027-01-01T12:00:00-06:00")).toBeNull();
    expect(await resolve("2027-01-02T09:00:00-06:00")).toBeNull();
    expect(await resolve(morning, [])).toBeNull();
    expect(await resolve(morning, [opening], { ...dayClosing, turno: "N" })).toBeNull();
    expect(await resolve(morning, [
      { ...opening, id: "hoy", createdAt: "2027-01-01T10:05:00-06:00" }, opening,
    ])).toBeNull();
    expect(await resolve(morning, [
      { ...opening, id: "venta", providerCode: "0010", turno: "N", createdAt: "2026-12-31T22:51:00-06:00" }, opening,
    ])).toBeNull();
  });

  it("mantiene las reglas de otras empresas y de cierre único", () => {
    for (const config of [{ ...empresa, id: "OTRA", name: "OTRA" }, { ...empresa, unicoCierre: true }]) {
      expect(resolveMorningSalesClosing({
        nowISO: morning, providerCode: "0010", empresa: config,
        validation: { allowed: true, latestClosing: dayClosing, movementsSinceClosing: [opening] },
      })).toBeNull();
    }
  });

  it("conserva la hora real de ventas y asigna el cierre diario a la noche de ayer", () => {
    const pending = buildPendingNightDailyClosing({
      movementId: "venta", turno: "N", createdAt: morning, operationalDateKey: "2026-12-31",
      manager: "Noche", minutesAfterEnd: 90, horarioApertura: "10:00", horarioCierre: "23:00",
      recoveredOpeningId: "apertura-n",
    })!;
    expect(pending.createdAt).toBe("2027-01-01T17:16:08.000Z");
    const closingDate = getPendingNightClosingDate(pending);
    expect(closingDate).toBe("2027-01-01T05:59:00.000Z");
    const schedule = { horarioApertura: "10:00", horarioCierre: "23:00", minutesAfterClose: 90 };
    expect(resolveOperationalDateKeyForSave(closingDate, schedule)).toBe("2026-12-31");
    const afterClosing = {
      ...schedule, latestDailyClosing: { turno: "N" as const, closingDate, createdAt: morning },
    };
    expect(getCashOpeningAvailabilityAfterDailyClosing({
      ...afterClosing, nowISO: "2027-01-01T11:22:00-06:00",
    }).allowed).toBe(true);
    expect(getSalesClosingOperationalDateKey({
      id: "venta", createdAt: morning, turno: "N", pendingNightDailyClosing: pending,
    }, "10:00")).toBe("2026-12-31");
    expect(getSalesClosingOperationalDateKey({
      id: "otra", createdAt: morning, turno: "D",
    }, "10:00")).toBe("2027-01-01");
  });

  it("busca solo encargados N con horas de ayer, incluso al cambiar de año", async () => {
    vi.spyOn(SchedulesService, "getSchedulesByLocationYearMonth").mockImplementation(
      async (companieValue, year, month) =>
        year === 2026 && month === 11
          ? ["Noche", "Refuerzo"].map((employeeName) => ({
              companieValue, year, month, day: 31, shift: "N", horasPorDia: 6, employeeName,
            }))
          : [{ companieValue, year, month, day: 1, shift: "D", horasPorDia: 7, employeeName: "Día" }],
    );
    const { result } = renderHook(() => useShiftScheduleResolver({
      company: "DELIFOOD", empresa, cierreFondoVentasMinutesAfterEnd: 90,
    }));
    const employees = result.current.resolveShiftEmployeesForNow;
    expect(await employees(morning, "2026-12-31")).toMatchObject({
      mode: "available", expectedShift: "N", dateKey: "2026-12-31",
      employees: ["Noche", "Refuerzo"],
    });
    expect(await employees(morning)).toMatchObject({ expectedShift: "D", employees: ["Día"] });
    expect(await employees("2027-01-01T09:00:00-06:00")).toMatchObject({ mode: "manual" });
  });
});

describe("useShiftScheduleResolver month lookup", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("finds the November 30 night shift in Firestore month 10", async () => {
    const nightShift: ScheduleEntry = {
      companieValue: "ALCHACAS",
      employeeName: "ALCHACAS2",
      year: 2026,
      month: 10,
      day: 30,
      shift: "N",
    };
    vi.spyOn(SchedulesService, "getSchedulesByLocationYearMonth").mockImplementation(
      async (_company, year, month) =>
        year === 2026 && month === 10 ? [nightShift] : [],
    );

    const { result } = renderHook(() =>
      useShiftScheduleResolver({
        company: "ALCHACAS",
        empresa: {
          name: "ALCHACAS",
          ubicacion: "ALCHACAS",
          horarioApertura: "08:00",
        } as Empresas,
      }),
    );

    let resolution: Awaited<
      ReturnType<typeof result.current.resolvePreviousNightManagerForNow>
    >;
    await act(async () => {
      resolution = await result.current.resolvePreviousNightManagerForNow(
        "2026-12-01T01:00:00.000Z",
      );
    });

    expect(resolution!).toEqual({
      mode: "auto",
      expectedShift: "N",
      manager: "ALCHACAS2",
    });
  });

  it("keeps zero-based months when validating a configured night shift", async () => {
    const schedules: ScheduleEntry[] = [
      {
        companieValue: "ALCHACAS",
        employeeName: "TM",
        year: 2026,
        month: 10,
        day: 30,
        shift: "D",
      },
      {
        companieValue: "ALCHACAS",
        employeeName: "ALCHACAS2",
        year: 2026,
        month: 10,
        day: 30,
        shift: "N",
      },
    ];
    vi.spyOn(SchedulesService, "getSchedulesByLocationYearMonth").mockResolvedValue(
      schedules,
    );

    const { result } = renderHook(() =>
      useShiftScheduleResolver({
        company: "ALCHACAS",
        empresa: {
          name: "ALCHACAS",
          ubicacion: "ALCHACAS",
          horarioApertura: "08:00",
          horarioCierre: "00:00",
          configurarHorasTurno: true,
          horasTurnoD: 8,
          horasTurnoN: 8,
        } as Empresas,
      }),
    );

    let resolution: Awaited<
      ReturnType<typeof result.current.resolveShiftManagerForNow>
    >;
    await act(async () => {
      resolution = await result.current.resolveShiftManagerForNow(
        "2026-12-01T01:00:00.000Z",
      );
    });

    expect(resolution!).toMatchObject({
      mode: "auto",
      expectedShift: "N",
      manager: "ALCHACAS2",
    });
  });

  it("does not keep a missing shift cached after Control Horario is updated", async () => {
    const nightShift: ScheduleEntry = {
      companieValue: "ALCHACAS",
      employeeName: "ALCHACAS2",
      year: 2026,
      month: 10,
      day: 30,
      shift: "N",
    };
    let schedules: ScheduleEntry[] = [];
    vi.spyOn(SchedulesService, "getSchedulesByLocationYearMonth").mockImplementation(
      async () => schedules,
    );

    const { result } = renderHook(() =>
      useShiftScheduleResolver({
        company: "ALCHACAS",
        empresa: {
          name: "ALCHACAS",
          ubicacion: "ALCHACAS",
          horarioApertura: "08:00",
        } as Empresas,
      }),
    );

    await act(async () => {
      expect(
        await result.current.resolvePreviousNightManagerForNow(
          "2026-12-01T01:00:00.000Z",
        ),
      ).toMatchObject({ mode: "missing" });
    });
    schedules = [nightShift];

    let refreshedResolution: Awaited<
      ReturnType<typeof result.current.resolvePreviousNightManagerForNow>
    >;
    await act(async () => {
      refreshedResolution =
        await result.current.resolvePreviousNightManagerForNow(
          "2026-12-01T01:00:00.000Z",
        );
    });

    expect(refreshedResolution!).toMatchObject({
      mode: "auto",
      manager: "ALCHACAS2",
    });
  });

  it("accepts the expected night shift when no day shift is assigned", () => {
    const resolution = resolveManagerFromControlHorario({
      nowISO: "2026-12-01T01:00:00.000Z",
      empresa: {
        name: "ALCHACAS",
        ubicacion: "ALCHACAS",
        horarioApertura: "07:00",
        horarioCierre: "23:59",
        configurarHorasTurno: false,
        empleados: [
          { Empleado: "ALCHACAS2", hoursPerShift: 8 },
        ],
      } as Empresas,
      monthSchedules: [
        {
          companieValue: "ALCHACAS",
          employeeName: "ALCHACAS2",
          year: 2026,
          month: 10,
          day: 30,
          shift: "N",
        },
      ],
    });

    expect(resolution).toMatchObject({
      mode: "auto",
      expectedShift: "N",
      manager: "ALCHACAS2",
    });
  });
});
