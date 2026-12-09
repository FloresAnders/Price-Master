(function initializeSettingsCore(root, factory) {
  const api = factory();
  root.TimeMasterHerramientasSettings = api;
  if (typeof module === "object" && module.exports) {
    module.exports = api;
  }
})(typeof globalThis !== "undefined" ? globalThis : this, function buildSettingsCore() {
  "use strict";

  const TICKET_FONT_SIZE_MIN = 10;
  const TICKET_FONT_SIZE_MAX = 72;
  const MODAL_PAYMENT_FONT_SIZE_MIN = 12;
  const MODAL_PAYMENT_FONT_SIZE_MAX = 36;
  const MODAL_PAYMENT_CARRYOVER_FONT_SIZE_MIN = 12;
  const MODAL_PAYMENT_CARRYOVER_FONT_SIZE_MAX = 72;
  const TIME_VALUE_PATTERN = /^(?:[01]\d|2[0-3]):[0-5]\d$/;
  const MODAL_PAYMENT_INPUT_HEIGHT_LEVELS = Object.freeze([
    "normal",
    "alto",
    "muy-alto",
  ]);
  const TICKET_FONT_WEIGHTS = Object.freeze([600, 700, 800, 900]);
  const TICKET_FONT_FAMILIES = Object.freeze([
    "inherit",
    "Arial",
    "Courier New",
    "Verdana",
  ]);
  const TICKET_FONT_SIZE_KEYS = new Set([
    "tmhResaltarLineasTiqueteFontSizePx",
    "tmhResaltarCodigoTiqueteFontSizePx",
    "tmhResaltarFechaTiqueteFontSizePx",
    "tmhResaltarSorteoTiqueteFontSizePx",
    "tmhFormatoImpresionCompletaFontSizePx",
  ]);
  const TICKET_FONT_WEIGHT_KEYS = new Set([
    "tmhResaltarLineasTiqueteFontWeight",
    "tmhResaltarCodigoTiqueteFontWeight",
    "tmhResaltarFechaTiqueteFontWeight",
    "tmhResaltarSorteoTiqueteFontWeight",
    "tmhFormatoImpresionCompletaFontWeight",
  ]);
  const TICKET_FONT_FAMILY_KEYS = new Set([
    "tmhResaltarLineasTiqueteFontFamily",
    "tmhResaltarCodigoTiqueteFontFamily",
    "tmhResaltarFechaTiqueteFontFamily",
    "tmhResaltarSorteoTiqueteFontFamily",
    "tmhFormatoImpresionCompletaFontFamily",
  ]);
  const NON_NEGATIVE_INTEGER_KEYS = new Set([
    "tmhVincularTabsStart",
    "tmhVincularTabsEnd",
    "tmhConticaTabsVisiblesCount",
  ]);

  const DEFAULT_SETTINGS = Object.freeze({
    tmhCambioTabEnabled: true,
    tmhVincularTabsEnabled: false,
    tmhVincularTabsStart: 1,
    tmhVincularTabsEnd: 20,
    tmhConticaTabsVisiblesEnabled: false,
    tmhConticaTabsVisiblesCount: 3,
    tmhCerrarImpresionConticaEnabled: false,
    tmhCerrarImpresionConticaDelaySeconds: 5,
    tmhCerrarImpresionConticaMessage:
      "Recuerde consultar si desea la factura impresa",
    tmhImpresionAutomaticaConticaEnabled: false,
    tmhImpresionAutomaticaConticaStartTime: "17:00",
    tmhDividirEfectivoEnabled: false,
    tmhMoverPagoEnabled: false,
    tmhModalPagoEnabled: false,
    tmhModalPagoTextoGrandeEnabled: false,
    tmhModalPagoInputsGrandesEnabled: false,
    tmhModalPagoRedimensionarEnabled: false,
    tmhModalPagoFormatoColonesEnabled: false,
    tmhModalPagoVueltoAnteriorGrandeEnabled: false,
    tmhModalPagoFontSizePx: 18,
    tmhModalPagoVueltoAnteriorFontSizePx: 32,
    tmhModalPagoInputHeightLevel: "alto",
    tmhModalPagoWidthPx: 0,
    tmhModalPagoHeightPx: 0,
    tmhSumaTiemposEnabled: true,
    tmhMoverEnterEnabled: false,
    tmhIngresarVentaEnabled: false,
    tmhImpresionTiemposEnabled: false,
    tmhImpresionTiemposPrinterName: "TIEMPOS",
    tmhResaltarCodigoTiqueteEnabled: false,
    tmhResaltarLineasTiqueteSelectedLineIds: Object.freeze([]),
    tmhResaltarLineasTiqueteSelectionInitialized: false,
    tmhResaltarLineasTiqueteFontSizePx: 22,
    tmhResaltarLineasTiqueteFontWeight: 700,
    tmhResaltarLineasTiqueteFontFamily: "inherit",
    tmhResaltarCodigoTiqueteFontSizePx: 22,
    tmhResaltarCodigoTiqueteFontWeight: 700,
    tmhResaltarCodigoTiqueteFontFamily: "inherit",
    tmhResaltarFechaTiqueteFontSizePx: 22,
    tmhResaltarFechaTiqueteFontWeight: 700,
    tmhResaltarFechaTiqueteFontFamily: "inherit",
    tmhResaltarSorteoTiqueteFontSizePx: 22,
    tmhResaltarSorteoTiqueteFontWeight: 700,
    tmhResaltarSorteoTiqueteFontFamily: "inherit",
    tmhFormatoImpresionCompletaEnabled: false,
    tmhFormatoImpresionCompletaSelectedLineIds: Object.freeze([]),
    tmhFormatoImpresionCompletaSelectionInitialized: false,
    tmhFormatoImpresionCompletaFontSizePx: 21,
    tmhFormatoImpresionCompletaFontWeight: 900,
    tmhFormatoImpresionCompletaFontFamily: "Verdana",
  });

  function normalizeTicketFontSizePx(value, fallback = 22) {
    return Number.isInteger(value) &&
      value >= TICKET_FONT_SIZE_MIN &&
      value <= TICKET_FONT_SIZE_MAX
      ? value
      : fallback;
  }

  function normalizeTicketFontWeight(value, fallback = 700) {
    return TICKET_FONT_WEIGHTS.includes(value)
      ? value
      : fallback;
  }

  function normalizeTicketFontFamily(value, fallback = "inherit") {
    return TICKET_FONT_FAMILIES.includes(value)
      ? value
      : fallback;
  }

  function normalizeModalPaymentFontSizePx(value, fallback = 18) {
    return Number.isInteger(value) &&
      value >= MODAL_PAYMENT_FONT_SIZE_MIN &&
      value <= MODAL_PAYMENT_FONT_SIZE_MAX
      ? value
      : fallback;
  }

  function normalizeModalPaymentCarryoverFontSizePx(value, fallback = 32) {
    return Number.isInteger(value) &&
      value >= MODAL_PAYMENT_CARRYOVER_FONT_SIZE_MIN &&
      value <= MODAL_PAYMENT_CARRYOVER_FONT_SIZE_MAX
      ? value
      : fallback;
  }

  function normalizeModalPaymentInputHeightLevel(value, fallback = "alto") {
    return MODAL_PAYMENT_INPUT_HEIGHT_LEVELS.includes(value) ? value : fallback;
  }

  function normalizeStringArray(value, fallback = []) {
    const source = Array.isArray(value) ? value : fallback;
    return [...new Set(source.filter((item) => typeof item === "string"))];
  }

  function normalizeTimeValue(value, fallback) {
    return typeof value === "string" && TIME_VALUE_PATTERN.test(value)
      ? value
      : fallback;
  }

  function normalizeSettings(raw = {}) {
    return Object.fromEntries(
      Object.entries(DEFAULT_SETTINGS).map(([key, fallback]) => [
        key,
        TICKET_FONT_SIZE_KEYS.has(key)
          ? normalizeTicketFontSizePx(raw?.[key], fallback)
          : key === "tmhModalPagoFontSizePx"
            ? normalizeModalPaymentFontSizePx(raw?.[key], fallback)
            : key === "tmhModalPagoVueltoAnteriorFontSizePx"
              ? normalizeModalPaymentCarryoverFontSizePx(raw?.[key], fallback)
            : key === "tmhModalPagoInputHeightLevel"
              ? normalizeModalPaymentInputHeightLevel(raw?.[key], fallback)
              : key === "tmhImpresionAutomaticaConticaStartTime"
                ? normalizeTimeValue(raw?.[key], fallback)
          : TICKET_FONT_WEIGHT_KEYS.has(key)
            ? normalizeTicketFontWeight(raw?.[key], fallback)
            : TICKET_FONT_FAMILY_KEYS.has(key)
              ? normalizeTicketFontFamily(raw?.[key], fallback)
              : Array.isArray(fallback)
                ? normalizeStringArray(raw?.[key], fallback)
              : typeof fallback === "boolean"
          ? typeof raw?.[key] === "boolean"
            ? raw[key]
            : fallback
          : typeof fallback === "number"
            ? Number.isInteger(raw?.[key]) &&
              raw[key] >= (NON_NEGATIVE_INTEGER_KEYS.has(key) ? 0 : 1) &&
              (key !== "tmhConticaTabsVisiblesCount" || raw[key] <= 12)
              ? raw[key]
              : fallback
            : typeof raw?.[key] === "string" && raw[key].trim()
              ? raw[key].trim()
              : fallback,
      ]),
    );
  }

  function readChangedSetting(changes, key) {
    const next = changes?.[key]?.newValue;
    return typeof next === "boolean" ? next : undefined;
  }

  function readChangedPositiveInteger(changes, key) {
    const next = changes?.[key]?.newValue;
    return Number.isInteger(next) && next >= 1 ? next : undefined;
  }

  function readChangedNonNegativeInteger(changes, key) {
    const next = changes?.[key]?.newValue;
    return Number.isInteger(next) && next >= 0 ? next : undefined;
  }

  function readChangedNonEmptyString(changes, key) {
    const next = changes?.[key]?.newValue;
    return typeof next === "string" && next.trim() ? next.trim() : undefined;
  }

  function readChangedTimeValue(changes, key) {
    return normalizeTimeValue(changes?.[key]?.newValue, undefined);
  }

  function readChangedModalPaymentFontSizePx(changes, key) {
    const next = changes?.[key]?.newValue;
    return normalizeModalPaymentFontSizePx(next, undefined);
  }

  function readChangedModalPaymentCarryoverFontSizePx(changes, key) {
    const next = changes?.[key]?.newValue;
    return Number.isInteger(next) &&
      next >= MODAL_PAYMENT_CARRYOVER_FONT_SIZE_MIN &&
      next <= MODAL_PAYMENT_CARRYOVER_FONT_SIZE_MAX
      ? next
      : undefined;
  }

  function readChangedModalPaymentInputHeightLevel(changes, key) {
    const next = changes?.[key]?.newValue;
    return normalizeModalPaymentInputHeightLevel(next, undefined);
  }

  return {
    DEFAULT_SETTINGS,
    TICKET_FONT_SIZE_MIN,
    TICKET_FONT_SIZE_MAX,
    MODAL_PAYMENT_FONT_SIZE_MIN,
    MODAL_PAYMENT_FONT_SIZE_MAX,
    MODAL_PAYMENT_CARRYOVER_FONT_SIZE_MIN,
    MODAL_PAYMENT_CARRYOVER_FONT_SIZE_MAX,
    MODAL_PAYMENT_INPUT_HEIGHT_LEVELS,
    TICKET_FONT_WEIGHTS,
    TICKET_FONT_FAMILIES,
    normalizeSettings,
    normalizeTicketFontSizePx,
    normalizeTicketFontWeight,
    normalizeTicketFontFamily,
    normalizeModalPaymentFontSizePx,
    normalizeModalPaymentCarryoverFontSizePx,
    normalizeModalPaymentInputHeightLevel,
    normalizeStringArray,
    normalizeTimeValue,
    readChangedSetting,
    readChangedPositiveInteger,
    readChangedNonNegativeInteger,
    readChangedNonEmptyString,
    readChangedTimeValue,
    readChangedModalPaymentFontSizePx,
    readChangedModalPaymentCarryoverFontSizePx,
    readChangedModalPaymentInputHeightLevel,
  };
});
