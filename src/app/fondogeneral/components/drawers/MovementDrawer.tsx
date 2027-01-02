"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { ComponentProps } from "react";
import Box from "@mui/material/Box";
import Drawer from "@mui/material/Drawer";
import IconButton from "@mui/material/IconButton";
import Typography from "@mui/material/Typography";
import Divider from "@mui/material/Divider";
import { Lock, LockOpen, X } from "lucide-react";

import AgregarMovimiento from "../AgregarMovimiento";
import ConfirmModal from "@/components/ui/ConfirmModal";
import { useFloatingActionsSuppression } from "@/components/ui/FloatingActionsDock";
import type { FondoEntry } from "../../types";
import {
  isCreditNotePaymentRoundUpEligible,
  roundCreditNotePaymentAmount,
} from "../../utils/helpers";
import { calculateTotalRoundingSummary } from "../../utils/fondo/totalRounding";
import {
  applyFondoGeneralIncomeSuggestion,
  applyFondoGeneralPaymentSuggestion,
  loadFondoGeneralIncomeSuggestion,
  loadFondoGeneralPaymentSuggestion,
  type FondoGeneralIncomeSuggestion,
  type FondoGeneralPaymentSuggestion,
} from "@/components/business/cash-counter-tabs/paymentSuggestion";
import { openCashCounterForAccount } from "@/components/business/cash-counter-tabs/accountCounters";
import type { MovementAccountKey } from "@/services/movimientos-fondos";
import {
  CashBreakdownModal,
  IncomeCashBreakdownModal,
} from "./IncomeCashBreakdownModal";

type MovementDrawerProps = ComponentProps<typeof AgregarMovimiento> & {
  open: boolean;
  onClose: () => void;
  editingEntry: FondoEntry | null;
  pendingNightDateKey?: string;
  movementAutoCloseLocked: boolean;
  onToggleMovementAutoCloseLocked: () => void;
  beforeConfirmSubmit?: () => boolean | Promise<boolean>;
  onCashCounterUpdateError?: () => void;
  onCashCounterManualUpdate?: (changeRequired?: number, suggestedAmount?: number) => void;
};

export function MovementDrawer({
  open,
  onClose,
  editingEntry,
  pendingNightDateKey,
  movementAutoCloseLocked,
  onToggleMovementAutoCloseLocked,
  beforeConfirmSubmit,
  onCashCounterUpdateError,
  onCashCounterManualUpdate,
  ...agregarMovimientoProps
}: MovementDrawerProps) {
  const [showConfirmModal, setShowConfirmModal] = useState(false);
  const [confirmSaveLocked, setConfirmSaveLocked] = useState(false);
  const [preparedPaymentSuggestion, setPreparedPaymentSuggestion] =
    useState<FondoGeneralPaymentSuggestion | null>(null);
  const [preparedIncomeSuggestion, setPreparedIncomeSuggestion] =
    useState<FondoGeneralIncomeSuggestion | null>(null);
  const [showPaymentCashEditor, setShowPaymentCashEditor] = useState(false);
  const [showIncomeCashEditor, setShowIncomeCashEditor] = useState(false);
  const [providerSelectionError, setProviderSelectionError] = useState("");
  const confirmSaveLockedRef = useRef(false);
  const preparationRequestRef = useRef(0);
  const suppressNextDrawerCloseRef = useRef(false);
  useFloatingActionsSuppression("movement-drawer", open);
  const {
    onSubmit,
    onProviderChange,
    isSaving,
    selectedProvider,
    providers,
    selectedProviderExists,
    invoiceNumber,
    extraInvoices = [],
    notes = "",
    isEgreso,
    isIngreso,
    egreso,
    ingreso,
    currency,
  } = agregarMovimientoProps;
  const providerName = useMemo(() => {
    if (!selectedProvider) return "—";
    const p = providers?.find((p) => p.code === selectedProvider);
    return p?.name || selectedProvider;
  }, [selectedProvider, providers]);
  const amountStr = (isEgreso ? egreso : ingreso) || "0";
  const formatCurrencyValue = (value: number) =>
    currency === "USD"
      ? `$${Number(value).toLocaleString("en-US")}`
      : `₡${Number(value).toLocaleString("es-CR")}`;
  const confirmBaseAmount = Math.max(
    0,
    Number(isEgreso ? egreso || 0 : ingreso || 0),
  );
  const confirmRebateAmount = isEgreso
    ? Math.max(
        0,
        Number(agregarMovimientoProps.creditNotesAppliedTotal || 0),
      )
    : 0;
  const confirmPaymentAmount = Math.max(
    0,
    Number(
      agregarMovimientoProps.amountPayment ??
        (Number(amountStr) || 0),
    ),
  );
  const confirmPaymentBeforeRound = Math.max(0, confirmBaseAmount - confirmRebateAmount);
  const confirmRoundingAmount = Math.max(
    0,
    Math.abs(confirmPaymentBeforeRound - confirmPaymentAmount),
  );
  const confirmRoundingPrefix = confirmPaymentAmount >= confirmPaymentBeforeRound ? "+ " : "- ";
  const [confirmInvoiceIndex, setConfirmInvoiceIndex] = useState(0);
  const invoicesToConfirm = useMemo(() => {
    const list: Array<{
      invoiceNumber: string;
      amount: number;
      amountBeforeRounding: number;
      rebateAmount: number;
      roundingAmount: number;
      roundingPrefix: string;
      observation: string;
      isMain: boolean;
      roundUpToThousand: boolean;
    }> = [
      {
        invoiceNumber: invoiceNumber || "—",
        amount: confirmPaymentAmount,
        amountBeforeRounding: confirmPaymentBeforeRound,
        rebateAmount: confirmRebateAmount,
        roundingAmount: confirmRoundingAmount,
        roundingPrefix: confirmRoundingPrefix,
        observation: notes,
        isMain: true,
        roundUpToThousand:
          confirmPaymentAmount > confirmPaymentBeforeRound,
      },
      ...extraInvoices.map((extra) => {
        const extraAmount = Math.max(0, Number(extra.amount) || 0);
        const extraRebate = isEgreso
          ? Math.min(
              extraAmount,
              (extra.creditNotes ?? []).reduce(
                (sum, creditNote) =>
                  sum + Math.max(0, Number(creditNote.amount) || 0),
                0,
              ),
            )
          : 0;
        const amountBeforeRound = Math.max(0, extraAmount - extraRebate);
        const paymentAmount = isEgreso || isIngreso
          ? roundCreditNotePaymentAmount(
              amountBeforeRound,
              currency ?? "CRC",
              agregarMovimientoProps.accountKey,
              Boolean(agregarMovimientoProps.roundUpToThousand) &&
                extra.roundUpToThousand !== false &&
                isCreditNotePaymentRoundUpEligible(
                  amountBeforeRound,
                  currency ?? "CRC",
                  agregarMovimientoProps.accountKey,
                ),
            )
          : amountBeforeRound;
        return {
          invoiceNumber: String(extra.invoiceNumber || "").trim() || "—",
          amount: paymentAmount,
          amountBeforeRounding: amountBeforeRound,
          rebateAmount: extraRebate,
          roundingAmount: Math.abs(amountBeforeRound - paymentAmount),
          roundingPrefix: paymentAmount > amountBeforeRound ? "+ " : "- ",
          observation: String(extra.observation || ""),
          isMain: false,
          roundUpToThousand: paymentAmount > amountBeforeRound,
        };
      }),
    ];
    const groupedSummary = calculateTotalRoundingSummary({
      amountsBeforeRounding: list.map(
        (invoice) => invoice.amountBeforeRounding,
      ),
      individualRoundedAmounts: list.map((invoice) => invoice.amount),
      roundTotalUp:
        Boolean(agregarMovimientoProps.roundUpTotalToThousand) &&
        !editingEntry &&
        agregarMovimientoProps.invoiceDocType === "FCO",
      currency: currency ?? "CRC",
      accountKey: agregarMovimientoProps.accountKey,
    });

    return list.map((invoice, index) => {
      const effectiveAmount =
        groupedSummary.effectiveRoundedAmounts[index] ?? invoice.amount;
      return {
        ...invoice,
        amount: effectiveAmount,
        roundingAmount: Math.abs(
          invoice.amountBeforeRounding - effectiveAmount,
        ),
        roundingPrefix:
          effectiveAmount >= invoice.amountBeforeRounding ? "+ " : "- ",
      };
    });
  }, [
    invoiceNumber,
    confirmPaymentAmount,
    confirmPaymentBeforeRound,
    confirmRebateAmount,
    confirmRoundingAmount,
    confirmRoundingPrefix,
    notes,
    extraInvoices,
    isEgreso,
    isIngreso,
    currency,
    editingEntry,
    agregarMovimientoProps.accountKey,
    agregarMovimientoProps.invoiceDocType,
    agregarMovimientoProps.roundUpToThousand,
    agregarMovimientoProps.roundUpTotalToThousand,
  ]);
  const activeInvoice =
    invoicesToConfirm[confirmInvoiceIndex] ?? invoicesToConfirm[0];
  const totalPaymentAmount = invoicesToConfirm.reduce(
    (total, invoice) => total + invoice.amount,
    0,
  );
  const paymentSuggestionContext = JSON.stringify({
    open,
    editingEntryId: editingEntry?.id ?? null,
    accountKey: agregarMovimientoProps.accountKey ?? null,
    currency,
    invoiceDocType: agregarMovimientoProps.invoiceDocType,
    isEgreso,
    isIngreso,
    paymentAmount: totalPaymentAmount,
    balanceCRC: agregarMovimientoProps.balanceCRC ?? 0,
    invoiceCount: invoicesToConfirm.length,
  });
  const paymentSuggestionContextRef = useRef(paymentSuggestionContext);
  useEffect(() => {
    paymentSuggestionContextRef.current = paymentSuggestionContext;
  }, [paymentSuggestionContext]);
  const openConfirmIfAllowed = async () => {
    if (confirmSaveLockedRef.current || isSaving) return;
    if ((agregarMovimientoProps.movementCooldownRemainingMs ?? 0) > 0) return;
    const providerExists =
      selectedProviderExists ??
      Boolean(providers?.some((provider) => provider.code === selectedProvider));
    const providerIsValid =
      Boolean(selectedProvider) &&
      (providerExists ||
        (editingEntry?.providerCode === selectedProvider && Boolean(editingEntry)));
    if (!providerIsValid) {
      setProviderSelectionError("Selecciona un proveedor de la lista.");
      return;
    }
    setProviderSelectionError("");
    const allowed = await beforeConfirmSubmit?.();
    if (allowed === false) return;
    const requestId = preparationRequestRef.current + 1;
    preparationRequestRef.current = requestId;
    const context = paymentSuggestionContext;
    setConfirmInvoiceIndex(0);
    setPreparedPaymentSuggestion(null);
    setPreparedIncomeSuggestion(null);
    setShowPaymentCashEditor(false);
    setShowIncomeCashEditor(false);
    try {
      const paymentEligible =
        !editingEntry &&
        Boolean(agregarMovimientoProps.accountKey) &&
        currency === "CRC" &&
        agregarMovimientoProps.invoiceDocType === "FCO" &&
        isEgreso &&
        totalPaymentAmount > 0;
      const incomeEligible =
        !editingEntry &&
        Boolean(agregarMovimientoProps.accountKey) &&
        currency === "CRC" &&
        isIngreso &&
        totalPaymentAmount > 0;
      const paymentSuggestion = paymentEligible
        ? await loadFondoGeneralPaymentSuggestion({
          accountId: agregarMovimientoProps.accountKey as MovementAccountKey,
          currentBalance: Math.max(
              0,
              Number(agregarMovimientoProps.balanceCRC) || 0,
            ),
            paymentAmount: totalPaymentAmount,
          })
        : null;
      const incomeSuggestion = incomeEligible
        ? await loadFondoGeneralIncomeSuggestion({
            accountId: agregarMovimientoProps.accountKey as MovementAccountKey,
            currentBalance: Math.max(
              0,
              Number(agregarMovimientoProps.balanceCRC) || 0,
            ),
            incomeAmount: totalPaymentAmount,
          })
        : null;
      if (
        requestId !== preparationRequestRef.current ||
        context !== paymentSuggestionContextRef.current
      ) {
        return;
      }
      setPreparedPaymentSuggestion(paymentSuggestion);
      setPreparedIncomeSuggestion(incomeSuggestion);
    } catch (error) {
      if (requestId !== preparationRequestRef.current) return;
      console.warn(
        "[FONDO] No se pudo preparar la sugerencia del contador:",
        error,
      );
    }
    setShowConfirmModal(true);
  };
  const handleSaveClick = () => {
    void openConfirmIfAllowed();
  };
  const handleConfirmSave = () => {
    if (confirmSaveLockedRef.current || isSaving) return;
    confirmSaveLockedRef.current = true;
    setConfirmSaveLocked(true);
    const paymentSuggestion = preparedPaymentSuggestion;
    const incomeSuggestion = preparedIncomeSuggestion;
    const confirmedRoundUpSelections = invoicesToConfirm.map(
      (invoice) => invoice.roundUpToThousand,
    );
    Promise.resolve(onSubmit?.(confirmedRoundUpSelections))
      .then(async (saved) => {
        if (saved !== true) return;
        try {
          if (incomeSuggestion) {
            const applied = await applyFondoGeneralIncomeSuggestion(
              incomeSuggestion,
            );
            if (!applied) onCashCounterUpdateError?.();
            return;
          }
          if (!paymentSuggestion) return;
          const applied = await applyFondoGeneralPaymentSuggestion(
            paymentSuggestion,
          );
          if (!applied) {
            onCashCounterUpdateError?.();
          } else if (paymentSuggestion.changeRequired > 0) {
            openCashCounterForAccount(paymentSuggestion.accountId);
            onCashCounterManualUpdate?.(
              paymentSuggestion.changeRequired,
              paymentSuggestion.suggestedAmount,
            );
          }
        } catch (error) {
          console.error(
            "[FONDO] Movimiento guardado; contador no actualizado:",
            error,
          );
          onCashCounterUpdateError?.();
        }
      })
      .finally(() => {
        confirmSaveLockedRef.current = false;
        setConfirmSaveLocked(false);
        setShowConfirmModal(false);
        setPreparedPaymentSuggestion(null);
        setPreparedIncomeSuggestion(null);
        setShowPaymentCashEditor(false);
        setShowIncomeCashEditor(false);
      });
  };
  const handleFieldKeyDown = (
    event: React.KeyboardEvent<HTMLInputElement | HTMLSelectElement>,
  ) => {
    if (event.key === "Enter") {
      event.preventDefault();
      void openConfirmIfAllowed();
      return;
    }
    agregarMovimientoProps.onFieldKeyDown?.(event);
  };
  const handleDrawerRequestClose = () => {
    if (showConfirmModal) return;
    if (suppressNextDrawerCloseRef.current) {
      suppressNextDrawerCloseRef.current = false;
      return;
    }
    onClose();
  };
  const handleCancelConfirm = () => {
    if (confirmSaveLocked || isSaving) return;
    suppressNextDrawerCloseRef.current = true;
    window.setTimeout(() => {
      suppressNextDrawerCloseRef.current = false;
    }, 0);
    preparationRequestRef.current += 1;
    setShowConfirmModal(false);
    setPreparedPaymentSuggestion(null);
    setPreparedIncomeSuggestion(null);
    setShowPaymentCashEditor(false);
    setShowIncomeCashEditor(false);
  };
  return (
    <Drawer
      anchor="right"
      open={open}
      onClose={handleDrawerRequestClose}
      PaperProps={{
        sx: {
          width: { xs: "100vw", sm: 520 },
          maxWidth: "100vw",
          bgcolor: "#0d1117",
          color: "#ffffff",
        },
      }}
    >
      <Box sx={{ height: "100%", display: "flex", flexDirection: "column" }}>
        <Box
          sx={{
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            px: 3,
            py: 2,
            position: "relative",
          }}
        >
          <Typography
            variant="h6"
            component="h3"
            sx={{ fontWeight: 600, textAlign: "center", width: "100%" }}
          >
            {editingEntry
              ? `Editar movimiento #${editingEntry.invoiceNumber}`
              : pendingNightDateKey
                ? `Cierre N del ${pendingNightDateKey.split("-").reverse().join("/")}`
                : "Registrar movimiento"}
          </Typography>
          <Box
            sx={{
              position: "absolute",
              right: 12,
              display: "flex",
              alignItems: "center",
              gap: 1,
            }}
          >
            <IconButton
              aria-label={
                movementAutoCloseLocked
                  ? "Desbloquear cierre automatico"
                  : "Bloquear cierre automatico"
              }
              onClick={onToggleMovementAutoCloseLocked}
              sx={{ color: "var(--foreground)" }}
            >
              {movementAutoCloseLocked ? (
                <Lock className="w-4 h-4" />
              ) : (
                <LockOpen className="w-4 h-4" />
              )}
            </IconButton>
            <IconButton
              aria-label="Cerrar registro de movimiento"
              onClick={onClose}
              sx={{ color: "var(--foreground)" }}
            >
              <X className="w-4 h-4" />
            </IconButton>
          </Box>
        </Box>
        <Divider sx={{ borderColor: "var(--input-border)" }} />
        <Box sx={{ flex: 1, overflowY: "auto", px: 3, py: 2 }}>
          {editingEntry && (
            <Typography
              variant="caption"
              component="p"
              sx={{ color: "var(--muted-foreground)", mb: 2 }}
            >
              Editando movimiento #{editingEntry.invoiceNumber}. Actualiza los
              datos y presiona &quot;Actualizar&quot; o cancela para volver al
              modo de registro.
            </Typography>
          )}
          <AgregarMovimiento
            {...agregarMovimientoProps}
            onProviderChange={(value) => {
              if (value) setProviderSelectionError("");
              onProviderChange(value);
            }}
            providerError={
              agregarMovimientoProps.providerError || providerSelectionError
            }
            onSubmit={handleSaveClick}
            onFieldKeyDown={handleFieldKeyDown}
          />
        </Box>
      </Box>
      {createPortal(
        <ConfirmModal
          open={showConfirmModal}
          title="Confirmar guardado"
          message={
            <>
              {invoicesToConfirm.length > 1 ? (
                <span>
                  Se guardarán {invoicesToConfirm.length} facturas. Revisa cada
                  una antes de confirmar.
                </span>
              ) : (
                <span>¿Estás seguro de que deseas guardar este movimiento?</span>
              )}
              <div className="mt-3 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold uppercase tracking-wide text-[var(--muted-foreground)]">
                    Factura {confirmInvoiceIndex + 1} de{" "}
                    {invoicesToConfirm.length}
                  </span>
                  {invoicesToConfirm.length > 1 && (
                    <span className="text-xs text-[var(--muted-foreground)]">
                      {activeInvoice.isMain ? "Principal" : "Adicional"}
                    </span>
                  )}
                </div>
                <div className="space-y-1 rounded-md border border-[var(--input-border)] bg-[var(--card-bg)] p-3 text-sm">
                  {activeInvoice.isMain && (
                    <div className="flex justify-between">
                      <span className="text-[var(--muted-foreground)]">Proveedor:</span>
                      <span className="font-medium text-[var(--foreground)]">{providerName}</span>
                    </div>
                  )}
                  <div className="flex justify-between">
                    <span className="text-[var(--muted-foreground)]">N° Factura:</span>
                    <span className="font-medium text-[var(--foreground)]">
                      {activeInvoice.invoiceNumber}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-[var(--muted-foreground)]">
                      {activeInvoice.isMain
                        ? isIngreso
                          ? "Monto a guardar:"
                          : "Monto real a pagar:"
                        : "Monto:"}
                    </span>
                    <span className="font-medium text-[var(--foreground)]">
                      {formatCurrencyValue(activeInvoice.amount)}
                    </span>
                  </div>
                  {activeInvoice.rebateAmount > 0 && (
                    <div className="flex justify-between">
                      <span className="text-[var(--muted-foreground)]">Rebajo:</span>
                      <span className="font-medium text-amber-200">- {formatCurrencyValue(activeInvoice.rebateAmount)}</span>
                    </div>
                  )}
                  {activeInvoice.roundingAmount > 0 && (
                    <div className="flex justify-between">
                      <span className="text-[var(--muted-foreground)]">
                        {isIngreso ? "Redondeo:" : "Desde caja:"}
                      </span>
                      <span className="font-medium text-amber-200">
                        {activeInvoice.roundingPrefix}
                        {formatCurrencyValue(activeInvoice.roundingAmount)}
                      </span>
                    </div>
                  )}
                  {String(activeInvoice.observation || "").trim() && (
                    <div className="flex justify-between gap-3">
                      <span className="shrink-0 text-[var(--muted-foreground)]">Observación:</span>
                      <span className="text-right font-medium text-[var(--foreground)]">
                        {activeInvoice.observation}
                      </span>
                    </div>
                  )}
                </div>
                {preparedPaymentSuggestion && (
                  <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 p-3 text-emerald-100">
                    <div className="flex items-center justify-between gap-3">
                      <div className="font-semibold">Sugerencia de billetes</div>
                      <button
                        type="button"
                        onClick={() => setShowPaymentCashEditor(true)}
                        disabled={confirmSaveLocked || isSaving}
                        className="shrink-0 rounded-md border border-emerald-400/35 px-2.5 py-1.5 text-xs font-bold text-emerald-100 hover:bg-emerald-500/15 disabled:opacity-50"
                      >
                        Editar billetes
                      </button>
                    </div>
                    <div className="mt-2 flex justify-between text-sm">
                      <span>Total a guardar</span>
                      <span className="font-semibold">
                        {formatCurrencyValue(preparedPaymentSuggestion.amount)}
                      </span>
                    </div>
                    <div className="mt-2 flex flex-wrap gap-2">
                      {Object.entries(preparedPaymentSuggestion.bills)
                        .sort(([left], [right]) => Number(right) - Number(left))
                        .map(([denomination, count]) => (
                          <span
                            key={denomination}
                            className="rounded-md border border-emerald-400/25 bg-black/15 px-2 py-1 font-semibold"
                          >
                            {count} × ₡
                            {denomination.replace(/\B(?=(\d{3})+(?!\d))/g, ".")}
                          </span>
                        ))}
                    </div>
                    {preparedPaymentSuggestion.changeRequired > 0 && (
                      <div className="mt-2 rounded-md border border-amber-400/40 bg-amber-500/15 p-2 text-amber-100">
                        <div className="font-semibold">
                          Diferencia de caja: - ₡
                          {String(preparedPaymentSuggestion.changeRequired).replace(
                            /\B(?=(\d{3})+(?!\d))/g,
                            ".",
                          )}
                        </div>
                        <div className="mt-1 text-xs">
                          Monto sugerido: ₡
                          {String(preparedPaymentSuggestion.suggestedAmount).replace(
                            /\B(?=(\d{3})+(?!\d))/g,
                            ".",
                          )}
                        </div>
                      </div>
                    )}
                    <p className="mt-2 text-xs text-emerald-100/75">
                      Al guardar, estos billetes se descontarán del contador de Fondo General.
                    </p>
                  </div>
                )}
                {preparedIncomeSuggestion && (
                  <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 p-3 text-emerald-100">
                    <div className="flex items-center justify-between gap-3">
                      <div>
                        <div className="font-semibold">Billetes a agregar</div>
                        <p className="mt-1 text-xs text-emerald-100/75">
                          Se sumarán al contador de la cuenta después de guardar.
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => setShowIncomeCashEditor(true)}
                        disabled={confirmSaveLocked || isSaving}
                        className="shrink-0 rounded-md border border-emerald-400/35 px-2.5 py-1.5 text-xs font-bold text-emerald-100 hover:bg-emerald-500/15 disabled:opacity-50"
                      >
                        Editar billetes
                      </button>
                    </div>
                    <div className="mt-2 flex flex-wrap gap-2">
                      {Object.entries(preparedIncomeSuggestion.bills)
                        .sort(([left], [right]) => Number(right) - Number(left))
                        .map(([denomination, count]) => (
                          <span
                            key={denomination}
                            className="rounded-md border border-emerald-400/25 bg-black/15 px-2 py-1 font-semibold"
                          >
                            {count} × ₡
                            {denomination.replace(/\B(?=(\d{3})+(?!\d))/g, ".")}
                          </span>
                        ))}
                    </div>
                  </div>
                )}
                {invoicesToConfirm.length > 1 && (
                  <div className="flex items-center justify-between pt-1">
                    <button
                      type="button"
                      disabled={
                        confirmInvoiceIndex === 0 ||
                        confirmSaveLocked ||
                        isSaving
                      }
                      onClick={() =>
                        setConfirmInvoiceIndex((prev) => Math.max(0, prev - 1))
                      }
                      className="rounded border border-[var(--input-border)] px-3 py-1.5 text-xs font-semibold text-[var(--foreground)] transition-colors hover:bg-[var(--input-border)]/10 disabled:cursor-not-allowed disabled:opacity-40"
                    >
                      ← Anterior
                    </button>
                    <button
                      type="button"
                      disabled={
                        confirmInvoiceIndex ===
                          invoicesToConfirm.length - 1 ||
                        confirmSaveLocked ||
                        isSaving
                      }
                      onClick={() =>
                        setConfirmInvoiceIndex((prev) =>
                          Math.min(invoicesToConfirm.length - 1, prev + 1),
                        )
                      }
                      className="rounded border border-[var(--input-border)] px-3 py-1.5 text-xs font-semibold text-[var(--foreground)] transition-colors hover:bg-[var(--input-border)]/10 disabled:cursor-not-allowed disabled:opacity-40"
                    >
                      Siguiente →
                    </button>
                  </div>
                )}
              </div>
            </>
          }
          confirmText="Guardar"
          cancelText="Cancelar"
          actionType="assign"
          loading={isSaving || confirmSaveLocked}
          onConfirm={handleConfirmSave}
          onCancel={handleCancelConfirm}
        />,
        document.body,
      )}
      {showPaymentCashEditor && preparedPaymentSuggestion && (
        <CashBreakdownModal
          title="Billetes a rebajar"
          targetAmount={preparedPaymentSuggestion.suggestedAmount}
          bills={preparedPaymentSuggestion.bills}
          availableBills={preparedPaymentSuggestion.availableBills}
          disabled={confirmSaveLocked || isSaving}
          onClose={() => setShowPaymentCashEditor(false)}
          onApply={(bills) =>
            setPreparedPaymentSuggestion((current) =>
              current ? { ...current, bills } : current,
            )
          }
        />
      )}
      {showIncomeCashEditor && preparedIncomeSuggestion && (
        <IncomeCashBreakdownModal
          suggestion={preparedIncomeSuggestion}
          disabled={confirmSaveLocked || isSaving}
          onClose={() => setShowIncomeCashEditor(false)}
          onApply={setPreparedIncomeSuggestion}
        />
      )}
    </Drawer>
  );
}
