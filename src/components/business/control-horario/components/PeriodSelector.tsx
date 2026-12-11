"use client";

import type { SchedulePeriod } from "../calendarPeriod";

interface Props {
  selectedPeriod: SchedulePeriod;
  fullMonthView: boolean;
  daysInMonth: number;
  onSelect: (period: SchedulePeriod) => void;
}

const PERIODS: SchedulePeriod[] = ["1-15", "16-30", "monthly", "16-15"];

export default function PeriodSelector({
  selectedPeriod,
  fullMonthView,
  daysInMonth,
  onSelect,
}: Props) {
  return (
    <div className="flex gap-2 flex-wrap">
      {PERIODS.map((period) => {
        const isActive = period === "monthly"
          ? fullMonthView
          : !fullMonthView && selectedPeriod === period;
        const label = period === "monthly"
          ? (fullMonthView ? "Quincenal" : "Mensual")
          : period === "16-30"
            ? `16-${daysInMonth}`
            : period;

        return (
          <button
            key={period}
            type="button"
            aria-pressed={isActive}
            className={`px-4 py-2 text-xs font-semibold rounded-lg border-2 transition-all ${isActive ? "bg-gradient-to-r from-cyan-500 to-blue-500 text-white border-cyan-500" : "border-[var(--input-border)] text-[var(--foreground)] hover:border-cyan-500"}`}
            onClick={() => onSelect(period)}
          >
            {label}
          </button>
        );
      })}
    </div>
  );
}
