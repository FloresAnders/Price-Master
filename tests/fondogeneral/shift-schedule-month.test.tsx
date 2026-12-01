// @vitest-environment jsdom

import { act, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { useShiftScheduleResolver } from "@/app/fondogeneral/hooks/useShiftScheduleResolver";
import { SchedulesService, type ScheduleEntry } from "@/services/schedules";
import type { Empresas } from "@/types/firestore";
import { resolveManagerFromControlHorario } from "@/utils/controlHorarioManager";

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
