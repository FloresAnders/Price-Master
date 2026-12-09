"use client";

import React, { useEffect, useRef, useState } from "react";
import {
  AlertCircle,
  Check,
  Copy,
  Loader2,
  Monitor,
  MonitorOff,
  ScanBarcode,
  Scissors,
  Upload,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { decodeBarcodeFromSource } from "../../utils/barcodeDecode";
import { useAuth } from "../../hooks/useAuth";
import { hasPermission } from "../../utils/permissions";

type Selection = { x: number; y: number; width: number; height: number };

const MIN_SELECTION_PX = 12;
const MAX_FRAME_WIDTH = 2560;
const TARGET_CROP_WIDTH = 1400;

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max);
}

function normalizeRect(
  a: { x: number; y: number },
  b: { x: number; y: number },
): Selection {
  return {
    x: Math.min(a.x, b.x),
    y: Math.min(a.y, b.y),
    width: Math.abs(a.x - b.x),
    height: Math.abs(a.y - b.y),
  };
}

async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

/**
 * Botón flotante de tijeras. Abre un panel para compartir la pantalla (o una
 * imagen), recortar el código de barras, leerlo y copiarlo al portapapeles.
 */
export default function ScreenCropScanner() {
  const { user } = useAuth();

  const [open, setOpen] = useState(false);
  const [stream, setStream] = useState<MediaStream | null>(null);
  const [starting, setStarting] = useState(false);
  const [selection, setSelection] = useState<Selection | null>(null);
  const [decoding, setDecoding] = useState(false);
  const [decodeError, setDecodeError] = useState("");
  const [lastCode, setLastCode] = useState("");

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const previewRef = useRef<HTMLDivElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  // Cuadro congelado (resolución nativa) y tamaño del recuadro en pantalla.
  const frameRef = useRef<HTMLCanvasElement | null>(null);
  const frameBoxRef = useRef<{ width: number; height: number } | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const dragStartRef = useRef<{ x: number; y: number } | null>(null);
  const draggingRef = useRef(false);

  const resetSelection = () => {
    setSelection(null);
    frameRef.current = null;
    frameBoxRef.current = null;
    void videoRef.current?.play().catch(() => undefined);
  };

  const stopStream = () => {
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
  };

  const stopSharing = () => {
    stopStream();
    setStream(null);
    resetSelection();
    setDecodeError("");
  };

  // Si el usuario corta la captura desde el navegador, volver al panel inicial.
  useEffect(() => {
    if (!stream) return;
    const track = stream.getVideoTracks()[0];
    const handleEnded = () => {
      streamRef.current = null;
      setStream(null);
      setSelection(null);
      frameRef.current = null;
      frameBoxRef.current = null;
    };
    track?.addEventListener("ended", handleEnded);
    return () => track?.removeEventListener("ended", handleEnded);
  }, [stream]);

  // Detener la captura al desmontar el componente.
  useEffect(() => {
    return () => {
      streamRef.current?.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    };
  }, []);

  // Vincular la captura al elemento <video>.
  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    video.muted = true;
    video.srcObject = stream;
    if (stream) void video.play().catch(() => undefined);
    return () => {
      video.srcObject = null;
    };
  }, [stream, open]);

  const decodeImage = async (src: string) => {
    setDecoding(true);
    setDecodeError("");
    try {
      const result = await decodeBarcodeFromSource(src);
      if (!result) {
        setDecodeError(
          "No se detectó ningún código. Ajusta el recorte e inténtalo otra vez.",
        );
        return;
      }
      setLastCode(result.code);
      const copied = await copyText(result.code);
      if (copied) {
        toast.success("Código copiado", { description: result.code });
      } else {
        toast.warning("Código detectado, pero no se pudo copiar", {
          description: "Usa el botón Copiar del panel.",
        });
      }
    } catch (err) {
      setDecodeError(err instanceof Error ? err.message : "Error al leer la imagen.");
    } finally {
      setDecoding(false);
    }
  };

  const startScreenShare = async () => {
    if (!navigator.mediaDevices?.getDisplayMedia) {
      toast.error("Este navegador no permite compartir pantalla");
      return;
    }
    setStarting(true);
    setDecodeError("");
    try {
      const media = await navigator.mediaDevices.getDisplayMedia({
        video: { frameRate: { ideal: 30 } },
        audio: false,
      });
      resetSelection();
      stopStream();
      streamRef.current = media;
      setStream(media);
      toast.info("Comparte la ventana o la pantalla con el código");
    } catch (err) {
      const name = err instanceof DOMException ? err.name : "";
      if (name !== "NotAllowedError" && name !== "AbortError") {
        toast.error("No se pudo iniciar la captura de pantalla");
      }
    } finally {
      setStarting(false);
    }
  };

  const closePanel = () => {
    stopSharing();
    setOpen(false);
  };

  const freezeFrame = () => {
    const video = videoRef.current;
    const box = previewRef.current?.getBoundingClientRect();
    if (!video || !box || box.width === 0 || video.videoWidth === 0) return;

    const factor = Math.min(1, MAX_FRAME_WIDTH / video.videoWidth);
    const frame = document.createElement("canvas");
    frame.width = Math.max(1, Math.round(video.videoWidth * factor));
    frame.height = Math.max(1, Math.round(video.videoHeight * factor));
    const ctx = frame.getContext("2d");
    if (!ctx) return;
    ctx.drawImage(video, 0, 0, frame.width, frame.height);
    frameRef.current = frame;
    frameBoxRef.current = { width: box.width, height: box.height };
  };

  const pointToLocal = (clientX: number, clientY: number) => {
    const box = previewRef.current?.getBoundingClientRect();
    if (!box) return { x: 0, y: 0 };
    return {
      x: clamp(clientX - box.left, 0, box.width),
      y: clamp(clientY - box.top, 0, box.height),
    };
  };

  const decodeSelection = async (rect: Selection) => {
    const frame = frameRef.current;
    const box = frameBoxRef.current;
    if (!frame || !box) return;

    // El video se muestra centrado (contain): pasar de píxeles CSS a píxeles
    // del cuadro congelado.
    const viewScale = Math.min(box.width / frame.width, box.height / frame.height);
    if (!(viewScale > 0)) return;
    const offsetX = (box.width - frame.width * viewScale) / 2;
    const offsetY = (box.height - frame.height * viewScale) / 2;
    const naturalX = (rect.x - offsetX) / viewScale;
    const naturalY = (rect.y - offsetY) / viewScale;
    const naturalWidth = rect.width / viewScale;
    const naturalHeight = rect.height / viewScale;

    // Margen extra para incluir las zonas blancas del código.
    const padX = naturalWidth * 0.08;
    const padY = naturalHeight * 0.12;
    const sourceX = clamp(naturalX - padX, 0, frame.width - 1);
    const sourceY = clamp(naturalY - padY, 0, frame.height - 1);
    const sourceWidth = Math.min(frame.width - sourceX, naturalWidth + padX * 2);
    const sourceHeight = Math.min(frame.height - sourceY, naturalHeight + padY * 2);
    if (sourceWidth < 8 || sourceHeight < 8) return;

    // Ampliar el recorte mejora la lectura de códigos borrosos o dañados.
    const factor = clamp(TARGET_CROP_WIDTH / sourceWidth, 1, 6);
    const output = document.createElement("canvas");
    output.width = Math.max(1, Math.round(sourceWidth * factor));
    output.height = Math.max(1, Math.round(sourceHeight * factor));
    const ctx = output.getContext("2d");
    if (!ctx) return;
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "high";
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, output.width, output.height);
    ctx.drawImage(
      frame,
      sourceX,
      sourceY,
      sourceWidth,
      sourceHeight,
      0,
      0,
      output.width,
      output.height,
    );

    await decodeImage(output.toDataURL("image/png"));
  };

  const handlePointerDown = (event: React.PointerEvent<HTMLDivElement>) => {
    if (!stream || decoding) return;
    event.preventDefault();
    const point = pointToLocal(event.clientX, event.clientY);
    dragStartRef.current = point;
    draggingRef.current = true;
    setSelection({ x: point.x, y: point.y, width: 0, height: 0 });
    videoRef.current?.pause();
    freezeFrame();
  };

  const handlePointerMove = (event: React.PointerEvent<HTMLDivElement>) => {
    if (!draggingRef.current || !dragStartRef.current) return;
    setSelection(normalizeRect(dragStartRef.current, pointToLocal(event.clientX, event.clientY)));
  };

  const handlePointerUp = async (event: React.PointerEvent<HTMLDivElement>) => {
    if (!draggingRef.current) return;
    draggingRef.current = false;
    const start = dragStartRef.current;
    dragStartRef.current = null;
    if (!start) return;

    const rect = normalizeRect(start, pointToLocal(event.clientX, event.clientY));
    if (rect.width < MIN_SELECTION_PX || rect.height < MIN_SELECTION_PX) {
      resetSelection();
      toast.info("Recorte muy pequeño. Arrastra sobre el código de barras.");
      return;
    }
    setSelection(rect);
    await decodeSelection(rect);
  };

  const handleFileChange = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file || !file.type.startsWith("image/")) {
      setDecodeError("Selecciona un archivo de imagen válido");
      return;
    }
    const reader = new FileReader();
    reader.onload = (loadEvent) => {
      void decodeImage(loadEvent.target?.result as string);
    };
    reader.onerror = () => setDecodeError("Error al leer el archivo de imagen");
    reader.readAsDataURL(file);
  };

  const handleCopyAgain = async () => {
    if (!lastCode) return;
    if (await copyText(lastCode)) {
      toast.success("Código copiado", { description: lastCode });
    } else {
      toast.error("No se pudo copiar el código");
    }
  };

  if (!user || !hasPermission(user.permissions, "scanner")) return null;

  if (!open) {
    return (
      <button
        type="button"
        onClick={() => setOpen(true)}
        title="Recorte rápido de código de barras"
        aria-label="Recorte rápido de código de barras"
        className="fixed z-[99985] flex h-14 w-14 items-center justify-center rounded-full border border-white/20 bg-gradient-to-br from-indigo-600 to-fuchsia-600 text-white shadow-xl transition hover:scale-105 active:scale-95 focus:outline-none focus:ring-2 focus:ring-white/70"
        style={{
          right: "calc(88px + env(safe-area-inset-right, 0px))",
          bottom: "calc(20px + env(safe-area-inset-bottom, 0px))",
        }}
      >
        <Scissors className="h-6 w-6" />
      </button>
    );
  }

  return (
    <div
      className="fixed z-[99990] w-[min(440px,calc(100vw-32px))]"
      style={{
        right: "calc(20px + env(safe-area-inset-right, 0px))",
        bottom: "calc(20px + env(safe-area-inset-bottom, 0px))",
      }}
    >
      <div className="flex max-h-[85vh] flex-col overflow-hidden rounded-2xl border border-neutral-700 bg-neutral-950 text-white shadow-2xl">
        <div className="flex items-center justify-between gap-2 border-b border-neutral-800 bg-gradient-to-r from-indigo-600/25 to-fuchsia-600/25 px-3 py-2">
          <div className="flex min-w-0 items-center gap-2">
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-indigo-600">
              <Scissors className="h-4 w-4 text-white" />
            </span>
            <div className="min-w-0 leading-tight">
              <p className="truncate text-sm font-semibold">Recorte de código</p>
              <p className="truncate text-[11px] text-neutral-400">
                Arrastra sobre el código para leerlo
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={closePanel}
            title="Cerrar"
            aria-label="Cerrar"
            className="rounded-md p-1.5 text-neutral-300 transition hover:bg-neutral-800 hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex-1 space-y-3 overflow-y-auto p-3">
          {stream ? (
            <>
              <div
                ref={previewRef}
                onPointerDown={handlePointerDown}
                onPointerMove={handlePointerMove}
                onPointerUp={handlePointerUp}
                onPointerCancel={() => {
                  draggingRef.current = false;
                }}
                className="relative h-64 w-full cursor-crosshair touch-none select-none overflow-hidden rounded-xl border border-neutral-700 bg-black"
              >
                <video
                  ref={videoRef}
                  muted
                  playsInline
                  autoPlay
                  className="pointer-events-none absolute inset-0 h-full w-full object-contain"
                />
                {!selection && !decoding && (
                  <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
                    <span className="rounded-full bg-black/65 px-3 py-1 text-[11px] font-medium text-white shadow">
                      Arrastra un recorte sobre el código
                    </span>
                  </div>
                )}
                {selection && selection.width > 0 && (
                  <div
                    className="pointer-events-none absolute border-2 border-emerald-400 bg-emerald-400/10"
                    style={{
                      left: selection.x,
                      top: selection.y,
                      width: selection.width,
                      height: selection.height,
                      boxShadow: "0 0 0 9999px rgba(0, 0, 0, 0.45)",
                    }}
                  />
                )}
                {decoding && (
                  <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-black/65">
                    <Loader2 className="h-6 w-6 animate-spin text-white" />
                    <span className="text-xs font-medium text-white">Leyendo código…</span>
                  </div>
                )}
              </div>

              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={resetSelection}
                  className="flex items-center gap-1.5 rounded-lg bg-neutral-800 px-3 py-2 text-xs font-semibold text-white transition hover:bg-neutral-700"
                >
                  <Scissors className="h-4 w-4" />
                  Nuevo recorte
                </button>
                {selection && selection.width >= MIN_SELECTION_PX && (
                  <button
                    type="button"
                    onClick={() => void decodeSelection(selection)}
                    disabled={decoding}
                    className="flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3 py-2 text-xs font-semibold text-white transition hover:bg-indigo-700 disabled:opacity-60"
                  >
                    <ScanBarcode className="h-4 w-4" />
                    Repetir lectura
                  </button>
                )}
                <button
                  type="button"
                  onClick={stopSharing}
                  className="flex items-center gap-1.5 rounded-lg bg-rose-600 px-3 py-2 text-xs font-semibold text-white transition hover:bg-rose-500"
                >
                  <MonitorOff className="h-4 w-4" />
                  Detener
                </button>
              </div>
            </>
          ) : (
            <div className="space-y-2">
              <p className="text-xs leading-relaxed text-neutral-300">
                Comparte la pantalla o la ventana de la otra aplicación. Después arrastra un
                rectángulo sobre el código de barras: se lee y se copia al instante.
              </p>
              <button
                type="button"
                onClick={() => void startScreenShare()}
                disabled={starting}
                className="flex w-full items-center justify-center gap-2 rounded-lg bg-indigo-600 px-3 py-2.5 text-sm font-semibold text-white transition hover:bg-indigo-700 disabled:opacity-60"
              >
                {starting ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Monitor className="h-4 w-4" />
                )}
                Compartir pantalla
              </button>
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="flex w-full items-center justify-center gap-2 rounded-lg bg-neutral-800 px-3 py-2 text-xs font-semibold text-white transition hover:bg-neutral-700"
              >
                <Upload className="h-4 w-4" />
                Subir imagen
              </button>
              <input
                ref={fileInputRef}
                type="file"
                accept="image/*"
                className="hidden"
                onChange={handleFileChange}
              />
            </div>
          )}

          {lastCode && (
            <div className="rounded-xl border border-emerald-500/40 bg-emerald-500/10 p-3">
              <div className="flex items-center gap-1.5 text-[11px] font-semibold text-emerald-300">
                <Check className="h-3.5 w-3.5" />
                Código detectado
              </div>
              <div className="mt-1 flex items-center justify-between gap-2">
                <span className="truncate font-mono text-xl font-bold tracking-wider text-white">
                  {lastCode}
                </span>
                <button
                  type="button"
                  onClick={() => void handleCopyAgain()}
                  className="flex shrink-0 items-center gap-1.5 rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-indigo-700"
                >
                  <Copy className="h-3.5 w-3.5" />
                  Copiar
                </button>
              </div>
            </div>
          )}

          {decodeError && (
            <p className="flex items-start gap-2 rounded-lg bg-red-500/10 p-2 text-xs text-red-300">
              <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              <span>{decodeError}</span>
            </p>
          )}
        </div>
      </div>
    </div>
  );
}
