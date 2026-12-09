(function initializeConticaPrintSchedule(root, factory) {
  const api = factory();
  root.TimeMasterHerramientasConticaPrintSchedule = api;
  if (typeof module === "object" && module.exports) {
    module.exports = api;
  }
})(typeof globalThis !== "undefined" ? globalThis : this, function buildSchedule() {
  "use strict";

  const POS_PATH_PATTERN = /^\/app\/modules\/punto_de_venta(?:\/|$)/;
  const TIME_PATTERN = /^(?:[01]\d|2[0-3]):[0-5]\d$/;
  const ITEM_CLASS = "tmh-contica-print-omission-item";
  const BUTTON_CLASS = "tmh-contica-print-omission-toggle";

  function createScheduledPrintOmissionController(
    windowRef,
    documentRef,
    options = {},
  ) {
    const now = options.now || (() => new Date());
    const onSuppressionChange = options.onSuppressionChange || (() => {});
    let startTime = "17:00";
    let active = false;
    let activeDateKey = "";
    let observer = null;
    let timer = null;
    let started = false;

    function dateKey(date) {
      return `${date.getFullYear()}-${date.getMonth()}-${date.getDate()}`;
    }

    function startMinutes() {
      const [hours, minutes] = startTime.split(":").map(Number);
      return hours * 60 + minutes;
    }

    function isPOS() {
      return POS_PATH_PATTERN.test(windowRef.location?.pathname || "");
    }

    function isInsideWindow(date) {
      return date.getHours() * 60 + date.getMinutes() >= startMinutes();
    }

    function removeButtons() {
      for (const item of documentRef.querySelectorAll(`.${ITEM_CLASS}`)) {
        item.remove();
      }
    }

    function renderButton(button) {
      button.setAttribute("aria-pressed", String(active));
      button.title = active
        ? "Omitiendo todas las impresiones"
        : "Activar omisión de todas las impresiones";
      const icon = button.querySelector(".material-icons");
      const state = button.querySelector(".tmh-contica-print-omission-state");
      const iconText = active ? "print_disabled" : "print";
      const stateText = active ? "SÍ" : "NO";
      if (icon && icon.textContent !== iconText) icon.textContent = iconText;
      if (state && state.textContent !== stateText) state.textContent = stateText;
    }

    function setActive(nextActive) {
      const date = now();
      const next = nextActive === true && isPOS() && isInsideWindow(date);
      if (next === active) {
        const button = documentRef.querySelector(`.${BUTTON_CLASS}`);
        if (button) renderButton(button);
        return;
      }
      active = next;
      activeDateKey = active ? dateKey(date) : "";
      const button = documentRef.querySelector(`.${BUTTON_CLASS}`);
      if (button) renderButton(button);
      onSuppressionChange(active);
    }

    function handleToggleClick(event) {
      const button = event.target?.closest?.(`.${BUTTON_CLASS}`);
      if (!button) return;
      setActive(!active);
    }

    function createButtonItem() {
      const item = documentRef.createElement("li");
      item.className = `hidden-xs hidden-sm pv-shortcut-item ${ITEM_CLASS}`;

      const button = documentRef.createElement("button");
      button.type = "button";
      button.className = `pv-shortcut-link ${BUTTON_CLASS}`;

      const icon = documentRef.createElement("i");
      icon.className = "material-icons";
      icon.setAttribute("aria-hidden", "true");
      const label = documentRef.createElement("span");
      label.className = "pv-shortcut-label";
      label.textContent = "Omitir";
      const state = documentRef.createElement("span");
      state.className = "tmh-contica-print-omission-state";

      button.append(icon, label, state);
      item.append(button);
      renderButton(button);
      return item;
    }

    function ensureButton() {
      const ventasLink = documentRef.querySelector(
        '.pv-nav-actions a[href^="/app/modules/ventas/"]',
      );
      const ventasItem = ventasLink?.closest("li");
      const navigation = ventasItem?.closest(".pv-nav-actions");
      if (!ventasItem || !navigation) return;

      let item = navigation.querySelector(`.${ITEM_CLASS}`);
      if (!item) item = createButtonItem();
      if (item.nextElementSibling !== ventasItem) {
        navigation.insertBefore(item, ventasItem);
      }
      const button = item.querySelector(`.${BUTTON_CLASS}`);
      if (button) renderButton(button);
    }

    function scheduleNextRefresh(date) {
      if (timer !== null) windowRef.clearTimeout?.(timer);
      const elapsed = date.getSeconds() * 1000 + date.getMilliseconds();
      const delay = Math.max(1, 60_000 - elapsed);
      timer = windowRef.setTimeout?.(refresh, delay) ?? null;
    }

    function refresh() {
      if (!started) return;
      const date = now();
      if (active && activeDateKey !== dateKey(date)) setActive(false);
      const visible = isPOS() && isInsideWindow(date);
      if (!visible) {
        setActive(false);
        removeButtons();
      } else {
        ensureButton();
      }
      scheduleNextRefresh(date);
    }

    function setStartTime(nextStartTime) {
      if (!TIME_PATTERN.test(nextStartTime)) return;
      startTime = nextStartTime;
      refresh();
    }

    function handlePagehide() {
      setActive(false);
    }

    function start() {
      if (started) return;
      started = true;
      observer = new windowRef.MutationObserver(refresh);
      if (documentRef.body) {
        observer.observe(documentRef.body, { childList: true, subtree: true });
      }
      windowRef.addEventListener?.("pagehide", handlePagehide);
      documentRef.addEventListener("click", handleToggleClick, true);
      refresh();
    }

    function stop() {
      if (!started) return;
      started = false;
      observer?.disconnect();
      observer = null;
      if (timer !== null) windowRef.clearTimeout?.(timer);
      timer = null;
      windowRef.removeEventListener?.("pagehide", handlePagehide);
      documentRef.removeEventListener("click", handleToggleClick, true);
      setActive(false);
      removeButtons();
    }

    return { start, stop, setStartTime };
  }

  return { createScheduledPrintOmissionController };
});
