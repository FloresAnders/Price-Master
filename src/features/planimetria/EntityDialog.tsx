"use client";

import { useEffect, useId, useState, type FormEvent } from "react";

import { ModalDialog } from "@/components/ui/ModalDialog";

type EntityDialogProps = {
  open: boolean;
  mode: "create" | "edit";
  entityLabel: "zona" | "categoría" | "producto";
  initialName?: string;
  saving: boolean;
  error?: string;
  onRequestClose: () => void;
  onSave: (name: string) => Promise<void>;
};

export function EntityDialog({
  open,
  mode,
  entityLabel,
  initialName = "",
  saving,
  error,
  onRequestClose,
  onSave,
}: EntityDialogProps) {
  const titleId = useId();
  const inputId = useId();
  const errorId = useId();
  const [name, setName] = useState(initialName);

  useEffect(() => {
    if (open) setName(initialName);
  }, [initialName, open]);

  const title =
    mode === "create"
      ? `${entityLabel === "producto" ? "Nuevo" : "Nueva"} ${entityLabel}`
      : `Editar ${entityLabel}`;

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    await onSave(name);
  };

  return (
    <ModalDialog
      open={open}
      dismissible={!saving}
      onRequestClose={onRequestClose}
      aria-labelledby={titleId}
      className="w-[min(92vw,30rem)] rounded-3xl border border-slate-700 bg-[#0d1117] p-0 text-slate-100 shadow-2xl"
    >
      <form onSubmit={handleSubmit} className="space-y-5 p-6">
        <div>
          <h1 id={titleId} className="text-xl font-semibold text-white">
            {title}
          </h1>
          <p className="mt-1 text-sm text-slate-400">
            Ingrese un nombre único dentro de este nivel.
          </p>
        </div>

        <div className="space-y-2">
          <label htmlFor={inputId} className="block text-sm font-medium text-slate-200">
            Nombre
          </label>
          <input
            id={inputId}
            name="nombre"
            value={name}
            onChange={(event) => setName(event.target.value)}
            required
            maxLength={120}
            autoComplete="off"
            autoFocus
            aria-invalid={Boolean(error)}
            aria-describedby={error ? errorId : undefined}
            className="min-h-12 w-full rounded-xl border border-slate-600 bg-slate-950 px-4 text-base text-white outline-none transition focus-visible:border-cyan-400 focus-visible:ring-2 focus-visible:ring-cyan-400/30 user-invalid:border-rose-400"
          />
          {error && (
            <p id={errorId} role="alert" className="text-sm text-rose-300">
              {error}
            </p>
          )}
        </div>

        <div className="flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
          <button
            type="button"
            onClick={onRequestClose}
            disabled={saving}
            className="min-h-12 rounded-xl border border-slate-600 px-4 text-sm font-medium text-slate-200 transition hover:bg-slate-800 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cyan-300 disabled:opacity-50"
          >
            Cancelar
          </button>
          <button
            type="submit"
            disabled={saving}
            className="min-h-12 rounded-xl bg-cyan-500 px-4 text-sm font-semibold text-slate-950 transition hover:bg-cyan-400 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cyan-200 disabled:cursor-wait disabled:opacity-60"
          >
            {saving ? "Guardando…" : "Guardar"}
          </button>
        </div>
      </form>
    </ModalDialog>
  );
}

type DeleteDialogProps = {
  open: boolean;
  entityName: string;
  entityLabel: "zona" | "categoría" | "producto";
  deleting: boolean;
  error?: string;
  onRequestClose: () => void;
  onConfirm: () => Promise<void>;
};

export function DeleteDialog({
  open,
  entityName,
  entityLabel,
  deleting,
  error,
  onRequestClose,
  onConfirm,
}: DeleteDialogProps) {
  const titleId = useId();
  const descriptionId = useId();

  return (
    <ModalDialog
      open={open}
      dismissible={!deleting}
      onRequestClose={onRequestClose}
      aria-labelledby={titleId}
      aria-describedby={descriptionId}
      className="w-[min(92vw,30rem)] rounded-3xl border border-slate-700 bg-[#0d1117] p-0 text-slate-100 shadow-2xl"
    >
      <form
        onSubmit={(event) => {
          event.preventDefault();
          void onConfirm();
        }}
        className="space-y-5 p-6"
      >
        <div>
          <h1 id={titleId} className="text-xl font-semibold text-white">
            Eliminar {entityLabel}
          </h1>
          <p
            id={descriptionId}
            className="mt-2 break-words text-sm text-slate-300 [overflow-wrap:anywhere]"
          >
            ¿Desea eliminar “{entityName}”? Esta acción no se puede deshacer.
          </p>
        </div>
        {error && (
          <p role="alert" className="text-sm text-rose-300">
            {error}
          </p>
        )}
        <div className="flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
          <button
            type="button"
            onClick={onRequestClose}
            disabled={deleting}
            autoFocus
            className="min-h-12 rounded-xl border border-slate-600 px-4 text-sm font-medium text-slate-200 transition hover:bg-slate-800 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cyan-300 disabled:opacity-50"
          >
            Cancelar
          </button>
          <button
            type="submit"
            disabled={deleting}
            className="min-h-12 rounded-xl bg-rose-500 px-4 text-sm font-semibold text-white transition hover:bg-rose-400 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-rose-200 disabled:cursor-wait disabled:opacity-60"
          >
            {deleting ? "Eliminando…" : "Eliminar"}
          </button>
        </div>
      </form>
    </ModalDialog>
  );
}
