(function initializeConticaNavediPrintGate(root, factory) {
  const api = factory();
  root.TimeMasterHerramientasConticaNavediPrintGate = api;
  if (typeof module === "object" && module.exports) {
    module.exports = api;
  } else if (root.document) {
    api.createNavediPrintGate(root, root.document).start();
  }
})(typeof globalThis !== "undefined" ? globalThis : this, function buildGate() {
  "use strict";

  const SETTING_EVENT = "tmh-contica-navedi-print-shortcut-setting";
  const NAVEDI_URL = "wss://localhost:8181/";
  const NAVEDI_ORIGIN = "wss://localhost:8181";
  const POS_PATH_PATTERN = /^\/app\/modules\/punto_de_venta(?:\/|$)/;
  const FISCAL_DOCUMENT_PATTERN =
    /\b(?:TIQUETE ELECTR[\u00d3O]NICO|FACTURA ELECTR[\u00d3O]NICA)\b/i;
  const CODED_SUPPLEMENT_DOCUMENT_PATTERN = /\bCOMANDA\b/i;
  const CODED_SUPPLEMENT_PATTERN =
    /(?:^|[^A-Z0-9])(?:R08|T11|K00|L00|C00)(?=$|[^A-Z0-9])/i;

  function createNavediPrintGate(windowRef, documentRef, options = {}) {
    const intentTimeoutMs = options.intentTimeoutMs ?? 15_000;
    const now = options.now || (() => Date.now());
    const WebSocketConstructor = windowRef.WebSocket;
    const MessageEventConstructor = windowRef.MessageEvent;
    let enabled = false;
    let suppressAll = false;
    let armed = false;
    let batchHasFiscalDocument = false;
    let expiresAt = 0;
    let resetTimer = null;
    let originalSend = null;
    let interceptedSend = null;
    let started = false;

    function isPOS() {
      return POS_PATH_PATTERN.test(windowRef.location?.pathname || "");
    }

    function reset() {
      armed = false;
      batchHasFiscalDocument = false;
      expiresAt = 0;
      if (resetTimer !== null) windowRef.clearTimeout?.(resetTimer);
      resetTimer = null;
    }

    function setEnabled(nextEnabled) {
      enabled = nextEnabled === true;
      if (!enabled) {
        suppressAll = false;
        reset();
      }
    }

    function setSuppressAll(nextSuppressAll) {
      suppressAll = enabled && nextSuppressAll === true;
      if (suppressAll) reset();
    }

    function handleKeydown(event) {
      if (!enabled) return;
      if (!isPOS()) {
        reset();
        return;
      }
      if (event?.repeat || event?.isComposing) return;
      if (event?.key === "Escape") {
        reset();
        return;
      }
      if (suppressAll) return;
      if (event?.key !== "Enter") return;

      reset();
      if (
        (event.ctrlKey || event.shiftKey) &&
        !event.altKey &&
        !event.metaKey
      ) {
        armed = true;
        expiresAt = now() + intentTimeoutMs;
        resetTimer = windowRef.setTimeout?.(reset, intentTimeoutMs) ?? null;
        console.info(
          "[Contica] Documentos físicos de próxima venta serán omitidos.",
        );
      }
    }

    function hasActiveOmission() {
      if (!enabled) return false;
      if (!isPOS()) {
        suppressAll = false;
        reset();
        return false;
      }
      if (suppressAll) return true;
      if (!armed) return false;
      if (now() > expiresAt) {
        reset();
        return false;
      }
      return true;
    }

    function classifyEligibleRequest(data) {
      if (typeof data !== "string") return null;
      let request;
      try {
        request = JSON.parse(data);
      } catch {
        return null;
      }
      const printData = request?.params?.data;
      if (
        request?.call !== "print" ||
        typeof request.uid !== "string" ||
        !request.uid ||
        !Array.isArray(printData)
      ) {
        return null;
      }
      const printableText = printData
        .filter((item) => typeof item === "string")
        .join("\n");
      if (FISCAL_DOCUMENT_PATTERN.test(printableText)) {
        return { request, kind: "fiscal" };
      }
      if (
        CODED_SUPPLEMENT_DOCUMENT_PATTERN.test(printableText) &&
        CODED_SUPPLEMENT_PATTERN.test(printableText)
      ) {
        return { request, kind: "codedSupplement" };
      }
      return null;
    }

    function shouldSuppressOneShot(kind) {
      if (kind !== "fiscal") return true;
      if (batchHasFiscalDocument) {
        reset();
        return false;
      }
      batchHasFiscalDocument = true;
      return true;
    }

    function installSendInterceptor() {
      const prototype = WebSocketConstructor?.prototype;
      if (!prototype || typeof prototype.send !== "function") return false;
      if (interceptedSend && prototype.send === interceptedSend) return true;

      originalSend = prototype.send;
      interceptedSend = function controlledNavediSend(data) {
        if (
          !hasActiveOmission() ||
          this.url !== NAVEDI_URL ||
          this.readyState !== WebSocketConstructor.OPEN
        ) {
          return originalSend.apply(this, arguments);
        }

        const eligible = classifyEligibleRequest(data);
        if (!eligible) return originalSend.apply(this, arguments);
        if (!suppressAll && !shouldSuppressOneShot(eligible.kind)) {
          return originalSend.apply(this, arguments);
        }

        windowRef.setTimeout?.(() => {
          this.dispatchEvent(
            new MessageEventConstructor("message", {
              data: JSON.stringify({ uid: eligible.request.uid }),
              origin: NAVEDI_ORIGIN,
            }),
          );
          console.info(
            "[Contica] Impresión física omitida.",
            eligible.request.uid,
          );
        }, 0);
        return undefined;
      };
      prototype.send = interceptedSend;
      return true;
    }

    function restoreSend() {
      const prototype = WebSocketConstructor?.prototype;
      if (prototype && interceptedSend && prototype.send === interceptedSend) {
        prototype.send = originalSend;
      }
      originalSend = null;
      interceptedSend = null;
    }

    function handleSetting(event) {
      setEnabled(event?.detail?.enabled === true);
      setSuppressAll(event?.detail?.suppressAll === true);
    }

    function clearOmissionState() {
      suppressAll = false;
      reset();
    }

    function start() {
      if (started) return;
      started = true;
      documentRef.addEventListener(SETTING_EVENT, handleSetting);
      documentRef.addEventListener("keydown", handleKeydown, true);
      windowRef.addEventListener?.("pagehide", clearOmissionState);
      installSendInterceptor();
    }

    function stop() {
      if (!started) return;
      started = false;
      documentRef.removeEventListener(SETTING_EVENT, handleSetting);
      documentRef.removeEventListener("keydown", handleKeydown, true);
      windowRef.removeEventListener?.("pagehide", clearOmissionState);
      setEnabled(false);
      restoreSend();
    }

    return { start, stop, setEnabled };
  }

  return { SETTING_EVENT, createNavediPrintGate };
});
