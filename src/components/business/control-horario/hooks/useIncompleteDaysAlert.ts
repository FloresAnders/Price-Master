"use client";

import { useEffect, useRef, useState } from "react";
import { getIncompletePastDaysForMonth, formatIncompletePastDaysMessage } from "../utils";
import { DUP_WINDOW_MS, STORAGE_KEY_SIGNATURE } from "../constants";
import type { ScheduleData } from "../types";
import {
  groupCalendarDaysByMonth,
  type CalendarDay,
  type SchedulePeriod,
} from "../calendarPeriod";

interface Props {
  empresa: string;
  usesConfiguredShiftHours: boolean;
  selectedPeriod: SchedulePeriod;
  fullMonthView: boolean;
  calendarDays: CalendarDay[];
  scheduleData: ScheduleData;
  empresas: { value: string; names?: string[] }[];
  showToast: (msg: string, type: "warning", duration?: number) => void;
}

export function useIncompleteDaysAlert(props: Props) {
  const {
    empresa, usesConfiguredShiftHours,
    selectedPeriod, fullMonthView, calendarDays,
    scheduleData, empresas, showToast,
  } = props;

  const [incompletePastDaysSignature, setIncompletePastDaysSignature] = useState("");
  const timerRef = useRef<number | null>(null);

  useEffect(() => {
    if (!empresa || usesConfiguredShiftHours) return;

    const empresaEmployees = empresas.find((l) => l.value === empresa)?.names;
    if (!empresaEmployees?.length) return;
    const scheduleDataReady = empresaEmployees.every((name) =>
      Object.prototype.hasOwnProperty.call(scheduleData, name),
    );
    if (!scheduleDataReady) return;

    if (timerRef.current) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }

    timerRef.current = window.setTimeout(() => {
      const today = new Date();
      const isViewingCurrent = calendarDays.some(
        (date) =>
          date.year === today.getFullYear() &&
          date.month === today.getMonth() &&
          date.day === today.getDate(),
      );
      if (!isViewingCurrent) return;

      const isMonthly = fullMonthView || selectedPeriod === "monthly";
      if (isMonthly) return;

      const incompleteDates = groupCalendarDaysByMonth(calendarDays).flatMap((range) =>
        getIncompletePastDaysForMonth(
          scheduleData,
          range.year,
          range.month,
          today,
          range.startDay,
          range.endDay,
        ).map((day) => calendarDays.find(
          (date) => date.year === range.year && date.month === range.month && date.day === day,
        )).filter((date): date is CalendarDay => Boolean(date)),
      );

      if (!incompleteDates.length) {
        setIncompletePastDaysSignature("");
        try { sessionStorage.removeItem(STORAGE_KEY_SIGNATURE); } catch { }
        return;
      }

      const sig = `${empresa}|${selectedPeriod}|${incompleteDates.map((date) => date.key).join(",")}`;
      if (sig === incompletePastDaysSignature) return;

      try {
        const stored = sessionStorage.getItem(STORAGE_KEY_SIGNATURE);
        const now = Date.now();
        if (stored) {
          try {
            const parsed = JSON.parse(stored);
            if (parsed?.sig === sig && typeof parsed?.at === "number" && now - parsed.at < DUP_WINDOW_MS) return;
          } catch { }
        }
        sessionStorage.setItem(STORAGE_KEY_SIGNATURE, JSON.stringify({ sig, at: now }));
      } catch { }

      const message = selectedPeriod === "16-15"
        ? `Hay ${incompleteDates.length} día(s) anterior(es) incompleto(s): ${incompleteDates.map((date) => `${date.day}/${date.month + 1}`).join(", ")}. Deben tener ambos turnos N y D asignados.`
        : formatIncompletePastDaysMessage(incompleteDates.map((date) => date.day));
      showToast(message, "warning", 30000);
      setIncompletePastDaysSignature(sig);
    }, 250);

    return () => {
      if (timerRef.current) window.clearTimeout(timerRef.current);
    };
  }, [empresa, usesConfiguredShiftHours, selectedPeriod, fullMonthView, calendarDays, scheduleData, empresas, showToast, incompletePastDaysSignature]);
}
