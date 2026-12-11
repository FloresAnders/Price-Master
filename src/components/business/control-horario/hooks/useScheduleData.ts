"use client";

import { useState, useEffect, useMemo, useRef } from "react";
import { SchedulesService } from "../../../../services/schedules";
import type { ScheduleEntry } from "../../../../services/schedules";
import type { ScheduleData, DelifoodHoursData } from "../types";
import { getDelifoodEffectiveHours } from "../delifoodShiftHours";
import type { ConfiguredShiftHours } from "@/utils/companyShiftHours";
import {
  groupCalendarDaysByMonth,
  type CalendarDay,
  type SchedulePeriod,
} from "../calendarPeriod";

interface Props {
  empresa: string;
  year: number;
  month: number;
  selectedPeriod: SchedulePeriod;
  fullMonthView: boolean;
  calendarDays: CalendarDay[];
  usesConfiguredShiftHours: boolean;
  configuredShiftHours: ConfiguredShiftHours | null;
  user: { role?: string } | null;
  assignedEmpresaValue: string | null;
  showToast: (msg: string, type: "success" | "error" | "warning") => void;
  namesList: string[];
}

export function useScheduleData(props: Props) {
  const {
    empresa, year, month, selectedPeriod, fullMonthView, calendarDays,
    usesConfiguredShiftHours, configuredShiftHours,
    user, assignedEmpresaValue, showToast,
    namesList,
  } = props;

  const [scheduleData, setScheduleData] = useState<ScheduleData>({});
  const [delifoodHoursData, setDelifoodHoursData] = useState<DelifoodHoursData>({});
  const scheduleLoadInFlightKeyRef = useRef<string | null>(null);
  const namesListRef = useRef(namesList);
  namesListRef.current = namesList;
  const namesKey = JSON.stringify(namesList);

  const isMonthly = fullMonthView || selectedPeriod === "monthly";
  const monthRanges = useMemo(
    () => groupCalendarDaysByMonth(calendarDays),
    [calendarDays],
  );
  const rangeKey = monthRanges
    .map((range) => `${range.year}-${range.month}:${range.startDay}-${range.endDay}`)
    .join("|");

  useEffect(() => {
    const loadScheduleData = async () => {
      const employeeNames = namesListRef.current;
      if (!empresa || !employeeNames.length) return;

      const loadKey = `${empresa}|${usesConfiguredShiftHours}|${configuredShiftHours?.dayHours ?? ""}|${configuredShiftHours?.nightHours ?? ""}|${rangeKey}`;
      if (scheduleLoadInFlightKeyRef.current === loadKey) return;
      scheduleLoadInFlightKeyRef.current = loadKey;

      if (user?.role === "user" && assignedEmpresaValue && empresa !== assignedEmpresaValue) {
        showToast("Acceso restringido a tu empresa asignada", "error");
        return;
      }

      try {
        const allEntries: ScheduleEntry[] = isMonthly && monthRanges.length === 1
          ? await SchedulesService.getSchedulesByLocationYearMonth(empresa, year, month)
          : (await Promise.all(
              monthRanges.map((range) =>
                SchedulesService.getSchedulesByLocationYearMonthDayRange(
                  empresa,
                  range.year,
                  range.month,
                  range.startDay,
                  range.endDay,
                ),
              ),
            )).flat();

        const newData: ScheduleData = {};
        const newDelifood: DelifoodHoursData = {};

        employeeNames.forEach((name) => {
          newData[name] = {};
          newDelifood[name] = {};
        });

        (allEntries || []).forEach((entry) => {
          if (!entry.employeeName) return;
          if (!newData[entry.employeeName]) newData[entry.employeeName] = {};
          if (entry.shift?.trim()) {
            newData[entry.employeeName][entry.day.toString()] = entry.shift;
          }
          const effectiveHours = usesConfiguredShiftHours
            ? getDelifoodEffectiveHours(
                entry.shift,
                entry.horasPorDia,
                configuredShiftHours,
              )
            : Number(entry.horasPorDia) || 0;
          if (effectiveHours > 0) {
            if (!newDelifood[entry.employeeName]) newDelifood[entry.employeeName] = {};
            newDelifood[entry.employeeName][entry.day.toString()] = { hours: effectiveHours };
          }
        });

        setDelifoodHoursData(newDelifood);
        setScheduleData(newData);
      } catch (error) {
        console.error("Error loading schedule data:", error);
      } finally {
        if (scheduleLoadInFlightKeyRef.current === loadKey) {
          scheduleLoadInFlightKeyRef.current = null;
        }
      }
    };

    loadScheduleData();
  }, [empresa, year, month, usesConfiguredShiftHours, configuredShiftHours, isMonthly, monthRanges, rangeKey, namesKey, user, assignedEmpresaValue, showToast]);

  return { scheduleData, setScheduleData, delifoodHoursData, setDelifoodHoursData };
}
