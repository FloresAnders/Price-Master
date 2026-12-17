"use client";

import { Plus } from "lucide-react";
import { useEffect, useId, useMemo, useState, type FormEvent } from "react";

import { ModalDialog } from "@/components/ui/ModalDialog";
import {
  DEFAULT_PLANIMETRIA_ZONE_COLOR,
  parsePlanimetriaProductNames,
} from "@/features/planimetria/model";

type EntityLabel = "zona" | "categoría" | "producto";

type EntityDialogProps = {
  open: boolean;
  mode: "create" | "edit";
  entityLabel: EntityLabel;
  initialName?: string;
  initialColor?: string;
  allowBulk?: boolean;
  saving: boolean;
  error?: string;
  onRequestClose: () => void;
  onSave: (name: string, color?: string) => Promise<void>;
  onSaveMany?: (
    names: string[],
    meta: { duplicateCount: number; blankCount: number },
  ) => Promise<void>;
};

export function EntityDialog({
  open,
  mode,
  entityLabel,
  initialName = "",
  initialColor = DEFAULT_PLANIMETRIA_ZONE_COLOR,
  allowBulk = false,
  saving,
  error,
  onRequestClose,
  onSave,
  onSaveMany,
}: EntityDialogProps) {
  const titleId = useId();
  const inputId = useId();
  const colorId = useId();
  const bulkId = useId();
  const errorId = useId();
  const [name, setName] = useState(initialName);
  const [color, setColor] = useState(initialColor);
  const [bulkMode, setBulkMode] = useState(false);
  const [bulkText, setBulkText] = useState("");
  const [localError, setLocalError] = useState("");

  useEffect(() => {
    if (!open) return;
    setName(initialName);
    setColor(initialColor);
    setBulkMode(false);
    setBulkText("");
    setLocalError("");
  }, [initialColor, initialName, open]);

  const bulkPreview = useMemo(() => {
    if (!bulkMode) return null;
    try {
      return parsePlanimetriaProductNames(bulkText);
    } catch {
      return null;
    }
  }, [bulkMode, bulkText]);

  const title =
    mode === "create"
      ? `${entityLabel === "producto" ? "Nuevo" : "Nueva"} ${entityLabel}`
      : `Editar ${entityLabel}`;
  const visibleError = localError || error;

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setLocalError("");

    if (bulkMode && onSaveMany) {
      try {
        const parsed = parsePlanimetriaProductNames(bulkText);
        if (parsed.names.length === 0) {
          setLocalError("Ingrese al menos un producto.");
          return;
        }
        await onSaveMany(parsed.names, {
          duplicateCount: parsed.duplicateCount,
          blankCount: parsed.blankCount,
        });
      } catch (submitError) {
        setLocalError(
          submitError instanceof Error
            ? submitError.message
            : "No se pudo procesar la lista de productos.",
        );
      }
      return;
    }

    await onSave(name, entityLabel === "zona" ? color : undefined);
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
        <div className="flex items-start justify-between gap-4">
          <div>
            <h1 id={titleId} className="text-xl font-semibold text-white">
              {title}
            </h1>
            <p className="mt-1 text-sm text-slate-400">
              Ingrese un nombre único dentro de este nivel.
            </p>
          </div>
          {allowBulk && mode === "create" && (
            <button
              type="button"
              aria-label="Agregar lista de productos"
              aria-pressed={bulkMode}
              onClick={() => {
                setBulkMode((current) => !current);
                setLocalError("");
              }}
              disabled={saving}
              className="inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded-xl border border-cyan-400/50 text-cyan-200 transition hover:bg-cyan-400/10 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cyan-300 disabled:opacity-50"
            >
              <Plus aria-hidden="true" className="h-5 w-5" />
            </button>
          )}
        </div>

        {!bulkMode ? (
          <div className="space-y-2">
            <label
              htmlFor={inputId}
              className="block text-sm font-medium text-slate-200"
            >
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
              aria-invalid={Boolean(visibleError)}
              aria-describedby={visibleError ? errorId : undefined}
              className="min-h-12 w-full rounded-xl border border-slate-600 bg-slate-950 px-4 text-base text-white outline-none transition focus-visible:border-cyan-400 focus-visible:ring-2 focus-visible:ring-cyan-400/30 user-invalid:border-rose-400"
            />
          </div>
        ) : (
          <div className="space-y-2">
            <label
              htmlFor={bulkId}
              className="block text-sm font-medium text-slate-200"
            >
              Lista de productos
            </label>
            <textarea
              id={bulkId}
              name="productos"
              value={bulkText}
              onChange={(event) => {
                setBulkText(event.target.value);
                setLocalError("");
              }}
              rows={9}
              autoFocus
              placeholder={"Azúcar\nSal\nAceite"}
              aria-invalid={Boolean(visibleError)}
              aria-describedby={visibleError ? errorId : undefined}
              className="w-full resize-y rounded-xl border border-slate-600 bg-slate-950 px-4 py-3 text-base text-white outline-none transition focus-visible:border-cyan-400 focus-visible:ring-2 focus-visible:ring-cyan-400/30"
            />
            <p className="text-xs leading-5 text-slate-400">
              Pegue una columna de Excel o un producto por línea. Máximo 100.
            </p>
          </div>
        )}

        {entityLabel === "zona" && (
          <div className="space-y-2">
            <label
              htmlFor={colorId}
              className="block text-sm font-medium text-slate-200"
            >
              Color de la tarjeta
            </label>
            <div className="flex items-center gap-3">
              <input
                id={colorId}
                name="color"
                type="color"
                value={color}
                onChange={(event) => setColor(event.target.value.toUpperCase())}
                className="h-12 w-16 cursor-pointer rounded-xl border border-slate-600 bg-slate-950 p-1"
              />
              <output
                htmlFor={colorId}
                className="font-mono text-sm text-slate-300"
              >
                {color}
              </output>
            </div>
          </div>
        )}

        {visibleError && (
          <p id={errorId} role="alert" className="text-sm text-rose-300">
            {visibleError}
          </p>
        )}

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
            {saving
              ? "Guardando…"
              : bulkMode
                ? `Agregar ${bulkPreview?.names.length ?? 0} productos`
                : "Guardar"}
          </button>
        </div>
      </form>
    </ModalDialog>
  );
}

type DeleteDialogProps = {
  open: boolean;
  entityName: string;
  entityLabel: EntityLabel;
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
