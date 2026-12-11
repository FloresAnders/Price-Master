"use client";

import { useMemo, useState } from "react";
import {
  formatCalendarPeriodLabel,
  getCalendarDaysForPeriod,
  type SchedulePeriod,
} from "../calendarPeriod";

export function useCalendarState() {
  const [currentDate, setCurrentDate] = useState(() => {
    const today = new Date();
    return new Date(today.getFullYear(), today.getMonth(), 1);
  });
  const [viewMode, setViewMode] = useState<"first" | "second">(() => {
    return new Date().getDate() > 15 ? "second" : "first";
  });
  const [selectedPeriod, setSelectedPeriod] = useState<SchedulePeriod>(() => {
    return new Date().getDate() > 15 ? "16-30" : "1-15";
  });
  const [fullMonthView, setFullMonthView] = useState(false);

  const year = currentDate.getFullYear();
  const month = currentDate.getMonth();
  const monthName = currentDate.toLocaleDateString("es-CR", { month: "long", year: "numeric" });
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const effectivePeriod: SchedulePeriod = fullMonthView ? "monthly" : selectedPeriod;
  const calendarDays = useMemo(
    () => getCalendarDaysForPeriod(year, month, effectivePeriod),
    [year, month, effectivePeriod],
  );
  const daysToShow = calendarDays.map((date) => date.day);
  const periodLabel = effectivePeriod === "16-15"
    ? formatCalendarPeriodLabel(calendarDays)
    : monthName;

  const changeMonth = (direction: "prev" | "next") => {
    setCurrentDate((prev) => {
      return new Date(
        prev.getFullYear(),
        prev.getMonth() + (direction === "prev" ? -1 : 1),
        1,
      );
    });
  };

  return {
    currentDate, setCurrentDate,
    viewMode, setViewMode,
    selectedPeriod, setSelectedPeriod,
    fullMonthView, setFullMonthView,
    changeMonth,
    year, month, monthName, periodLabel, daysInMonth, calendarDays, daysToShow,
  };
}
