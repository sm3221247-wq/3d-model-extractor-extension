(() => {
  if (globalThis.universalModelScanner) {
    globalThis.universalModelScanner();
    return;
  }

  const seen = new Map();
  const attrs = ['href', 'src', 'ios-src', 'data-src', 'data-url', 'data-model', 'data-model-url',
    'gltf-model', 'obj-model', 'data-glb', 'data-gltf', 'data', 'download'];
  const selector = attrs.map(name => '[' + name + ']').join(',') + ',script';

  function report(value, discoveredVia, options = {}) {
    const model = ModelFormats.identify(value, { base: document.baseURI, ...options });
    if (!model || !chrome.runtime?.id) return;
    if (seen.get(model.url) === model.format) return;
    seen.set(model.url, model.format);
    chrome.runtime.sendMessage({
      type: 'REPORT_MODEL', model: { ...model, discoveredVia, sizeBytes: options.size || 0 }
    }).catch(() => seen.delete(model.url));
  }

  function inspect(el) {
    for (const attr of attrs) {
      if (attr === 'download' || !el.hasAttribute(attr)) continue;
      const value = el.getAttribute(attr);
      if (!value || value.startsWith('#')) continue;
      let hint;
      if (attr === 'ios-src') hint = 'USDZ';
      if (attr === 'gltf-model' || attr === 'data-gltf') hint = 'GLTF';
      if (attr === 'data-glb' || (attr === 'src' && el.localName === 'model-viewer')) hint = 'GLB';
      const filename = attr === 'href' ? el.getAttribute('download') || '' : '';
      report(value, '<' + el.localName + '> ' + attr, { hint, filename });
    }
    if (el.localName === 'script' && !el.src && el.textContent.length < 2000000) {
      const script = el.textContent.replaceAll('\\/', '/').replaceAll('\\u0026', '&');
      for (const match of script.matchAll(/https?:\/\/[^\s"'<>\\]+/gi)) report(match[0], 'Page data');
    }
  }

  function scan(root) {
    if (root.matches?.(selector)) inspect(root);
    root.querySelectorAll(selector).forEach(inspect);
  }

  function runFullScan() {
    seen.clear();
    scan(document);
    for (const res of performance.getEntriesByType('resource')) {
      report(res.name, 'Resource timing', { size: res.encodedBodySize });
    }
  }

  window.addEventListener('message', event => {
    if (event.source !== window || event.data?.type !== '3D_SNIFFER_DETECTED') return;
    const { url, format, mimeType, filename } = event.data;
    report(url, 'Page response', { hint: format, filename: typeof filename === 'string' ? filename : '', mime: typeof mimeType === 'string' ? mimeType : '' });
  });

  const observer = new MutationObserver(records => {
    for (const record of records) {
      if (record.type === 'attributes') inspect(record.target);
      for (const node of record.addedNodes) {
        if (node.nodeType === Node.ELEMENT_NODE) scan(node);
      }
    }
  });
  observer.observe(document, { subtree: true, childList: true, attributes: true, attributeFilter: attrs });
  globalThis.universalModelScanner = runFullScan;
  chrome.runtime.onMessage.addListener((request, sender, respond) => {
    if (request.type === 'SCAN_PAGE') {
      runFullScan();
      respond({ status: 'scanned' });
    }
  });
  runFullScan();
})();
