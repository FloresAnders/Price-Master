export type SchedulePeriod = "1-15" | "16-30" | "monthly" | "16-15";

export interface CalendarDay {
  year: number;
  month: number;
  day: number;
  key: string;
}

export interface CalendarMonthRange {
  year: number;
  month: number;
  startDay: number;
  endDay: number;
}

function createCalendarDay(year: number, month: number, day: number): CalendarDay {
  return {
    year,
    month,
    day,
    key: `${year}-${String(month + 1).padStart(2, "0")}-${String(day).padStart(2, "0")}`,
  };
}

function createMonthDays(
  year: number,
  month: number,
  startDay: number,
  endDay: number,
): CalendarDay[] {
  return Array.from(
    { length: Math.max(0, endDay - startDay + 1) },
    (_, index) => createCalendarDay(year, month, startDay + index),
  );
}

export function getCalendarDaysForPeriod(
  year: number,
  month: number,
  period: SchedulePeriod,
): CalendarDay[] {
  const anchor = new Date(year, month, 1);
  const anchorYear = anchor.getFullYear();
  const anchorMonth = anchor.getMonth();
  const daysInMonth = new Date(anchorYear, anchorMonth + 1, 0).getDate();

  if (period === "1-15") {
    return createMonthDays(anchorYear, anchorMonth, 1, 15);
  }
  if (period === "16-30") {
    return createMonthDays(anchorYear, anchorMonth, 16, daysInMonth);
  }
  if (period === "monthly") {
    return createMonthDays(anchorYear, anchorMonth, 1, daysInMonth);
  }

  const nextMonth = new Date(anchorYear, anchorMonth + 1, 1);
  return [
    ...createMonthDays(anchorYear, anchorMonth, 16, daysInMonth),
    ...createMonthDays(nextMonth.getFullYear(), nextMonth.getMonth(), 1, 15),
  ];
}

export function groupCalendarDaysByMonth(days: CalendarDay[]): CalendarMonthRange[] {
  return days.reduce<CalendarMonthRange[]>((ranges, date) => {
    const current = ranges.at(-1);
    if (current && current.year === date.year && current.month === date.month) {
      current.endDay = date.day;
      return ranges;
    }
    ranges.push({
      year: date.year,
      month: date.month,
      startDay: date.day,
      endDay: date.day,
    });
    return ranges;
  }, []);
}

function formatMonthShort(date: CalendarDay): string {
  return new Intl.DateTimeFormat("es-CR", { month: "short" })
    .format(new Date(date.year, date.month, 1))
    .replace(".", "")
    .toLowerCase();
}

export function formatCalendarDayLabel(date: CalendarDay, includeMonth: boolean): string {
  return includeMonth ? `${date.day} ${formatMonthShort(date)}` : String(date.day);
}

export function formatCalendarPeriodLabel(days: CalendarDay[]): string {
  const first = days[0];
  const last = days.at(-1);
  if (!first || !last) return "";
  return `${formatCalendarDayLabel(first, true)} ${first.year} – ${formatCalendarDayLabel(last, true)} ${last.year}`;
}
