// Pipeline de decodificación de códigos de barras a partir de una imagen.
// Se usa desde el escáner de imágenes y desde el recorte de pantalla (PiP).

import {
  detectWithQuagga2,
  sharpenImage,
  binarizeOtsu,
  enhanceContrast,
} from "./barcodeUtils";
import { isAcceptedBarcodeValue, logZbarPriority } from "../config/zbar-priority";

type ScanImageData = typeof import("@undecaf/zbar-wasm").scanImageData;

let scanImageDataPromise: Promise<ScanImageData> | null = null;

// ZBar-WASM se carga bajo demanda para no incluirlo en el bundle inicial.
export const loadScanImageData = (): Promise<ScanImageData> => {
  if (!scanImageDataPromise) {
    scanImageDataPromise = import("@undecaf/zbar-wasm")
      .then((mod) => mod.scanImageData)
      .catch((err) => {
        // Permitir un nuevo intento en un escaneo posterior.
        scanImageDataPromise = null;
        throw err;
      });
  }
  return scanImageDataPromise;
};

type BarcodeDecodeResult = {
  code: string;
  method: string;
};

const MAX_IMAGE_SIDE = 1920;

async function loadImageDataFromSource(src: string): Promise<ImageData> {
  const img = new window.Image();
  img.crossOrigin = "anonymous";
  const imageLoaded = new Promise<HTMLImageElement>((resolve, reject) => {
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("No se pudo cargar la imagen"));
  });
  img.src = src;
  const loadedImg = await imageLoaded;

  const canvas = document.createElement("canvas");
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("No se pudo obtener contexto de canvas");
  // Limitar el tamaño: menos memoria y lectura más rápida en fotos grandes.
  const scale = Math.min(
    1,
    MAX_IMAGE_SIDE / Math.max(loadedImg.naturalWidth, loadedImg.naturalHeight),
  );
  canvas.width = Math.max(1, Math.round(loadedImg.naturalWidth * scale));
  canvas.height = Math.max(1, Math.round(loadedImg.naturalHeight * scale));
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(loadedImg, 0, 0, canvas.width, canvas.height);
  return ctx.getImageData(0, 0, canvas.width, canvas.height);
}

/**
 * Intenta decodificar un ImageData con varias estrategias:
 * ZBar (raw → sharpened → contraste → Otsu) → Quagga2.
 */
async function decodeBarcodeImageData(
  imageData: ImageData,
): Promise<BarcodeDecodeResult | null> {
  let detectedCode: string | null = null;
  let usedMethod = "";

  const tryZBar = async (variant: ImageData, label: string): Promise<string | null> => {
    try {
      const scanImageData = await loadScanImageData();
      const symbols = await scanImageData(variant);
      if (symbols && symbols.length > 0) {
        const candidate = symbols[0].decode();
        if (isAcceptedBarcodeValue(candidate)) {
          logZbarPriority("ZBAR_SUCCESS", `ZBar detectó código (${label})`, candidate);
          return candidate;
        }
      }
    } catch {
      // ZBar puede fallar silenciosamente en algunas variantes.
    }
    return null;
  };

  // 1. ZBar en imagen RAW
  logZbarPriority("ZBAR_START", "Procesando imagen con ZBar-WASM (raw)");
  detectedCode = await tryZBar(imageData, "raw");
  if (detectedCode) usedMethod = "ZBar‑WASM (raw)";

  // 2. ZBar en imagen SHARPENED (realce de bordes para borrosos)
  if (!detectedCode) {
    logZbarPriority("ZBAR_PROCESSING", "ZBar raw falló, intentando sharpened...");
    detectedCode = await tryZBar(sharpenImage(imageData, 0.8), "sharpened");
    if (detectedCode) usedMethod = "ZBar‑WASM (sharpened)";
  }

  // 3. ZBar en imagen con CONTRASTE mejorado
  if (!detectedCode) {
    logZbarPriority("ZBAR_PROCESSING", "ZBar sharpened falló, intentando contraste mejorado...");
    detectedCode = await tryZBar(enhanceContrast(imageData), "contrast-enhanced");
    if (detectedCode) usedMethod = "ZBar‑WASM (contraste mejorado)";
  }

  // 4. ZBar en imagen BINARIZADA (Otsu)
  if (!detectedCode) {
    logZbarPriority("ZBAR_PROCESSING", "ZBar contraste falló, intentando binarizado Otsu...");
    detectedCode = await tryZBar(binarizeOtsu(imageData), "binarized Otsu");
    if (detectedCode) usedMethod = "ZBar‑WASM (binarizado Otsu)";
  }

  // 5. Quagga2 (solo si todos los intentos ZBar fallaron)
  if (!detectedCode) {
    logZbarPriority(
      "QUAGGA_FALLBACK",
      "ZBar-WASM no detectó en ninguna variante, iniciando fallback con Quagga2",
    );
    try {
      const quaggaResult = await detectWithQuagga2(imageData, 0);
      if (isAcceptedBarcodeValue(quaggaResult)) {
        detectedCode = quaggaResult;
        usedMethod = "Quagga 2 (Fallback)";
        logZbarPriority("QUAGGA_SUCCESS", "Quagga2 detectó código como fallback", quaggaResult);
      }
    } catch {
      logZbarPriority("ZBAR_PROCESSING", "Error en Quagga2 fallback, continuando...");
    }
  } else {
    logZbarPriority("QUAGGA_IGNORED", "Quagga2 no ejecutado - ZBar-WASM ya detectó código");
  }

  return detectedCode ? { code: detectedCode, method: usedMethod } : null;
}

export async function decodeBarcodeFromSource(
  src: string,
): Promise<BarcodeDecodeResult | null> {
  const imageData = await loadImageDataFromSource(src);
  return decodeBarcodeImageData(imageData);
}
