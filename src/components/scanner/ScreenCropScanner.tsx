"use client";

import React, { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  AlertCircle,
  Check,
  Copy,
  Loader2,
  MonitorOff,
  PictureInPicture2,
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

async function copyText(text: string, extraWindow?: Window | null): Promise<boolean> {
  // Con el panel en la ventana flotante, la página principal puede estar
  // minimizada y sin foco: se copia desde la ventana que tiene el foco.
  const clipboards: Array<Clipboard | undefined> = [
    extraWindow?.navigator?.clipboard,
    typeof navigator !== "undefined" ? navigator.clipboard : undefined,
  ];
  for (const clipboard of clipboards) {
    if (!clipboard?.writeText) continue;
    try {
      await clipboard.writeText(text);
      return true;
    } catch {
      // Probar el siguiente portapapeles.
    }
  }
  return false;
}

/**
 * Botón flotante de tijeras. Abre un panel para compartir la pantalla (o una
 * imagen), recortar el código de barras, leerlo y copiarlo al portapapeles.
 */
export default function ScreenCropScanner({
  onDetect,
}: {
  onDetect?: (code: string) => void;
}) {
  const { user } = useAuth();

  const [open, setOpen] = useState(false);
  const [stream, setStream] = useState<MediaStream | null>(null);
  const [frozen, setFrozen] = useState<{ src: string } | null>(null);
  const [starting, setStarting] = useState(false);
  const [selection, setSelection] = useState<Selection | null>(null);
  const [decoding, setDecoding] = useState(false);
  const [decodeError, setDecodeError] = useState("");
  const [lastCode, setLastCode] = useState("");
  const [copied, setCopied] = useState(false);
  const [pipWindow, setPipWindow] = useState<Window | null>(null);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const previewRef = useRef<HTMLDivElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  // Cuadro congelado (resolución nativa) del recorte en curso.
  const frameRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const pipWindowRef = useRef<Window | null>(null);
  const dragStartRef = useRef<{ x: number; y: number } | null>(null);
  const draggingRef = useRef(false);

  const resetSelection = () => {
    setSelection(null);
    frameRef.current = null;
  };

  const stopStream = () => {
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
  };

  const stopSharing = () => {
    stopStream();
    setStream(null);
    setFrozen(null);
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
      setFrozen(null);
      setSelection(null);
      frameRef.current = null;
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
  }, [stream, open, pipWindow]);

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
      setDecodeError("");
      const copiedOk = await copyText(result.code, pipWindowRef.current);
      setCopied(copiedOk);
      onDetect?.(result.code);
      if (copiedOk) {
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

  const startScreenShare = async (): Promise<MediaStream | null> => {
    const pipMedia = pipWindowRef.current?.navigator?.mediaDevices;
    const mainMedia = navigator.mediaDevices;
    if (!pipMedia?.getDisplayMedia && !mainMedia?.getDisplayMedia) {
      toast.error("Este navegador no permite compartir pantalla");
      return null;
    }

    setStarting(true);
    setDecodeError("");
    let media: MediaStream | null = null;
    let errorName = "";
    try {
      // La ventana flotante tiene el foco: se pide la captura desde ella.
      if (pipMedia?.getDisplayMedia) {
        try {
          media = await pipMedia.getDisplayMedia({
            video: { frameRate: { ideal: 30 } },
            audio: false,
          });
        } catch (err) {
          media = null;
          errorName = err instanceof DOMException ? err.name : "";
        }
      }
      if (!media && mainMedia?.getDisplayMedia) {
        try {
          media = await mainMedia.getDisplayMedia({
            video: { frameRate: { ideal: 30 } },
            audio: false,
          });
        } catch (err) {
          media = null;
          errorName = err instanceof DOMException ? err.name : "";
        }
      }
      if (!media) {
        if (errorName === "NotAllowedError") {
          setDecodeError("El navegador no dio permiso. Pulsa Compartir pantalla otra vez.");
        } else if (errorName !== "AbortError") {
          toast.error("No se pudo iniciar la captura de pantalla");
        }
        return null;
      }
      resetSelection();
      stopStream();
      streamRef.current = media;
      setStream(media);
      toast.info("Comparte la ventana o la pantalla con el código");
    } finally {
      setStarting(false);
    }
    return media;
  };

  // Abrir el panel en una ventana flotante (siempre encima de otras apps).
  // Si el navegador no la permite, el panel se muestra dentro de la página.
  const requestPipWindow = async (): Promise<boolean> => {
    if (pipWindowRef.current) return true;
    const docPip = (
      window as unknown as {
        documentPictureInPicture?: {
          requestWindow: (options?: { width?: number; height?: number }) => Promise<Window>;
        };
      }
    ).documentPictureInPicture;
    if (!docPip?.requestWindow) return false;
    try {
      const win = await docPip.requestWindow({ width: 470, height: 560 });
      document.querySelectorAll('style, link[rel="stylesheet"]').forEach((node) => {
        win.document.head.appendChild(node.cloneNode(true));
      });
      win.document.documentElement.className = document.documentElement.className;
      win.document.body.className = "m-0 bg-neutral-950 text-white";
      win.document.body.style.margin = "0";
      win.document.body.style.background = "#0a0a0a";
      win.addEventListener("pagehide", () => {
        pipWindowRef.current = null;
        setPipWindow(null);
      });
      pipWindowRef.current = win;
      setPipWindow(win);
      resetSelection();
      return true;
    } catch {
      return false;
    }
  };

  const openPanel = () => {
    setDecodeError("");
    setOpen(true);
    void requestPipWindow();
  };

  const closePanel = () => {
    stopSharing();
    setOpen(false);
    const win = pipWindowRef.current;
    pipWindowRef.current = null;
    setPipWindow(null);
    try {
      win?.close();
    } catch {
      // La ventana ya estaba cerrada.
    }
  };

  const freezeNow = (): boolean => {
    const video = videoRef.current;
    if (!video || video.videoWidth === 0) {
      setDecodeError("La pantalla aún no está lista. Pulsa Nuevo recorte otra vez.");
      return false;
    }

    const factor = Math.min(1, MAX_FRAME_WIDTH / video.videoWidth);
    const frame = document.createElement("canvas");
    frame.width = Math.max(1, Math.round(video.videoWidth * factor));
    frame.height = Math.max(1, Math.round(video.videoHeight * factor));
    const ctx = frame.getContext("2d");
    if (!ctx) return false;
    ctx.drawImage(video, 0, 0, frame.width, frame.height);
    frameRef.current = frame;
    setSelection(null);
    setDecodeError("");
    setFrozen({ src: frame.toDataURL("image/png") });
    return true;
  };

  const waitForVideoFrames = async (): Promise<boolean> => {
    for (let i = 0; i < 25; i++) {
      const video = videoRef.current;
      if (video && video.videoWidth > 0) return true;
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    return false;
  };

  // Como el recorte de Windows: congela la pantalla y espera el arrastre.
  const newCrop = async () => {
    setDecodeError("");
    const video = videoRef.current;
    if (!stream || !video || video.videoWidth === 0) {
      const media = await startScreenShare();
      if (!media) return;
      if (!(await waitForVideoFrames())) {
        setDecodeError("No llegó la imagen de la pantalla. Pulsa Nuevo recorte otra vez.");
        return;
      }
    }
    freezeNow();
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
    const boxRect = previewRef.current?.getBoundingClientRect();
    const box = boxRect ? { width: boxRect.width, height: boxRect.height } : null;
    if (!frame || !box || box.width === 0) return;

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
    if (!frozen || decoding) return;
    event.preventDefault();
    const point = pointToLocal(event.clientX, event.clientY);
    dragStartRef.current = point;
    draggingRef.current = true;
    setSelection({ x: point.x, y: point.y, width: 0, height: 0 });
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
      setSelection(null);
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
    const copiedOk = await copyText(lastCode, pipWindowRef.current);
    setCopied(copiedOk);
    if (copiedOk) {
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
        onClick={openPanel}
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

  const content = (
    <div
      className={
        pipWindow
          ? "fixed inset-0 z-[99990]"
          : "fixed z-[99990] w-[min(440px,calc(100vw-32px))]"
      }
      style={
        pipWindow
          ? undefined
          : {
              right: "calc(20px + env(safe-area-inset-right, 0px))",
              bottom: "calc(20px + env(safe-area-inset-bottom, 0px))",
            }
      }
    >
      <div
        className={`flex flex-col overflow-hidden bg-neutral-950 text-white ${
          pipWindow
            ? "h-screen"
            : "max-h-[85vh] rounded-2xl border border-neutral-700 shadow-2xl"
        }`}
      >
        <div className="flex items-center justify-between gap-2 border-b border-neutral-800 bg-gradient-to-r from-indigo-600/25 to-fuchsia-600/25 px-3 py-2">
          <div className="flex min-w-0 items-center gap-2">
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-indigo-600">
              <Scissors className="h-4 w-4 text-white" />
            </span>
            <div className="min-w-0 leading-tight">
              <p className="truncate text-sm font-semibold">Recorte de código</p>
              <p className="truncate text-[11px] text-neutral-400">
                {pipWindow
                  ? "Ventana flotante · recorte de pantalla"
                  : "Recorte de pantalla"}
              </p>
            </div>
          </div>
          <div className="flex shrink-0 items-center gap-1">
            {!pipWindow && (
              <button
                type="button"
                onClick={() => void requestPipWindow()}
                title="Abrir en ventana flotante"
                aria-label="Abrir en ventana flotante"
                className="rounded-md p-1.5 text-neutral-300 transition hover:bg-neutral-800 hover:text-white"
              >
                <PictureInPicture2 className="h-4 w-4" />
              </button>
            )}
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
        </div>

        <div className="flex flex-1 flex-col gap-3 overflow-y-auto p-3">
          {frozen ? (
            <>
              <div
                ref={previewRef}
                onPointerDown={handlePointerDown}
                onPointerMove={handlePointerMove}
                onPointerUp={handlePointerUp}
                onPointerCancel={() => {
                  draggingRef.current = false;
                }}
                className={`relative w-full cursor-crosshair touch-none select-none overflow-hidden rounded-xl border border-neutral-700 bg-black ${
                  pipWindow ? "h-80" : "h-64"
                }`}
              >
                {/* Imagen congelada: la pantalla se detiene al pulsar Nuevo recorte. */}
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={frozen.src}
                  alt=""
                  draggable={false}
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
                  onClick={() => void newCrop()}
                  disabled={starting || decoding}
                  className="flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3 py-2 text-xs font-semibold text-white transition hover:bg-indigo-700 disabled:opacity-60"
                >
                  {starting ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Scissors className="h-4 w-4" />
                  )}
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
                {stream && (
                  <button
                    type="button"
                    onClick={stopSharing}
                    className="flex items-center gap-1.5 rounded-lg bg-rose-600 px-3 py-2 text-xs font-semibold text-white transition hover:bg-rose-500"
                  >
                    <MonitorOff className="h-4 w-4" />
                    Detener
                  </button>
                )}
              </div>
            </>
          ) : (
            <div className="space-y-2">
              <button
                type="button"
                onClick={() => void newCrop()}
                disabled={starting}
                className="flex w-full items-center justify-center gap-2 rounded-lg bg-indigo-600 px-3 py-3 text-sm font-semibold text-white transition hover:bg-indigo-700 disabled:opacity-60"
              >
                {starting ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Scissors className="h-4 w-4" />
                )}
                Nuevo recorte
              </button>
              <p className="text-[11px] leading-relaxed text-neutral-400">
                La primera vez el navegador pide permiso para ver la pantalla. Después la imagen
                se congela al instante: arrastra sobre el código y se copia solo.
              </p>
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

          <video
            ref={videoRef}
            muted
            playsInline
            autoPlay
            className="pointer-events-none absolute h-px w-px opacity-0"
          />

          {lastCode && (
            <div className="rounded-xl border border-emerald-500/40 bg-emerald-500/10 p-3">
              <div className="flex items-center gap-1.5 text-[11px] font-semibold text-emerald-300">
                <Check className="h-3.5 w-3.5" />
                {copied ? "Código copiado" : "Código detectado"}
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

  return pipWindow ? createPortal(content, pipWindow.document.body) : content;
}
