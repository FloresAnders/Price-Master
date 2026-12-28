(function initConticaCollector() {
  'use strict';

  if (globalThis.__leerRegistroConticaLoaded) return;
  globalThis.__leerRegistroConticaLoaded = true;

  const Core = globalThis.LeerRegistroCore;
  function getSearchButton() {
    return (
      document.querySelector('form.report-filters button[type="submit"][aria-label="Buscar"]') ||
      Core.findByText(document, 'form.report-filters button', 'Buscar')
    );
  }

  async function selectLastSevenDays() {
    const toggle = document.querySelector('.drp-date-filter .drp-toggle-btn');
    if (!toggle) throw new Error('No se encontró el filtro de período en Contica.');

    if (Core.normalizeText(toggle.textContent).includes('ultimos 7 dias')) return;

    toggle.click();
    const option = await Core.waitFor(
      () => {
        const label = Core.findByText(
          document,
          '.drp-date-filter .drp-hdr-opt-label',
          'Últimos 7 días',
        );
        return label?.closest('button') || null;
      },
      { message: 'No se encontró el período “Últimos 7 días” en Contica.' },
    );
    option.click();
  }

  async function selectDateDescending(dateType = 'closing') {
    const select = document.querySelector('#bitacora-order-by');
    if (!select) {
      throw new Error('No se encontró el orden de los cierres en Contica.');
    }

    const isOpeningDate = dateType === 'opening';
    const optionValue = isOpeningDate ? 'opening_date' : 'closing_date';
    const optionLabel = isOpeningDate
      ? 'Fecha de apertura descendente'
      : 'Fecha de cierre descendente';
    const option = Array.from(select.options).find(
      (candidate) => candidate.value === optionValue,
    );
    if (!option) {
      if (isOpeningDate) return;
      throw new Error('Contica no ofrece el orden “Fecha de cierre descendente”.');
    }

    const control = select.closest('.bootstrap-select') || select.parentElement;
    const toggle = control?.querySelector('button[data-id="bitacora-order-by"]');
    if (!toggle) {
      throw new Error('No se encontró el selector visual de orden en Contica.');
    }

    if (Core.normalizeText(toggle.textContent).includes(Core.normalizeText(optionLabel))) {
      return;
    }

    toggle.click();
    let label;
    try {
      label = await Core.waitFor(
        () =>
          Core.findByText(
            document,
            '.dropdown-menu .text',
            optionLabel,
          ),
        {
          timeoutMs: 5000,
          message: `No se pudo desplegar el orden “${optionLabel}”.`,
        },
      );
    } catch (_error) {
      Core.setNativeValue(select, option.value);
      return;
    }
    const link = label.closest('a');
    if (!link) {
      Core.setNativeValue(select, option.value);
      return;
    }
    link.click();

    try {
      await Core.waitFor(
        () =>
          Core.normalizeText(toggle.textContent).includes(Core.normalizeText(optionLabel)),
        {
          timeoutMs: 5000,
          message: `Contica no aplicó el orden “${optionLabel}”.`,
        },
      );
    } catch (_error) {
      Core.setNativeValue(select, option.value);
    }
  }

  function findViewButtons() {
    return Array.from(document.querySelectorAll('button, a')).filter((element) => {
      if (!Core.isVisible(element)) return false;
      const text = Core.normalizeText(element.textContent);
      const title = Core.normalizeText(element.getAttribute('title'));
      const ariaLabel = Core.normalizeText(element.getAttribute('aria-label'));
      const originalTitle = Core.normalizeText(
        element.getAttribute('data-original-title'),
      );
      return [text, title, ariaLabel, originalTitle].some(
        (value) => value === 'ver' || value.startsWith('ver '),
      );
    });
  }

  function getTableDateCell(row, dateType) {
    const table = row.closest('table');
    if (!table) return null;
    const headers = Array.from(table.querySelectorAll('thead th'));
    const dateIndex = headers.findIndex((header) => {
      const text = Core.normalizeText(header.textContent);
      return text.includes('fecha') && text.includes(dateType);
    });
    if (dateIndex < 0) return null;
    return row.querySelectorAll('td')[dateIndex] || null;
  }

  function parseClosingInfo(value) {
    const text = String(value || '');
    const date = Core.parseCostaRicaDate(text);
    if (!date) return null;
    return { date, hasTime: /\d{1,2}:\d{2}/.test(text) };
  }

  function getClosingDate(viewButton) {
    const row = viewButton.closest('tr');
    if (row) {
      const closingCell = getTableDateCell(row, 'cierre');
      if (closingCell) return parseClosingInfo(closingCell.textContent);
    }

    const container =
      row ||
      viewButton.closest('[class*="card"]') ||
      viewButton.closest('[class*="item"]') ||
      viewButton.parentElement;
    const text = container?.textContent || '';
    const closingMatch = text.match(
      /(?:fecha\s+de\s+)?cierre[^\d]*((?:\d{4}\/\d{1,2}\/\d{1,2}|\d{1,2}\/\d{1,2}\/\d{4})(?:\s+\d{1,2}:\d{2}(?::\d{2})?\s*(?:a\.?\s*m\.?|p\.?\s*m\.?)?)?)/i,
    );
    if (closingMatch) return parseClosingInfo(closingMatch[1]);

    return null;
  }

  function getOpeningDate(viewButton) {
    const row = viewButton.closest('tr');
    if (row) {
      const openingCell = getTableDateCell(row, 'apertura');
      const openingInfo = parseClosingInfo(openingCell?.textContent);
      if (openingInfo) return openingInfo.date;
    }

    const container =
      row ||
      viewButton.closest('[class*="card"]') ||
      viewButton.closest('[class*="item"]') ||
      viewButton.parentElement;
    const text = container?.textContent || '';
    const openingMatch = text.match(
      /(?:fecha\s+de\s+)?apertura[^\d]*((?:\d{4}\/\d{1,2}\/\d{1,2}|\d{1,2}\/\d{1,2}\/\d{4})(?:\s+\d{1,2}:\d{2}(?::\d{2})?\s*(?:a\.?\s*m\.?|p\.?\s*m\.?)?)?)/i,
    );
    return openingMatch ? Core.parseCostaRicaDate(openingMatch[1]) : null;
  }

  function getCandidateText(viewButton) {
    const container =
      viewButton.closest('tr') ||
      viewButton.closest('[class*="card"]') ||
      viewButton.closest('[class*="item"]') ||
      viewButton.parentElement;
    return Core.normalizeText(container?.textContent || '');
  }

  function getOperationalDateKey(date) {
    return Core.formatDateISO(Core.getReportDate(date));
  }

  function getClosingOperationalDateKey(closingInfo) {
    return closingInfo.hasTime
      ? getOperationalDateKey(closingInfo.date)
      : Core.formatDateISO(closingInfo.date);
  }

  function inspectClosures(now = new Date()) {
    const targetDate = getOperationalDateKey(now);
    const candidates = findViewButtons().map((button) => ({
      button,
      closingInfo: getClosingDate(button),
    }));
    const matching = candidates
      .filter(
        (candidate) =>
          candidate.closingInfo &&
          getClosingOperationalDateKey(candidate.closingInfo) === targetDate,
      )
      .sort(
        (left, right) =>
          right.closingInfo.date.getTime() - left.closingInfo.date.getTime(),
      );

    return {
      targetDate,
      selected: matching[0] || null,
      parsedDates: candidates
        .map((candidate) => candidate.closingInfo?.date)
        .filter(Boolean)
        .sort((left, right) => right.getTime() - left.getTime()),
      unparsedCount: candidates.filter((candidate) => !candidate.closingInfo).length,
    };
  }

  function inspectCurrentCashBox() {
    const candidates = findViewButtons().map((button) => ({
      button,
      closingInfo: getClosingDate(button),
      openingDate: getOpeningDate(button),
      text: getCandidateText(button),
    }));
    const openCandidates = candidates
      .filter(
        (candidate) =>
          !candidate.closingInfo &&
          (candidate.openingDate ||
            /\bcaja actual\b|\bcaja abierta\b|\ben curso\b/.test(candidate.text)),
      )
      .sort((left, right) => {
        const leftCurrent = /\bcaja actual\b|\bcaja abierta\b|\ben curso\b/.test(
          left.text,
        );
        const rightCurrent = /\bcaja actual\b|\bcaja abierta\b|\ben curso\b/.test(
          right.text,
        );
        if (leftCurrent !== rightCurrent) return rightCurrent ? 1 : -1;
        return (
          (right.openingDate?.getTime() || 0) -
          (left.openingDate?.getTime() || 0)
        );
      });

    return {
      selected: openCandidates[0] || null,
      candidateCount: candidates.length,
      openCount: openCandidates.length,
    };
  }

  function formatDetectedClosing(date) {
    return new Intl.DateTimeFormat('es-CR', {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).format(date);
  }

  function findProductTotals() {
    const section = document.querySelector('#transacciones_producto');
    if (!section || !Core.isVisible(section)) return null;

    const totals = {};
    const rows = Array.from(section.querySelectorAll('tbody tr'));
    if (!rows.length) return null;

    for (const row of rows) {
      const cells = Array.from(row.querySelectorAll('td'));
      if (cells.length < 3) continue;
      const productName = Core.normalizeText(cells[0].textContent);
      if (productName !== 'tucan' && productName !== 'tiempos') continue;

      const amount = Core.parseMoney(cells[2].textContent);
      if (amount === null) continue;
      totals[productName] = amount;
    }

    return {
      r08: Number.isFinite(totals.tucan) ? totals.tucan : null,
      t11: Number.isFinite(totals.tiempos) ? totals.tiempos : null,
    };
  }

  async function closeOpenProductModal() {
    const section = document.querySelector('#transacciones_producto');
    if (!section || !Core.isVisible(section)) return;

    const modal = section.closest('.modal') || section.parentElement;
    const closeButton =
      modal?.querySelector('[data-dismiss="modal"]') ||
      modal?.querySelector('button.close') ||
      Array.from(modal?.querySelectorAll('button') || []).find((button) => {
        const label = Core.normalizeText(
          button.getAttribute('aria-label') || button.textContent,
        );
        return label === 'cerrar' || label === 'close' || label === '×';
      });

    if (!closeButton) {
      throw new Error('Cierre el detalle abierto de Contica e intente nuevamente.');
    }

    closeButton.click();
    await Core.waitFor(
      () => !section.isConnected || !Core.isVisible(section),
      { message: 'Contica no cerró el detalle anterior.' },
    );
  }

  async function collectConticaTotals(requestedAt, mode = 'closed') {
    await Core.waitFor(getSearchButton, {
      timeoutMs: 45000,
      message: 'Contica no cargó el formulario de cierres.',
    });
    await selectLastSevenDays();
    await selectDateDescending(mode === 'current' ? 'opening' : 'closing');
    await closeOpenProductModal();

    const searchButton = getSearchButton();
    if (!searchButton) throw new Error('No se encontró el botón Buscar en Contica.');
    const previousButtons = new Set(findViewButtons());
    let observedSearch = false;
    searchButton.click();

    await Core.waitFor(() => {
      const currentSearchButton = getSearchButton();
      if (currentSearchButton?.disabled) {
        observedSearch = true;
        return false;
      }

      const viewButtons = findViewButtons();
      const replacedResults = viewButtons.some(
        (button) => !previousButtons.has(button),
      );
      return viewButtons.length > 0 && (observedSearch || replacedResults);
    }, {
      timeoutMs: 45000,
      message: 'Contica no confirmó resultados nuevos para la búsqueda de cierres.',
    });

    let selected;
    if (mode === 'current') {
      const inspection = inspectCurrentCashBox();
      selected = inspection.selected;
      if (!selected) {
        throw new Error(
          inspection.candidateCount
            ? 'No se encontró una caja actual abierta en Contica.'
            : 'Contica no mostró cajas que se puedan revisar.',
        );
      }
    } else {
      const inspection = inspectClosures(new Date(requestedAt));
      selected = inspection.selected;
      if (!selected) {
        const detected = inspection.parsedDates
          .slice(0, 5)
          .map(formatDetectedClosing)
          .join(', ');
        const details = [
          detected
            ? `Cierres detectados: ${detected}.`
            : 'No se interpretó ninguna fecha de cierre.',
          inspection.unparsedCount
            ? `${inspection.unparsedCount} cierre(s) tenían una fecha no reconocida.`
            : '',
        ]
          .filter(Boolean)
          .join(' ');
        throw new Error(
          `No se encontró un cierre de Contica para la fecha operativa ${inspection.targetDate}. ${details}`,
        );
      }
    }
    selected.button.click();

    return Core.waitFor(findProductTotals, {
      timeoutMs: 45000,
      message: 'El cierre de Contica no mostró filas exactas para TUCAN y TIEMPOS.',
    });
  }

  chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
    if (message?.type === 'LR_PING') {
      sendResponse({ ok: true });
      return false;
    }

    if (
      message?.type !== 'LR_COLLECT_CONTICA' &&
      message?.type !== 'LR_COLLECT_CONTICA_CURRENT'
    ) {
      return false;
    }

    collectConticaTotals(
      message.requestedAt,
      message.type === 'LR_COLLECT_CONTICA_CURRENT' ? 'current' : 'closed',
    )
      .then((data) => sendResponse({ ok: true, data }))
      .catch((error) =>
        sendResponse({
          ok: false,
          error: error instanceof Error ? error.message : String(error),
        }),
      );
    return true;
  });
})();
