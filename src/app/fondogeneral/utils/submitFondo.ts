import { db } from "@/config/firebase";
import {
  getCostaRicaOperationalDateKey,
  getOccupiedClosingShifts,
  isFondoVentasPostCloseGraceOnNextDay,
  isWithinFondoVentasNightClosingWindow,
  resolveFondoVentasClosingShift,
  resolveManagerFromControlHorario,
} from "@/utils/controlHorarioManager";
import {
  FacturasService,
  isFacturaPendingForClosing,
  type AppliedCreditNote,
  type FacturaMovement,
} from "../../../services/facturas";
import { findLatestMovementByInvoiceNumber, sendDuplicateInvoiceAlertEmail } from "../../../services/duplicate-invoice-alert";
import { MovimientosFondosService, type MovementCurrencyKey } from "../../../services/movimientos-fondos";
import { ProvidersService } from "../../../services/providers";
import {
  ClosingTimeExtensionsService,
  getEffectiveMinutesAfterEnd,
  type ClosingTimeExtensionRecord,
} from "@/services/closing-time-extensions";
import {
  CIERRE_FONDO_VENTAS_PROVIDER_NAME,
  CACHE_TTL_MS,
  CIERRE_FONDO_VENTAS_MINUTES_AFTER_END,
  CIERRE_FONDO_VENTAS_MINUTES_BEFORE_END,
  MAX_AUDIT_EDITS,
  SINGLE_CLOSING_REASON_PREFIX,
} from "../constants";
import { getFondoMovementCooldownRemainingMs } from "@/utils/companyMovementCooldown";
import {
  acquireClosingGuard,
  releaseClosingGuard,
  touchClosingGuard,
} from "./closing/closingGuards";
import {
  getSingleClosingReasonFromNotes,
  SINGLE_CLOSING_REASON_INVALID_MESSAGE,
  validateSingleClosingReason,
} from "./closing/singleClosingReason";
import { sendMovementNotification } from "./fondo/notifications";
import { validateFondoGeneralOpeningRequirement } from "./fondo/openingRequirement";
import { buildV2MovementsCacheKey } from "../utils/v2movements";
import { invalidateFondoCache } from "@/services/fondo-cache";
import type { FondoEntry } from "../types";
import {
  compressAuditHistory,
  formatToastWaitTime,
  getChangedFields,
  getEffectiveLastCreatedAtMs,
  isCierreFondoVentasMovement,
  isIngresoDesdeFondoVentasMovement,
  isInventoryPurchasePaymentType,
  isInventoryPurchaseProviderType,
  isEgresoType,
  isCreditNotePaymentRoundUpEligible,
  isPaidFcrMovement,
  normalizeInvoiceDocType,
  parseLastCreatedCooldown,
  resolveEffectiveEgresoAmount,
  roundCreditNotePaymentAmount,
  roundMoney2,
} from "../utils/helpers";
import { getDoc, writeBatch } from "firebase/firestore";
import { commitFcrPayments } from "./invoicePayment/fcrLedgerTransaction";
import { reportFcrPaymentAfterMainSaveFailure } from "./invoicePayment/fcrPartialSaveRecovery";
import { getAuthoritativeNowISO } from "@/utils/serverTime";
import { calculateTotalRoundingSummary } from "./fondo/totalRounding";
import {
  buildPendingNightDailyClosing,
  getSalesClosingOperationalDateKey,
  resolveMorningSalesClosing,
  shouldBypassPendingNightDailyClosing,
  type MorningSalesClosing,
} from "./closing/pendingNightDailyClosing";

export interface SubmitFondoDeps {
  morningSalesClosing?: MorningSalesClosing | null;
  [key: string]: any;
}

export async function handleSubmitFondo(deps: SubmitFondoDeps) {
  const {
    company,
    isSaving,
    movementSubmitInProgressRef,
    manager,
    isCajaNegra,
    editingEntryId,
    getTodayInvoiceMMDD,
    invoiceNumber,
    extraInvoices = [],
    invoiceDocType,
    selectedProvider,
    setProviderError,
    selectedProviderExists,
    editingEntry,
    setInvoiceError,
    isRegularUser,
    accountKey,
    namespace,
    configurarHorasTurno,
    empresaUsesSingleClosing,
    activeEmpresaForCompany,
    getFGMonthlySchedulesCached,
    resolveShiftTimingForNow,
    resolveShiftEmployeesForNow,
    setConfiguredShiftEmployees,
    setMissingShiftExpectedShift,
    setMissingShiftDateKey,
    setMissingShiftModalOpen,
    setManager,
    setManagerError,
    manager2,
    isEditingPaidFcrMovement,
    setManager2Error,
    isEgreso,
    isIngreso,
    egreso,
    ingreso,
    roundUpInvoicePayment = false,
    roundUpMainInvoicePayment = true,
    roundUpTotalToThousand = false,
    confirmedRoundUpSelections,
    notes,
    movementProviders,
    paymentType,
    setAmountError,
    showToast,
    selectedAppliedCreditNoteIds,
    selectedProviderPendingCreditNotes,
    setPendingZeroAmountCreditNoteModalOpen,
    isAdminUser,
    isSuperAdminUser,
    ledgerSnapshot,
    fondoEntries,
    initialAmount,
    lastMovementCreatedAtRef,
    lastMovementDedupeRef,
    lastEditSaveTimestampRef,
    setIsSaving,
    editingInProgressRef,
    persistMovementToFirestore,
    persistCreatedMovement,
    setFondoEntries,
    setLedgerSnapshot,
    setPendingCierreDeCaja,
    movementAutoCloseLocked,
    resetFondoForm,
    setMovementModalOpen,
    ownerAdminEmail,
    activeOwnerId,
    user,
    manualCreditNoteDrafts = [],
    setSelectedProviderPendingCreditNotes,
    setSelectedAppliedCreditNoteIds,
    pendingClosingCreditInvoices,
    selectedPendingCreditInvoiceIds,
    setPendingClosingCreditInvoices,
    selectedProviderPendingCreditInvoices,
    setSelectedPendingCreditInvoiceIds,
    setFcrPaymentRecovery,
    v2MovementsCacheRef,
    rebuildEntriesFromV2Cache,
    applyLedgerStateFromStorage,
    applyConfirmedLedger,
    setNegativeBalanceModal,
    providers,
    movementCurrency,
    solicitarApertura = true,
    cierreFondoVentasTurnoSelection = "",
    morningSalesClosing,
    fondoMovementIntervalSeconds,
  } = deps;

  const hasConfirmedRoundUpSelections =
    Array.isArray(confirmedRoundUpSelections) &&
    confirmedRoundUpSelections.length > 0;
  const roundUpEnabledForSubmit =
    hasConfirmedRoundUpSelections || roundUpInvoicePayment;
  const mainRoundUpSelectedForSubmit = hasConfirmedRoundUpSelections
    ? confirmedRoundUpSelections[0] === true
    : roundUpMainInvoicePayment;
  const extraRoundUpSelectedForSubmit = (extra: any, index: number) =>
    hasConfirmedRoundUpSelections
      ? confirmedRoundUpSelections[index + 1] === true
      : extra.roundUpToThousand !== false;

  if (!company) return;
  if (isSaving || movementSubmitInProgressRef.current) return; // Prevenir múltiples envíos

  let hasErrors = false;
  let nowISO: string;
  try {
    nowISO = await getAuthoritativeNowISO();
  } catch (err) {
    console.error("[FG] No se pudo validar la hora del servidor:", err);
    setProviderError("No se pudo validar la hora del servidor. Revisa conexión e intenta de nuevo.");
    showToast?.("No se pudo validar la hora del servidor. Movimiento bloqueado.", "error");
    return;
  }
  const serverNowMs = new Date(nowISO).getTime();
  let effectiveManager = manager;

  // Fondos alternativos: solo colaboradores usan automáticamente su identidad.
  // Cuenta principal conserva el encargado seleccionado.
  if (
    accountKey !== "FondoGeneral" &&
    user?.accountType === "collaborator"
  ) {
    effectiveManager =
      String(user.fullName || user.name || user.email || user.id || "").trim();
    setManager(effectiveManager);
    setManagerError("");
  }

  const recovery = !editingEntryId && accountKey === "FondoGeneral" &&
    namespace === "fg" && configurarHorasTurno && morningSalesClosing?.providerCode === selectedProvider
    ? morningSalesClosing
    : null;
  const effectiveInvoiceNumber = recovery
    ? recovery.invoiceNumber
    : isCajaNegra && accountKey !== "Tiempos" && !editingEntryId
      ? getTodayInvoiceMMDD()
      : invoiceNumber;

  if (!selectedProvider) {
    setProviderError("Selecciona un proveedor");
    hasErrors = true;
  } else {
    setProviderError("");
  }

  const providerExists = selectedProviderExists;
  if (
    !providerExists &&
    !(editingEntryId && editingEntry?.providerCode === selectedProvider)
  ) {
    setProviderError("Proveedor no válido");
    hasErrors = true;
  }

  if (!/^[0-9]{1,4}$/.test(effectiveInvoiceNumber)) {
    setInvoiceError("Ingresa un número de factura válido (1-4 dígitos)");
    hasErrors = true;
  } else {
    setInvoiceError("");
  }

  const shouldAutoManagerFromControlHorario =
    isRegularUser &&
    accountKey === "FondoGeneral" &&
    namespace === "fg" &&
    !editingEntryId &&
    !configurarHorasTurno;

  if (shouldAutoManagerFromControlHorario) {
    try {
      const empresa = activeEmpresaForCompany;
      if (empresa) {
        const normalizedCompany = (company || "").trim();
        const companyKeysToTry = (() => {
          const set = new Set<string>();
          if (normalizedCompany) set.add(normalizedCompany);
          [empresa?.name, empresa?.ubicacion, empresa?.id]
            .map((v) =>
              typeof v === "string" ? v.trim() : String(v || "").trim(),
            )
            .filter(Boolean)
            .forEach((v) => set.add(v));
          return Array.from(set);
        })();

        const parts = new Intl.DateTimeFormat("en-US", {
          timeZone: "America/Costa_Rica",
          year: "numeric",
          month: "2-digit",
        }).formatToParts(new Date(nowISO));
        const year = Number(parts.find((p) => p.type === "year")?.value);
        const month1 = Number(parts.find((p) => p.type === "month")?.value);
        const month0 = Math.max(0, Math.min(11, month1 - 1));

        if (Number.isFinite(year) && Number.isFinite(month1)) {
        const schedulesLists = await Promise.all(
            companyKeysToTry.map((key: string) =>
              getFGMonthlySchedulesCached(key, year, month0),
            ),
          );
          const monthSchedules = schedulesLists.flat();
          const resolution = resolveManagerFromControlHorario({
            nowISO,
            empresa,
            monthSchedules,
            closingMovements: fondoEntries as Array<{
              createdAt?: string;
              providerCode?: string;
            }>,
            providers: movementProviders as Array<{
              code: string;
              name?: string | null;
            }>,
            cierreFondoVentasMinutesAfterEnd:
              activeEmpresaForCompany.cierreFondoVentasMinutesAfterEnd ??
              CIERRE_FONDO_VENTAS_MINUTES_AFTER_END,
          });

          if (resolution.mode === "missing") {
            setMissingShiftExpectedShift(resolution.expectedShift);
            setMissingShiftDateKey(resolution.dateKey);
            setMissingShiftModalOpen(true);
            return;
          }

          if (resolution.mode === "auto") {
            effectiveManager = resolution.manager;
            setManager(resolution.manager);
            setManagerError("");
          }
        }
      }
    } catch (err) {
      console.error("[FG] Error resolving manager from control horario:", err);
    }
  }

  const shouldValidateConfiguredShiftManager =
    configurarHorasTurno &&
    accountKey === "FondoGeneral" &&
    namespace === "fg" &&
    !editingEntryId;
  if (shouldValidateConfiguredShiftManager) {
    try {
      const resolution = await resolveShiftEmployeesForNow(nowISO, recovery?.operationalDateKey);
      if (!resolution || resolution.mode === "manual") {
        setManagerError("Fuera del horario operativo configurado");
        showToast(
          "Los movimientos están fuera del horario operativo y de la ventana posterior de cierre.",
          "warning",
          6000,
        );
        return;
      }
      if (resolution.mode === "missing") {
        setMissingShiftExpectedShift(resolution.expectedShift);
        setMissingShiftDateKey(resolution.dateKey);
        setMissingShiftModalOpen(true);
        return;
      }

      setConfiguredShiftEmployees(resolution.employees);
      if (!resolution.employees.includes(effectiveManager)) {
        setManagerError(
          `Selecciona un encargado asignado al turno ${resolution.expectedShift}.`,
        );
        return;
      }
    } catch (err) {
      console.error("[FG] Error validating configured shift manager:", err);
      setManagerError("No se pudo validar el turno actual");
      showToast(
        "No se pudo validar la hora del servidor. Guardado bloqueado.",
        "error",
        6000,
      );
      return;
    }
  }

  if (isEditingPaidFcrMovement) {
    setManagerError("");
    setManager2Error("");
  } else if (!effectiveManager) {
    setManagerError("Selecciona un encargado");
    hasErrors = true;
  } else {
    setManagerError("");
    setManager2Error("");
  }
  const parseAccountAmount = (value: string) => {
    const parsed = Number.parseFloat(value);
    return Number.isFinite(parsed)
      ? Math.round(parsed * 100) / 100
      : Number.NaN;
  };
  const egresoValue = isEgreso ? parseAccountAmount(egreso) : 0;
  const ingresoValue = isIngreso ? parseAccountAmount(ingreso) : 0;
  const trimmedNotes = notes.trim();
  const movementSelectedProviderData = movementProviders.find(
      (p: any) => p.code === selectedProvider,
  );
  const isCierreFondoVentasSelection =
    movementSelectedProviderData?.name?.toUpperCase() ===
      CIERRE_FONDO_VENTAS_PROVIDER_NAME ||
    String(selectedProvider || "").trim().toUpperCase() ===
      CIERRE_FONDO_VENTAS_PROVIDER_NAME;
  const canBypassClosingWindows = isAdminUser || isSuperAdminUser;
  if (recovery && (!isCierreFondoVentasSelection || invoiceDocType !== "FCO")) {
    showToast("El cierre pendiente solo admite CIERRE FONDO VENTAS de contado.", "warning", 5000);
    return;
  }
  const bypassPendingNightDailyClosing = shouldBypassPendingNightDailyClosing({
    isAdminOrSuperAdmin: canBypassClosingWindows,
    bloquearCierre: activeEmpresaForCompany?.bloquearCierre,
  });
  const cierreFondoVentasBaseMinutesAfterEnd =
    activeEmpresaForCompany?.cierreFondoVentasMinutesAfterEnd ??
    CIERRE_FONDO_VENTAS_MINUTES_AFTER_END;
  const cierreFondoVentasOperationalDateKey = isCierreFondoVentasSelection
    ? recovery?.operationalDateKey ?? getCostaRicaOperationalDateKey(
        nowISO,
        activeEmpresaForCompany?.horarioApertura,
      )
    : null;
  let cierreFondoVentasApprovedDayExtension: ClosingTimeExtensionRecord | null = null;
  let cierreFondoVentasApprovedNightExtension: ClosingTimeExtensionRecord | null = null;
  if (isCierreFondoVentasSelection && company && !recovery) {
    try {
      const [dayExtension, nightExtension] = await Promise.all([
        ClosingTimeExtensionsService.getApprovedExtensionForClosingWindow({
            company,
            operationalDateKey: cierreFondoVentasOperationalDateKey,
            turno: "D",
            nowISO,
          }),
        ClosingTimeExtensionsService.getApprovedExtensionForClosingWindow({
            company,
            operationalDateKey: cierreFondoVentasOperationalDateKey,
            turno: "N",
            nowISO,
          }),
      ]);
      cierreFondoVentasApprovedDayExtension = dayExtension;
      cierreFondoVentasApprovedNightExtension = nightExtension;
    } catch (err) {
      console.error("[FG] Error loading cierre fondo ventas extension:", err);
    }
  }
  const cierreFondoVentasEffectiveDayMinutesAfterEnd = getEffectiveMinutesAfterEnd(
    cierreFondoVentasBaseMinutesAfterEnd,
    cierreFondoVentasApprovedDayExtension,
    nowISO,
  );
  const cierreFondoVentasEffectiveNightMinutesAfterEnd = getEffectiveMinutesAfterEnd(
    cierreFondoVentasBaseMinutesAfterEnd,
    cierreFondoVentasApprovedNightExtension,
    nowISO,
  );
  let shouldPrefixSingleClosingReason = false;

  if (
    isCierreFondoVentasSelection &&
    !recovery &&
    !editingEntryId &&
    activeEmpresaForCompany
  ) {
    try {
      const normalizedCompany = (company || "").trim();
      const companyKeysToTry = (() => {
        const set = new Set<string>();
        if (normalizedCompany) set.add(normalizedCompany);
        [activeEmpresaForCompany?.name, activeEmpresaForCompany?.ubicacion, activeEmpresaForCompany?.id]
          .map((v) =>
            typeof v === "string" ? v.trim() : String(v || "").trim(),
          )
          .filter(Boolean)
          .forEach((v) => set.add(v));
        return Array.from(set);
      })();

      if (companyKeysToTry.length > 0) {
        const isInNightClosingWindow = isWithinFondoVentasNightClosingWindow({
          nowISO,
          horarioCierre: activeEmpresaForCompany.horarioCierre,
          minutesBeforeEnd:
            activeEmpresaForCompany.cierreFondoVentasMinutesBeforeEnd ??
            CIERRE_FONDO_VENTAS_MINUTES_BEFORE_END,
          minutesAfterEnd: cierreFondoVentasEffectiveNightMinutesAfterEnd,
        });
        const isPostCloseGraceOnNextDay =
          isFondoVentasPostCloseGraceOnNextDay({
            nowISO,
            horarioCierre: activeEmpresaForCompany.horarioCierre,
            minutesAfterEnd: cierreFondoVentasEffectiveNightMinutesAfterEnd,
          });
        const operationalDateKey = getCostaRicaOperationalDateKey(
          nowISO,
          activeEmpresaForCompany.horarioApertura,
        );
        const hasDayClosingForOperationalDate = fondoEntries.some((entry: FondoEntry) => {
          const createdAt = String(entry.createdAt || "");
          const createdAtMs = new Date(createdAt).getTime();
          const provider = movementProviders.find(
            (p: any) => p.code === entry.providerCode,
          );
          return (
            provider?.name?.toUpperCase() === CIERRE_FONDO_VENTAS_PROVIDER_NAME &&
            Number.isFinite(createdAtMs) &&
            getSalesClosingOperationalDateKey(
              entry,
              activeEmpresaForCompany.horarioApertura,
            ) === operationalDateKey &&
            !isWithinFondoVentasNightClosingWindow({
              nowISO: createdAt,
              horarioCierre: activeEmpresaForCompany.horarioCierre,
              minutesBeforeEnd:
                activeEmpresaForCompany.cierreFondoVentasMinutesBeforeEnd ??
                CIERRE_FONDO_VENTAS_MINUTES_BEFORE_END,
              minutesAfterEnd:
                activeEmpresaForCompany.cierreFondoVentasMinutesAfterEnd ??
                CIERRE_FONDO_VENTAS_MINUTES_AFTER_END,
            })
          );
        });

        if (
          !canBypassClosingWindows &&
          isInNightClosingWindow &&
          !isPostCloseGraceOnNextDay &&
          !hasDayClosingForOperationalDate &&
          !empresaUsesSingleClosing
        ) {
          shouldPrefixSingleClosingReason = true;
          const singleClosingReason = getSingleClosingReasonFromNotes(trimmedNotes);
          if (!validateSingleClosingReason(singleClosingReason).valid) {
            showToast(
              SINGLE_CLOSING_REASON_INVALID_MESSAGE,
              "warning",
              6000,
            );
            return;
          }
        }
      }
    } catch (err) {
      console.error("[FG] Error validating single-closing reason for cierre fondo ventas:", err);
    }
  }
  const normalizedPersistedNotes =
    shouldPrefixSingleClosingReason &&
    trimmedNotes.length > 0 &&
    !trimmedNotes.startsWith(SINGLE_CLOSING_REASON_PREFIX)
      ? `${SINGLE_CLOSING_REASON_PREFIX}${trimmedNotes}`
      : trimmedNotes;
  const shouldMirrorMovementToFacturas = !isCajaNegra && isInventoryPurchaseProviderType(
    movementSelectedProviderData?.type,
  );

  const effectiveInvoiceDocType = normalizeInvoiceDocType(invoiceDocType) as "FCO" | "FCR";
  const minimumValidAmount =
    accountKey === "FondoGeneral" &&
    movementCurrency === "CRC" &&
    effectiveInvoiceDocType === "FCO"
      ? 999.99
      : 0;
  const minimumAmountMessage =
    minimumValidAmount === 999.99
      ? "mayor a ₡999.99"
      : "válido";

  if (
    isEgreso &&
    (Number.isNaN(egresoValue) || egresoValue <= minimumValidAmount)
  ) {
    setAmountError(`Ingresa un monto ${minimumAmountMessage} para egreso`);
    hasErrors = true;
  } else if (
    isIngreso &&
    (Number.isNaN(ingresoValue) || ingresoValue <= minimumValidAmount)
  ) {
    setAmountError(`Ingresa un monto ${minimumAmountMessage} para ingreso`);
    hasErrors = true;
  } else {
    setAmountError("");
  }

  if (hasErrors) return;

  const selectedZeroAmountNC = selectedAppliedCreditNoteIds.some((id: string) =>
    selectedProviderPendingCreditNotes.some(
      (note: any) => note.id === id && note.amount === 0,
    ),
  );
  if (selectedZeroAmountNC) {
    setPendingZeroAmountCreditNoteModalOpen(true);
    return;
  }

  if (
    isEgreso &&
    (Number.isNaN(egresoValue) || egresoValue <= minimumValidAmount)
  )
    return;
  if (
    isIngreso &&
    (Number.isNaN(ingresoValue) || ingresoValue <= minimumValidAmount)
  )
    return;

  const roundedIngresoValue =
    isIngreso && effectiveInvoiceDocType === "FCO"
      ? roundCreditNotePaymentAmount(
          ingresoValue,
          movementCurrency,
          accountKey,
          roundUpEnabledForSubmit &&
            mainRoundUpSelectedForSubmit &&
            isCreditNotePaymentRoundUpEligible(
              ingresoValue,
              movementCurrency,
              accountKey,
            ),
        )
      : ingresoValue;
  if (!editingEntryId && effectiveInvoiceDocType === "FCR") {
    setInvoiceError(
      "Las facturas a crédito se crean desde Facturas de crédito y notas de crédito.",
    );
    return;
  }

  if (effectiveInvoiceDocType === "FCR" && !shouldMirrorMovementToFacturas) {
    setInvoiceError(
      'Solo los proveedores de tipo "COMPRA INVENTARIO" pueden generar facturas.',
    );
    return;
  }

  // Validar facturas adicionales (factura #2 en adelante) antes de persistir.
  if (!editingEntryId && extraInvoices.length > 0) {
    if (effectiveInvoiceDocType === "FCR") {
      showToast(
        "Las facturas adicionales solo están disponibles para movimientos de contado (FCO).",
        "warning",
        5000,
      );
      return;
    }
    for (let index = 0; index < extraInvoices.length; index += 1) {
      const extra = extraInvoices[index];
      const extraInvoiceNumber = String(extra.invoiceNumber || "").trim();
      const extraAmount = Number.parseFloat(
        String(extra.amount || "").replace(/\s/g, ""),
      );
      if (!/^[0-9]{1,4}$/.test(extraInvoiceNumber)) {
        showToast(
          `Ingresa un número de factura válido (1-4 dígitos) en la factura #${index + 2}.`,
          "warning",
          5000,
        );
        return;
      }
      if (!Number.isFinite(extraAmount) || extraAmount <= 0) {
        showToast(
          `Ingresa un monto válido en la factura #${index + 2}.`,
          "warning",
          5000,
        );
        return;
      }
      const extraCreditNotesTotal = (extra.creditNotes ?? []).reduce(
        (sum: number, creditNote: any) =>
          sum +
          Math.max(0, roundMoney2(Number(creditNote?.amount) || 0)),
        0,
      );
      if (extraCreditNotesTotal > extraAmount) {
        showToast(
          `Las notas de crédito de la factura #${index + 2} superan su monto.`,
          "warning",
          5000,
        );
        return;
      }
    }
  }

  const buildAppliedCreditNotes = (
    invoiceAmount: number,
  ): { notes: AppliedCreditNote[]; total: number; amountPayment: number } => {
    if (!isEgreso || editingEntryId || effectiveInvoiceDocType !== "FCO") {
      return { notes: [], total: 0, amountPayment: invoiceAmount };
    }

    const selectedIds = new Set(selectedAppliedCreditNoteIds);
    let remaining = Math.max(0, roundMoney2(invoiceAmount));
    let total = 0;
    const notes: AppliedCreditNote[] = [];

    selectedProviderPendingCreditNotes.forEach((note: any) => {
      if (remaining <= 0 || !selectedIds.has(note.id)) return;
      if (note.currency !== movementCurrency) return;
      const appliedAmount = Math.min(
        remaining,
        Math.max(0, roundMoney2(note.balanceDue)),
      );
      if (appliedAmount <= 0) return;
      total += appliedAmount;
      remaining -= appliedAmount;
      notes.push({
        id: note.id,
        invoiceNumber: note.invoiceNumber,
        amount: note.amount,
        appliedAmount,
        currency: note.currency,
      });
    });

    return {
      notes,
      total,
      amountPayment: roundCreditNotePaymentAmount(
        Math.max(0, roundMoney2(invoiceAmount) - total),
        movementCurrency,
        accountKey,
        roundUpEnabledForSubmit &&
          mainRoundUpSelectedForSubmit &&
          isCreditNotePaymentRoundUpEligible(
            Math.max(0, roundMoney2(invoiceAmount) - total),
            movementCurrency,
            accountKey,
          ),
      ),
    };
  };
  const selectedPersistedCreditNotesRequestedTotal =
    isEgreso && effectiveInvoiceDocType === "FCO"
    ? selectedProviderPendingCreditNotes.reduce((sum: number, note: any) => {
          if (!selectedAppliedCreditNoteIds.includes(note.id)) return sum;
          if (note.currency !== movementCurrency) return sum;
          return sum + Math.max(0, roundMoney2(note.balanceDue));
        }, 0)
      : 0;
  const selectedManualCreditNotesRequestedTotal =
    isEgreso && effectiveInvoiceDocType === "FCO"
      ? manualCreditNoteDrafts.reduce((sum: number, draft: any) => {
          if (!selectedAppliedCreditNoteIds.includes(draft.id)) return sum;
          return sum + Math.max(0, roundMoney2(draft.amount));
        }, 0)
      : 0;
  const selectedCreditNotesRequestedTotal =
    selectedPersistedCreditNotesRequestedTotal +
    selectedManualCreditNotesRequestedTotal;
  if (
    isEgreso &&
    effectiveInvoiceDocType === "FCO" &&
    selectedCreditNotesRequestedTotal > egresoValue
  ) {
    showToast(
      "Las notas de credito seleccionadas superan el saldo disponible. Desmarca alguna para continuar.",
      "error",
      5000,
    );
    return;
  }
  const creditNoteApplication = buildAppliedCreditNotes(egresoValue);
  const manualCreditNoteApplication = (() => {
    if (!isEgreso || effectiveInvoiceDocType !== "FCO") {
      return { notes: [] as AppliedCreditNote[], total: 0 };
    }
    const selectedIds = new Set(selectedAppliedCreditNoteIds);
    let remaining = Math.max(0, egresoValue - creditNoteApplication.total);
    let total = 0;
    const notes: AppliedCreditNote[] = [];

    manualCreditNoteDrafts.forEach((draft: any) => {
      if (remaining <= 0 || !selectedIds.has(draft.id)) return;
      const amount = Math.max(0, roundMoney2(draft.amount));
      const appliedAmount = Math.min(remaining, amount);
      if (appliedAmount <= 0) return;
      total += appliedAmount;
      remaining -= appliedAmount;
      notes.push({
        id: draft.id,
        invoiceNumber: draft.invoiceNumber,
        amount,
        appliedAmount,
        currency: movementCurrency,
        observation: draft.observation,
      } as AppliedCreditNote);
    });

    return { notes, total };
  })();
  const totalCreditNotesAppliedAmount =
    creditNoteApplication.total + manualCreditNoteApplication.total;
  const roundedInvoicePaymentAmount = roundCreditNotePaymentAmount(
    Math.max(0, egresoValue - totalCreditNotesAppliedAmount),
    movementCurrency,
    accountKey,
    roundUpEnabledForSubmit &&
      mainRoundUpSelectedForSubmit &&
      isCreditNotePaymentRoundUpEligible(
        Math.max(0, egresoValue - totalCreditNotesAppliedAmount),
        movementCurrency,
        accountKey,
      ),
  );
  const selectedCreditInvoiceIdSet = new Set(selectedPendingCreditInvoiceIds);
  const selectedCreditInvoicesTotal = isEgreso
    ? selectedProviderPendingCreditInvoices.reduce((sum: number, invoice: any) => {
        if (!selectedCreditInvoiceIdSet.has(invoice.id)) return sum;
        if (invoice.currency !== movementCurrency) return sum;
        return sum + Math.max(0, roundMoney2(invoice.balanceDue));
      }, 0)
    : 0;
  // Al pagar facturas a crédito (FCR) junto con un movimiento, el fondo se
  // debita por el monto redondeado a la unidad de mil (misma regla que el pago
  // desde Fondo General); la diferencia queda como redondeo y la factura se
  // marca pagada por el total.
  const roundCreditInvoicePayment = (amount: number) =>
    roundCreditNotePaymentAmount(
      Math.max(0, roundMoney2(amount)),
      movementCurrency,
      accountKey,
    );
  const selectedCreditInvoicesRoundedTotal = isEgreso
    ? selectedProviderPendingCreditInvoices.reduce((sum: number, invoice: any) => {
        if (!selectedCreditInvoiceIdSet.has(invoice.id)) return sum;
        if (invoice.currency !== movementCurrency) return sum;
        return sum + roundCreditInvoicePayment(invoice.balanceDue);
      }, 0)
    : 0;
  const mainAmountBeforeGroupRounding = isEgreso
    ? Math.max(0, egresoValue - totalCreditNotesAppliedAmount)
    : ingresoValue;
  const mainIndividualRoundedAmount = isEgreso
    ? roundedInvoicePaymentAmount
    : roundedIngresoValue;
  const extraInvoiceRoundingRows: Array<{
    amount: number;
    creditNotesTotal: number;
    amountBeforeRounding: number;
    individualRoundedAmount: number;
  }> = extraInvoices.map(
    (extra: any, index: number) => {
      const parsedAmount = Number.parseFloat(
        String(extra.amount || "").replace(/\s/g, ""),
      );
      const amount = Number.isFinite(parsedAmount)
        ? Math.max(0, roundMoney2(parsedAmount))
        : 0;
      const creditNotesTotal = isEgreso
        ? (extra.creditNotes ?? []).reduce(
            (sum: number, creditNote: any) =>
              sum +
              Math.max(0, roundMoney2(Number(creditNote?.amount) || 0)),
            0,
          )
        : 0;
      const amountBeforeRounding = Math.max(0, amount - creditNotesTotal);
      const individualRoundedAmount = roundCreditNotePaymentAmount(
        amountBeforeRounding,
        movementCurrency,
        accountKey,
        roundUpEnabledForSubmit &&
          extraRoundUpSelectedForSubmit(extra, index) &&
          isCreditNotePaymentRoundUpEligible(
            amountBeforeRounding,
            movementCurrency,
            accountKey,
          ),
      );
      return {
        amount,
        creditNotesTotal,
        amountBeforeRounding,
        individualRoundedAmount,
      };
    },
  );
  const groupRoundingSummary = calculateTotalRoundingSummary({
    amountsBeforeRounding: [
      mainAmountBeforeGroupRounding,
      ...extraInvoiceRoundingRows.map((row) => row.amountBeforeRounding),
    ],
    individualRoundedAmounts: [
      mainIndividualRoundedAmount,
      ...extraInvoiceRoundingRows.map((row) => row.individualRoundedAmount),
    ],
    roundTotalUp:
      Boolean(roundUpTotalToThousand) &&
      !editingEntryId &&
      effectiveInvoiceDocType === "FCO",
    currency: movementCurrency,
    accountKey,
  });
  const totalEgresoBalanceImpact =
    isEgreso && effectiveInvoiceDocType === "FCO"
      ? groupRoundingSummary.finalTotal + selectedCreditInvoicesRoundedTotal
      : egresoValue;

  // Validar que no quede saldo negativo en la moneda del movimiento.
  // Nota: este límite de "saldo insuficiente" solo aplica para usuarios regulares.
  // Admin/Superadmin pueden registrar egresos que dejen saldo negativo.
  // En edición se revierte primero el impacto del movimiento original.
  if (
    isEgreso &&
    effectiveInvoiceDocType !== "FCR" &&
    !isAdminUser &&
    !isSuperAdminUser
  ) {
    const currentBalance =
      movementCurrency === "USD"
        ? ledgerSnapshot.currentUSD
        : ledgerSnapshot.currentCRC;

    let effectiveBalance = currentBalance;
    if (editingEntryId) {
    const originalEntry = fondoEntries.find((e: FondoEntry) => e.id === editingEntryId);
      if (originalEntry) {
        const originalCurrency: MovementCurrencyKey =
          originalEntry.currency === "USD" ? "USD" : "CRC";
        if (originalCurrency === movementCurrency) {
          effectiveBalance += resolveEffectiveEgresoAmount(originalEntry);
          effectiveBalance -= Math.trunc(
            Number(originalEntry.amountIngreso) || 0,
          );
        }
      }
    }
    const resultingBalance = effectiveBalance - totalEgresoBalanceImpact;
    console.log(
      `Validando saldo negativo: effectiveBalance=${effectiveBalance}, egresoValue=${totalEgresoBalanceImpact}, resultingBalance=${resultingBalance}`,
    );

    if (resultingBalance < 0) {
      setNegativeBalanceModal({
        open: true,
        amount: totalEgresoBalanceImpact,
        currency: movementCurrency,
        resultingNegativeAmount: resultingBalance,
      });
      return;
    }
  }

  if (
    !editingEntryId &&
    accountKey === "FondoGeneral" &&
    effectiveInvoiceDocType !== "FCR"
  ) {
    const openingValidation = await validateFondoGeneralOpeningRequirement({
      company,
      accountKey,
      solicitarApertura,
    });
    if (!openingValidation.allowed) {
      showToast(
        openingValidation.message,
        openingValidation.reason === "validation_failed" ? "error" : "warning",
        7000,
      );
      return;
    }
    if (recovery) {
      const current = resolveMorningSalesClosing({
        nowISO,
        empresa: activeEmpresaForCompany,
        providerCode: selectedProvider,
        validation: openingValidation,
      });
      if (current?.openingId !== recovery.openingId ||
          current.operationalDateKey !== recovery.operationalDateKey) {
        showToast("El cierre de ayer ya no está disponible. Vuelve a abrir el movimiento.", "warning", 6000);
        return;
      }
    }
  }

  const paddedInvoice = effectiveInvoiceNumber.padStart(4, "0");

  // Dedupe window only for NEW movements (edits remain allowed)
  if (!editingEntryId) {
    try {
      const normalizedCompany = (company || "").trim();
      if (normalizedCompany.length > 0) {
        // Enforce minimum interval between ANY new movements
        const nowMs = Date.now();
        const createdKey = `fondogeneral-lastMovementCreatedAt:${normalizedCompany}:${accountKey}`;
        let lastCreatedAtMs = lastMovementCreatedAtRef.current;
        if (typeof window !== "undefined") {
          try {
            const payload = parseLastCreatedCooldown(
              localStorage.getItem(createdKey),
            );
            const effectiveAt = getEffectiveLastCreatedAtMs(payload);
            if (effectiveAt > 0) {
              lastCreatedAtMs = Math.max(lastCreatedAtMs, effectiveAt);
            }
          } catch {
            // ignore
          }
        }

        // Admins/Superadmins are exempt from the company cooldown.
        // Fondo ventas automatic movements should NOT be blocked by a prior movement's cooldown.
        const providerForSelected = movementProviders.find(
          (p: any) => p.code === selectedProvider,
        );
        const providerDisplayForSelected =
          providerForSelected?.name || selectedProvider;
        const newIsIngresoDesdeFV = isIngresoDesdeFondoVentasMovement(
          {
            providerCode: selectedProvider,
            paymentType,
            notes: normalizedPersistedNotes,
          },
          providerDisplayForSelected,
        );
        const newIsCierreFondoVentas = isCierreFondoVentasMovement(
          {
            providerCode: selectedProvider,
          },
          providerDisplayForSelected,
        );

        if (!newIsIngresoDesdeFV && !newIsCierreFondoVentas) {
          if (
            !isAdminUser &&
            !isSuperAdminUser &&
            !isCajaNegra &&
            lastCreatedAtMs > 0 &&
            getFondoMovementCooldownRemainingMs(
              lastCreatedAtMs,
              nowMs,
              fondoMovementIntervalSeconds,
            ) > 0
          ) {
            const remainingMs = getFondoMovementCooldownRemainingMs(
              lastCreatedAtMs,
              nowMs,
              fondoMovementIntervalSeconds,
            );
            const remainingSec = Math.ceil(remainingMs / 1000);
            showToast(
              `Espere ${formatToastWaitTime(remainingSec)} para agregar otro movimiento.`,
              "warning",
              5000,
            );
            return;
          }
        }

        const fingerprintParts = [
          `provider=${selectedProvider || ""}`,
          `invoice=${paddedInvoice || ""}`,
          `invoiceDocType=${normalizeInvoiceDocType(invoiceDocType)}`,
          `type=${paymentType || ""}`,
          `egreso=${Math.trunc(isEgreso ? egresoValue : 0)}`,
          `payment=${Math.trunc(
            isEgreso && effectiveInvoiceDocType === "FCO"
              ? creditNoteApplication.amountPayment
              : 0,
          )}`,
          `creditInvoices=${Math.trunc(selectedCreditInvoicesTotal)}`,
          `ingreso=${Math.trunc(isIngreso ? roundedIngresoValue : 0)}`,
          `manager=${(manager || "").trim()}`,
          `currency=${movementCurrency || "CRC"}`,
          `cierreTurno=${String(cierreFondoVentasTurnoSelection || "")}`,
          `notes=${normalizedPersistedNotes}`,
        ];
        const fingerprint = fingerprintParts.join("|");
        const key = `fondogeneral-lastMovementDedupe:${normalizedCompany}:${accountKey}`;

        let last = lastMovementDedupeRef.current;
        if (!last && typeof window !== "undefined") {
          try {
            const raw = localStorage.getItem(key);
            if (raw) {
              const parsed = JSON.parse(raw) as any;
              if (
                parsed &&
                typeof parsed.at === "number" &&
                typeof parsed.fingerprint === "string"
              ) {
                last = { at: parsed.at, fingerprint: parsed.fingerprint };
              }
            }
          } catch {
            // ignore
          }
        }

        if (
          last &&
          last.fingerprint === fingerprint &&
          nowMs - last.at < CACHE_TTL_MS &&
          !isCajaNegra
        ) {
          const remainingMs = CACHE_TTL_MS - (nowMs - last.at);
          const remainingSec = Math.ceil(remainingMs / 1000);
          showToast(
            `Movimiento duplicado detectado. Espere ${formatToastWaitTime(
              remainingSec,
            )} para volver a guardarlo.`,
            "warning",
            5000,
          );
          return;
        }

        // lock immediately to avoid double-click duplicates before state updates
        movementSubmitInProgressRef.current = true;
      }
    } catch {
      // If dedupe fails for any reason, still lock to prevent double-submit
      movementSubmitInProgressRef.current = true;
    }
  }

  setIsSaving(true);

  try {
    if (editingEntryId) {
      // Update the existing entry in-place so balances remain correct.
      const original = fondoEntries.find((e: FondoEntry) => e.id === editingEntryId);
      if (!original) {
        setIsSaving(false);
        return;
      }

      const isEditingPaidFcr = isPaidFcrMovement(original);
      const originalManager2 = String(original.manager2 || "").trim();
      const effectiveManager = isEditingPaidFcr ? original.manager : manager;
      const effectiveManager2 = isEditingPaidFcr
        ? originalManager2
        : originalManager2;
      const effectiveProvider = isEditingPaidFcr
        ? original.providerCode
        : selectedProvider;
      const effectiveInvoiceNumber = isEditingPaidFcr
        ? original.invoiceNumber
        : paddedInvoice;
      const effectiveInvoiceDocType = isEditingPaidFcr
        ? normalizeInvoiceDocType((original as any).invoiceDocType)
        : normalizeInvoiceDocType(invoiceDocType);
      const effectivePaymentType = isEditingPaidFcr
        ? original.paymentType
        : paymentType;
      const effectiveCurrency = isEditingPaidFcr
        ? ((original.currency === "USD" ? "USD" : "CRC") as MovementCurrencyKey)
        : movementCurrency;
      const effectiveIsEgreso = isEditingPaidFcr
        ? isEgresoType(original.paymentType) || original.amountEgreso > 0
        : isEgreso;

      const changes: string[] = [];
      if (!isEditingPaidFcr && selectedProvider !== original.providerCode)
        changes.push(
          `Proveedor: ${original.providerCode} -> ${selectedProvider}`,
        );
      if (!isEditingPaidFcr && paddedInvoice !== original.invoiceNumber)
        changes.push(
          `Nro. factura: ${original.invoiceNumber} -> ${paddedInvoice}`,
        );
      if (!isEditingPaidFcr && paymentType !== original.paymentType)
        changes.push(`Tipo: ${original.paymentType} -> ${paymentType}`);
      const originalAmount = effectiveIsEgreso
        ? original.amountEgreso
        : original.amountIngreso;
      const newAmount = effectiveIsEgreso ? egresoValue : roundedIngresoValue;
      const maxEditablePaidFcrAmount = Math.max(
        0,
        roundMoney2(originalAmount),
      );
      if (isEditingPaidFcr && newAmount > maxEditablePaidFcrAmount) {
        const formatted = maxEditablePaidFcrAmount.toLocaleString("es-CR");
        setAmountError(
          `El monto no puede superar el monto original del movimiento (${formatted}).`,
        );
        showToast(
          "El monto no puede superar el monto original del movimiento.",
          "error",
          5000,
        );
        setIsSaving(false);
        editingInProgressRef.current = false;
        return;
      }
      if (
        !isEditingPaidFcr &&
        normalizeInvoiceDocType((original as any).invoiceDocType) === "FCR" &&
        typeof original.originalAmount === "number" &&
        original.originalAmount > 0 &&
        newAmount > original.originalAmount
      ) {
        const formatted = original.originalAmount.toLocaleString("es-CR");
        setAmountError(
          `El monto no puede superar el monto original de la factura (${formatted}).`,
        );
        showToast(
          "El monto no puede superar el monto original de la factura.",
          "error",
          5000,
        );
        setIsSaving(false);
        editingInProgressRef.current = false;
        return;
      }
      if (Number.isFinite(originalAmount) && originalAmount !== newAmount)
        changes.push(`Monto: ${originalAmount} -> ${newAmount}`);
      if (!isEditingPaidFcr && manager !== original.manager)
        changes.push(`Encargado: ${original.manager} -> ${manager}`);
      if (isEditingPaidFcr && effectiveManager2 !== originalManager2)
        changes.push(
          `Encargado pago: ${originalManager2 || "(vacío)"} -> ${effectiveManager2 || "(vacío)"}`,
        );
      if (normalizedPersistedNotes !== (original.notes ?? ""))
        changes.push(`Notas: "${original.notes}" -> "${normalizedPersistedNotes}"`);

      // Preparar el movimiento editado ANTES de persistir
      let updatedEntry: FondoEntry | null = null;
      const updatedEntries = fondoEntries.map((e: FondoEntry) => {
        if (e.id !== editingEntryId) return e;
        // append to existing history if present
        let history: any[] = [];
        try {
          const existing = e.auditDetails
            ? (JSON.parse(e.auditDetails) as any)
            : null;
          if (existing && Array.isArray(existing.history))
            history = existing.history.slice();
          else if (existing && existing.before && existing.after)
            history = [
              {
                at: existing.at ?? e.createdAt,
                before: existing.before,
                after: existing.after,
              },
            ];
        } catch {
          history = [];
        }

        // Validar límite máximo de ediciones
        if (history.length >= MAX_AUDIT_EDITS) {
          showToast(
            `No se pueden realizar más de ${MAX_AUDIT_EDITS} ediciones en un mismo movimiento`,
            "error",
          );
          return e; // No permitir más ediciones
        }

        const previousAppliedNotes = Array.isArray(e.appliedCreditNotes)
          ? (e.appliedCreditNotes as AppliedCreditNote[])
          : [];
        let remainingAppliedBase = effectiveIsEgreso ? egresoValue : 0;
        const nextAppliedCreditNotes: AppliedCreditNote[] = previousAppliedNotes.reduce(
          (acc: AppliedCreditNote[], note: AppliedCreditNote) => {
            if (remainingAppliedBase <= 0) return acc;
            const appliedAmount = Math.min(
              remainingAppliedBase,
              Math.max(0, roundMoney2(note.appliedAmount)),
            );
            if (appliedAmount > 0) {
              acc.push({ ...note, appliedAmount });
              remainingAppliedBase -= appliedAmount;
            }
            return acc;
          },
          [] as AppliedCreditNote[],
        );
        const nextAppliedTotal = nextAppliedCreditNotes.reduce(
          (sum: number, note: AppliedCreditNote) => sum + Math.max(0, roundMoney2(note.appliedAmount)),
          0,
        );
        const nextAmountPayment =
          effectiveIsEgreso && effectiveInvoiceDocType === "FCO"
            ? roundCreditNotePaymentAmount(
                Math.max(0, egresoValue - nextAppliedTotal),
                effectiveCurrency,
                accountKey,
                roundUpEnabledForSubmit &&
                  mainRoundUpSelectedForSubmit &&
                  isCreditNotePaymentRoundUpEligible(
                    Math.max(0, egresoValue - nextAppliedTotal),
                    effectiveCurrency,
                    accountKey,
                  ),
              )
            : undefined;
        const nextAmountBeforeRounding = effectiveIsEgreso
          ? Math.max(0, egresoValue - nextAppliedTotal)
          : ingresoValue;
        const nextRoundedAmount = effectiveIsEgreso
          ? (nextAmountPayment ?? egresoValue)
          : roundedIngresoValue;
        const nextRoundingAdjustment =
          effectiveInvoiceDocType === "FCO"
            ? roundMoney2(nextRoundedAmount - nextAmountBeforeRounding)
            : 0;

        // Crear registro simplificado con solo los campos que cambiaron
        const changedFields = getChangedFields(
          {
            providerCode: e.providerCode,
            invoiceNumber: e.invoiceNumber,
            invoiceDocType: normalizeInvoiceDocType(
              (e as any).invoiceDocType,
            ),
            paymentType: e.paymentType,
            amountEgreso: e.amountEgreso,
            amountIngreso: e.amountIngreso,
            amountPayment: e.amountPayment,
            appliedCreditNotes: e.appliedCreditNotes,
            manager: e.manager,
            manager2: e.manager2,
            notes: e.notes,
            currency: e.currency,
          },
          {
            providerCode: effectiveProvider,
            invoiceNumber: effectiveInvoiceNumber,
            invoiceDocType: effectiveInvoiceDocType,
            paymentType: effectivePaymentType,
            amountEgreso: effectiveIsEgreso ? egresoValue : 0,
            amountIngreso: effectiveIsEgreso ? 0 : roundedIngresoValue,
            amountPayment: nextAmountPayment,
            appliedCreditNotes: nextAppliedCreditNotes,
            manager: effectiveManager,
            manager2: effectiveManager2,
            notes: normalizedPersistedNotes,
            currency: effectiveCurrency,
          },
        );
        const newRecord = { at: nowISO, ...changedFields };
        history.push(newRecord);
        // Comprimir historial para evitar QuotaExceededError
        const compressedHistory = compressAuditHistory(history);
        // keep original createdAt so chronological order and balances are preserved
        const baseAmountDue = Math.max(0, roundMoney2(e.amountDue ?? e.balanceDue));
        const basePaymentAmount = Math.max(0, roundMoney2(e.amountEgreso));
        const newPaymentAmount = effectiveIsEgreso ? egresoValue : 0;
        const nextAmountDue = isEditingPaidFcr
          ? Math.max(0, roundMoney2(baseAmountDue - (newPaymentAmount - basePaymentAmount)))
          : baseAmountDue;
        updatedEntry = {
          ...e,
          providerCode: effectiveProvider,
          invoiceNumber: effectiveInvoiceNumber,
          invoiceDocType: effectiveInvoiceDocType,
          accountId: accountKey,
          empresa: company,
          paymentType: effectivePaymentType,
          amountEgreso: effectiveIsEgreso ? egresoValue : 0,
          amountIngreso: effectiveIsEgreso ? 0 : roundedIngresoValue,
          amountPayment: nextAmountPayment,
          roundingAdjustment:
            effectiveInvoiceDocType === "FCO"
              ? nextRoundingAdjustment !== 0
                ? nextRoundingAdjustment
                : undefined
              : e.roundingAdjustment,
          totalRoundingAdjustment:
            e.totalRoundingAdjustment !== undefined ? 0 : undefined,
          amountDue: nextAmountDue,
          balanceDue: nextAmountDue,
          appliedCreditNotes:
            nextAppliedCreditNotes.length > 0
              ? nextAppliedCreditNotes
              : undefined,
          manager: effectiveManager,
          manager2: effectiveManager2 || undefined,
          createdById:
            String(user?.id || "").trim() || e.createdById,
          createdByName:
            String(
              user?.accountType === "collaborator"
                ? user.fullName || user.name
                : user?.fullName || user?.name,
            ).trim() || e.createdByName,
          actorAccountType:
            user?.accountType === "collaborator"
              ? "collaborator"
              : "business",
          inheritedFromUserId:
            String(user?.inheritedFromUserId || "").trim() ||
            e.inheritedFromUserId,
          notes: normalizedPersistedNotes,
          // mark as edited/audited and preserve originalEntryId (point to initial id)
          isAudit: true,
          originalEntryId: e.originalEntryId ?? e.id,
          auditDetails: JSON.stringify({ history: compressedHistory }),
          currency: effectiveCurrency,
        } as FondoEntry;
        return updatedEntry;
      });

      // PRIMERO persistir a Firestore, LUEGO actualizar UI
      const saved = await persistMovementToFirestore(updatedEntries, "edit", {
        upsert: updatedEntry ?? undefined,
        before: original,
      });

      if (!saved.ok) {
        showToast(
          "Error al guardar el movimiento. Por favor, intente de nuevo.",
          "error",
          5000,
        );
        setIsSaving(false);
        editingInProgressRef.current = false;
        return;
      }

      // Registrar timestamp de la última edición guardada
      lastEditSaveTimestampRef.current = Date.now();
      editingInProgressRef.current = false;

      // Solo actualizar la UI si el guardado fue exitoso
      setFondoEntries(updatedEntries);
      if (saved.ledgerSnapshot) {
        setLedgerSnapshot(saved.ledgerSnapshot);
      }

      // Mantener una copia en Facturas (best-effort)
      if (updatedEntry) {
        const facturaEntry = updatedEntry as FondoEntry;
        const normalizedCompany = (company || "").trim();
        if (isPaidFcrMovement(facturaEntry) && !isCajaNegra) {
          // Actualizar la factura original al editar un abono
          const paymentId = String(facturaEntry.id || "");
          const prefix = "fcr-pago-";
          if (paymentId.startsWith(prefix) && normalizedCompany.length > 0) {
            const rest = paymentId.slice(prefix.length);
            const invoiceIdMatch = rest.match(/^(FAC-\d+-[A-Z0-9]+)-/);
            if (invoiceIdMatch) {
              const invoiceId = invoiceIdMatch[1];
              const invoiceRef = FacturasService.buildMovementRef(normalizedCompany, invoiceId);
              try {
                const invoiceSnap = await getDoc(invoiceRef);
                if (invoiceSnap.exists()) {
                  const invoiceData = invoiceSnap.data() as FacturaMovement;
                  const oldPaymentAmount = Math.max(0, roundMoney2(original.amountEgreso));
                  const newPaymentAmount = Math.max(0, roundMoney2(facturaEntry.amountEgreso));
                  const diff = newPaymentAmount - oldPaymentAmount;
                  if (diff !== 0) {
                    const totalAmount = Math.max(0, roundMoney2(invoiceData.originalAmount ?? invoiceData.amount));
                    const currentPaid = Math.max(0, roundMoney2(invoiceData.paidAmount));
                    const nextPaid = Math.min(totalAmount, Math.max(0, roundMoney2(currentPaid + diff)));
                    const nextBalance = Math.max(0, roundMoney2(totalAmount - nextPaid));
                    const nextStatus = nextBalance === 0 ? "PAGADA" : nextPaid > 0 ? "PARCIAL" : "PENDIENTE";
                    await FacturasService.upsertMovement(normalizedCompany, {
                      ...(invoiceData as any),
                      id: invoiceId,
                      empresa: normalizedCompany,
                      paidAmount: nextPaid,
                      balanceDue: nextBalance,
                      paymentStatus: nextStatus,
                    } as FacturaMovement);
                  }
                }
              } catch { /* fallo al leer factura */ }
            }
          }
        } else {
          if (normalizedCompany.length > 0) {
            if (shouldMirrorMovementToFacturas) {
              const facturaAmount = Math.abs(
                (facturaEntry.amountIngreso || 0) -
                  (facturaEntry.amountEgreso || 0),
              );
              const facturaCopy: FacturaMovement = {
                id: String(facturaEntry.id),
                empresa: normalizedCompany,
                accountId: accountKey,
                amount: facturaAmount,
                providerCode: facturaEntry.providerCode,
                invoiceNumber: facturaEntry.invoiceNumber,
                invoiceDocType: normalizeInvoiceDocType(
                  (facturaEntry as any).invoiceDocType,
                ),
                paymentType: facturaEntry.paymentType,
                amountEgreso: facturaEntry.amountEgreso,
                amountIngreso: facturaEntry.amountIngreso,
                amountPayment: facturaEntry.amountPayment,
                appliedCreditNotes: facturaEntry.appliedCreditNotes,
                manager: facturaEntry.manager,
                manager2: facturaEntry.manager2,
                notes: facturaEntry.notes,
                createdAt: facturaEntry.createdAt,
                currency: facturaEntry.currency === "USD" ? "USD" : "CRC",
              };
              void FacturasService.upsertMovement(
                normalizedCompany,
                facturaCopy,
              );
            }
          }
        }
      }
      if (saved.confirmed) {
        showToast("Movimiento editado correctamente", "success", 3000);
      } else {
        showToast(
          "Edición guardada localmente; pendiente de sincronización (revisa tu conexión).",
          "warning",
          6000,
        );
      }

      // Enviar notificación por correo si el proveedor tiene correonotifi
      const editedEntry = updatedEntries.find((e: FondoEntry) => e.id === editingEntryId);
      if (editedEntry) {
        sendMovementNotification(editedEntry, "edit", company, providers, showToast).catch((err) => {
          console.error(
            "[NOTIFICATION] Error en notificación de movimiento editado:",
            err,
          );
        });
      }

      try {
        // compute simple before/after CRC balances to help debug balance update issues
        const sumBalance = (entries: FondoEntry[]) => {
          let ingresosCRC = 0;
          let egresosCRC = 0;
          entries.forEach((en) => {
            const cur = (en.currency as "CRC" | "USD") || "CRC";
            if (cur === "CRC") {
              ingresosCRC += en.amountIngreso || 0;
              egresosCRC += resolveEffectiveEgresoAmount(en);
            }
          });
          return (Number(initialAmount) || 0) + ingresosCRC - egresosCRC;
        };
        const beforeBalance = sumBalance(fondoEntries);
        const afterBalance = sumBalance(updatedEntries);
        console.info("[FG-DEBUG] Edited movement saved", editingEntryId, {
          prevCount: fondoEntries.length,
          nextCount: updatedEntries.length,
          beforeBalanceCRC: beforeBalance,
          afterBalanceCRC: afterBalance,
        });
      } catch {
        console.info(
          "[FG-DEBUG] Edited movement saved (error computing debug balances)",
          editingEntryId,
        );
      }

      resetFondoForm();
      if (!movementAutoCloseLocked) {
        setMovementModalOpen(false);
      }
      setIsSaving(false);
      return;
    }

    // CREAR nuevo movimiento
    // If this is a CIERRE FONDO VENTAS movement, prevent concurrent Fondo General closings (and vice versa)
    let closingGuard: { token: string; docId: string } | null = null;
    try {
      const normalizedCompany = (company || "").trim();
      const requiresDuplicateInvoiceCheck =
        shouldMirrorMovementToFacturas &&
        isInventoryPurchasePaymentType(paymentType);
      const previousInvoiceMovement = requiresDuplicateInvoiceCheck
        ? await findLatestMovementByInvoiceNumber(
            normalizedCompany,
            paddedInvoice,
            selectedProvider,
          )
        : null;

      if (previousInvoiceMovement) {
        console.log(
          "[INVOICE-DUPLICATE] Coincidencia detectada antes de guardar COMPRA DE INVENTARIO.",
          {
            company: normalizedCompany,
            invoiceNumber: paddedInvoice,
            previousMovementId: previousInvoiceMovement.id,
          },
        );
      }

      const selectedProviderData = providers.find(
        (p: any) => p.code === selectedProvider,
      );
      const isCierreVentas =
        selectedProviderData?.name?.toUpperCase() ===
          CIERRE_FONDO_VENTAS_PROVIDER_NAME ||
        String(selectedProvider || "").trim().toUpperCase() ===
          CIERRE_FONDO_VENTAS_PROVIDER_NAME;
      const privilegedCierreVentas = isCierreVentas && !isRegularUser && !recovery;
      const manualCierreVentasTurno =
        cierreFondoVentasTurnoSelection === "D" ||
        cierreFondoVentasTurnoSelection === "N"
          ? cierreFondoVentasTurnoSelection
          : undefined;
      const cierreVentasSinTurno =
        privilegedCierreVentas && cierreFondoVentasTurnoSelection === "none";
      if (
        privilegedCierreVentas &&
        !manualCierreVentasTurno &&
        !cierreVentasSinTurno
      ) {
        showToast("Debe seleccionar Turno D, Turno N o Sin turno.", "warning", 5000);
        return;
      }
      const cierreTiming = isCierreVentas && !privilegedCierreVentas && !recovery
        ? await resolveShiftTimingForNow(nowISO)
        : null;
      const cierreOperationalDateKey = isCierreVentas
        ? cierreFondoVentasOperationalDateKey
        : null;
      const occupiedClosingShifts = getOccupiedClosingShifts(
        isCierreVentas
          ? fondoEntries.filter((entry: FondoEntry) => {
              const provider = movementProviders.find(
                (item: any) => item.code === entry.providerCode,
              );
              return (
                provider?.name?.toUpperCase() ===
                  CIERRE_FONDO_VENTAS_PROVIDER_NAME &&
                getSalesClosingOperationalDateKey(
                  entry,
                  activeEmpresaForCompany?.horarioApertura,
                ) === cierreOperationalDateKey
              );
            })
          : [],
      );
      let cierreVentasTurno: "D" | "N" | undefined;
      if (isCierreVentas) {
        if (recovery) {
          cierreVentasTurno = "N";
        } else if (privilegedCierreVentas) {
          cierreVentasTurno = manualCierreVentasTurno;
        } else if (cierreTiming?.withinHorario) {
          cierreVentasTurno = resolveFondoVentasClosingShift({
            currentMin: cierreTiming.currentMin,
            shiftDEndMin: cierreTiming.shiftChangeMin,
            shiftNEndMin: cierreTiming.closeMin,
            expectedShift: cierreTiming.expectedShift,
            minutesBeforeEnd:
              activeEmpresaForCompany?.cierreFondoVentasMinutesBeforeEnd ??
              CIERRE_FONDO_VENTAS_MINUTES_BEFORE_END,
            minutesAfterEnd: cierreFondoVentasEffectiveDayMinutesAfterEnd,
            minutesAfterEndByShift: {
              D: cierreFondoVentasEffectiveDayMinutesAfterEnd,
              N: cierreFondoVentasEffectiveNightMinutesAfterEnd,
            },
            dayExtraRequestCutoffMinutes:
              cierreFondoVentasBaseMinutesAfterEnd * 2 +
              Math.max(
                0,
                cierreFondoVentasEffectiveDayMinutesAfterEnd -
                  cierreFondoVentasBaseMinutesAfterEnd,
              ),
            occupiedShifts: occupiedClosingShifts,
          });
        } else {
          cierreVentasTurno = "N";
        }
      }
      // Enforce cross-device guard ONLY for regular users.
      // Admin/superadmin are allowed to create a closing even during the lock window.
      if (normalizedCompany.length > 0 && isCierreVentas && isRegularUser) {
        const acquired = await acquireClosingGuard(
          normalizedCompany,
          "FONDO_VENTAS",
          user,
          serverNowMs,
        );
        if (!acquired.ok) {
          const kindLabel =
            acquired.lockedKind === "FONDO_GENERAL"
              ? "Fondo General"
              : acquired.lockedKind === "FONDO_VENTAS"
                ? "Fondo Ventas"
                : "otro cierre";
          showToast(
            `Otro cierre (${kindLabel}) se está registrando. Intente en ${formatToastWaitTime(
              acquired.remainingSec,
            )}.`,
            "warning",
            6000,
          );
          return;
        }
        closingGuard = { token: acquired.token, docId: acquired.docId };
      }

      const nowDoc = new Date(nowISO);
      const iso = nowISO;
      // Use CR-timezone components for the document id to avoid UTC surprises when searching by hour.
      const crParts = new Intl.DateTimeFormat("en-US", {
        timeZone: "America/Costa_Rica",
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
        hour: "2-digit",
        minute: "2-digit",
        second: "2-digit",
        hour12: false,
      }).formatToParts(nowDoc);
      const getPart = (t: string) => crParts.find((p) => p.type === t)?.value ?? "0";
      const yyyy = getPart("year");
      const MM = getPart("month");
      const DD = getPart("day");
      const HH = getPart("hour");
      const mm = getPart("minute");
      const ss = getPart("second");
      const mmm = String(nowDoc.getMilliseconds()).padStart(3, "0");
      const dateKey = `${yyyy}_${MM}_${DD}`; // YYYY_MM_DD (local)
      const timeKey = `${HH}_${mm}_${ss}_${mmm}`; // HH_MM_SS_mmm (local, URL-safe)
      const movementId = `${dateKey}-${timeKey}_${accountKey}`;
      const appliedCreditNotes = [
        ...creditNoteApplication.notes,
        ...manualCreditNoteApplication.notes.map((note, index) => ({
          ...note,
          id: `manual-nc-${movementId}-${index + 1}`,
        })),
      ];
      const totalAppliedCreditNotes =
        creditNoteApplication.total +
        manualCreditNoteApplication.notes.reduce(
          (sum, note) => sum + Math.max(0, roundMoney2(note.appliedAmount)),
          0,
        );
      const mainAmountBeforeRounding = isEgreso
        ? Math.max(0, egresoValue - totalAppliedCreditNotes)
        : ingresoValue;
      const mainRoundedAmount = mainIndividualRoundedAmount;
      const mainEffectiveRoundedAmount =
        groupRoundingSummary.effectiveRoundedAmounts[0] ?? mainRoundedAmount;
      const mainRoundingAdjustment = roundMoney2(
        mainRoundedAmount - mainAmountBeforeRounding,
      );
      const mainTotalRoundingAdjustment = roundMoney2(
        mainEffectiveRoundedAmount - mainRoundedAmount,
      );
      const pendingNightDailyClosing = cierreOperationalDateKey
        ? buildPendingNightDailyClosing({
            movementId,
            recoveredOpeningId: recovery?.openingId,
            turno: cierreVentasTurno,
            createdAt: iso,
            operationalDateKey: cierreOperationalDateKey,
            manager: effectiveManager,
            minutesAfterEnd: cierreFondoVentasBaseMinutesAfterEnd,
            horarioApertura: activeEmpresaForCompany?.horarioApertura,
            horarioCierre: activeEmpresaForCompany?.horarioCierre,
            singleClosing: shouldPrefixSingleClosingReason,
          })
        : null;
      const entry: FondoEntry = {
        id: movementId,
        empresa: company,
        accountId: accountKey,
        providerCode: selectedProvider,
        invoiceNumber: paddedInvoice,
        invoiceDocType: effectiveInvoiceDocType,
        paymentType,
        ...(cierreVentasTurno ? { turno: cierreVentasTurno } : {}),
        ...(cierreVentasSinTurno ? { sinTurno: true } : {}),
        ...(pendingNightDailyClosing
          ? { pendingNightDailyClosing }
          : {}),
        ...(isCierreVentas
          ? { criticalDeletionKind: "sales-fund-closing" as const }
          : {}),
        amountEgreso: isEgreso ? egresoValue : 0,
        amountIngreso: isIngreso ? mainEffectiveRoundedAmount : 0,
        ...(mainRoundingAdjustment !== 0
          ? { roundingAdjustment: mainRoundingAdjustment }
          : {}),
        ...(mainTotalRoundingAdjustment !== 0
          ? { totalRoundingAdjustment: mainTotalRoundingAdjustment }
          : {}),
        amountPayment:
          isEgreso && effectiveInvoiceDocType === "FCO"
            ? mainEffectiveRoundedAmount
            : undefined,
        appliedCreditNotes:
           appliedCreditNotes.length > 0 ? appliedCreditNotes : undefined,
        manager: effectiveManager,
        createdById: String(user?.id || "").trim() || undefined,
        createdByName:
          String(
            user?.accountType === "collaborator"
              ? user.fullName || user.name
              : user?.fullName || user?.name,
          ).trim() || undefined,
        actorAccountType:
          user?.accountType === "collaborator" ? "collaborator" : "business",
        inheritedFromUserId:
          String(user?.inheritedFromUserId || "").trim() || undefined,
                notes: normalizedPersistedNotes,
        createdAt: iso,
        currency: movementCurrency,
      };

      // Crédito (FCR): se registra solo en Facturas y NO afecta el Fondo.
      if (effectiveInvoiceDocType === "FCR") {
        if (!shouldMirrorMovementToFacturas) {
          showToast(
            'Solo los proveedores de tipo "COMPRA INVENTARIO" pueden generar facturas.',
            "error",
            5000,
          );
          return;
        }
        const normalizedCompany = (company || "").trim();
        if (normalizedCompany.length === 0) {
          showToast(
            "No se pudo registrar la factura: falta empresa.",
            "error",
            5000,
          );
          return;
        }

        if (shouldMirrorMovementToFacturas) {
          const facturaCopy: FacturaMovement = {
            id: entry.id,
            empresa: normalizedCompany,
            accountId: accountKey,
            amount: Math.abs(
              (entry.amountIngreso || 0) - (entry.amountEgreso || 0),
            ),
            providerCode: entry.providerCode,
            invoiceNumber: entry.invoiceNumber,
            invoiceDocType: "FCR",
            paymentType: entry.paymentType,
            amountEgreso: entry.amountEgreso,
            amountIngreso: entry.amountIngreso,
            manager: entry.manager,
            notes: entry.notes,
            createdAt: entry.createdAt,
            currency: entry.currency === "USD" ? "USD" : "CRC",
          };

          await FacturasService.upsertMovement(
            normalizedCompany,
            facturaCopy,
          );
        }

        try {
          await ProvidersService.incrementMovementCount(
            normalizedCompany,
            selectedProvider,
          );
        } catch (err) {
          console.warn(
            "[FG] Could not increment provider movement count (FCR):",
            err,
          );
        }

        // Notificación por correo (mismo comportamiento)
        sendMovementNotification(entry, "create", company, providers, showToast).catch((err) => {
          console.error(
            "[NOTIFICATION] Error en notificación de movimiento (FCR):",
            err,
          );
        });

        showToast("Factura a crédito registrada", "success", 3000);
        resetFondoForm();
        if (!movementAutoCloseLocked) {
          setMovementModalOpen(false);
        }
        return;
      }

      // Preparar la lista actualizada ANTES de persistir
      const updatedEntries = [entry, ...fondoEntries];
      const createdOk = await persistCreatedMovement(entry, updatedEntries);

      if (createdOk && previousInvoiceMovement) {
        void sendDuplicateInvoiceAlertEmail({
          company,
          ownerAdminEmail,
          activeOwnerId,
          userEmail: user?.email,
          currentEntry: entry,
          previousEntry: previousInvoiceMovement,
          resolveProviderName: (providerCode: string) =>
            providers.find((p: any) => p.code === providerCode)?.name ||
            providerCode,
        });
      }

      if (createdOk) {
        if (
          isCierreVentas &&
          cierreVentasTurno &&
          (cierreVentasTurno === "D"
            ? cierreFondoVentasApprovedDayExtension
            : cierreFondoVentasApprovedNightExtension)
        ) {
          void ClosingTimeExtensionsService.markUsed({
            company: normalizedCompany,
            operationalDateKey: cierreOperationalDateKey,
            turno: cierreVentasTurno,
            usedBy: user?.email || user?.id || null,
          }).catch((err) => {
            console.error("[FG] Error marking cierre fondo ventas extension used:", err);
          });
        }

        try {
          if (normalizedCompany.length > 0) {
            await ProvidersService.incrementMovementCount(
              normalizedCompany,
              selectedProvider,
            );
          }
        } catch (err) {
          console.warn(
            "[FG] Could not increment provider movement count:",
            err,
          );
        }

        if (
          normalizedCompany.length > 0 &&
          manualCreditNoteApplication.notes.length > 0
        ) {
          try {
            if (shouldMirrorMovementToFacturas) {
              await Promise.all(
                manualCreditNoteApplication.notes.map((note, index) => {
                  const manualCreditNoteMovement: FacturaMovement = {
                    id: `${entry.id}-NC-${index + 1}`,
                    empresa: normalizedCompany,
                    accountId: accountKey,
                    amount: note.amount,
                    amountEgreso: 0,
                    amountIngreso: note.amount,
                    amountPayment: note.appliedAmount,
                    balanceDue: Math.max(0, note.amount - note.appliedAmount),
                    createdAt: entry.createdAt,
                    currency: movementCurrency,
                    invoiceNumber: note.invoiceNumber,
                    manager,
                    manager2: manager2 || undefined,
                    notes: note.observation ?? "",
                    invoiceDocType: "NC",
                    paymentType,
                    providerCode: selectedProvider,
                    paidAmount: note.appliedAmount,
                    paymentStatus:
                      note.appliedAmount >= note.amount ? "PAGADA" : "PARCIAL",
                  };
                  return FacturasService.upsertMovement(
                    normalizedCompany,
                    manualCreditNoteMovement,
                  );
                }),
              );
            }
          } catch (err) {
            console.warn("[FG] Could not upsert manual NC in Facturas:", err);
          }
        }

        if (
          normalizedCompany.length > 0 &&
          entry.appliedCreditNotes &&
          entry.appliedCreditNotes.length > 0
        ) {
          try {
            const batch = writeBatch(db);
            entry.appliedCreditNotes.forEach((note) => {
              if (note.id.startsWith(`manual-nc-${entry.id}-`)) {
                return;
              }
              const pendingNote = selectedProviderPendingCreditNotes.find(
                (item: any) => item.id === note.id,
              );
              if (!pendingNote) return;
              const nextPaidAmount = Math.min(
                pendingNote.amount,
                pendingNote.paidAmount + note.appliedAmount,
              );
              const nextBalanceDue = Math.max(
                0,
                pendingNote.amount - nextPaidAmount,
              );
              const nextStatus =
                nextBalanceDue === 0 ? "REBAJADA" : "PARCIAL";
              batch.set(
                FacturasService.buildMovementRef(normalizedCompany, note.id),
                {
                  paidAmount: nextPaidAmount,
                  balanceDue: nextBalanceDue,
                  paymentStatus: nextStatus,
                  isPendingForClosing: isFacturaPendingForClosing({
                    invoiceDocType: "NC",
                    amount: pendingNote.amount,
                    originalAmount: pendingNote.amount,
                    paidAmount: nextPaidAmount,
                    balanceDue: nextBalanceDue,
                    paymentStatus: nextStatus,
                  }),
                  updateAt: entry.createdAt,
                },
                { merge: true },
              );
            });
            await batch.commit();
            setSelectedProviderPendingCreditNotes((prev: any[]) =>
              prev
                .map((note: any) => {
                  const applied = entry.appliedCreditNotes?.find(
                    (item: any) => item.id === note.id,
                  );
                  if (!applied) return note;
                  const paidAmount = Math.min(
                    note.amount,
                    note.paidAmount + applied.appliedAmount,
                  );
                  return {
                    ...note,
                    paidAmount,
                    balanceDue: Math.max(0, note.amount - paidAmount),
                  };
                })
                .filter((note: any) => note.balanceDue > 0),
            );
            setSelectedAppliedCreditNoteIds([]);
          } catch (err) {
            console.warn("[FG] Could not update applied credit notes:", err);
          }
        }

        if (
          normalizedCompany.length > 0 &&
          selectedPendingCreditInvoiceIds.length > 0
        ) {
          let selectedInvoiceNumbers: string[] = [];
          let paymentsCommitted = false;
          try {
            if (isCajaNegra) {
              showToast(
                  "Desde esta cuenta no se debe gestionar facturas a crédito.",
                "error",
                4500,
              );
              setSelectedPendingCreditInvoiceIds([]);
            } else {
              const selectedIds = new Set(selectedPendingCreditInvoiceIds);
              const invoicesToPay = pendingClosingCreditInvoices.filter(
                (invoice: any) =>
                  selectedIds.has(invoice.id) &&
                  invoice.providerCode === selectedProvider &&
                  invoice.currency === movementCurrency,
              );
              selectedInvoiceNumbers = invoicesToPay.map((invoice: FacturaMovement) => invoice.invoiceNumber);

            if (invoicesToPay.length > 0) {
              const docId =
                MovimientosFondosService.buildCompanyMovementsKey(
                  normalizedCompany,
                );

              const acctKey = accountKey;
              const nowISO = entry.createdAt;
              const applications = invoicesToPay.flatMap((invoice: FacturaMovement) => {
                const totalAmount = Math.max(
                  0,
                  roundMoney2(invoice.originalAmount ?? invoice.amount),
                );
                const paidAmount = Math.max(
                  0,
                  roundMoney2(invoice.paidAmount),
                );
                const balance = Math.max(
                  0,
                  roundMoney2(invoice.balanceDue ?? totalAmount - paidAmount),
                );
                if (balance <= 0) return [];

                // El fondo se debita por el monto redondeado; el redondeo queda
                // en el fondo y la factura se paga por el total pendiente.
                const paymentAmount = roundCreditInvoicePayment(balance);
                const roundingAdjustment = Math.max(0, balance - paymentAmount);
                const totalAppliedToInvoice = roundMoney2(
                  paymentAmount + roundingAdjustment,
                );
                return [{
                  invoice,
                  cashDebit: paymentAmount,
                  totalAppliedToInvoice,
                  roundingAbsorbed: roundingAdjustment,
                  appliedCreditNotes: [],
                  manager2: manager2?.trim() || undefined,
                }];
              });

              if (applications.length > 0) {
                const committed = await commitFcrPayments({
                  company: normalizedCompany,
                  accountId: acctKey,
                  nowISO,
                  bypassPendingNightDailyClosing,
                  applications,
                });
                paymentsCommitted = true;
                setFcrPaymentRecovery(null);
                const { ledger, paymentMovements } = committed;

                setPendingClosingCreditInvoices((prev: any[]) =>
                  prev.filter((invoice) => !selectedIds.has(invoice.id)),
                );
                setSelectedPendingCreditInvoiceIds([]);

                const appliedLedger = applyConfirmedLedger(docId, ledger);
                // Misma actualización de caché (IndexedDB) que un movimiento normal al guardar.
                await invalidateFondoCache({
                  companyId: normalizedCompany,
                  accountId: acctKey,
                  resource: "movements",
                });
                try {
                  if (appliedLedger) localStorage.setItem(docId, JSON.stringify(ledger));
                } catch (storageError) {
                  console.warn(
                    "[FONDO] localStorage snapshot write failed:",
                    storageError,
                  );
                }
                try {
                  const cacheKey = buildV2MovementsCacheKey(
                    docId,
                    acctKey,
                  );
                  const cached = v2MovementsCacheRef.current[cacheKey];
                  if (appliedLedger && cached?.loaded) {
                    const revision = (cached.revision ?? 0) + 1;
                    v2MovementsCacheRef.current[cacheKey] = {
                      ...cached,
                      loaded: true,
                      loading: false,
                      revision,
                      movements: [...paymentMovements, ...cached.movements],
                    };
                    rebuildEntriesFromV2Cache(docId, acctKey);
                  }
                  if (appliedLedger) applyLedgerStateFromStorage(ledger.state);
                } catch (refreshErr) {
                  console.error(
                    "[FONDO] Error refreshing UI after credit invoice payment:",
                    refreshErr,
                  );
                }
              }
            }
            }
          } catch (err) {
            if (paymentsCommitted) {
              console.warn("[FG] FCR payments committed; local refresh failed:", err);
            } else {
              console.error("[FG] Main movement saved, selected FCR payments failed:", err);
              reportFcrPaymentAfterMainSaveFailure({
                company: normalizedCompany,
                mainMovementId: entry.id,
                invoiceNumbers: selectedInvoiceNumbers,
                showToast,
                clearSelection: () => setSelectedPendingCreditInvoiceIds([]),
                setRecovery: setFcrPaymentRecovery,
              });
            }
          }
        }

        // Mantener copia en Facturas (best-effort)
        try {
          if (normalizedCompany.length > 0) {
            if (shouldMirrorMovementToFacturas) {
              const facturaCopy: FacturaMovement = {
                id: entry.id,
                empresa: normalizedCompany,
                accountId: accountKey,
                amount: Math.abs(
                  (entry.amountIngreso || 0) - (entry.amountEgreso || 0),
                ),
                providerCode: entry.providerCode,
                invoiceNumber: entry.invoiceNumber,
                invoiceDocType: "FCO",
                paymentType: entry.paymentType,
                amountEgreso: entry.amountEgreso,
                amountIngreso: entry.amountIngreso,
                amountPayment: entry.amountPayment,
                appliedCreditNotes: entry.appliedCreditNotes,
                manager: entry.manager,
                notes: entry.notes,
                createdAt: entry.createdAt,
                currency: entry.currency === "USD" ? "USD" : "CRC",
              };
              await FacturasService.upsertMovement(
                normalizedCompany,
                facturaCopy,
              );
            }
          }
        } catch (err) {
          console.warn("[FG] Could not upsert Facturas copy:", err);
        }

        // Crear movimientos adicionales (factura #2 en adelante) como movimientos
        // independientes con el mismo proveedor, encargado y moneda.
        // (Las facturas adicionales ya se validaron como FCO antes de persistir.)
        if (extraInvoices.length > 0) {
          const silentToast: (
            msg: string,
            type?: "success" | "error" | "info" | "warning",
            duration?: number,
          ) => void = (message, type, duration) => {
            if (type === "success") return;
            showToast(message, type ?? "info", duration);
          };
          let runningEntries: FondoEntry[] = [entry, ...fondoEntries];
          for (let index = 0; index < extraInvoices.length; index += 1) {
            const extra = extraInvoices[index];
            const extraInvoiceNumber = String(
              extra.invoiceNumber || "",
            ).trim();
            const extraAmount = Math.max(
              0,
              roundMoney2(
                Number.parseFloat(
                  String(extra.amount || "").replace(/\s/g, ""),
                ) || 0,
              ),
            );
            const extraId = `${movementId}-x${index + 1}`;
            const extraCreditNotes = Array.isArray(extra.creditNotes)
              ? extra.creditNotes
              : [];
            let remainingForCreditNotes = extraAmount;
            const extraAppliedCreditNotes: AppliedCreditNote[] =
              extraCreditNotes.reduce((acc: AppliedCreditNote[], creditNote: any) => {
                if (remainingForCreditNotes <= 0) return acc;
                const creditNoteAmount = Math.max(
                  0,
                  roundMoney2(Number(creditNote?.amount) || 0),
                );
                const appliedAmount = Math.min(
                  remainingForCreditNotes,
                  creditNoteAmount,
                );
                if (appliedAmount <= 0) return acc;
                remainingForCreditNotes -= appliedAmount;
                acc.push({
                  id: `manual-nc-${extraId}-${acc.length + 1}`,
                  invoiceNumber: String(creditNote?.invoiceNumber || "").trim(),
                  amount: creditNoteAmount,
                  appliedAmount,
                  currency: movementCurrency,
                  observation:
                    typeof creditNote?.observation === "string"
                      ? creditNote.observation.trim() || undefined
                      : undefined,
                });
                return acc;
              }, []);
            const extraCreditNotesTotal = extraAppliedCreditNotes.reduce(
              (sum, creditNote) =>
                sum + Math.max(0, roundMoney2(creditNote.appliedAmount)),
              0,
            );
            const extraAmountBeforeRounding = isEgreso
              ? Math.max(0, extraAmount - extraCreditNotesTotal)
              : extraAmount;
            const extraPaymentAmount =
              extraInvoiceRoundingRows[index]?.individualRoundedAmount ??
              extraAmountBeforeRounding;
            const extraEffectivePaymentAmount =
              groupRoundingSummary.effectiveRoundedAmounts[index + 1] ??
              extraPaymentAmount;
            const extraRoundingAdjustment = roundMoney2(
              extraPaymentAmount - extraAmountBeforeRounding,
            );
            const extraTotalRoundingAdjustment = roundMoney2(
              extraEffectivePaymentAmount - extraPaymentAmount,
            );
            const extraEntry: FondoEntry = {
              id: extraId,
              empresa: company,
              accountId: accountKey,
              providerCode: selectedProvider,
              invoiceNumber: extraInvoiceNumber.padStart(4, "0"),
              invoiceDocType: "FCO",
              paymentType,
              amountEgreso: isEgreso ? extraAmount : 0,
              amountIngreso: isIngreso ? extraEffectivePaymentAmount : 0,
              ...(extraRoundingAdjustment !== 0
                ? { roundingAdjustment: extraRoundingAdjustment }
                : {}),
              ...(extraTotalRoundingAdjustment !== 0
                ? { totalRoundingAdjustment: extraTotalRoundingAdjustment }
                : {}),
              ...(isEgreso
                ? { amountPayment: extraEffectivePaymentAmount }
                : {}),
              ...(extraAppliedCreditNotes.length > 0
                ? { appliedCreditNotes: extraAppliedCreditNotes }
                : {}),
              manager: effectiveManager,
              createdById: String(user?.id || "").trim() || undefined,
              createdByName:
                String(
                  user?.accountType === "collaborator"
                    ? user.fullName || user.name
                    : user?.fullName || user?.name,
                ).trim() || undefined,
              actorAccountType:
                user?.accountType === "collaborator"
                  ? "collaborator"
                  : "business",
              inheritedFromUserId:
                String(user?.inheritedFromUserId || "").trim() || undefined,
              notes: String(extra.observation || "").trim(),
              createdAt: iso,
              currency: movementCurrency,
            };
            runningEntries = [extraEntry, ...runningEntries];
            const extraCreated = await persistCreatedMovement(
              extraEntry,
              runningEntries,
              {
                persistMovementToFirestore,
                showToast: silentToast,
                providers,
                accountKey,
                company,
                user,
                resetFondoForm: () => {},
                movementAutoCloseLocked,
                isCajaNegra,
                setFondoEntries,
                setLedgerSnapshot,
                setPendingCierreDeCaja,
                setMovementModalOpen: () => {},
                editingInProgressRef,
                lastMovementDedupeRef,
                lastMovementCreatedAtRef,
              },
            );
            if (!extraCreated) break;
            try {
              if (normalizedCompany.length > 0) {
                await ProvidersService.incrementMovementCount(
                  normalizedCompany,
                  selectedProvider,
                );
              }
            } catch (err) {
              console.warn(
                "[FG] Could not increment provider movement count (extra):",
                err,
              );
            }
            if (shouldMirrorMovementToFacturas && normalizedCompany.length > 0) {
              try {
                const extraFacturaCopy: FacturaMovement = {
                  id: extraId,
                  empresa: normalizedCompany,
                  accountId: accountKey,
                  amount: extraAmount,
                  providerCode: selectedProvider,
                  invoiceNumber: extraEntry.invoiceNumber,
                  invoiceDocType: "FCO",
                  paymentType,
                  amountEgreso: extraEntry.amountEgreso,
                  amountIngreso: extraEntry.amountIngreso,
                  amountPayment: extraEntry.amountPayment,
                  appliedCreditNotes: extraEntry.appliedCreditNotes,
                  manager: effectiveManager,
                  notes: extraEntry.notes,
                  createdAt: iso,
                  currency: movementCurrency === "USD" ? "USD" : "CRC",
                };
                await FacturasService.upsertMovement(
                  normalizedCompany,
                  extraFacturaCopy,
                );
              } catch (err) {
                console.warn(
                  "[FG] Could not upsert extra Facturas copy:",
                  err,
                );
              }
            }
            if (normalizedCompany.length > 0 && extraAppliedCreditNotes.length > 0) {
              try {
                if (shouldMirrorMovementToFacturas) {
                  await Promise.all(
                    extraAppliedCreditNotes.map((creditNote, ncIndex) => {
                      const manualCreditNoteMovement: FacturaMovement = {
                        id: `${extraId}-NC-${ncIndex + 1}`,
                        empresa: normalizedCompany,
                        accountId: accountKey,
                        amount: creditNote.amount,
                        amountEgreso: 0,
                        amountIngreso: creditNote.amount,
                        amountPayment: creditNote.appliedAmount,
                        balanceDue: Math.max(
                          0,
                          creditNote.amount - creditNote.appliedAmount,
                        ),
                        createdAt: iso,
                        currency: movementCurrency,
                        invoiceNumber: creditNote.invoiceNumber,
                        manager: effectiveManager,
                        manager2: manager2 || undefined,
                        notes: creditNote.observation ?? "",
                        invoiceDocType: "NC",
                        paymentType,
                        providerCode: selectedProvider,
                        paidAmount: creditNote.appliedAmount,
                        paymentStatus:
                          creditNote.appliedAmount >= creditNote.amount
                            ? "PAGADA"
                            : "PARCIAL",
                      };
                      return FacturasService.upsertMovement(
                        normalizedCompany,
                        manualCreditNoteMovement,
                      );
                    }),
                  );
                }
              } catch (err) {
                console.warn(
                  "[FG] Could not upsert extra manual NC in Facturas:",
                  err,
                );
              }
            }
          }
        }
      }

      // If an admin/superadmin created a cierre, touch the guard on success so regular users
      // are blocked for the lock window.
      if (
        createdOk &&
        normalizedCompany.length > 0 &&
        isCierreVentas &&
        !isRegularUser
      ) {
        void touchClosingGuard(normalizedCompany, "FONDO_VENTAS", user, serverNowMs);
      }

      // If save failed, release guard so user can retry immediately.
      if (!createdOk && closingGuard) {
        try {
          if (normalizedCompany.length > 0) {
            void releaseClosingGuard(normalizedCompany, closingGuard);
          }
        } catch {
          // ignore
        }
      }
    } catch (err) {
      // Unexpected error: release guard to avoid blocking retries.
      try {
        const normalizedCompany = (company || "").trim();
        if (closingGuard && normalizedCompany.length > 0) {
          void releaseClosingGuard(normalizedCompany, closingGuard);
        }
      } catch {
        // ignore
      }
      throw err;
    }
  } finally {
    setIsSaving(false);
    movementSubmitInProgressRef.current = false;
  }
}
