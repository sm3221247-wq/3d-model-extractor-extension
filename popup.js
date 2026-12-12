let activeTabId = null;
let isMeshy = false;
let currentModels = [];
let currentFilter = 'ALL';

// DOM Elements
const pageDomainEl = document.getElementById('pageDomain');
const totalCountBadgeEl = document.getElementById('totalCountBadge');
const modelsListEl = document.getElementById('modelsList');
const emptyStateEl = document.getElementById('emptyState');
const filterContainer = document.getElementById('filterContainer');
const rescanBtn = document.getElementById('rescanBtn');
const downloadAllBtn = document.getElementById('downloadAllBtn');
const clearBtn = document.getElementById('clearBtn');
const reloadTabBtn = document.getElementById('reloadTabBtn');
const ripCanvasBtn = document.getElementById('ripCanvasBtn');

const captureStatus = document.getElementById('captureStatus');

function openScene(mode) {
  const params = new URLSearchParams({ sourceTab: activeTabId, scene: mode });
  return chrome.tabs.create({ url: chrome.runtime.getURL('viewer.html?' + params) });
}

document.getElementById('previewScene').addEventListener('click', () => openScene('preview'));
document.getElementById('saveScene').addEventListener('click', () => openScene('download'));

function openViewer(model) {
  const params = new URLSearchParams({
    modelUrl: model.url, name: model.filename, format: model.format, sourceTab: activeTabId, frame: model.frameId || 0
  });
  return chrome.tabs.create({ url: chrome.runtime.getURL('viewer.html?' + params) });
}

ripCanvasBtn.addEventListener('click', async () => {
  if (!activeTabId || ripCanvasBtn.disabled) return;
  if (isMeshy) return openScene('preview');
  const original = ripCanvasBtn.innerHTML;
  ripCanvasBtn.disabled = true;
  ripCanvasBtn.textContent = 'Capturing…';
  captureStatus.hidden = true;
  try {
    const model = await captureScene(activeTabId);
    await openViewer(model);
  } catch (error) {
    captureStatus.textContent = error.message;
    captureStatus.hidden = false;
  } finally {
    ripCanvasBtn.innerHTML = original;
    ripCanvasBtn.disabled = false;
  }
});

// Initialize Popup
document.addEventListener('DOMContentLoaded', async () => {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab) return;

  activeTabId = tab.id;

  try {
    const url = new URL(tab.url);
    isMeshy = /(^|\.)meshy\.ai$/i.test(url.hostname);
    if (isMeshy) {
      document.getElementById('liveScene').hidden = false;
      ripCanvasBtn.hidden = true;
      ripCanvasBtn.style.display = 'none';
    }
    pageDomainEl.textContent = url.hostname || 'Local Page';
  } catch (e) {
    pageDomainEl.textContent = 'Active Page';
  }

  // Load models from persistent storage first
  await loadTabModels();

  // Trigger page scan
  triggerScan();
});

// Load models from Background
async function loadTabModels() {
  if (!activeTabId) return;

  const tabId = activeTabId;
  const response = await chrome.runtime.sendMessage({ type: 'GET_TAB_MODELS', tabId });
  if (tabId === activeTabId && response?.models) {
    // Ignore old 2.0.0 records derived from Meshy agent metadata.
    currentModels = response.models.filter(model => {
      if (!isMeshy || model.discoveredVia !== 'Page response') return true;
      const url = new URL(model.url);
      return !(/(^|\.)meshy\.ai$/i.test(url.hostname) && url.pathname.startsWith('/agent/'));
    });
    renderModels();
  }
}

async function triggerScan() {
  if (!activeTabId) return;
  try {
    await chrome.tabs.sendMessage(activeTabId, { type: 'SCAN_PAGE' });
  } catch {
    try {
      await chrome.scripting.executeScript({
        target: { tabId: activeTabId, allFrames: true }, files: ['formats.js', 'content.js']
      });
    } catch {
      captureStatus.textContent = 'Open a web page containing a model to scan it.';
      captureStatus.hidden = false;
    }
  }
  await loadTabModels();
}

// Filter handling
filterContainer.addEventListener('click', (e) => {
  const chip = e.target.closest('.filter-chip');
  if (!chip) return;

  document.querySelectorAll('.filter-chip').forEach(c => c.classList.remove('active'));
  chip.classList.add('active');
  currentFilter = chip.dataset.filter;
  renderModels();
});

function filteredModels() {
  const groups = { GLB: ['GLB', 'GLTF'], OBJ: ['OBJ', 'MTL'], USDZ: ['USD', 'USDZ', 'USDC', 'USDA'],
    STL: ['STL'], FBX: ['FBX'], JSON: ['JSON'], PLY: ['PLY'] };
  if (currentFilter === 'ALL') return currentModels;
  if (currentFilter === 'OTHER') return currentModels.filter(m => !Object.values(groups).flat().includes(m.format));
  return currentModels.filter(m => groups[currentFilter].includes(m.format));
}

function renderModels() {
  totalCountBadgeEl.textContent = currentModels.length;
  totalCountBadgeEl.hidden = isMeshy && !currentModels.length;
  document.querySelector('.controls-bar').hidden = isMeshy && !currentModels.length;
  const filtered = filteredModels();
  if (filtered.length === 0) {
    modelsListEl.innerHTML = '';
    emptyStateEl.style.display = isMeshy ? 'none' : 'flex';
    downloadAllBtn.disabled = true;
    return;
  }

  emptyStateEl.style.display = 'none';
  downloadAllBtn.disabled = false;
  modelsListEl.innerHTML = '';

  filtered.forEach(model => {
    const card = document.createElement('div');
    card.className = 'model-card';

    const badgeClass = `badge-${model.format.toLowerCase()}` || 'badge-other';

    card.innerHTML = `
      <div class="card-top">
        <div class="card-title-info">
          <span class="model-name" title="${escapeHtml(model.filename)}">${escapeHtml(model.filename)}</span>
          <div class="model-meta-sub">
            <span class="meta-source">${escapeHtml(model.discoveredVia)}</span>
          </div>
        </div>
        <span class="format-badge ${badgeClass}">${escapeHtml(model.format)}</span>
      </div>

      <div class="card-actions">
        <span class="size-pill">${escapeHtml(model.sizeStr || 'Direct URL')}</span>
        <div class="action-icon-group">
          <button class="icon-btn copy-btn" title="Copy URL" data-url="${escapeHtml(model.url)}">
            <svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2">
              <rect x="9" y="9" width="13" height="13" rx="2" ry="2"></rect>
              <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"></path>
            </svg>
          </button>
          <button class="icon-btn preview-btn" title="Inspect 3D (Studio HD)" data-url="${escapeHtml(model.url)}" data-format="${escapeHtml(model.format)}">
            <svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2">
              <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"></path>
              <circle cx="12" cy="12" r="3"></circle>
            </svg>
          </button>
          <button class="btn-card-download" data-url="${escapeHtml(model.url)}" data-filename="${escapeHtml(model.filename)}">
            <svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2">
              <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"></path>
              <polyline points="7 10 12 15 17 10"></polyline>
              <line x1="12" y1="15" x2="12" y2="3"></line>
            </svg>
            Download
          </button>
        </div>
      </div>
    `;

    // Download handler
    card.querySelector('.btn-card-download').addEventListener('click', () => {
      downloadSingleModel(model.url, model.filename);
    });

    // Copy handler
    const copyBtn = card.querySelector('.copy-btn');
    copyBtn.addEventListener('click', async () => {
      await navigator.clipboard.writeText(model.url);
      copyBtn.innerHTML = `
        <svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="#10b981" stroke-width="2">
          <polyline points="20 6 9 17 4 12"></polyline>
        </svg>
      `;
      setTimeout(() => {
        copyBtn.innerHTML = `
          <svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2">
            <rect x="9" y="9" width="13" height="13" rx="2" ry="2"></rect>
            <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"></path>
          </svg>
        `;
      }, 1500);
    });

    // Preview 3D handler
    card.querySelector('.preview-btn').addEventListener('click', () => {
      openViewer(model);
    });

    modelsListEl.appendChild(card);
  });
}

// Download single model
async function downloadSingleModel(url, filename) {
  try {
    if (!url.startsWith('blob:')) {
      const result = await chrome.runtime.sendMessage({ type: 'DOWNLOAD_MODEL', url, filename });
      if (!result?.success) throw new Error(result?.error || 'Download failed');
      return;
    }
    let blob;
    if (url.startsWith('blob:local/')) {
      const stored = await chrome.storage.local.get(url);
      if (!stored[url]) throw new Error('Capture expired. Capture the scene again.');
      blob = new Blob([stored[url]], { type: filename.endsWith('.json') ? 'application/json' : 'text/plain' });
    } else {
      const model = currentModels.find(item => item.url === url);
      blob = await readPageBlob(activeTabId, model?.frameId || 0, url);
    }
    const link = document.createElement('a');
    link.href = URL.createObjectURL(blob);
    link.download = filename;
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 10000);
  } catch (error) {
    captureStatus.textContent = error.message;
    captureStatus.hidden = false;
  }
}

// Download all currently filtered models
downloadAllBtn.addEventListener('click', () => {
  const filtered = filteredModels();
  filtered.forEach((model, idx) => {
    setTimeout(() => {
      downloadSingleModel(model.url, model.filename);
    }, idx * 300);
  });
});

// Rescan Button
rescanBtn.addEventListener('click', () => {
  rescanBtn.style.opacity = '0.5';
  triggerScan();
  setTimeout(() => {
    rescanBtn.style.opacity = '1';
  }, 600);
});

// Reload Tab Button
if (reloadTabBtn) {
  reloadTabBtn.addEventListener('click', () => {
    if (activeTabId) {
      chrome.tabs.reload(activeTabId, {}, () => {
        window.close();
      });
    }
  });
}

// Clear List Button
clearBtn.addEventListener('click', () => {
  if (activeTabId) {
    chrome.runtime.sendMessage({ type: 'CLEAR_TAB_MODELS', tabId: activeTabId }, () => {
      currentModels = [];
      renderModels();
    });
  }
});

// Listen for live updates from background
chrome.runtime.onMessage.addListener((message) => {
  if (message.type === 'MODELS_UPDATED' && message.tabId === activeTabId) {
    loadTabModels();
  }
});

function escapeHtml(str) {
  if (!str) return '';
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}
