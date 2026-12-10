/**
 * 3D Model Sniffer & Downloader - Background Service Worker (v1.3)
 * Full support for 3D Binaries (GLB, OBJ, FBX, STL, USDZ) & 3D Model JSON structures.
 */

const MODEL_EXTENSIONS = [
  'glb', 'gltf', 'obj', 'mtl', 'fbx', 'stl', 'ply',
  'usdz', 'usdc', 'usda', '3mf', 'dae', 'splat', 'vrm',
  'drc', 'blend', 'wrl', 'step', 'stp', 'iges', 'igs',
  'json' // 3D geometry / glTF JSON / Scene JSON
];

const MODEL_MIME_TYPES = {
  'model/gltf-binary': 'glb',
  'model/gltf+json': 'gltf',
  'model/obj': 'obj',
  'model/stl': 'stl',
  'model/vnd.usdz+zip': 'usdz',
  'model/3mf': '3mf',
  'model/vrm': 'vrm',
  'model/vnd.collada+xml': 'dae',
  'application/x-tgif': 'obj'
};

// Check if a JSON URL is likely 3D model data
function is3DJsonUrl(url) {
  const lower = url.toLowerCase();
  // Exclude Meshy's dummy stats json (it contains only verts:[] and faces:[])
  if (lower.includes('model.json')) return false;

  return (
    lower.includes('model') ||
    lower.includes('mesh') ||
    lower.includes('scene') ||
    lower.includes('geometry') ||
    lower.includes('gltf') ||
    lower.includes('task') ||
    lower.includes('3d')
  );
}

// Helper: Extract friendly filename
function extractFilename(url, contentDisposition = '', format = '') {
  if (contentDisposition) {
    const filenameMatch = contentDisposition.match(/filename\*?=(?:UTF-8'')?["']?([^"';]+)["']?/i);
    if (filenameMatch && filenameMatch[1]) {
      return decodeURIComponent(filenameMatch[1].trim());
    }
  }

  try {
    const parsed = new URL(url);
    const pathname = parsed.pathname;
    const parts = pathname.split('/').filter(Boolean);
    if (parts.length > 0) {
      const last = decodeURIComponent(parts[parts.length - 1]);
      if (last.toLowerCase() === 'model.glb' && parts.length > 1) {
        return `${parts[parts.length - 2]}_model.glb`;
      }
      if (last.includes('.')) return last;
      const ext = format ? format.toLowerCase() : 'glb';
      return `${last}.${ext}`;
    }
  } catch (e) {}

  const ext = format ? format.toLowerCase() : 'glb';
  return `model_${Date.now()}.${ext}`;
}

// Helper: Determine 3D format from URL or MIME
function detectFormat(url, mimeType = '') {
  if (mimeType) {
    const cleanMime = mimeType.split(';')[0].trim().toLowerCase();
    if (MODEL_MIME_TYPES[cleanMime]) {
      return MODEL_MIME_TYPES[cleanMime].toUpperCase();
    }
  }

  try {
    const cleanUrl = url.split('?')[0].split('#')[0].toLowerCase();

    // Check specific 3D extensions
    for (const ext of MODEL_EXTENSIONS) {
      if (cleanUrl.endsWith(`.${ext}`)) {
        if (ext === 'json') {
          return is3DJsonUrl(cleanUrl) ? 'JSON' : null;
        }
        return ext.toUpperCase();
      }
    }

    // Check query params (?format=glb, etc.)
    const urlObj = new URL(url);
    for (const [key, val] of urlObj.searchParams.entries()) {
      const lowerVal = val.toLowerCase();
      if (MODEL_EXTENSIONS.includes(lowerVal)) {
        return lowerVal.toUpperCase();
      }
    }
  } catch (e) {}

  return null;
}

// Helper: Format bytes
function formatBytes(bytes) {
  if (!bytes || bytes === 0) return 'Direct URL';
  const k = 1024;
  const sizes = ['Bytes', 'KB', 'MB', 'GB'];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return parseFloat((bytes / Math.pow(k, i)).toFixed(2)) + ' ' + sizes[i];
}

const IMAGE_REGEX = /\.(png|jpe?g|webp|gif|svg|ico|bmp|tiff)(\?.*)?$/i;

// Storage helpers
async function getStoredModels(tabId) {
  const key = `models_tab_${tabId}`;
  const res = await chrome.storage.local.get([key]);
  const list = res[key] || [];
  return list.filter(m => m && m.url && !m.url.includes('model.json') && !IMAGE_REGEX.test(m.url));
}

async function setStoredModels(tabId, models) {
  const key = `models_tab_${tabId}`;
  const clean = (models || []).filter(m => m && m.url && !m.url.includes('model.json') && !IMAGE_REGEX.test(m.url));
  await chrome.storage.local.set({ [key]: clean });
}

async function clearStoredModels(tabId) {
  const key = `models_tab_${tabId}`;
  await chrome.storage.local.remove([key]);
}

// Update Extension Action Badge
async function updateBadge(tabId) {
  try {
    const list = await getStoredModels(tabId);
    const count = list.length;
    if (count > 0) {
      await chrome.action.setBadgeText({ tabId, text: count.toString() });
      await chrome.action.setBadgeBackgroundColor({ tabId, color: '#6366f1' });
    } else {
      await chrome.action.setBadgeText({ tabId, text: '' });
    }
  } catch (err) {}
}

// Record model to storage
async function recordModel(tabId, modelData) {
  if (!tabId || tabId < 0 || !modelData || !modelData.url) return;
  // Ignore Meshy's dummy stats json and 2D preview images
  if (modelData.url.includes('model.json') || IMAGE_REGEX.test(modelData.url)) return;

  const list = await getStoredModels(tabId);
  const exists = list.some(m => m.url === modelData.url);
  if (!exists) {
    list.push(modelData);
    await setStoredModels(tabId, list);
    await updateBadge(tabId);

    chrome.runtime.sendMessage({
      type: 'MODELS_UPDATED',
      tabId,
      model: modelData
    }).catch(() => {});
  }
}

// 1. Network Interception
chrome.webRequest.onCompleted.addListener(
  async (details) => {
    const { url, tabId, responseHeaders, statusCode } = details;
    if (statusCode < 200 || statusCode >= 400) return;

    let targetTabId = tabId;
    if (targetTabId < 0) {
      try {
        const [activeTab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
        if (activeTab && activeTab.id) {
          targetTabId = activeTab.id;
        }
      } catch (e) {}
    }
    if (targetTabId < 0) return;

    let contentType = '';
    let contentLength = 0;
    let contentDisposition = '';

    if (responseHeaders) {
      for (const header of responseHeaders) {
        const name = header.name.toLowerCase();
        if (name === 'content-type') {
          contentType = header.value || '';
        } else if (name === 'content-length') {
          contentLength = parseInt(header.value, 10) || 0;
        } else if (name === 'content-disposition') {
          contentDisposition = header.value || '';
        }
      }
    }

    const detectedFormat = detectFormat(url, contentType);
    if (detectedFormat) {
      const filename = extractFilename(url, contentDisposition, detectedFormat);
      const model = {
        id: btoa(unescape(encodeURIComponent(url))).substring(0, 16),
        url,
        filename,
        format: detectedFormat,
        mimeType: contentType,
        sizeBytes: contentLength,
        sizeStr: formatBytes(contentLength),
        discoveredVia: 'Network Request',
        timestamp: Date.now()
      };
      await recordModel(targetTabId, model);
    }
  },
  { urls: ['<all_urls>'] },
  ['responseHeaders']
);

// 1b. Intercept Browser Downloads (Captures files triggered by download buttons like Meshy's [ ⬇ ])
if (chrome.downloads && chrome.downloads.onCreated) {
  chrome.downloads.onCreated.addListener(async (downloadItem) => {
    try {
      const url = downloadItem.url || downloadItem.finalUrl;
      if (!url) return;
      const detectedFormat = detectFormat(url, downloadItem.mime || '');
      if (detectedFormat) {
        let tabId = 0;
        try {
          const [activeTab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
          if (activeTab && activeTab.id) tabId = activeTab.id;
        } catch (e) {}

        const filename = downloadItem.filename ? downloadItem.filename.split(/[\\/]/).pop() : extractFilename(url, '', detectedFormat);
        const model = {
          id: btoa(unescape(encodeURIComponent(url))).substring(0, 16),
          url,
          filename,
          format: detectedFormat,
          mimeType: downloadItem.mime || '',
          sizeBytes: downloadItem.fileSize || 0,
          sizeStr: formatBytes(downloadItem.fileSize || 0),
          discoveredVia: 'Browser Download Trigger',
          timestamp: Date.now()
        };
        await recordModel(tabId, model);
      }
    } catch (e) {}
  });
}

// 2. Tab Lifecycle
chrome.tabs.onUpdated.addListener(async (tabId, changeInfo) => {
  if (changeInfo.status === 'loading' && changeInfo.url) {
    await clearStoredModels(tabId);
    await updateBadge(tabId);
  }
});

chrome.tabs.onRemoved.addListener(async (tabId) => {
  await clearStoredModels(tabId);
});

chrome.tabs.onActivated.addListener(async (activeInfo) => {
  await updateBadge(activeInfo.tabId);
});

// 3. Message handler
chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  const currentTabId = sender.tab ? sender.tab.id : null;

  if (message.type === 'REPORT_MODEL') {
    const targetTabId = message.tabId || currentTabId;
    if (targetTabId && message.model && message.model.url) {
      const url = message.model.url;
      if (IMAGE_REGEX.test(url) || url.includes('model.json')) {
        sendResponse({ status: 'ignored' });
        return true;
      }
      const detectedFormat = message.model.format || detectFormat(url, message.model.mimeType || '') || '3D';
      const filename = message.model.filename || extractFilename(url, '', detectedFormat);
      const model = {
        id: btoa(unescape(encodeURIComponent(url))).substring(0, 16),
        url,
        filename,
        format: detectedFormat,
        mimeType: message.model.mimeType || '',
        sizeBytes: message.model.sizeBytes || 0,
        sizeStr: formatBytes(message.model.sizeBytes || 0),
        discoveredVia: message.model.discoveredVia || 'DOM / Page Scan',
        timestamp: Date.now()
      };
      recordModel(targetTabId, model).then(() => {
        sendResponse({ status: 'recorded' });
      });
      return true;
    }
  }

  if (message.type === 'GET_TAB_MODELS') {
    const tabId = message.tabId;
    getStoredModels(tabId).then((models) => {
      sendResponse({ models });
    });
    return true;
  }

  if (message.type === 'CLEAR_TAB_MODELS') {
    const tabId = message.tabId;
    clearStoredModels(tabId).then(() => {
      updateBadge(tabId);
      sendResponse({ status: 'cleared' });
    });
    return true;
  }

  if (message.type === 'CANVAS_RIP_RESULT') {
    // Broadcast to any open extension views (popup, viewer.html)
    chrome.runtime.sendMessage(message).catch(() => {});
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

  // CORS-Free Model Fetcher for Viewer Tab
  if (message.type === 'FETCH_MODEL_STREAM') {
    fetch(message.url)
      .then(r => {
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        return r.blob();
      })
      .then(blob => {
        const reader = new FileReader();
        reader.onloadend = () => {
          sendResponse({ success: true, dataUrl: reader.result, size: blob.size });
        };
        reader.onerror = () => {
          sendResponse({ success: false, error: 'Reader error' });
        };
        reader.readAsDataURL(blob);
      })
      .catch(err => {
        sendResponse({ success: false, error: err.message });
      });
    return true;
  }
});
