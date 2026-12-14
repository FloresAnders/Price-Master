"use client";

import React from "react";
import ConfirmModal from "../../../components/ui/ConfirmModal";
import { ModalDialog } from "../../../components/ui/ModalDialog";
import { AlertCircle, CheckCircle2, Loader2, Trash2, X } from "lucide-react";
import type { FondoDeletionKind } from "@/services/email-templates/fondo-deletion";
import type { DeletionRequesterOption } from "../utils/fondo/deletionRequesters";
import type { FondoEntry } from "../types";

type ConfirmDeleteEntry = {
  open: boolean;
  entry?: FondoEntry | null;
};

type FondoConfirmModalsProps = {
  confirmPhysicalCountOpen: boolean;
  cashOpeningLoading: boolean;
  handleCancelPhysicalCount: () => void;
  handleOpenCashOpening: () => void;
  pendingCierreModalOpen: boolean;
  closePendingCierreModal: () => void;
  confirmDeleteEntry: ConfirmDeleteEntry;
  deletionKind?: Exclude<FondoDeletionKind, "daily-closing"> | null;
  deletionRequesterOptions?: DeletionRequesterOption[];
  deletionRequestersLoading?: boolean;
  deleteMovementLoading?: boolean;
  confirmDeleteMovement: (
    reason?: string,
    requester?: DeletionRequesterOption | null,
  ) => void;
  cancelDeleteMovement: () => void;
};

export function FondoConfirmModals({
  confirmPhysicalCountOpen,
  cashOpeningLoading,
  handleCancelPhysicalCount,
  handleOpenCashOpening,
  pendingCierreModalOpen,
  closePendingCierreModal,
  confirmDeleteEntry,
  deletionKind = null,
  deletionRequesterOptions = [],
  deletionRequestersLoading = false,
  deleteMovementLoading = false,
  confirmDeleteMovement,
  cancelDeleteMovement,
}: FondoConfirmModalsProps) {
  const [deleteReason, setDeleteReason] = React.useState("");
  const [deleteRequesterId, setDeleteRequesterId] = React.useState("");
  const deleteTitleId = React.useId();
  const deleteDescriptionId = React.useId();

  React.useEffect(() => {
    if (!confirmDeleteEntry.open) {
      setDeleteReason("");
      setDeleteRequesterId("");
    }
  }, [confirmDeleteEntry.open, confirmDeleteEntry.entry?.id]);

  const selectedRequester = deletionRequesterOptions.find(
    (option) => option.id === deleteRequesterId,
  );
  const isCriticalDeletion = Boolean(deletionKind);
  const criticalTitle =
    deletionKind === "cash-opening"
      ? "Eliminar apertura de Fondo General"
      : "Eliminar Cierre Fondo Ventas";

  return (
    <>
      {confirmPhysicalCountOpen ? (
        <ModalDialog
          open
          dismissible={!cashOpeningLoading}
          lightDismiss={!cashOpeningLoading}
          onRequestClose={handleCancelPhysicalCount}
          aria-labelledby="confirm-physical-title"
          className="m-auto flex min-h-[calc(100vh-2rem)] w-[calc(100%_-_1.5rem)] max-w-xl items-center justify-center rounded-2xl border border-[var(--input-border)] bg-[var(--card-bg)] p-5 text-[var(--foreground)] shadow-2xl shadow-black/40 sm:min-h-0 sm:p-6"
        >
            <button
              type="button"
              onClick={handleCancelPhysicalCount}
              disabled={cashOpeningLoading}
              aria-label="Cerrar modal"
              className="absolute right-3 top-3 inline-flex h-10 w-10 items-center justify-center rounded-full border border-[var(--input-border)] bg-[var(--card-bg)] text-[var(--muted-foreground)] transition-colors hover:border-red-500/50 hover:text-red-600 disabled:cursor-not-allowed disabled:opacity-50"
              title="Cerrar modal"
            >
              <X className="h-4 w-4" />
            </button>

            <div className="flex flex-col items-center justify-center text-center space-y-3">
              {/* Icono de alerta - tono amigable */}
              <AlertCircle className="mx-auto h-12 w-12 rounded-full bg-orange-50 p-3 text-orange-600" />

              <h3 id="confirm-physical-title" className="text-xl font-semibold leading-tight">
                Confirmar conteo físico
              </h3>

              {/* Texto centrado */}
              <p className="max-w-[75%] px-4 text-sm text-[var(--muted-foreground)] leading-relaxed">
                Antes de registrar el primer movimiento después del último cierre, confirma que el fondo fue contado físicamente.
              </p>

              {/* Espaciado adicional entre texto y botón */}
              <div className="flex items-center justify-center gap-3 mt-4" />

              {/* Botón centrado con icono - tono amigable */}
              <div className="flex items-center justify-center gap-3 mt-2">
                <button
                  type="button"
                  autoFocus
                  onClick={handleOpenCashOpening}
                  disabled={cashOpeningLoading}
                  aria-busy={cashOpeningLoading}
                  aria-label={cashOpeningLoading ? "Validando apertura..." : undefined}
                  className="inline-flex h-11 w-full max-w-[120%] min-w-[160px] items-center justify-center gap-3 rounded-xl border border-orange-500/30 bg-gradient-to-r from-orange-600 to-yellow-600 px-8 py-2.5 text-sm font-semibold text-white shadow-lg transition-all hover:shadow-xl hover:brightness-110 active:scale-[0.98] disabled:cursor-wait disabled:opacity-80"
                  title="Proceder con apertura de fondo"
                >
                  {cashOpeningLoading ? (
                    <>
                      <span
                        className="relative h-5 w-5 flex-shrink-0 motion-safe:animate-spin motion-reduce:animate-none"
                        aria-hidden="true"
                      >
                        <span className="absolute left-1/2 top-0 h-1.5 w-1.5 -translate-x-1/2 rounded-full bg-current" />
                        <span className="absolute bottom-0 left-0 h-1.5 w-1.5 rounded-full bg-current" />
                        <span className="absolute bottom-0 right-0 h-1.5 w-1.5 rounded-full bg-current" />
                      </span>
                      <progress
                        className="sr-only"
                        aria-label="Validando apertura"
                      />
                      <span>Validando apertura...</span>
                    </>
                  ) : (
                    <>
                      <CheckCircle2 className="h-4 w-4 flex-shrink-0" />
                      Apertura de fondo
                    </>
                  )}
                </button>
              </div>
            </div>
        </ModalDialog>
      ) : null}

      <ConfirmModal
        open={pendingCierreModalOpen}
        title="Cierre pendiente"
        message={
          "Existe un cierre pendiente. No se pueden procesar pagos hasta que el cierre sea confirmado o eliminado desde el historial de cierres."
        }
        singleButton
        singleButtonText="Entendido"
        onCancel={closePendingCierreModal}
        onConfirm={() => {}}
      />

      {isCriticalDeletion && confirmDeleteEntry.open ? (
        <ModalDialog
          open
          dismissible={!deleteMovementLoading}
          onRequestClose={cancelDeleteMovement}
          aria-labelledby={deleteTitleId}
          aria-describedby={deleteDescriptionId}
          className="m-auto w-[calc(100%_-_1.5rem)] max-w-md rounded-xl border border-[var(--input-border)] bg-[var(--card-bg)] p-6 text-[var(--foreground)] shadow-lg"
        >
          <div className="flex items-start gap-3">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-red-600 text-white">
              <Trash2 className="h-5 w-5" aria-hidden="true" />
            </span>
            <div>
              <h2 id={deleteTitleId} className="text-lg font-semibold">
                {criticalTitle}
              </h2>
              <p
                id={deleteDescriptionId}
                className="mt-1 text-sm text-[var(--muted-foreground)]"
              >
                Registro #{confirmDeleteEntry.entry?.invoiceNumber || ""}. Esta
                acción no se puede deshacer.
              </p>
            </div>
          </div>

          <div className="mt-5 space-y-4">
            <label className="block space-y-2 text-sm">
              <span className="font-medium">Quién solicitó el borrado</span>
              <select
                autoFocus
                aria-label="Quién solicitó el borrado"
                value={deleteRequesterId}
                onChange={(event) => setDeleteRequesterId(event.target.value)}
                disabled={deleteMovementLoading || deletionRequestersLoading}
                className="w-full rounded-lg border border-[var(--input-border)] bg-[var(--card-bg)] px-3 py-2 text-[var(--foreground)]"
              >
                <option value="">
                  {deletionRequestersLoading
                    ? "Cargando encargados..."
                    : "Seleccione un encargado"}
                </option>
                {deletionRequesterOptions.map((option) => (
                  <option key={option.id} value={option.id}>
                    {option.label}
                  </option>
                ))}
              </select>
            </label>

            <label className="block space-y-2 text-sm">
              <span className="font-medium">Motivo del borrado</span>
              <textarea
                aria-label="Motivo del borrado"
                rows={4}
                value={deleteReason}
                onChange={(event) => setDeleteReason(event.target.value)}
                disabled={deleteMovementLoading}
                placeholder="Indica por qué debe eliminarse"
                className="w-full rounded-lg border border-[var(--input-border)] bg-[var(--card-bg)] px-3 py-2 text-[var(--foreground)]"
              />
            </label>

            {!deletionRequestersLoading &&
            deletionRequesterOptions.length === 0 ? (
              <p role="alert" className="text-sm text-amber-400">
                No hay encargados disponibles para seleccionar.
              </p>
            ) : null}
          </div>

          <div className="mt-5 flex flex-col gap-2 sm:flex-row-reverse">
            <button
              type="button"
              onClick={() =>
                confirmDeleteMovement(deleteReason.trim(), selectedRequester)
              }
              disabled={
                deleteMovementLoading ||
                deletionRequestersLoading ||
                !selectedRequester ||
                deleteReason.trim().length === 0
              }
              className="inline-flex items-center justify-center gap-2 rounded-md bg-red-600 px-4 py-2 text-white hover:bg-red-700 disabled:cursor-not-allowed disabled:opacity-60"
            >
              {deleteMovementLoading ? (
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
              ) : (
                <Trash2 className="h-4 w-4" aria-hidden="true" />
              )}
              {deleteMovementLoading ? "Eliminando..." : "Confirmar borrado"}
            </button>
            <button
              type="button"
              onClick={cancelDeleteMovement}
              disabled={deleteMovementLoading}
              className="rounded-md border border-[var(--input-border)] px-4 py-2 disabled:opacity-60"
            >
              Cancelar
            </button>
          </div>
        </ModalDialog>
      ) : (
        <ConfirmModal
          open={confirmDeleteEntry.open}
          title="Eliminar movimiento"
          message={`¿Está seguro que desea eliminar el movimiento #${confirmDeleteEntry.entry?.invoiceNumber || ""}? Esta acción no se puede deshacer.`}
          confirmText="Eliminar"
          onConfirm={() => confirmDeleteMovement()}
          onCancel={cancelDeleteMovement}
          actionType="delete"
          loading={deleteMovementLoading}
        />
      )}
    </>
  );
}
