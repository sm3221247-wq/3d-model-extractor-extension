// Page-world rendering and response observers.
(function() {
  // 0. Three.js DevTools Hook Protocol
  // Three.js WebGLRenderer automatically registers itself with __THREE_DEVTOOLS__ if defined!
  window.__SNIFFER_THREE_SCENES__ = new Set();
  window.__SNIFFER_THREE_RENDERERS__ = new Set();
  window.__SNIFFER_THREE_SCENE__ = null;
  window.__SNIFFER_THREE_RENDERER__ = null;
  if (!window.__THREE_DEVTOOLS__ || window.__THREE_DEVTOOLS__ instanceof EventTarget) {
    const devtools = window.__THREE_DEVTOOLS__ || new EventTarget();

    devtools.addEventListener('observe', (e) => {
      try {
        const item = e.detail;
        if (!item) return;
        if (item.isWebGLRenderer || item.isWebGPURenderer) {
          window.__SNIFFER_THREE_RENDERERS__.add(item);
          window.__SNIFFER_THREE_RENDERER__ = item;
          const origRender = item.render;
          if (origRender && !item._snifferHooked) {
            item._snifferHooked = true;
            item.render = function(scene, camera) {
              if (scene) {
                window.__SNIFFER_THREE_SCENES__.add(scene);
                window.__SNIFFER_THREE_SCENE__ = scene;
                window.__SNIFFER_THREE_CAMERA__ = camera;
              }
              return origRender.apply(this, arguments);
            };
          }
        } else if (item.isScene || item.isObject3D) {
          window.__SNIFFER_THREE_SCENES__.add(item);
          window.__SNIFFER_THREE_SCENE__ = item;
        }
      } catch (err) {}
    });
    if (!window.__THREE_DEVTOOLS__) window.__THREE_DEVTOOLS__ = devtools;
  }

  // Track Canvas WebGL Contexts
  window.__SNIFFER_CANVASES__ = new Set();
  const origGetContext = HTMLCanvasElement.prototype.getContext;
  HTMLCanvasElement.prototype.getContext = function(type, attributes) {
    const ctx = origGetContext.apply(this, arguments);
    if (ctx && (type === 'webgpu' || type === 'webgl' || type === 'webgl2' || type === 'experimental-webgl')) {
      window.__SNIFFER_CANVASES__.add(this);
      this._snifferGl = ctx;
      ctx._snifferCanvas = this;
    }
    return ctx;
  };

  // Keep only the latest frame of triangle draws per canvas. Decode geometry on demand.
  const buffers = new WeakMap();
  const contexts = new WeakMap();
  function state(gl) {
    if (!contexts.has(gl)) {
      contexts.set(gl, { vao: gl, bindings: new WeakMap(), draws: [], newFrame: true });
    }
    const ctx = contexts.get(gl);
    if (!ctx.bindings.has(ctx.vao)) ctx.bindings.set(ctx.vao, { attributes: {} });
    return ctx;
  }

  function observe(gl, method, callback) {
    const original = gl[method];
    if (!original) return;
    gl[method] = function(...args) {
      const result = original.apply(this, args);
      try { callback(this, state(this), ...args); } catch {}
      return result;
    };
  }

  for (const type of [window.WebGLRenderingContext, window.WebGL2RenderingContext]) {
    if (!type) continue;
    const proto = type.prototype;
    observe(proto, 'bindVertexArray', (gl, ctx, vao) => { ctx.vao = vao || gl; });
    observe(proto, 'bindBuffer', (gl, ctx, target, buffer) => {
      if (target === gl.ARRAY_BUFFER) ctx.array = buffer;
      if (target === gl.ELEMENT_ARRAY_BUFFER) ctx.bindings.get(ctx.vao).index = buffer;
    });
    function bound(gl, ctx, target) {
      if (target === gl.ARRAY_BUFFER) return ctx.array;
      if (target === gl.ELEMENT_ARRAY_BUFFER) return ctx.bindings.get(ctx.vao).index;
    }
    observe(proto, 'bufferData', (gl, ctx, target, data, usage, offset = 0, length = 0) => {
      const buffer = bound(gl, ctx, target);
      if (!buffer) return;
      if (typeof data === 'number') {
        buffers.delete(buffer);
        return;
      }
      const unit = data.BYTES_PER_ELEMENT || 1;
      const bytes = new Uint8Array(data.buffer || data, (data.byteOffset || 0) + offset * unit,
        length ? length * unit : data.byteLength - offset * unit);
      buffers.set(buffer, bytes);
    });
    observe(proto, 'bufferSubData', (gl, ctx, target, dest, data, offset = 0, length = 0) => {
      const buffer = bound(gl, ctx, target);
      if (!buffer) return;
      const unit = data.BYTES_PER_ELEMENT || 1;
      const src = new Uint8Array(data.buffer || data, (data.byteOffset || 0) + offset * unit,
        length ? length * unit : data.byteLength - offset * unit);
      let bytes = buffers.get(buffer);
      if (!bytes || bytes.byteLength < dest + src.byteLength) {
        const expanded = new Uint8Array(dest + src.byteLength);
        if (bytes) expanded.set(bytes);
        bytes = expanded;
      } else if (!bytes.owned) {
        bytes = bytes.slice();
      }
      bytes.owned = true;
      bytes.set(src, dest);
      buffers.set(buffer, bytes);
    });
    observe(proto, 'vertexAttribPointer', (gl, ctx, index, size, type, normalized, stride, offset) => {
      ctx.bindings.get(ctx.vao).attributes[index] = { buffer: ctx.array, size, type, stride, offset };
    });
    function record(gl, ctx, mode, first, count, indexType, offset) {
      if (mode !== gl.TRIANGLES || count < 3) return;
      const binding = ctx.bindings.get(ctx.vao);
      const attr = Object.values(binding.attributes).find(a => a.size === 3 && a.type === gl.FLOAT);
      const pos = attr && buffers.get(attr.buffer);
      const indices = indexType && buffers.get(binding.index);
      if (!pos || (indexType && !indices)) return;
      if (ctx.newFrame) {
        ctx.draws = [];
        ctx.newFrame = false;
        requestAnimationFrame(() => { ctx.newFrame = true; });
        gl.canvas.__modelDraws = ctx.draws;
      }
      if (ctx.draws.length >= 4096) return;
      const bytesPerIndex = indexType === gl.UNSIGNED_INT ? 4 : indexType === gl.UNSIGNED_SHORT ? 2 : 1;
      ctx.draws.push({ pos, attr, indices, first, count, bytesPerIndex, offset });
    }
    observe(proto, 'drawElements', (gl, ctx, mode, count, type, offset) => record(gl, ctx, mode, 0, count, type, offset));
    observe(proto, 'drawArrays', (gl, ctx, mode, first, count) => record(gl, ctx, mode, first, count, null, 0));
  }

  function reportUrl(value, format, mimeType) {
    if (typeof value !== 'string' || !value || value.length > 16384) return;
    // Meshy JSON lists bare filenames and storage keys, including tasks/.../output/model.glb.
    // Only report actual URLs here. Network observations still catch resolved requests.
    if (/(^|\.)meshy\.ai$/i.test(location.hostname) && !/^(https?:)?\/\//i.test(value)) return;
    if (!/^(https?:\/\/|\/|\.{1,2}\/|file:\/\/)/i.test(value) && !/^[^\s?#]+\.\w{2,8}([?#]|$)/.test(value)) return;
    try {
      const url = new URL(value, document.baseURI);
      if (!['http:', 'https:', 'file:'].includes(url.protocol)) return;
      window.postMessage({ type: '3D_SNIFFER_DETECTED', url: url.href, format, mimeType }, '*');
    } catch {}
  }

  const assetPath = /\.(glb|gltf|obj|mtl|fbx|stl|ply|usd[acz]?|3mf|dae|splat|ksplat|spz|vrm|drc|blend|wrl|step|stp|iges|igs|babylon)([?#]|$)/i;
  function inspectData(data, depth = 0) {
    if (!data || typeof data !== 'object' || depth > 10) return;
    const hint = data.format || data.file_type || data.fileType || data.type;
    for (const [key, value] of Object.entries(data)) {
      if (typeof value === 'object') {
        inspectData(value, depth + 1);
      } else if (typeof value === 'string') {
        const match = key.match(/^(?:model[_-]?)?(glb|gltf|obj|fbx|stl|ply|usd[zac]?|3mf|vrm)(?:[_-]?(?:url|file))?$/i);
        if (match) reportUrl(value, match[1]);
        else if (assetPath.test(value)) reportUrl(value);
        else if (/^(?:url|model_url|modelUrl|file_url|fileUrl|download_url|downloadUrl|src)$/i.test(key) &&
                 typeof hint === 'string' && assetPath.test('.' + hint)) reportUrl(value, hint);
      }
    }
  }

  function inspectResponse(url, data) {
    if (data?.asset?.version && (data.meshes || data.scenes)) reportUrl(url, 'GLTF');
    if (['Object', 'BufferGeometry', 'Scene'].includes(data?.metadata?.type)) reportUrl(url, 'JSON');
    inspectData(data);
  }

  const createObjectURL = URL.createObjectURL;
  URL.createObjectURL = function(blob) {
    const url = createObjectURL.apply(this, arguments);
    if (blob instanceof Blob) {
      if (blob.type.startsWith('model/') || assetPath.test(blob.name || '')) {
        window.postMessage({ type: '3D_SNIFFER_DETECTED', url, mimeType: blob.type, filename: blob.name }, '*');
      } else if (blob.size >= 12 && (!blob.type || blob.type === 'application/octet-stream')) {
        blob.slice(0, 4).text().then(header => {
          if (header === 'glTF') window.postMessage({ type: '3D_SNIFFER_DETECTED', url, format: 'GLB' }, '*');
        }).catch(() => {});
      }
    }
    return url;
  };

  const originalFetch = window.fetch;
  window.fetch = async function(...args) {
    const response = await originalFetch.apply(this, args);
    try {
      if (!response.ok) return response;
      const mime = response.headers.get('content-type') || '';
      if (mime.includes('json') && Number(response.headers.get('content-length')) < 8000000) {
        response.clone().json().then(data => inspectResponse(response.url, data)).catch(() => {});
      } else if (mime.startsWith('model/') || assetPath.test(response.url)) {
        reportUrl(response.url, undefined, mime);
      } else if (mime.includes('octet-stream') && response.body) {
        // Read only the header of extensionless binary assets.
        const reader = response.clone().body.getReader();
        reader.read().then(({ value }) => {
          if (value && new DataView(value.buffer, value.byteOffset, value.byteLength).getUint32(0) === 0x676c5446) {
            reportUrl(response.url, 'GLB');
          }
        }).catch(() => {}).finally(() => reader.cancel().catch(() => {}));
      }
    } catch {}
    return response;
  };

  const send = XMLHttpRequest.prototype.send;
  XMLHttpRequest.prototype.send = function(...args) {
    this.addEventListener('load', function() {
      try {
        if (this.status < 200 || this.status >= 400) return;
        const mime = this.getResponseHeader('content-type') || '';
        if (this.responseType === 'json') inspectResponse(this.responseURL, this.response);
        else if (mime.includes('json') && this.responseText?.length < 8000000) {
          inspectResponse(this.responseURL, JSON.parse(this.responseText));
        } else if (this.responseType === 'arraybuffer' && this.response?.byteLength >= 4 &&
                   new DataView(this.response).getUint32(0) === 0x676c5446) {
          reportUrl(this.responseURL, 'GLB');
        }
      } catch {}
    }, { once: true });
    return send.apply(this, args);
  };
})();
