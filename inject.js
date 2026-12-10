/**
 * 3D Model Sniffer - In-Page Deep Interceptor & WebGL Canvas Ripper (v2.0)
 * Precision 3D Attribute Extraction:
 * - Hooks gl.bindBuffer, gl.bufferData, gl.vertexAttribPointer & gl.drawElements
 * - Accurately filters 3D Position Buffers (itemSize = 3) from 2D UV Buffers (itemSize = 2)
 * - Converts 0-indexed GPU buffers to strictly 1-indexed Wavefront OBJ
 * - Intercepts window.fetch & XMLHttpRequest for direct .glb/.obj asset URLs
 */
(function() {
  const MODEL_REGEX = /\.(glb|gltf|obj|mtl|fbx|stl|ply|usdz|usdc|usda|3mf|dae|splat|vrm|drc)(\?.*)?$/i;
  const URL_REGEX = /https?:\/\/[^\s"'<>]+\.(glb|gltf|obj|mtl|fbx|stl|ply|usdz|usdc|usda|3mf|dae|splat|vrm|drc)(\?[^\s"'<>]*)?/gi;
  const IMAGE_REGEX = /\.(png|jpe?g|webp|gif|svg|ico|bmp|tiff)(\?.*)?$/i;

  // 0. Three.js DevTools Hook Protocol
  // Three.js WebGLRenderer automatically registers itself with __THREE_DEVTOOLS__ if defined!
  window.__SNIFFER_THREE_SCENES__ = new Set();
  window.__SNIFFER_THREE_RENDERERS__ = new Set();
  window.__SNIFFER_THREE_SCENE__ = null;
  window.__SNIFFER_THREE_RENDERER__ = null;
  window.__SNIFFER_CAPTURED_DRAWS__ = [];
  window.__SNIFFER_ROBOT_POS__ = null;
  window.__SNIFFER_ROBOT_IDX__ = null;

  if (typeof window.__THREE_DEVTOOLS__ === 'undefined') {
    const devtools = new EventTarget();
    devtools.renderers = window.__SNIFFER_THREE_RENDERERS__;
    devtools.scenes = window.__SNIFFER_THREE_SCENES__;
    devtools.addEventListener('observe', (e) => {
      try {
        const item = e.detail;
        if (!item) return;
        if (item.isWebGLRenderer) {
          devtools.renderers.add(item);
          window.__SNIFFER_THREE_RENDERER__ = item;
          const origRender = item.render;
          if (origRender && !item._snifferHooked) {
            item._snifferHooked = true;
            item.render = function(scene, camera) {
              if (scene) {
                devtools.scenes.add(scene);
                window.__SNIFFER_THREE_SCENE__ = scene;
                window.__SNIFFER_THREE_CAMERA__ = camera;
              }
              return origRender.apply(this, arguments);
            };
          }
        } else if (item.isScene || item.isObject3D) {
          devtools.scenes.add(item);
          window.__SNIFFER_THREE_SCENE__ = item;
        }
      } catch (err) {}
    });
    window.__THREE_DEVTOOLS__ = devtools;
  }

  // Track Canvas WebGL Contexts
  window.__SNIFFER_CANVASES__ = new Set();
  const origGetContext = HTMLCanvasElement.prototype.getContext;
  HTMLCanvasElement.prototype.getContext = function(type, attributes) {
    const ctx = origGetContext.apply(this, arguments);
    if (ctx && (type === 'webgl' || type === 'webgl2' || type === 'experimental-webgl')) {
      window.__SNIFFER_CANVASES__.add(this);
      this._snifferGl = ctx;
      ctx._snifferCanvas = this;
    }
    return ctx;
  };

  function notifyModel(url, format, source, sizeBytes = 0) {
    if (!url || typeof url !== 'string') return;
    try {
      if (url.includes('model.json') || IMAGE_REGEX.test(url)) return;

      const cleanUrl = url.split('?')[0].split('#')[0];
      let detectedFormat = format;
      if (!detectedFormat) {
        const match = cleanUrl.match(MODEL_REGEX);
        detectedFormat = match ? match[1].toUpperCase() : '3D';
      }

      window.postMessage({
        type: '3D_SNIFFER_DETECTED',
        url: new URL(url, window.location.href).href,
        format: detectedFormat.toUpperCase(),
        sizeBytes,
        discoveredVia: source
      }, '*');
    } catch (e) {}
  }

  // 1. Hook WebGL State Machine for Guaranteed Geometry Extraction
  function hookWebGLBuffers() {
    const contexts = [window.WebGLRenderingContext, window.WebGL2RenderingContext];
    contexts.forEach(ctx => {
      if (!ctx || !ctx.prototype) return;

      // Track currently bound buffers
      const origBindBuffer = ctx.prototype.bindBuffer;
      ctx.prototype.bindBuffer = function(target, buffer) {
        if (target === this.ARRAY_BUFFER) {
          this._currentArrayBuffer = buffer;
        } else if (target === this.ELEMENT_ARRAY_BUFFER) {
          this._currentElementBuffer = buffer;
        }
        return origBindBuffer.apply(this, arguments);
      };

      // Intercept buffer allocations
      const origBufferData = ctx.prototype.bufferData;
      ctx.prototype.bufferData = function(target, data, usage) {
        try {
          const buf = (target === this.ARRAY_BUFFER) ? this._currentArrayBuffer : this._currentElementBuffer;
          if (buf && data) {
            if (target === this.ARRAY_BUFFER) {
              let f32 = null;
              if (data instanceof Float32Array) {
                f32 = data;
              } else if (data.buffer && data.byteLength) {
                f32 = new Float32Array(data.buffer, data.byteOffset || 0, data.byteLength / 4);
              }
              if (f32 && f32.length >= 12) {
                buf._floatData = f32;
              }
            } else if (target === this.ELEMENT_ARRAY_BUFFER) {
              let idx = null;
              if (data instanceof Uint32Array || data instanceof Uint16Array) {
                idx = data;
              } else if (data.buffer && data.byteLength) {
                idx = (data.byteLength % 4 === 0)
                  ? new Uint32Array(data.buffer, data.byteOffset || 0, data.byteLength / 4)
                  : new Uint16Array(data.buffer, data.byteOffset || 0, data.byteLength / 2);
              }
              if (idx && idx.length >= 6) {
                buf._indexData = idx;
              }
            }
          }
        } catch (e) {}
        return origBufferData.apply(this, arguments);
      };

      // Intercept buffer sub-data updates
      const origBufferSubData = ctx.prototype.bufferSubData;
      if (origBufferSubData) {
        ctx.prototype.bufferSubData = function(target, offset, data) {
          try {
            const buf = (target === this.ARRAY_BUFFER) ? this._currentArrayBuffer : this._currentElementBuffer;
            if (buf && data) {
              if (data instanceof Float32Array) {
                buf._floatData = data;
              } else if (data instanceof Uint16Array || data instanceof Uint32Array) {
                buf._indexData = data;
              }
            }
          } catch (e) {}
          return origBufferSubData.apply(this, arguments);
        };
      }

      // Track attribute bindings: Size === 3 distinguishes XYZ 3D Position from 2D UVs (size === 2)!
      const origVertexAttribPointer = ctx.prototype.vertexAttribPointer;
      ctx.prototype.vertexAttribPointer = function(index, size, type, normalized, stride, offset) {
        try {
          if (!this._attribMap) this._attribMap = {};
          this._attribMap[index] = {
            buffer: this._currentArrayBuffer,
            size: size,
            type: type,
            stride: stride || 0,
            offset: offset || 0
          };
        } catch (e) {}
        return origVertexAttribPointer.apply(this, arguments);
      };

      // Intercept WebGL textures (Captures model texture map bitmaps uploaded to GPU)
      const origTexImage2D = ctx.prototype.texImage2D;
      ctx.prototype.texImage2D = function() {
        try {
          for (let i = 0; i < arguments.length; i++) {
            const arg = arguments[i];
            if (arg && (arg instanceof HTMLImageElement || arg instanceof HTMLCanvasElement || (typeof ImageBitmap !== 'undefined' && arg instanceof ImageBitmap))) {
              const w = arg.width || arg.naturalWidth || 0;
              const h = arg.height || arg.naturalHeight || 0;
              if (w >= 128 && h >= 128) {
                const url = extractImageAsDataUrl(arg);
                if (url && !window.__SNIFFER_TEXTURE_URL__) {
                  window.__SNIFFER_TEXTURE_URL__ = url;
                }
              }
            }
          }
        } catch (e) {}
        return origTexImage2D.apply(this, arguments);
      };

      // Intercept draw calls to capture active mesh geometry
      const origDrawElements = ctx.prototype.drawElements;
      ctx.prototype.drawElements = function(mode, count, type, offset) {
        try {
          if (count > 500) {
            // Find 3D Position buffer (MUST have size === 3, NEVER 2D UV size === 2!)
            let posAttrib = null;
            if (this._attribMap) {
              if (this._attribMap[0] && this._attribMap[0].size === 3 && this._attribMap[0].buffer && this._attribMap[0].buffer._floatData) {
                posAttrib = this._attribMap[0];
              } else {
                for (const idx in this._attribMap) {
                  const a = this._attribMap[idx];
                  if (a && a.size === 3 && a.buffer && a.buffer._floatData) {
                    posAttrib = a;
                    break;
                  }
                }
              }
            }

            const idxBuf = this._currentElementBuffer;
            const idxData = idxBuf ? idxBuf._indexData : null;

            if (posAttrib && posAttrib.buffer && posAttrib.buffer._floatData && idxData && idxData.length >= count) {
              const rawF32 = posAttrib.buffer._floatData;
              const stride = posAttrib.stride || 0;
              const bOffset = posAttrib.offset || 0;

              let cleanPos = null;
              if (stride === 0 || stride === 12) {
                cleanPos = rawF32;
              } else if (stride > 12) {
                const step = stride / 4;
                const start = bOffset / 4;
                const extracted = [];
                for (let i = start; i < rawF32.length; i += step) {
                  extracted.push(rawF32[i], rawF32[i + 1], rawF32[i + 2]);
                }
                cleanPos = new Float32Array(extracted);
              }

              if (cleanPos && cleanPos.length >= 30) {
                const vertCount = cleanPos.length / 3;
                let maxIdx = 0;
                for (let i = 0; i < Math.min(count, idxData.length); i++) {
                  if (idxData[i] > maxIdx) maxIdx = idxData[i];
                }

                // Mathematical bounds check: index buffer MUST NOT exceed vertex count!
                // This eliminates the 2D UV buffer mapping bug forever!
                if (maxIdx < vertCount) {
                  const faceCount = Math.round(count / 3);
                  const exists = window.__SNIFFER_CAPTURED_DRAWS__.some(d => d.vertCount === vertCount && d.faceCount === faceCount);
                  if (!exists) {
                    window.__SNIFFER_CAPTURED_DRAWS__.push({
                      pos: cleanPos,
                      idx: idxData.slice(0, count),
                      vertCount,
                      faceCount
                    });

                    if (!window.__SNIFFER_ROBOT_POS__ || cleanPos.length > window.__SNIFFER_ROBOT_POS__.length) {
                      window.__SNIFFER_ROBOT_POS__ = cleanPos;
                      window.__SNIFFER_ROBOT_IDX__ = idxData.slice(0, count);
                    }
                  }
                }
              }
            }
          }
        } catch (e) {}
        return origDrawElements.apply(this, arguments);
      };
    });
  }
  hookWebGLBuffers();

  // Helper: Verify if an object is a real Three.js Scene/Mesh/Group (Strictly excludes DOM Nodes)
  function isThreeObject(obj) {
    if (!obj || typeof obj !== 'object') return false;
    if (obj instanceof Element || obj.nodeType || typeof obj.appendChild === 'function') return false;
    return Boolean(
      obj.isObject3D ||
      obj.isScene ||
      obj.isMesh ||
      obj.isGroup ||
      (typeof obj.traverse === 'function' && obj.uuid && (obj.position || obj.geometry || Array.isArray(obj.children)))
    );
  }

  // Helper: Deep inspection of a React Fiber node for Three.js objects
  function extractThreeFromFiberNode(fiber, candidateScenes) {
    if (!fiber) return;

    function test(val) {
      if (!val || typeof val !== 'object') return;
      if (isThreeObject(val)) {
        let root = val;
        while (root.parent && isThreeObject(root.parent)) root = root.parent;
        if (!candidateScenes.includes(root)) candidateScenes.push(root);
        return;
      }
      if (isThreeObject(val.scene)) test(val.scene);
      if (isThreeObject(val.current)) test(val.current);
      if (isThreeObject(val.model)) test(val.model);
      if (isThreeObject(val.object)) test(val.object);
      if (val.gltf && isThreeObject(val.gltf.scene)) test(val.gltf.scene);
      if (val.state && isThreeObject(val.state.scene)) test(val.state.scene);
    }

    try { test(fiber.stateNode); } catch (e) {}
    try {
      if (fiber.memoizedProps) {
        test(fiber.memoizedProps);
        for (const k of Object.keys(fiber.memoizedProps)) {
          test(fiber.memoizedProps[k]);
        }
      }
    } catch (e) {}
    try {
      let hook = fiber.memoizedState;
      let hookSafety = 0;
      while (hook && typeof hook === 'object' && hookSafety < 50) {
        test(hook.memoizedState);
        if (hook.baseState) test(hook.baseState);
        hook = hook.next;
        hookSafety++;
      }
    } catch (e) {}
  }

  // Get all canvases including Shadow DOM
  function getAllCanvases(root = document) {
    let list = Array.from(root.querySelectorAll('canvas'));
    try {
      const allEls = root.querySelectorAll('*');
      for (const el of allEls) {
        if (el.shadowRoot) {
          list = list.concat(getAllCanvases(el.shadowRoot));
        }
      }
    } catch (e) {}
    return list;
  }

  // 2. Locate Three.js Scene Graph on page and select the HIGHEST-POLY Scene (Robot Model)
  function findThreeScene() {
    const candidateScenes = [];

    // 1. Direct Three.js scenes captured via __THREE_DEVTOOLS__ or renderer hook
    if (window.__SNIFFER_THREE_SCENE__ && isThreeObject(window.__SNIFFER_THREE_SCENE__)) {
      candidateScenes.push(window.__SNIFFER_THREE_SCENE__);
    }
    if (window.__SNIFFER_THREE_SCENES__) {
      for (const s of window.__SNIFFER_THREE_SCENES__) {
        if (isThreeObject(s) && !candidateScenes.includes(s)) candidateScenes.push(s);
      }
    }

    // 2. Canvases on page (including Shadow DOM & tracked contexts)
    const canvases = getAllCanvases();
    if (window.__SNIFFER_CANVASES__) {
      for (const c of window.__SNIFFER_CANVASES__) {
        if (!canvases.includes(c)) canvases.push(c);
      }
    }

    for (const canvas of canvases) {
      if (canvas.__r3f) {
        try {
          const r3f = canvas.__r3f;
          const r3fCands = [
            (typeof r3f.getState === 'function' ? r3f.getState()?.scene : null),
            r3f.store?.getState?.()?.scene,
            r3f.root?.getState?.()?.scene,
            r3f.scene,
            r3f.root?.current?.child?.stateNode
          ];
          r3fCands.forEach(cand => {
            if (cand && isThreeObject(cand)) {
              let r = cand;
              while (r.parent && isThreeObject(r.parent)) r = r.parent;
              if (!candidateScenes.includes(r)) candidateScenes.push(r);
            }
          });
        } catch (e) {}
      }

      // React Fiber traversal: up to ancestors and down component subtrees
      const fiberKeys = Object.keys(canvas).filter(k => k.startsWith('__reactFiber$') || k.startsWith('__reactInternalInstance$'));
      for (const fk of fiberKeys) {
        let curr = canvas[fk];
        let depth = 0;
        while (curr && depth < 20) {
          extractThreeFromFiberNode(curr, candidateScenes);
          const queue = [curr.child];
          let visited = 0;
          while (queue.length > 0 && visited < 100) {
            const node = queue.shift();
            visited++;
            if (!node) continue;
            extractThreeFromFiberNode(node, candidateScenes);
            if (node.child) queue.push(node.child);
            if (node.sibling) queue.push(node.sibling);
          }
          curr = curr.return;
          depth++;
        }
      }
    }

    // 3. Window Globals
    const globalNames = ['scene', 'threeScene', '__THREE__', 'viewer', 'app', 'editor', 'three'];
    for (const name of globalNames) {
      if (window[name]) {
        let g = window[name];
        if (g.scene && isThreeObject(g.scene)) g = g.scene;
        if (isThreeObject(g)) {
          let r = g;
          while (r.parent && isThreeObject(r.parent)) r = r.parent;
          if (!candidateScenes.includes(r)) candidateScenes.push(r);
        }
      }
    }

    // 4. Rank candidates by TOTAL vertex count to guarantee selecting the robot model
    let bestScene = null;
    let maxVerts = 0;

    for (const s of candidateScenes) {
      if (typeof s.traverse !== 'function') continue;
      let count = 0;
      try {
        s.traverse((node) => {
          if ((node.isMesh || node.geometry) && node.geometry) {
            const p = node.geometry.getAttribute ? node.geometry.getAttribute('position') : node.geometry.attributes?.position;
            if (p && p.count && p.count > 10) {
              count += p.count;
            }
          }
        });
      } catch (e) {}
      if (count > maxVerts) {
        maxVerts = count;
        bestScene = s;
      }
    }

    return bestScene || (candidateScenes.length > 0 ? candidateScenes[0] : null);
  }

  function extractImageAsDataUrl(img) {
    if (!img) return null;
    try {
      if (typeof img === 'string') {
        if (img.startsWith('data:image/')) return img;
      }
      if (img instanceof HTMLImageElement && img.src && img.src.startsWith('data:image/')) {
        return img.src;
      }

      const w = img.width || img.naturalWidth || 1024;
      const h = img.height || img.naturalHeight || 1024;
      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d');

      // Check if raw DataTexture buffer
      if (img.data && (img.data instanceof Uint8Array || img.data instanceof Uint8ClampedArray)) {
        const imgData = new ImageData(new Uint8ClampedArray(img.data), w, h);
        ctx.putImageData(imgData, 0, 0);
        return canvas.toDataURL('image/png');
      }

      ctx.drawImage(img, 0, 0, w, h);
      return canvas.toDataURL('image/png');
    } catch (e) {
      return null;
    }
  }

  // 3. Extract complete 3D geometry with Textures & UVs (Filters out shadow/ground quads and duplicate ghost meshes!)
  function extractThreeSceneGeometry() {
    const targetScene = findThreeScene();

    if (targetScene && targetScene.traverse) {
      let combinedVerts = [];
      let combinedUvs = [];
      let combinedFaces = [];
      let vertOffset = 0;
      let textureDataUrl = null;
      let bestTextureScore = 0;

      try {
        if (typeof targetScene.updateMatrixWorld === 'function') {
          targetScene.updateMatrixWorld(true);
        }
      } catch (e) {}

      // Helper: get texture map from material properties or shader uniforms
      function getMeshTexture(m) {
        if (!m) return null;
        for (const key of ['map', 'baseColorTexture', 'albedoMap', 'colorMap', 'diffuseMap', 'emissiveMap', 'roughnessMap']) {
          if (m[key]) return m[key];
        }
        if (m.uniforms) {
          for (const key of ['map', 'diffuse', 'tDiffuse', 'baseColor', 'colorMap', 'tBaseColor']) {
            if (m.uniforms[key] && m.uniforms[key].value) return m.uniforms[key].value;
          }
        }
        return null;
      }

      // 1. Gather all candidate meshes with strict visibility & name filters
      const candidateMeshes = [];
      targetScene.traverse((node) => {
        if (node.isLight || node.isCamera || node.isHelper) return;
        if (!node.isMesh && !node.geometry) return;

        // Check hierarchical visibility
        let isVis = true;
        let p = node;
        while (p) {
          if (p.visible === false) { isVis = false; break; }
          p = p.parent;
        }
        if (!isVis) return;

        // Check material visibility (skip depth pre-passes and hidden wireframes)
        if (node.isShadowMesh) return;
        if (node.material) {
          const mats = Array.isArray(node.material) ? node.material : [node.material];
          const isPass = mats.some(m => m && (
            m.isMeshDepthMaterial ||
            m.isMeshDistanceMaterial ||
            m.isShadowMaterial ||
            m.type === 'MeshDepthMaterial' ||
            m.type === 'MeshDistanceMaterial' ||
            m.type === 'ShadowMaterial' ||
            m.visible === false ||
            m.colorWrite === false ||
            m.opacity === 0
          ));
          if (isPass) return;
        }

        const geom = node.geometry;
        const posAttr = geom.getAttribute ? geom.getAttribute('position') : (geom.attributes ? geom.attributes.position : null);
        if (!posAttr || !posAttr.count || posAttr.count < 10) return;

        const vCount = posAttr.count;
        const nodeName = (node.name || '').toLowerCase();
        // Skip shadow sheets, ground planes, floor grids, base pedestals, outlines
        if (
          vCount <= 4 ||
          nodeName.includes('shadow') ||
          nodeName.includes('ground') ||
          nodeName.includes('floor') ||
          nodeName.includes('grid') ||
          nodeName.includes('plane') ||
          nodeName.includes('sheet') ||
          nodeName.includes('plate') ||
          nodeName.includes('base') ||
          nodeName.includes('pedestal') ||
          nodeName.includes('disc') ||
          nodeName.includes('backdrop') ||
          nodeName.includes('stage') ||
          nodeName.includes('outline') ||
          nodeName.includes('wireframe') ||
          nodeName.includes('depth') ||
          nodeName.includes('occlusion') ||
          nodeName.includes('collider')
        ) {
          return;
        }

        // Flatness check: Skip horizontal 2D ground/shadow planes
        try {
          if (!geom.boundingBox && typeof geom.computeBoundingBox === 'function') {
            geom.computeBoundingBox();
          }
          if (geom.boundingBox) {
            const bb = geom.boundingBox;
            const dy = bb.max.y - bb.min.y;
            const maxH = Math.max(bb.max.x - bb.min.x, bb.max.z - bb.min.z);
            if (maxH > 0.5 && (dy / maxH) < 0.01 && vCount < 2000) {
              return; // Flat ground sheet
            }
          }
        } catch (e) {}

        candidateMeshes.push(node);
      });

      // Calculate quality score for a mesh
      function getMeshScore(node) {
        const geom = node.geometry;
        let score = 0;
        const uv = geom.getAttribute ? geom.getAttribute('uv') : (geom.attributes ? geom.attributes.uv : null);
        if (uv && uv.count > 0) score += 100;
        if (node.material) {
          const mats = Array.isArray(node.material) ? node.material : [node.material];
          for (const m of mats) {
            if (getMeshTexture(m)) { score += 200; break; }
          }
        }
        if (node.isSkinnedMesh) score += 20;
        return score;
      }

      // 2. Deduplicate coincident / overlapping meshes (eliminates Z-fighting ghost meshes!)
      const validMeshes = [];
      for (let i = 0; i < candidateMeshes.length; i++) {
        const meshA = candidateMeshes[i];
        const posA = meshA.geometry.getAttribute ? meshA.geometry.getAttribute('position') : meshA.geometry.attributes.position;
        const countA = posA.count;
        const scoreA = getMeshScore(meshA);

        let isDup = false;
        for (let j = 0; j < validMeshes.length; j++) {
          const meshB = validMeshes[j];
          const posB = meshB.geometry.getAttribute ? meshB.geometry.getAttribute('position') : meshB.geometry.attributes.position;
          const countB = posB.count;
          const scoreB = getMeshScore(meshB);

          // Coincident duplicate check: similar vertex count OR matching bounding boxes
          let isCoincident = (Math.abs(countA - countB) < 50);
          if (!isCoincident) {
            try {
              if (!meshA.geometry.boundingBox && meshA.geometry.computeBoundingBox) meshA.geometry.computeBoundingBox();
              if (!meshB.geometry.boundingBox && meshB.geometry.computeBoundingBox) meshB.geometry.computeBoundingBox();
              if (meshA.geometry.boundingBox && meshB.geometry.boundingBox) {
                const bbA = meshA.geometry.boundingBox;
                const bbB = meshB.geometry.boundingBox;
                const diff = Math.abs(bbA.min.x - bbB.min.x) + Math.abs(bbA.min.y - bbB.min.y) + Math.abs(bbA.min.z - bbB.min.z) +
                             Math.abs(bbA.max.x - bbB.max.x) + Math.abs(bbA.max.y - bbB.max.y) + Math.abs(bbA.max.z - bbB.max.z);
                if (diff < 0.05) isCoincident = true;
              }
            } catch (e) {}
          }

          if (isCoincident) {
            if (scoreA > scoreB) {
              validMeshes[j] = meshA; // Replace inferior ghost mesh with textured/superior mesh
              isDup = true;
              break;
            } else {
              isDup = true; // Drop duplicate
              break;
            }
          }
        }

        if (!isDup) {
          validMeshes.push(meshA);
        }
      }

      // 3. Extract vertices, UVs, and highest-resolution texture map from valid meshes
      for (const node of validMeshes) {
        const geom = node.geometry;
        const posAttr = geom.getAttribute ? geom.getAttribute('position') : (geom.attributes ? geom.attributes.position : null);
        if (!posAttr || !posAttr.count) continue;
        const vCount = posAttr.count;

        // Extract Texture Map from material (handles Three.js r128 to r160+)
        if (node.material) {
          const mats = Array.isArray(node.material) ? node.material : [node.material];
          for (const m of mats) {
            if (!m) continue;
            for (const key of ['map', 'baseColorTexture', 'albedoMap', 'colorMap', 'diffuseMap', 'emissiveMap', 'roughnessMap']) {
              const tex = m[key] || (m.uniforms && m.uniforms[key] && m.uniforms[key].value);
              if (tex) {
                const imgObj = tex.image || (tex.source && tex.source.data);
                if (imgObj) {
                  const w = imgObj.width || imgObj.naturalWidth || (imgObj.data ? imgObj.data.width : 0) || 512;
                  const h = imgObj.height || imgObj.naturalHeight || (imgObj.data ? imgObj.data.height : 0) || 512;
                  const score = (key === 'map' || key === 'baseColorTexture' || key === 'albedoMap') ? (w * h * 2) : (w * h);
                  if (score > bestTextureScore) {
                    const url = extractImageAsDataUrl(imgObj);
                    if (url) {
                      bestTextureScore = score;
                      textureDataUrl = url;
                    }
                  }
                }
              }
            }
          }
        }

        const m = (node.matrixWorld && node.matrixWorld.elements) ? node.matrixWorld.elements : null;

        let tempVec = null;
        if (node.isSkinnedMesh && typeof node.boneTransform === 'function' && node.skeleton) {
          try {
            const V3 = node.position ? node.position.constructor : (window.THREE ? window.THREE.Vector3 : null);
            if (V3) tempVec = new V3();
          } catch (e) {}
        }

        const uvAttr = geom.getAttribute ? geom.getAttribute('uv') : (geom.attributes ? geom.attributes.uv : null);

        // Precision extraction: handles standard BufferAttribute, InterleavedBufferAttribute, and SkinnedMesh
        for (let i = 0; i < vCount; i++) {
          let x = 0, y = 0, z = 0;
          if (typeof posAttr.getX === 'function') {
            x = posAttr.getX(i);
            y = posAttr.getY(i);
            z = posAttr.getZ(i);
          } else if (posAttr.array) {
            x = posAttr.array[i * 3];
            y = posAttr.array[i * 3 + 1];
            z = posAttr.array[i * 3 + 2];
          }

          if (tempVec) {
            try {
              node.boneTransform(i, tempVec);
              if (Number.isFinite(tempVec.x) && Number.isFinite(tempVec.y) && Number.isFinite(tempVec.z)) {
                x = tempVec.x; y = tempVec.y; z = tempVec.z;
              }
            } catch (e) {}
          }

          if (m && m.length >= 16) {
            const nx = m[0] * x + m[4] * y + m[8] * z + m[12];
            const ny = m[1] * x + m[5] * y + m[9] * z + m[13];
            const nz = m[2] * x + m[6] * y + m[10] * z + m[14];
            if (Number.isFinite(nx) && Number.isFinite(ny) && Number.isFinite(nz)) {
              x = nx; y = ny; z = nz;
            }
          }

          combinedVerts.push(
            Number.isFinite(x) ? x : 0,
            Number.isFinite(y) ? y : 0,
            Number.isFinite(z) ? z : 0
          );

          // Extract UV coordinates (Texture mapping)
          let u = 0, v = 0;
          if (uvAttr) {
            if (typeof uvAttr.getX === 'function') {
              u = uvAttr.getX(i);
              v = uvAttr.getY(i);
            } else if (uvAttr.array) {
              u = uvAttr.array[i * 2];
              v = uvAttr.array[i * 2 + 1];
            }

            // Handle quantized/normalized integer attributes (e.g. KHR_mesh_quantization Uint16)
            if (uvAttr.normalized) {
              if (uvAttr.array instanceof Uint16Array) {
                u = u / 65535.0; v = v / 65535.0;
              } else if (uvAttr.array instanceof Int16Array) {
                u = (u + 32768.0) / 65535.0; v = (v + 32768.0) / 65535.0;
              } else if (uvAttr.array instanceof Uint8Array) {
                u = u / 255.0; v = v / 255.0;
              } else if (uvAttr.array instanceof Int8Array) {
                u = (u + 128.0) / 255.0; v = (v + 128.0) / 255.0;
              }
            } else if (Math.abs(u) > 100 || Math.abs(v) > 100) {
              if (Math.abs(u) <= 65535 && Math.abs(v) <= 65535) {
                u = u / 65535.0; v = v / 65535.0;
              } else if (Math.abs(u) <= 255 && Math.abs(v) <= 255) {
                u = u / 255.0; v = v / 255.0;
              }
            }
          }
          combinedUvs.push(Number.isFinite(u) ? u : 0, Number.isFinite(v) ? v : 0);
        }

        // Indices / Faces (1-based for Wavefront OBJ!)
        const indexAttr = geom.getIndex ? geom.getIndex() : geom.index;
        if (indexAttr) {
          const idxCount = indexAttr.count || indexAttr.length || 0;
          function getIdx(n) {
            if (typeof indexAttr.getX === 'function') return indexAttr.getX(n);
            if (indexAttr.array) return indexAttr.array[n];
            return indexAttr[n];
          }
          if (idxCount > 0) {
            for (let i = 0; i < idxCount; i += 3) {
              const i1 = getIdx(i), i2 = getIdx(i + 1), i3 = getIdx(i + 2);
              if (Number.isFinite(i1) && Number.isFinite(i2) && Number.isFinite(i3)) {
                if (i1 >= 0 && i1 < vCount && i2 >= 0 && i2 < vCount && i3 >= 0 && i3 < vCount) {
                  combinedFaces.push(i1 + 1 + vertOffset, i2 + 1 + vertOffset, i3 + 1 + vertOffset);
                }
              }
            }
          }
        } else {
          for (let i = 0; i < vCount; i += 3) {
            combinedFaces.push(
              i + 1 + vertOffset,
              i + 2 + vertOffset,
              i + 3 + vertOffset
            );
          }
        }

        vertOffset += vCount;
      }

      if (!textureDataUrl && window.__SNIFFER_TEXTURE_URL__) {
        textureDataUrl = window.__SNIFFER_TEXTURE_URL__;
      }

      // If scene had meshes with 3D vertices, return them!
      if (combinedVerts.length >= 30) {
        return {
          success: true,
          verts: combinedVerts,
          uvs: combinedUvs,
          faces: combinedFaces,
          textureDataUrl,
          vertsCount: Math.round(combinedVerts.length / 3),
          facesCount: Math.round(combinedFaces.length / 3),
          source: 'Three.js Scene Graph'
        };
      }
    }

    // Fallback: WebGL Draw-Call Captured Buffers (Merges all multi-submesh draw calls)
    if (window.__SNIFFER_CAPTURED_DRAWS__ && window.__SNIFFER_CAPTURED_DRAWS__.length > 0) {
      let combinedPos = [];
      let combinedFaces = [];
      let vOffset = 0;
      for (const draw of window.__SNIFFER_CAPTURED_DRAWS__) {
        for (let i = 0; i < draw.pos.length; i++) combinedPos.push(draw.pos[i]);
        for (let i = 0; i < draw.idx.length; i += 3) {
          combinedFaces.push(draw.idx[i] + 1 + vOffset, draw.idx[i + 1] + 1 + vOffset, draw.idx[i + 2] + 1 + vOffset);
        }
        vOffset += draw.vertCount;
      }
      return {
        success: true,
        verts: combinedPos,
        faces: combinedFaces,
        source: 'WebGL GPU Draw Calls'
      };
    } else if (window.__SNIFFER_ROBOT_POS__ && window.__SNIFFER_ROBOT_POS__.length > 100) {
      const pos = Array.from(window.__SNIFFER_ROBOT_POS__);
      const idx = window.__SNIFFER_ROBOT_IDX__ ? Array.from(window.__SNIFFER_ROBOT_IDX__) : [];
      const faces1 = [];
      for (let i = 0; i < idx.length; i += 3) faces1.push(idx[i] + 1, idx[i + 1] + 1, idx[i + 2] + 1);
      return {
        success: true,
        verts: pos,
        faces: faces1,
        source: 'WebGL GPU Buffer'
      };
    }

    return null;
  }

  // 4. Generate Wavefront OBJ text from 3D geometry with UV texture coordinates
  function serializeToOBJ(geom, modelName = 'Meshy_Robot') {
    const rawVerts = geom.verts || [];
    const rawUvs = geom.uvs || [];
    const faces = geom.faces || [];
    const hasUvs = rawUvs.length >= 2;

    const cleanVerts = [];
    for (let i = 0; i < rawVerts.length; i += 3) {
      let x = rawVerts[i], y = rawVerts[i + 1], z = rawVerts[i + 2];
      if (Number.isFinite(x) && Number.isFinite(y) && Number.isFinite(z)) {
        cleanVerts.push(x, y, z);
      } else {
        cleanVerts.push(0, 0, 0);
      }
    }

    const vTotal = cleanVerts.length / 3;
    const fTotal = faces ? faces.length / 3 : 0;

    let minX = Infinity, minY = Infinity, minZ = Infinity;
    let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;

    for (let i = 0; i < cleanVerts.length; i += 3) {
      const x = cleanVerts[i], y = cleanVerts[i + 1], z = cleanVerts[i + 2];
      if (x < minX) minX = x; if (x > maxX) maxX = x;
      if (y < minY) minY = y; if (y > maxY) maxY = y;
      if (z < minZ) minZ = z; if (z > maxZ) maxZ = z;
    }

    const spanX = maxX - minX, spanY = maxY - minY, spanZ = maxZ - minZ;
    let maxSpan = Math.max(spanX, spanY, spanZ);
    if (!Number.isFinite(maxSpan) || maxSpan <= 0) maxSpan = 1.0;
    const scale = (maxSpan > 500 || maxSpan < 0.01) ? (2.0 / maxSpan) : 1.0;

    const chunks = [];
    let chunk = `# 3D Model Sniffer - GPU Canvas Rip\n# Model: ${modelName}\n# ExtractedVia: ${geom.source || 'GPU'}\n# Vertices: ${vTotal}\n# Triangles: ${fTotal}\n`;

    if (geom.textureDataUrl) {
      chunk += `mtllib ${modelName}.mtl\nusemtl material_0\n`;
    }

    for (let i = 0; i < cleanVerts.length; i += 3) {
      const vx = cleanVerts[i] * scale;
      const vy = cleanVerts[i + 1] * scale;
      const vz = cleanVerts[i + 2] * scale;
      chunk += `v ${vx.toFixed(5)} ${vy.toFixed(5)} ${vz.toFixed(5)}\n`;
      if (i % 30000 === 0) {
        chunks.push(chunk);
        chunk = '';
      }
    }

    if (hasUvs) {
      for (let i = 0; i < rawUvs.length; i += 2) {
        const u = rawUvs[i];
        const v = rawUvs[i + 1];
        chunk += `vt ${Number.isFinite(u) ? u.toFixed(5) : '0.00000'} ${Number.isFinite(v) ? v.toFixed(5) : '0.00000'}\n`;
        if (i % 30000 === 0) {
          chunks.push(chunk);
          chunk = '';
        }
      }
    }

    const maxV = vTotal;
    if (faces && faces.length > 0) {
      for (let i = 0; i < faces.length; i += 3) {
        const f1 = faces[i], f2 = faces[i + 1], f3 = faces[i + 2];
        if (
          Number.isInteger(f1) && f1 >= 1 && f1 <= maxV &&
          Number.isInteger(f2) && f2 >= 1 && f2 <= maxV &&
          Number.isInteger(f3) && f3 >= 1 && f3 <= maxV
        ) {
          if (hasUvs) {
            chunk += `f ${f1}/${f1} ${f2}/${f2} ${f3}/${f3}\n`;
          } else {
            chunk += `f ${f1} ${f2} ${f3}\n`;
          }
          if (i % 30000 === 0) {
            chunks.push(chunk);
            chunk = '';
          }
        }
      }
    } else {
      for (let i = 1; i <= maxV; i += 3) {
        if (i + 2 <= maxV) {
          chunk += `f ${i} ${i + 1} ${i + 2}\n`;
          if (i % 30000 === 0) {
            chunks.push(chunk);
            chunk = '';
          }
        }
      }
    }
    chunks.push(chunk);
    return chunks.join('');
  }

  // 5. Canvas Rip Event Listener
  window.addEventListener('message', (event) => {
    if (event.data && event.data.type === 'TRIGGER_CANVAS_RIP') {
      const geom = extractThreeSceneGeometry();
      if (geom && geom.verts && geom.verts.length > 300) {
        const objContent = serializeToOBJ(geom, 'Meshy_Robot');
        const blob = new Blob([objContent], { type: 'text/plain' });
        const blobUrl = URL.createObjectURL(blob);
        const fileName = `Meshy_Robot_${Date.now()}.obj`;

        // Direct browser file download
        const dlLink = document.createElement('a');
        dlLink.href = blobUrl;
        dlLink.download = fileName;
        document.body.appendChild(dlLink);
        dlLink.click();
        dlLink.remove();

        // Broadcast model discovered
        window.postMessage({
          type: '3D_SNIFFER_DETECTED',
          url: blobUrl,
          objText: objContent,
          textureDataUrl: geom.textureDataUrl || null,
          format: 'OBJ',
          filename: fileName,
          sizeBytes: blob.size,
          discoveredVia: '⚡ WebGL Canvas GPU Rip'
        }, '*');

        // Broadcast success to inspector
        window.postMessage({
          type: 'CANVAS_RIP_RESULT',
          success: true,
          vertsCount: Math.round(geom.verts.length / 3),
          facesCount: geom.faces ? Math.round(geom.faces.length / 3) : 0,
          blobUrl,
          objText: objContent,
          textureDataUrl: geom.textureDataUrl || null,
          filename: fileName
        }, '*');
      } else {
        window.postMessage({
          type: 'CANVAS_RIP_RESULT',
          success: false,
          error: 'Active 3D geometry not yet captured. Please rotate the model on screen and retry.'
        }, '*');
      }
    }
  });

  // 6. Hook window.fetch
  const originalFetch = window.fetch;
  window.fetch = async function(...args) {
    const input = args[0];
    let reqUrl = typeof input === 'string' ? input : (input instanceof Request ? input.url : '');

    if (reqUrl.match(MODEL_REGEX) && !reqUrl.includes('model.json') && !IMAGE_REGEX.test(reqUrl)) {
      notifyModel(reqUrl, null, 'Fetch Request URL');
    }

    const response = await originalFetch.apply(this, args);

    try {
      if (response && response.url && response.url.match(MODEL_REGEX) && !response.url.includes('model.json') && !IMAGE_REGEX.test(response.url)) {
        notifyModel(response.url, null, 'Fetch Response URL');
      }
      const ct = response.headers ? response.headers.get('content-type') : '';
      if (ct && ct.includes('application/json')) {
        response.clone().json().then(data => {
          scanJsonObject(data);
        }).catch(() => {});
      }
    } catch (e) {}

    return response;
  };

  // 7. Hook XMLHttpRequest
  const origXhrOpen = XMLHttpRequest.prototype.open;
  const origXhrSend = XMLHttpRequest.prototype.send;
  XMLHttpRequest.prototype.open = function(method, url, ...rest) {
    this._snifferUrl = url;
    return origXhrOpen.call(this, method, url, ...rest);
  };
  XMLHttpRequest.prototype.send = function(...args) {
    this.addEventListener('load', function() {
      try {
        const url = this._snifferUrl;
        if (url && typeof url === 'string') {
          if (url.match(MODEL_REGEX) && !url.includes('model.json') && !IMAGE_REGEX.test(url)) {
            notifyModel(url, null, 'XHR Request');
          }
        }
        const ct = this.getResponseHeader('content-type') || '';
        if (ct.includes('application/json') && this.responseText) {
          try {
            const data = JSON.parse(this.responseText);
            scanJsonObject(data);
          } catch (e) {}
        }
      } catch (e) {}
    });
    return origXhrSend.apply(this, args);
  };

  // Recursive deep JSON scanner for 3D model URLs
  function scanJsonObject(obj, depth = 0) {
    if (!obj || depth > 8) return;
    if (typeof obj === 'string') {
      if (obj.includes('model.json') || IMAGE_REGEX.test(obj)) return;
      const m = obj.match(URL_REGEX);
      if (m) {
        m.forEach(u => {
          if (!u.includes('model.json') && !IMAGE_REGEX.test(u)) notifyModel(u, null, 'API Task Response');
        });
      }
      return;
    }
    if (Array.isArray(obj)) {
      obj.forEach(it => scanJsonObject(it, depth + 1));
      return;
    }
    if (typeof obj === 'object') {
      for (const k of Object.keys(obj)) {
        const val = obj[k];
        if (typeof val === 'string') {
          if (val.includes('model.json') || IMAGE_REGEX.test(val)) continue;
          const lk = k.toLowerCase();
          if (['glb', 'gltf', 'obj', 'fbx', 'stl', 'usdz'].includes(lk)) {
            notifyModel(val, lk.toUpperCase(), `API Response (${k})`);
          } else {
            const m = val.match(URL_REGEX);
            if (m) {
              m.forEach(u => {
                if (!u.includes('model.json') && !IMAGE_REGEX.test(u)) notifyModel(u, null, `API Response (${k})`);
              });
            }
          }
        } else {
          scanJsonObject(val, depth + 1);
        }
      }
    }
  }

  // Hook Response.prototype.json
  const origJson = Response.prototype.json;
  Response.prototype.json = async function() {
    const data = await origJson.apply(this, arguments);
    try { scanJsonObject(data); } catch (e) {}
    return data;
  };

  // 8. Auto-scan Next.js state & LocalStorage on page load
  function scanPageStorage() {
    try {
      if (window.__NEXT_DATA__) {
        scanJsonObject(window.__NEXT_DATA__);
      }
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i);
        const val = localStorage.getItem(k);
        if (val && typeof val === 'string' && (val.includes('.glb') || val.includes('.obj') || val.includes('assets.meshy.ai'))) {
          try {
            scanJsonObject(JSON.parse(val));
          } catch (e) {}
        }
      }
    } catch (e) {}
  }

  scanPageStorage();
  setTimeout(scanPageStorage, 1500);
  setTimeout(scanPageStorage, 4000);
})();
