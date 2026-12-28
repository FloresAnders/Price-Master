(function initPopup() {
  'use strict';

  const FIELD_NAMES = ['r08', 't11', 'tucan', 'tiempos'];
  const SOURCE_NAMES = {
    bcr: 'BCR',
    contica: 'Contica',
    tiempos: 'Tiempos',
  };
  const amountFormatter = new Intl.NumberFormat('es-CR', {
    style: 'currency',
    currency: 'CRC',
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  });

  const refreshButton = document.getElementById('refresh');
  const loading = document.getElementById('loading');
  const status = document.getElementById('status');
  const errorDetails = document.getElementById('error-details');
  const errorList = document.getElementById('error-list');

  function clearResults() {
    for (const name of FIELD_NAMES) {
      const output = document.getElementById(`value-${name}`);
      output.textContent = '';
      output.removeAttribute('aria-label');
    }
    status.textContent = '';
    delete status.dataset.tone;
    errorDetails.hidden = true;
    errorDetails.open = false;
    errorList.replaceChildren();
  }

  function setLoading(isLoading) {
    refreshButton.disabled = isLoading;
    refreshButton.textContent = isLoading ? 'Consultando…' : 'Actualizar datos';
    loading.hidden = !isLoading;
  }

  function renderErrors(errors) {
    const entries = Object.entries(errors || {}).filter(([, message]) => message);
    errorDetails.hidden = entries.length === 0;
    errorList.replaceChildren();

    for (const [source, message] of entries) {
      const item = document.createElement('li');
      item.textContent = `${SOURCE_NAMES[source] || source}: ${message}`;
      errorList.appendChild(item);
    }
  }

  function renderData(data) {
    let availableCount = 0;
    for (const name of FIELD_NAMES) {
      const output = document.getElementById(`value-${name}`);
      const value = data?.[name];
      const available = Number.isFinite(value) && value >= 0;
      output.textContent = available ? amountFormatter.format(value) : '';
      if (available) {
        availableCount += 1;
        output.removeAttribute('aria-label');
      } else {
        output.setAttribute('aria-label', 'Sin dato disponible');
      }
    }

    if (availableCount === FIELD_NAMES.length) {
      status.textContent = `4 datos obtenidos para ${data.reportDate}.`;
      status.dataset.tone = 'success';
    } else {
      status.textContent = `${availableCount} de 4 datos obtenidos para ${data.reportDate}; los demás quedaron vacíos.`;
      status.dataset.tone = 'warning';
    }
    renderErrors(data.errors);
  }

  async function loadData() {
    if (refreshButton.disabled) return;
    clearResults();
    setLoading(true);

    try {
      const response = await chrome.runtime.sendMessage({
        type: 'LR_COLLECT_ALL',
        mode: 'current',
      });
      if (!response?.ok) {
        throw new Error(response?.error || 'No se recibió una respuesta válida.');
      }
      renderData(response.data);
    } catch (error) {
      status.textContent =
        error instanceof Error ? error.message : String(error || 'Error desconocido.');
      status.dataset.tone = 'warning';
    } finally {
      setLoading(false);
    }
  }

  refreshButton.addEventListener('click', loadData);
  loadData();
})();
