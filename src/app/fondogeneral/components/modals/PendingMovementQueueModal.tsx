"use client";

import { useState } from "react";
import { FileClock, Loader2, Trash2, Upload, X } from "lucide-react";

import { ModalDialog } from "@/components/ui/ModalDialog";
import type { FondoMovementQueueItem } from "../../utils/fondo/movementQueueDb";

type PendingMovementQueueModalProps<TDraft> = {
  open: boolean;
  items: FondoMovementQueueItem<TDraft>[];
  loading?: boolean;
  deletingId?: string | null;
  onClose: () => void;
  onLoad: (item: FondoMovementQueueItem<TDraft>) => void;
  onDelete: (item: FondoMovementQueueItem<TDraft>) => void | Promise<void>;
};

const formatTotal = (item: FondoMovementQueueItem): string => {
  const formatter = new Intl.NumberFormat(item.currency === "USD" ? "en-US" : "es-CR", {
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  });
  return `${item.currency === "USD" ? "$" : "₡"} ${formatter.format(item.displayTotal)}`;
};

const formatUpdatedAt = (value: number): string =>
  new Intl.DateTimeFormat("es-CR", {
    dateStyle: "short",
    timeStyle: "short",
  }).format(new Date(value));

export function PendingMovementQueueModal<TDraft>({
  open,
  items,
  loading = false,
  deletingId = null,
  onClose,
  onLoad,
  onDelete,
}: PendingMovementQueueModalProps<TDraft>) {
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  if (!open) return null;

  const handleClose = () => {
    setConfirmDeleteId(null);
    onClose();
  };

  return (
    <ModalDialog
      open={open}
      lightDismiss
      onRequestClose={handleClose}
      aria-labelledby="pending-movement-queue-title"
      data-backdrop-blur="true"
      className="m-auto max-h-[calc(100vh-2rem)] w-[calc(100%_-_2rem)] max-w-lg overflow-hidden rounded-2xl border border-cyan-700/40 bg-[#0d1117] p-0 text-[var(--foreground)] shadow-[0_18px_60px_rgba(0,0,0,0.55)]"
    >
      <div className="flex items-center justify-between gap-3 border-b border-cyan-700/30 px-4 py-3 sm:px-5">
        <div className="flex min-w-0 items-center gap-3">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-amber-500/35 bg-amber-500/10 text-amber-200">
            <FileClock className="h-5 w-5" />
          </span>
          <div className="min-w-0">
            <h3 id="pending-movement-queue-title" className="font-semibold text-cyan-50">
              Movimientos pendientes
            </h3>
            <p className="text-xs text-cyan-100/60">
              {items.length} pendiente{items.length === 1 ? "" : "s"} guardado
              {items.length === 1 ? "" : "s"} en este dispositivo
            </p>
          </div>
        </div>
        <button
          type="button"
          aria-label="Cerrar movimientos pendientes"
          onClick={handleClose}
          className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-lg border border-cyan-700/35 text-cyan-100/70 transition hover:border-cyan-500/60 hover:text-cyan-50"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      <div className="max-h-[65vh] overflow-y-auto p-4 sm:p-5">
        {loading ? (
          <div className="flex min-h-28 items-center justify-center gap-2 text-sm text-cyan-100/70">
            <Loader2 className="h-4 w-4 animate-spin" />
            Cargando pendientes...
          </div>
        ) : items.length === 0 ? (
          <div className="rounded-xl border border-dashed border-cyan-700/35 px-4 py-10 text-center text-sm text-cyan-100/60">
            No hay movimientos pendientes.
          </div>
        ) : (
          <div className="space-y-3">
            {items.map((item) => {
              const confirmingDelete = confirmDeleteId === item.id;
              const deleting = deletingId === item.id;
              return (
                <article
                  key={item.id}
                  className="rounded-xl border border-cyan-700/30 bg-cyan-950/15 p-3.5"
                >
                  <div className="font-semibold text-cyan-50">
                    {item.providerName} ({item.providerCode})
                  </div>
                  <div className="mt-1 text-sm text-cyan-100/75">
                    {item.invoiceNumbers.join(", ") || "Sin número de factura"}
                  </div>
                  <div className="mt-2 flex flex-wrap items-end justify-between gap-2">
                    <div>
                      <div className="text-lg font-bold text-amber-100">
                        {formatTotal(item)}
                      </div>
                      <div className="text-[11px] text-cyan-100/50">
                        Actualizado {formatUpdatedAt(item.updatedAt)}
                      </div>
                    </div>
                    <div className="flex flex-wrap justify-end gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          setConfirmDeleteId(null);
                          onLoad(item);
                        }}
                        disabled={deleting}
                        className="inline-flex min-h-11 items-center justify-center gap-1.5 rounded-lg border border-cyan-400/45 bg-cyan-500/15 px-3 text-sm font-semibold text-cyan-50 transition hover:bg-cyan-500/25 disabled:cursor-not-allowed disabled:opacity-50"
                      >
                        <Upload className="h-4 w-4" />
                        Cargar
                      </button>
                      {confirmingDelete ? (
                        <>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(null)}
                            disabled={deleting}
                            className="inline-flex min-h-11 items-center justify-center rounded-lg border border-cyan-700/40 px-3 text-sm font-semibold text-cyan-100/75 transition hover:text-cyan-50 disabled:opacity-50"
                          >
                            Cancelar
                          </button>
                          <button
                            type="button"
                            onClick={async () => {
                              await onDelete(item);
                              setConfirmDeleteId(null);
                            }}
                            disabled={deleting}
                            className="inline-flex min-h-11 items-center justify-center gap-1.5 rounded-lg border border-red-400/45 bg-red-500/15 px-3 text-sm font-semibold text-red-100 transition hover:bg-red-500/25 disabled:cursor-not-allowed disabled:opacity-50"
                          >
                            {deleting && <Loader2 className="h-4 w-4 animate-spin" />}
                            Confirmar eliminación
                          </button>
                        </>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(item.id)}
                          disabled={Boolean(deletingId)}
                          className="inline-flex min-h-11 items-center justify-center gap-1.5 rounded-lg border border-red-400/35 px-3 text-sm font-semibold text-red-200 transition hover:bg-red-500/15 disabled:cursor-not-allowed disabled:opacity-50"
                        >
                          <Trash2 className="h-4 w-4" />
                          Eliminar
                        </button>
                      )}
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </div>
    </ModalDialog>
  );
}
