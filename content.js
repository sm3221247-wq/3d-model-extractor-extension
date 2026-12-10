/**
 * 3D Model Sniffer - Content Script (v1.5)
 * Coordinates with inject.js for direct WebGL Canvas Extraction and filtering out dummy metadata.
 */

const MODEL_EXTENSIONS_REGEX = /\.(glb|gltf|obj|mtl|fbx|stl|ply|usdz|usdc|usda|3mf|dae|splat|vrm|drc)(\?.*)?$/i;
const MODEL_URL_REGEX = /https?:\/\/[^\s"'<>]+\.(glb|gltf|obj|mtl|fbx|stl|ply|usdz|usdc|usda|3mf|dae|splat|vrm|drc)(\?[^\s"'<>]*)?/gi;

function resolveUrl(url) {
  try {
    return new URL(url, window.location.href).href;
  } catch (e) {
    return null;
  }
}

const IMAGE_REGEX = /\.(png|jpe?g|webp|gif|svg|ico|bmp|tiff)(\?.*)?$/i;

function reportModel(modelData) {
  if (!chrome.runtime || !chrome.runtime.id) return;
  if (!modelData || !modelData.url) return;
  // Discard dummy Meshy metadata json and 2D images
  if (modelData.url.includes('model.json') || IMAGE_REGEX.test(modelData.url)) return;

  const resolved = resolveUrl(modelData.url);
  if (!resolved) return;

  try {
    chrome.runtime.sendMessage({
      type: 'REPORT_MODEL',
      model: {
        ...modelData,
        url: resolved
      }
    }).catch(() => {});
  } catch (e) {}
}

function scanJsonForModels(data, sourceLabel) {
  if (!data) return;
  try {
    const jsonStr = typeof data === 'string' ? data : JSON.stringify(data);
    const matches = jsonStr.match(MODEL_URL_REGEX);
    if (matches) {
      matches.forEach(url => {
        if (!url.includes('model.json')) {
          reportModel({ url, discoveredVia: sourceLabel || 'Page JSON State' });
        }
      });
    }
  } catch (e) {}
}

function scanDOM() {
  document.querySelectorAll('model-viewer').forEach((mv) => {
    const src = mv.getAttribute('src');
    if (src) reportModel({ url: src, format: 'GLB', discoveredVia: '<model-viewer> tag' });
    const iosSrc = mv.getAttribute('ios-src');
    if (iosSrc) reportModel({ url: iosSrc, format: 'USDZ', discoveredVia: '<model-viewer> iOS AR' });
  });

  document.querySelectorAll('a-entity').forEach((el) => {
    ['gltf-model', 'obj-model'].forEach((attr) => {
      const val = el.getAttribute(attr);
      if (val && MODEL_EXTENSIONS_REGEX.test(val)) {
        reportModel({ url: val, discoveredVia: 'A-Frame entity' });
      }
    });
  });

  const nextDataEl = document.getElementById('__NEXT_DATA__');
  if (nextDataEl && nextDataEl.textContent) {
    scanJsonForModels(nextDataEl.textContent, 'Next.js App State');
  }

  document.querySelectorAll('script').forEach((script) => {
    const type = script.getAttribute('type') || '';
    if (type.includes('json') || (!type && script.textContent.length < 200000)) {
      scanJsonForModels(script.textContent, 'Page Script / State');
    }
  });
}

function scanPerformanceEntries() {
  if (typeof window.performance !== 'undefined' && window.performance.getEntriesByType) {
    const resources = window.performance.getEntriesByType('resource');
    resources.forEach((res) => {
      if (!res.name || res.name.includes('model.json')) return;
      const url = res.name;
      if (MODEL_EXTENSIONS_REGEX.test(url)) {
        reportModel({
          url,
          sizeBytes: res.encodedBodySize || res.decodedBodySize || 0,
          discoveredVia: 'Network Resource Cache'
        });
      }
    });
  }
}

// Forward messages from inject.js
window.addEventListener('message', (event) => {
  if (event.source !== window || !event.data) return;
  if (!chrome.runtime || !chrome.runtime.id) return;

  try {
    if (event.data.type === '3D_SNIFFER_DETECTED') {
      if (event.data.objText) {
        const storageUpdate = {
          'latest_ripped_obj': event.data.objText
        };
        if (event.data.url) {
          storageUpdate[event.data.url] = event.data.objText;
        }
        chrome.storage.local.set(storageUpdate).catch(() => {});
      }
      reportModel({
        url: event.data.url,
        format: event.data.format,
        filename: event.data.filename,
        mimeType: event.data.mimeType,
        sizeBytes: event.data.sizeBytes,
        discoveredVia: event.data.discoveredVia || 'In-Page Stream'
      });
    }

    if (event.data.type === 'CANVAS_RIP_RESULT') {
      if (event.data.objText) {
        const storageUpdate = {
          'latest_ripped_obj': event.data.objText
        };
        if (event.data.textureDataUrl) {
          storageUpdate['latest_ripped_texture'] = event.data.textureDataUrl;
        }
        if (event.data.blobUrl) {
          storageUpdate[event.data.blobUrl] = event.data.objText;
        }
        chrome.storage.local.set(storageUpdate).catch(() => {});
      }
      chrome.runtime.sendMessage({
        type: 'CANVAS_RIP_RESULT',
        result: event.data
      }).catch(() => {});
    }
  } catch (e) {}
});

function runFullScan() {
  scanDOM();
  scanPerformanceEntries();
}

runFullScan();
if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', runFullScan);
}
setTimeout(runFullScan, 1500);

// Messages from Popup
chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
  if (request.type === 'SCAN_PAGE') {
    runFullScan();
    sendResponse({ status: 'scanned' });
  }

  if (request.type === 'RIP_CANVAS_3D') {
    // Post trigger to inject.js in MAIN world
    window.postMessage({ type: 'TRIGGER_CANVAS_RIP' }, '*');
    sendResponse({ status: 'ripping_triggered' });
  }
  return true;
});
