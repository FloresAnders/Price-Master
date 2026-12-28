'use strict';

const BCR_PATTERN =
  'https://www.bcrcorresponsal.bancobcr.com/BCRCorresponsalesExterno/*';
const CONTICA_PATTERN = 'https://contica.app/app/modules/cierre/*';
const TIEMPOS_URL = 'https://www.timemaster.es/#tiempostucan';
const MESSAGE_TIMEOUT_MS = 130000;
const BCR_NAVIGATION_RETRIES = 4;
const COLLECTION_MODES = new Set(['closed', 'current']);
const activeCollections = new Map();
let collectionQueue = Promise.resolve();

function getErrorMessage(error) {
  return error instanceof Error ? error.message : String(error || 'Error desconocido.');
}

async function getFirstOpenTab(pattern, sourceName) {
  const tabs = await chrome.tabs.query({ url: pattern });
  const tab = tabs.find((candidate) => Number.isInteger(candidate.id));

  if (!tab?.id) {
    throw new Error(`Abra ${sourceName} en una pestaña antes de cargar los datos.`);
  }

  return tab;
}

function waitForTabComplete(tabId, timeoutMs = 45000) {
  return new Promise((resolve, reject) => {
    const timeoutId = setTimeout(() => {
      chrome.tabs.onUpdated.removeListener(listener);
      reject(new Error('La pestaña auxiliar de Tiempos no terminó de cargar.'));
    }, timeoutMs);

    const finish = () => {
      clearTimeout(timeoutId);
      chrome.tabs.onUpdated.removeListener(listener);
      resolve();
    };

    const listener = (updatedTabId, changeInfo) => {
      if (updatedTabId === tabId && changeInfo.status === 'complete') finish();
    };

    chrome.tabs.onUpdated.addListener(listener);
    chrome.tabs.get(tabId).then((tab) => {
      if (tab.status === 'complete') finish();
    }).catch((error) => {
      clearTimeout(timeoutId);
      chrome.tabs.onUpdated.removeListener(listener);
      reject(error);
    });
  });
}

async function ensureCollector(tabId, contentFile) {
  try {
    const response = await chrome.tabs.sendMessage(tabId, { type: 'LR_PING' });
    if (response?.ok) return;
  } catch (_error) {
    // Una extensión recién instalada no se inyecta en pestañas ya abiertas.
  }

  await chrome.scripting.executeScript({
    target: { tabId },
    files: ['core.js', contentFile],
  });
}

async function sendCollectorMessage(tabId, contentFile, message) {
  await ensureCollector(tabId, contentFile);

  let timeoutId;
  try {
    const response = await Promise.race([
      chrome.tabs.sendMessage(tabId, message),
      new Promise((_, reject) => {
        timeoutId = setTimeout(
          () => reject(new Error('La consulta excedió el tiempo de espera.')),
          MESSAGE_TIMEOUT_MS,
        );
      }),
    ]);

    if (!response?.ok) {
      throw new Error(response?.error || 'La fuente no devolvió un resultado válido.');
    }
    return response.data;
  } finally {
    clearTimeout(timeoutId);
  }
}

function isClosedMessageChannelError(error) {
  const message = getErrorMessage(error).toLowerCase();
  return (
    message.includes('message channel closed') ||
    message.includes('receiving end does not exist') ||
    message.includes('the tab was closed')
  );
}

async function waitForTabSettled(tabId, timeoutMs = 45000) {
  const startedAt = Date.now();
  let completeSince = null;

  while (Date.now() - startedAt < timeoutMs) {
    const tab = await chrome.tabs.get(tabId);
    if (tab.status === 'complete') {
      completeSince ||= Date.now();
      if (Date.now() - completeSince >= 300) return;
    } else {
      completeSince = null;
    }
    await new Promise((resolve) => setTimeout(resolve, 150));
  }

  throw new Error('BCR no terminó de cargar después de cambiar de página.');
}

async function sendBcrCollectorMessage(tabId, message) {
  let lastError;

  for (let attempt = 0; attempt < BCR_NAVIGATION_RETRIES; attempt += 1) {
    try {
      return await sendCollectorMessage(tabId, 'bcr-content.js', message);
    } catch (error) {
      lastError = error;
      if (!isClosedMessageChannelError(error)) throw error;
      await waitForTabSettled(tabId);
    }
  }

  throw new Error(
    `BCR cambió de página demasiadas veces sin completar el reporte: ${getErrorMessage(lastError)}`,
  );
}

async function createTiemposTab() {
  const tab = await chrome.tabs.create({ url: TIEMPOS_URL, active: false });
  if (!tab.id) throw new Error('No se pudo abrir el reporte de Tiempos.');
  try {
    await waitForTabComplete(tab.id);
    return { tab, temporary: true };
  } catch (error) {
    await chrome.tabs.remove(tab.id).catch(() => undefined);
    throw error;
  }
}

function getOperationalDate(requestedAt) {
  const date = new Date(requestedAt);
  if (date.getHours() === 0) date.setDate(date.getDate() - 1);
  const pad = (value) => String(value).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

function validAmountOrNull(value) {
  return Number.isFinite(value) && value >= 0 ? value : null;
}

async function collectBcr(requestedAt) {
  const tab = await getFirstOpenTab(BCR_PATTERN, 'BCR Corresponsales');
  return sendBcrCollectorMessage(tab.id, {
    type: 'LR_COLLECT_BCR',
    requestedAt,
  });
}

async function collectContica(requestedAt, mode) {
  const tab = await getFirstOpenTab(
    CONTICA_PATTERN,
    'el reporte de cierres de Contica',
  );
  return sendCollectorMessage(tab.id, 'contica-content.js', {
    type:
      mode === 'current'
        ? 'LR_COLLECT_CONTICA_CURRENT'
        : 'LR_COLLECT_CONTICA',
    requestedAt,
  });
}

async function collectTiempos(requestedAt) {
  const context = await createTiemposTab();
  try {
    return await sendCollectorMessage(
      context.tab.id,
      'timemaster-content.js',
      {
        type: 'LR_COLLECT_TIEMPOS',
        requestedAt,
      },
    );
  } finally {
    if (context.temporary && context.tab.id) {
      await chrome.tabs.remove(context.tab.id).catch(() => undefined);
    }
  }
}

function sourceError(result) {
  return result.status === 'rejected' ? getErrorMessage(result.reason) : null;
}

async function collectAll(mode = 'closed') {
  const requestedAt = Date.now();
  const [bcrResult, conticaResult, tiemposResult] = await Promise.allSettled([
    collectBcr(requestedAt),
    collectContica(requestedAt, mode),
    collectTiempos(requestedAt),
  ]);
  const bcr = bcrResult.status === 'fulfilled' ? bcrResult.value : null;
  const contica =
    conticaResult.status === 'fulfilled' ? conticaResult.value : null;
  const tiempos =
    tiemposResult.status === 'fulfilled' ? tiemposResult.value : null;
  const errors = {
    bcr: sourceError(bcrResult),
    contica: sourceError(conticaResult),
    tiempos: sourceError(tiemposResult),
  };

  if (
    bcr?.reportDate &&
    tiempos?.reportDate &&
    bcr.reportDate !== tiempos.reportDate
  ) {
    errors.tiempos = 'BCR y Tiempos no consultaron la misma fecha operativa.';
  }

  return {
    r08: validAmountOrNull(contica?.r08),
    t11: validAmountOrNull(contica?.t11),
    tucan: validAmountOrNull(bcr?.total),
    tiempos: errors.tiempos ? null : validAmountOrNull(tiempos?.total),
    reportDate: getOperationalDate(requestedAt),
    errors,
  };
}

function enqueueCollection(mode) {
  const normalizedMode = COLLECTION_MODES.has(mode) ? mode : 'closed';
  const active = activeCollections.get(normalizedMode);
  if (active) return active;

  const task = collectionQueue
    .catch(() => undefined)
    .then(() => collectAll(normalizedMode));
  collectionQueue = task.catch(() => undefined);
  activeCollections.set(normalizedMode, task);
  task.then(
    () => {
      if (activeCollections.get(normalizedMode) === task) {
        activeCollections.delete(normalizedMode);
      }
    },
    () => {
      if (activeCollections.get(normalizedMode) === task) {
        activeCollections.delete(normalizedMode);
      }
    },
  );
  return task;
}

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (message?.type !== 'LR_COLLECT_ALL') return false;

  enqueueCollection(message.mode)
    .then((data) => sendResponse({ ok: true, data }))
    .catch((error) => sendResponse({ ok: false, error: getErrorMessage(error) }));
  return true;
});
