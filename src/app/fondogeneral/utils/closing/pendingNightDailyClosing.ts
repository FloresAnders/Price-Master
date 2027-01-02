import type { PendingNightDailyClosing } from "@/services/movimientos-fondos";
import type { Empresas } from "@/types/firestore";
import { getCostaRicaDateKeyAndMinute, getCostaRicaOperationalDateKey } from "@/utils/controlHorarioManager";
import { getConfiguredShiftHours } from "@/utils/companyShiftHours";
import { APERTURA_FONDO_PROVIDER_CODE } from "../../constants";
import type { FondoEntry } from "../../types";
import { buildCostaRicaDayRange } from "../costaRicaDay";
import type { FondoGeneralOpeningValidationResult } from "../fondo/openingRequirement";

export type { PendingNightDailyClosing } from "@/services/movimientos-fondos";

export type MorningSalesClosing = {
  operationalDateKey: string;
  openingId: string;
  providerCode: string;
  invoiceNumber: string;
};

function isNextMorning(iso: string, dateKey: string) {
  const now = getCostaRicaDateKeyAndMinute(iso);
  if (!now || now.minuteOfDay >= 12 * 60) return false;
  const startOfToday = Date.parse(buildCostaRicaDayRange(now.dateKey).startIso);
  return getCostaRicaDateKeyAndMinute(new Date(startOfToday - 1).toISOString())?.dateKey === dateKey;
}

export function resolveMorningSalesClosing(args: {
  nowISO: string;
  empresa: Empresas | null | undefined;
  providerCode: string | null;
  validation: FondoGeneralOpeningValidationResult;
}): MorningSalesClosing | null {
  const { empresa, validation, providerCode, nowISO } = args;
  if (
    !validation.allowed ||
    !providerCode ||
    !empresa ||
    (empresa.id || empresa.name || "").trim().toUpperCase() !== "DELIFOOD" ||
    !getConfiguredShiftHours(empresa) ||
    empresa.unicoCierre ||
    validation.latestClosing?.turno !== "D" ||
    validation.latestClosing.singleClosingReason
  ) {
    return null;
  }

  const operationalDateKey = getCostaRicaOperationalDateKey(
    validation.latestClosing.closingDate, empresa.horarioApertura,
  );
  if (!operationalDateKey || !isNextMorning(nowISO, operationalDateKey)) return null;

  // La consulta de apertura ya trae los movimientos posteriores al cierre D, más recientes primero.
  const movements = validation.movementsSinceClosing ?? [];
  const opening = movements.find((entry) =>
    entry.accountId === "FondoGeneral" && entry.providerCode === APERTURA_FONDO_PROVIDER_CODE,
  );
  if (
    !opening?.id ||
    getCostaRicaDateKeyAndMinute(opening.createdAt)?.dateKey !== operationalDateKey ||
    movements.some((entry) => entry.accountId === "FondoGeneral" &&
      (entry.providerCode === providerCode || entry.criticalDeletionKind === "sales-fund-closing"))
  ) return null;
  const [, month, day] = operationalDateKey.split("-");
  return { operationalDateKey, openingId: opening.id, providerCode, invoiceNumber: day + month };
}

// Ventas conserva la hora real para calcular el saldo. El cierre diario pertenece al día recuperado.
export function getPendingNightClosingDate(pending: PendingNightDailyClosing): string {
  if (!pending.recoveredOpeningId || !isNextMorning(pending.createdAt, pending.operationalDateKey)) {
    return pending.createdAt;
  }
  const end = buildCostaRicaDayRange(pending.operationalDateKey).endIsoExclusive;
  return new Date(Date.parse(end) - 60_000).toISOString();
}

export function getSalesClosingOperationalDateKey(
  entry: Pick<FondoEntry, "id" | "createdAt" | "turno" | "pendingNightDailyClosing">,
  horarioApertura?: string | null,
) {
  const pending = entry.pendingNightDailyClosing;
  const date = entry.turno === "N" && pending && pending.movementId === entry.id &&
    Date.parse(pending.createdAt) === Date.parse(entry.createdAt)
    ? getPendingNightClosingDate(pending)
    : entry.createdAt;
  return getCostaRicaOperationalDateKey(date, horarioApertura);
}

export function shouldBypassPendingNightDailyClosing(args: {
  isAdminOrSuperAdmin: boolean;
  bloquearCierre?: boolean | null;
}): boolean {
  return args.isAdminOrSuperAdmin || args.bloquearCierre === false;
}

export function buildPendingNightDailyClosing(args: {
  movementId: string;
  recoveredOpeningId?: string;
  turno?: "D" | "N";
  createdAt: string;
  operationalDateKey: string;
  manager: string;
  minutesAfterEnd: number;
  horarioApertura?: string | null;
  horarioCierre?: string | null;
  singleClosing?: boolean;
}): PendingNightDailyClosing | null {
  if (args.singleClosing) return null;
  if (args.turno !== "N") return null;

  const createdAtMs = Date.parse(args.createdAt);
  const minutesAfterEnd = Math.max(
    0,
    Number.isFinite(Number(args.minutesAfterEnd))
      ? Math.trunc(Number(args.minutesAfterEnd))
      : 0,
  );
  if (
    !Number.isFinite(createdAtMs) ||
    !/^\d{4}-\d{2}-\d{2}$/.test(args.operationalDateKey) ||
    !args.movementId.trim()
  ) {
    return null;
  }

  const parseMinuteOfDay = (value: unknown): number | null => {
    const match = String(value || "")
      .trim()
      .match(/^(\d{2}):(\d{2})$/);
    if (!match) return null;
    const hour = Number(match[1]);
    const minute = Number(match[2]);
    if (hour < 0 || hour > 23 || minute < 0 || minute > 59) return null;
    return hour * 60 + minute;
  };
  const openingMinute = parseMinuteOfDay(args.horarioApertura);
  const closingMinute = parseMinuteOfDay(args.horarioCierre);
  const [year, month, day] = args.operationalDateKey.split("-").map(Number);
  const scheduledEndMs =
    closingMinute === null
      ? null
      : Date.UTC(
          year,
          month - 1,
          day +
            (openingMinute !== null && closingMinute <= openingMinute ? 1 : 0),
          6,
          closingMinute,
        );
  const dueAtMs =
    (scheduledEndMs !== null && Number.isFinite(scheduledEndMs)
      ? scheduledEndMs
      : createdAtMs) +
    minutesAfterEnd * 60_000;

  return {
    version: 1,
    movementId: args.movementId,
    ...(args.recoveredOpeningId ? { recoveredOpeningId: args.recoveredOpeningId } : {}),
    turno: "N",
    createdAt: new Date(createdAtMs).toISOString(),
    dueAt: new Date(dueAtMs).toISOString(),
    operationalDateKey: args.operationalDateKey,
    manager: String(args.manager || "").trim(),
    minutesAfterEnd,
  };
}

export function getPendingNightDailyClosingStatus(
  pending: PendingNightDailyClosing | null | undefined,
  nowISO: string,
): "none" | "waiting" | "due" {
  if (!pending) return "none";
  const dueAtMs = Date.parse(pending.dueAt);
  const nowMs = Date.parse(nowISO);
  if (!Number.isFinite(dueAtMs) || !Number.isFinite(nowMs)) return "none";
  return nowMs >= dueAtMs ? "due" : "waiting";
}

export function clearPendingNightDailyClosingForSavedClosing(
  pending: PendingNightDailyClosing | null | undefined,
  closing: {
    turno?: "D" | "N";
    operationalDateKey?: string | null;
  },
): PendingNightDailyClosing | null {
  if (!pending) return null;
  if (
    closing.turno === "N" &&
    closing.operationalDateKey === pending.operationalDateKey
  ) {
    return null;
  }
  return pending;
}
