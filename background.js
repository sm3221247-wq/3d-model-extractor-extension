importScripts('formats.js');

function formatBytes(bytes) {
  if (!bytes || bytes < 0) return 'Direct URL';
  const index = Math.min(3, Math.floor(Math.log(bytes) / Math.log(1024)));
  return parseFloat((bytes / 1024 ** index).toFixed(2)) + ' ' + ['B', 'KB', 'MB', 'GB'][index];
}

async function getStoredModels(tabId) {
  const key = 'models_tab_' + tabId;
  return (await chrome.storage.local.get(key))[key] || [];
}

// Serialize read-modify-write operations within each tab, including navigation.
const queues = new Map();
function updateModels(tabId, mutate) {
  if (!Number.isInteger(tabId) || tabId < 0) return Promise.resolve();
  const previous = queues.get(tabId) || Promise.resolve();
  const task = previous.catch(() => {}).then(async () => {
    const key = 'models_tab_' + tabId;
    const models = await getStoredModels(tabId);
    if (!mutate) {
      const cached = models.filter(m => m.url.startsWith('blob:local/'))
        .flatMap(m => [m.url, m.url + ':texture', m.textureKey]).filter(Boolean);
      await chrome.storage.local.remove([key, ...cached]);
      models.length = 0;
    } else {
      if (!mutate(models)) return;
      await chrome.storage.local.set({ [key]: models });
    }
    await chrome.action.setBadgeText({ tabId, text: models.length ? String(models.length) : '' }).catch(() => {});
    chrome.runtime.sendMessage({ type: 'MODELS_UPDATED', tabId }).catch(() => {});
  }).finally(() => {
    if (queues.get(tabId) === task) queues.delete(tabId);
  });
  queues.set(tabId, task);
  return task;
}

function recordModel(tabId, model, source, size = 0) {
  if (!model) return Promise.resolve();
  return updateModels(tabId, models => {
    const old = models.find(item => item.url === model.url);
    if (old && !(size > 0 && !old.sizeBytes) && !(old.format === 'JSON' && model.format === 'GLTF')) return false;
    const item = { ...model, discoveredVia: source, sizeBytes: size, sizeStr: formatBytes(size), timestamp: Date.now() };
    if (old) Object.assign(old, item);
    else models.push(item);
    return true;
  });
}

chrome.webRequest.onCompleted.addListener(details => {
  if (details.tabId < 0 || details.statusCode < 200 || details.statusCode >= 400) return;
  const headers = new Map((details.responseHeaders || []).map(h => [h.name.toLowerCase(), h.value]));
  const disposition = headers.get('content-disposition') || '';
  const match = disposition.match(/filename\*?\s*=\s*(?:UTF-8'')?["']?([^"';]+)/i);
  const model = ModelFormats.identify(details.url, {
    mime: headers.get('content-type'),
    filename: match ? ModelFormats.decode(match[1].trim()) : ''
  });
  return recordModel(details.tabId, model, 'Network request', Number(headers.get('content-length')) || 0);
}, { urls: ['<all_urls>'] }, ['responseHeaders']);

chrome.downloads.onCreated.addListener(async item => {
  if (item.byExtensionId === chrome.runtime.id) return;
  const model = ModelFormats.identify(item.finalUrl || item.url, {
    mime: item.mime, filename: item.filename?.split(/[\\/]/).pop()
  });
  if (!model) return;
  const tabs = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
  if (tabs[0] && (!item.referrer || tabs[0].url === item.referrer)) {
    await recordModel(tabs[0].id, model, 'Browser download', Math.max(0, item.fileSize || 0));
  }
});

chrome.tabs.onUpdated.addListener((tabId, info) => {
  if (info.status === 'loading' && info.url) updateModels(tabId);
});
chrome.tabs.onRemoved.addListener(tabId => updateModels(tabId));

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message.type === 'REPORT_MODEL') {
    const input = message.model;
    const model = ModelFormats.identify(input.url, { hint: input.format, filename: input.filename });
    if (model) model.frameId = sender.frameId;
    recordModel(sender.tab?.id, model, input.discoveredVia, input.sizeBytes)
      .then(() => sendResponse({ status: 'recorded' }), err => sendResponse({ error: err.message }));
    return true;
  }

  if (message.type === 'RECORD_CAPTURE' && sender.url?.startsWith(chrome.runtime.getURL(''))) {
    updateModels(message.tabId, models => {
      models.push(...message.models.map(item => ({
        ...item, sizeStr: formatBytes(item.sizeBytes), timestamp: Date.now()
      })));
      return true;
    }).then(() => sendResponse({ success: true }), err => sendResponse({ error: err.message }));
    return true;
  }

  if (message.type === 'GET_TAB_MODELS') {
    getStoredModels(message.tabId).then(models => sendResponse({ models }));
    return true;
  }
  if (message.type === 'CLEAR_TAB_MODELS') {
    updateModels(message.tabId).then(() => sendResponse({ status: 'cleared' }));
    return true;
  }

  if (message.type === 'DOWNLOAD_MODEL') {
    const { url, filename } = message;
    chrome.downloads.download({
      url,
      filename: filename || 'model.glb',
      saveAs: true
    }, (downloadId) => {
      if (chrome.runtime.lastError) {
        sendResponse({ success: false, error: chrome.runtime.lastError.message });
      } else {
        sendResponse({ success: true, downloadId });
      }
    });
    return true;
  }
});
