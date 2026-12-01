// @vitest-environment jsdom

import { act, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { useShiftScheduleResolver } from "@/app/fondogeneral/hooks/useShiftScheduleResolver";
import { SchedulesService, type ScheduleEntry } from "@/services/schedules";
import type { Empresas } from "@/types/firestore";

describe("useShiftScheduleResolver month lookup", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("finds the November 30 night shift in Firestore month 11", async () => {
    const nightShift: ScheduleEntry = {
      companieValue: "ALCHACAS",
      employeeName: "ALCHACAS2",
      year: 2026,
      month: 11,
      day: 30,
      shift: "N",
    };
    vi.spyOn(SchedulesService, "getSchedulesByLocationYearMonth").mockImplementation(
      async (_company, year, month) =>
        year === 2026 && month === 11 ? [nightShift] : [],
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
});
