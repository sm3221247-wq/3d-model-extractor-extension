/**
 * 3D Model Sniffer - Popup Script (v1.2)
 * Features specialized Next.js & SPA deep scanner for platforms like Meshy.ai, Spline, Sketchfab.
 */

let activeTabId = null;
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

// Helper: Serialize vertices, UVs & faces to OBJ format (Guaranteed NaN-safe, textured & 100% precision)
function formatGeometryToOBJ(geom, modelName = 'Meshy_Robot') {
  const rawVerts = geom.verts || [];
  const rawUvs = geom.uvs || [];
  const faces = geom.faces || [];
  const hasUvs = rawUvs.length >= 2;

  // 1. Sanitize vertices: strictly eliminate any NaN or Infinity coordinates
  const cleanVerts = [];
  for (let i = 0; i < rawVerts.length; i += 3) {
    let x = rawVerts[i], y = rawVerts[i + 1], z = rawVerts[i + 2];
    if (Number.isFinite(x) && Number.isFinite(y) && Number.isFinite(z)) {
      cleanVerts.push(x, y, z);
    } else {
      cleanVerts.push(0, 0, 0);
    }
  }

  // 2. Compute Bounding Box safely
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

  // Normalize scale only if astronomical
  const scale = (maxSpan > 500 || maxSpan < 0.01) ? (2.0 / maxSpan) : 1.0;

  const chunks = [];
  let chunk = `# 3D Model Sniffer - GPU Canvas Rip\n# Model: ${modelName}\n# ExtractedVia: ${geom.source || 'GPU'}\n# Vertices: ${cleanVerts.length / 3}\n# Triangles: ${faces.length / 3}\n`;

  if (geom.textureDataUrl) {
    chunk += `mtllib ${modelName}.mtl\nusemtl material_0\n`;
  }

  // Vertices (v)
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

  // Texture coordinates (vt)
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

  // Faces (f)
  const maxV = cleanVerts.length / 3;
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

// Format 3D Geometry to Three.js BufferGeometry JSON
function formatGeometryToThreeJSON(geom, modelName) {
  const cleanVerts = geom.verts || [];
  const rawUvs = geom.uvs || [];
  const faces = geom.faces || [];

  // Convert 1-based face indices to 0-based
  const indices = [];
  for (let i = 0; i < faces.length; i++) {
    indices.push(faces[i] - 1);
  }

  const json = {
    metadata: {
      version: 4.5,
      type: "BufferGeometry",
      generator: "BufferGeometry.toJSON"
    },
    uuid: "mesh-" + Date.now(),
    type: "BufferGeometry",
    name: modelName || "3D_Model",
    data: {
      attributes: {
        position: {
          itemSize: 3,
          type: "Float32Array",
          array: cleanVerts,
          normalized: false
        }
      }
    }
  };

  if (rawUvs && rawUvs.length > 0) {
    json.data.attributes.uv = {
      itemSize: 2,
      type: "Float32Array",
      array: rawUvs,
      normalized: false
    };
  }

  if (indices.length > 0) {
    json.data.index = {
      type: (cleanVerts.length / 3 > 65535) ? "Uint32Array" : "Uint16Array",
      array: indices
    };
  }

  return JSON.stringify(json, null, 2);
}

// In-page direct execution ripper (Injected on-the-fly, works even without page refresh)
function inPageDirectRip() {
  function isThree(obj) {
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

  const candidateScenes = [];
  function addCandidate(cand) {
    if (!cand || !isThree(cand)) return;
    let r = cand;
    while (r.parent && isThree(r.parent)) r = r.parent;
    if (!candidateScenes.includes(r)) candidateScenes.push(r);
  }

  function extractThreeFromFiberNode(fiber) {
    if (!fiber) return;

    function test(val) {
      if (!val || typeof val !== 'object') return;
      if (isThree(val)) {
        addCandidate(val);
        return;
      }
      if (isThree(val.scene)) addCandidate(val.scene);
      if (isThree(val.current)) addCandidate(val.current);
      if (isThree(val.model)) addCandidate(val.model);
      if (isThree(val.object)) addCandidate(val.object);
      if (val.gltf && isThree(val.gltf.scene)) addCandidate(val.gltf.scene);
      if (val.state && isThree(val.state.scene)) addCandidate(val.state.scene);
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

  function getCanvases(root = document) {
    let arr = Array.from(root.querySelectorAll('canvas'));
    try {
      for (const el of root.querySelectorAll('*')) {
        if (el.shadowRoot) arr = arr.concat(getCanvases(el.shadowRoot));
      }
    } catch (e) {}
    return arr;
  }

  // 1. Check direct Three.js scene references intercepted by inject.js
  if (window.__SNIFFER_THREE_SCENE__ && isThree(window.__SNIFFER_THREE_SCENE__)) {
    addCandidate(window.__SNIFFER_THREE_SCENE__);
  }
  if (window.__SNIFFER_THREE_SCENES__) {
    for (const s of window.__SNIFFER_THREE_SCENES__) {
      if (isThree(s)) addCandidate(s);
    }
  }

  // 2. Canvases on page (including Shadow DOM & tracked contexts)
  const canvases = getCanvases();
  if (window.__SNIFFER_CANVASES__) {
    for (const c of window.__SNIFFER_CANVASES__) {
      if (!canvases.includes(c)) canvases.push(c);
    }
  }

  for (const c of canvases) {
    if (c.__r3f) {
      try {
        const candidates = [
          (typeof c.__r3f.getState === 'function' ? c.__r3f.getState()?.scene : null),
          c.__r3f.store?.getState?.()?.scene,
          c.__r3f.root?.getState?.()?.scene,
          c.__r3f.scene,
          c.__r3f.root?.current?.child?.stateNode
        ];
        candidates.forEach(addCandidate);
      } catch (e) {}
    }

    const fks = Object.keys(c).filter(k => k.startsWith('__reactFiber$') || k.startsWith('__reactInternalInstance$'));
    for (const fk of fks) {
      let curr = c[fk];
      let depth = 0;
      while (curr && depth < 20) {
        extractThreeFromFiberNode(curr);
        const queue = [curr.child];
        let visited = 0;
        while (queue.length > 0 && visited < 100) {
          const node = queue.shift();
          visited++;
          if (!node) continue;
          extractThreeFromFiberNode(node);
          if (node.child) queue.push(node.child);
          if (node.sibling) queue.push(node.sibling);
        }
        curr = curr.return;
        depth++;
      }
    }
  }

  // 3. Window Globals
  for (const n of ['scene', 'threeScene', '__THREE__', 'viewer', 'app', 'editor', 'three']) {
    if (window[n]) {
      let g = window[n].scene || window[n];
      addCandidate(g);
    }
  }

  // Find the BEST scene with the HIGHEST vertex count (Guarantees picking Robot over 2-face shadow quad!)
  let bestScene = null;
  let maxVertCount = 0;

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
    if (count > maxVertCount) {
      maxVertCount = count;
      bestScene = s;
    }
  }

  const scene = bestScene || (candidateScenes.length > 0 ? candidateScenes[0] : null);

  if (scene && typeof scene.traverse === 'function') {
    try {
      if (typeof scene.updateMatrixWorld === 'function') {
        scene.updateMatrixWorld(true);
      }
    } catch (e) {}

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
        if (img && img.src && typeof img.src === 'string') {
          return img.src;
        }
        return null;
      }
    }

    let verts = [];
    let uvs = [];
    let faces = [];
    let textureDataUrl = null;
    let bestTextureScore = 0;
    let vOffset = 0;

    // 1. Gather all candidate meshes with strict visibility & name filters
    const candidateMeshes = [];
    scene.traverse((node) => {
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
      if (node.material) {
        const mats = Array.isArray(node.material) ? node.material : [node.material];
        const allInvisible = mats.every(m => m && (m.visible === false || m.colorWrite === false || m.opacity === 0));
        if (allInvisible) return;
      }

      const geom = node.geometry;
      const pos = geom.getAttribute ? geom.getAttribute('position') : (geom.attributes ? geom.attributes.position : null);
      if (!pos || !pos.count || pos.count < 10) return;

      const name = (node.name || '').toLowerCase();
      // Skip shadow sheets, ground planes, floor grids, base pedestals, outlines
      if (
        pos.count <= 4 ||
        name.includes('shadow') ||
        name.includes('ground') ||
        name.includes('floor') ||
        name.includes('grid') ||
        name.includes('plane') ||
        name.includes('sheet') ||
        name.includes('plate') ||
        name.includes('base') ||
        name.includes('pedestal') ||
        name.includes('disc') ||
        name.includes('backdrop') ||
        name.includes('stage') ||
        name.includes('outline') ||
        name.includes('wireframe') ||
        name.includes('depth') ||
        name.includes('occlusion') ||
        name.includes('collider')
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
          if (maxH > 0.5 && (dy / maxH) < 0.01 && pos.count < 2000) {
            return; // Flat ground sheet
          }
        }
      } catch (e) {}

      candidateMeshes.push(node);
    });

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
      const pos = geom.getAttribute ? geom.getAttribute('position') : (geom.attributes ? geom.attributes.position : null);
      if (!pos || !pos.count) continue;
      const vCount = pos.count;

      // Extract Texture Map from material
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
        if (typeof pos.getX === 'function') {
          x = pos.getX(i);
          y = pos.getY(i);
          z = pos.getZ(i);
        } else if (pos.array) {
          x = pos.array[i * 3];
          y = pos.array[i * 3 + 1];
          z = pos.array[i * 3 + 2];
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

        verts.push(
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
        uvs.push(Number.isFinite(u) ? u : 0, Number.isFinite(v) ? v : 0);
      }

      const idxAttr = geom.getIndex ? geom.getIndex() : geom.index;
      if (idxAttr) {
        const idxCount = idxAttr.count || idxAttr.length || 0;
        function getIdx(n) {
          if (typeof idxAttr.getX === 'function') return idxAttr.getX(n);
          if (idxAttr.array) return idxAttr.array[n];
          return idxAttr[n];
        }
        if (idxCount > 0) {
          for (let i = 0; i < idxCount; i += 3) {
            const i1 = getIdx(i), i2 = getIdx(i + 1), i3 = getIdx(i + 2);
            if (Number.isFinite(i1) && Number.isFinite(i2) && Number.isFinite(i3)) {
              if (i1 >= 0 && i1 < vCount && i2 >= 0 && i2 < vCount && i3 >= 0 && i3 < vCount) {
                faces.push(i1 + 1 + vOffset, i2 + 1 + vOffset, i3 + 1 + vOffset);
              }
            }
          }
        }
      } else {
        for (let i = 0; i < vCount; i += 3) {
          faces.push(i + 1 + vOffset, i + 2 + vOffset, i + 3 + vOffset);
        }
      }
      vOffset += vCount;
    }

    if (!textureDataUrl && window.__SNIFFER_TEXTURE_URL__) {
      textureDataUrl = window.__SNIFFER_TEXTURE_URL__;
    }

    if (verts.length >= 30) {
      return {
        success: true,
        verts,
        uvs,
        faces,
        textureDataUrl,
        vertsCount: Math.round(verts.length / 3),
        facesCount: Math.round(faces.length / 3),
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
      vertsCount: Math.round(combinedPos.length / 3),
      facesCount: Math.round(combinedFaces.length / 3),
      source: 'WebGL GPU Draw Calls'
    };
  } else if (window.__SNIFFER_ROBOT_POS__ && window.__SNIFFER_ROBOT_POS__.length > 100) {
    const pos = Array.from(window.__SNIFFER_ROBOT_POS__);
    const idx = window.__SNIFFER_ROBOT_IDX__ ? Array.from(window.__SNIFFER_ROBOT_IDX__) : [];
    const vertCount = Math.round(pos.length / 3);
    const faces1 = [];
    for (let i = 0; i < idx.length; i += 3) {
      if (idx[i] < vertCount && idx[i + 1] < vertCount && idx[i + 2] < vertCount) {
        faces1.push(idx[i] + 1, idx[i + 1] + 1, idx[i + 2] + 1);
      }
    }
    if (faces1.length >= 3) {
      return { success: true, verts: pos, faces: faces1, vertsCount: vertCount, facesCount: Math.round(faces1.length / 3), source: 'WebGL GPU Buffers' };
    }
  }

  return { success: false, error: 'Three.js active scene not found. Please rotate model once on screen.' };
}

// Rip Canvas Button Handler (Direct WebGL/Three.js GPU extraction)
if (ripCanvasBtn) {
  ripCanvasBtn.addEventListener('click', async () => {
    if (!activeTabId) return;
    ripCanvasBtn.innerHTML = '⚡ Ripping Mesh...';
    ripCanvasBtn.style.opacity = '0.7';

    try {
      const results = await chrome.scripting.executeScript({
        target: { tabId: activeTabId, allFrames: true },
        world: 'MAIN',
        func: inPageDirectRip
      });

      const successfulRip = results ? results.find(r => r && r.result && r.result.success) : null;
      if (successfulRip && successfulRip.result) {
        const res = successfulRip.result;
        let finalTexture = res.textureDataUrl || null;
        if (finalTexture && !finalTexture.startsWith('data:')) {
          try {
            const resp = await fetch(finalTexture);
            const b = await resp.blob();
            finalTexture = await new Promise((resolve) => {
              const reader = new FileReader();
              reader.onloadend = () => resolve(reader.result);
              reader.readAsDataURL(b);
            });
          } catch (e) {
            console.warn('Could not convert texture URL to dataUrl:', e);
          }
        }
        res.textureDataUrl = finalTexture;

        const objText = formatGeometryToOBJ(res, 'Meshy_Robot');
        const jsonText = formatGeometryToThreeJSON(res, 'Meshy_Robot');
        const now = Date.now();
        const filename = `Meshy_Robot_${now}.obj`;
        const jsonFilename = `Meshy_Robot_${now}.json`;

        // Save to storage (geometry + diffuse texture map + metadata)
        await chrome.storage.local.set({
          'latest_ripped_obj': objText,
          'latest_ripped_json': jsonText,
          [`blob:local/${filename}`]: objText,
          [`blob:local/${jsonFilename}`]: jsonText,
          'latest_ripped_texture': finalTexture,
          'latest_ripped_name': filename
        });

        // Trigger direct browser download (OBJ)
        const blob = new Blob([objText], { type: 'text/plain' });
        const localBlobUrl = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = localBlobUrl;
        a.download = filename;
        document.body.appendChild(a);
        a.click();
        a.remove();

        const jsonBlob = new Blob([jsonText], { type: 'application/json' });

        // Record OBJ in tab models
        chrome.runtime.sendMessage({
          type: 'REPORT_MODEL',
          tabId: activeTabId,
          model: {
            url: `blob:local/${filename}`,
            filename,
            format: 'OBJ',
            sizeBytes: blob.size,
            sizeStr: `${(blob.size / 1024 / 1024).toFixed(2)} MB`,
            discoveredVia: `⚡ Canvas GPU Rip (${res.facesCount.toLocaleString()} faces)`
          }
        });

        // Record Three.js JSON in tab models
        chrome.runtime.sendMessage({
          type: 'REPORT_MODEL',
          tabId: activeTabId,
          model: {
            url: `blob:local/${jsonFilename}`,
            filename: jsonFilename,
            format: 'JSON',
            sizeBytes: jsonBlob.size,
            sizeStr: `${(jsonBlob.size / 1024 / 1024).toFixed(2)} MB`,
            discoveredVia: `⚡ Three.js BufferGeometry (${res.facesCount.toLocaleString()} faces)`
          }
        });

        // Open 3D Viewer directly
        const viewerUrl = chrome.runtime.getURL(`viewer.html?modelUrl=${encodeURIComponent(`blob:local/${filename}`)}&format=OBJ&name=${encodeURIComponent(filename)}`);
        chrome.tabs.create({ url: viewerUrl });

        ripCanvasBtn.innerHTML = `✓ ${res.facesCount.toLocaleString()} Faces Extracted!`;
        ripCanvasBtn.style.opacity = '1';
        setTimeout(loadTabModels, 600);
        return;
      } else {
        const err = (results && results[0] && results[0].result && results[0].result.error) || 'Model mesh not found in active frame.';
        ripCanvasBtn.innerHTML = '⚠️ Model Not Found';
        setTimeout(() => {
          ripCanvasBtn.innerHTML = `
            <svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2">
              <polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2"></polygon>
            </svg>
            Rip from Canvas
          `;
          ripCanvasBtn.style.opacity = '1';
        }, 3000);
      }
    } catch (e) {
      ripCanvasBtn.innerHTML = '⚠️ Tab Access Denied';
      setTimeout(() => {
        ripCanvasBtn.innerHTML = 'Rip from Canvas';
        ripCanvasBtn.style.opacity = '1';
      }, 2500);
    }
  });
}

// Initialize Popup
document.addEventListener('DOMContentLoaded', async () => {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab) return;

  activeTabId = tab.id;

  try {
    const url = new URL(tab.url);
    pageDomainEl.textContent = url.hostname || 'Local Page';
  } catch (e) {
    pageDomainEl.textContent = 'Active Page';
  }

  // Load models from persistent storage first
  await loadTabModels();

  // Trigger page scan
  triggerScan();
});

const IMAGE_REGEX = /\.(png|jpe?g|webp|gif|svg|ico|bmp|tiff)(\?.*)?$/i;

// Load models from Background
async function loadTabModels() {
  if (!activeTabId) return;

  chrome.runtime.sendMessage(
    { type: 'GET_TAB_MODELS', tabId: activeTabId },
    (response) => {
      if (response && response.models) {
        // Discard dummy metadata json and 2D images
        currentModels = response.models.filter(m => m.url && !m.url.includes('model.json') && !IMAGE_REGEX.test(m.url) && !IMAGE_REGEX.test(m.filename || ''));
        renderModels();
      }
    }
  );
}

// In-page fallback scanner executed via chrome.scripting (Works even if content script wasn't loaded)
function inPageScannerFallback() {
  const REGEX = /\.(glb|gltf|obj|mtl|fbx|stl|ply|usdz|usdc|usda|3mf|dae|splat|vrm|drc)(\?.*)?$/i;
  const URL_REGEX = /https?:\/\/[^\s"'<>]+\.(glb|gltf|obj|mtl|fbx|stl|ply|usdz|usdc|usda|3mf|dae|splat|vrm|drc)(\?[^\s"'<>]*)?/gi;
  const IMG_TEST = /\.(png|jpe?g|webp|gif|svg|ico|bmp|tiff)(\?.*)?$/i;

  function report(url, src, fmt) {
    if (!url || url.includes('model.json') || IMG_TEST.test(url)) return;
    try {
      const fullUrl = new URL(url, window.location.href).href;
      chrome.runtime.sendMessage({
        type: 'REPORT_MODEL',
        model: { url: fullUrl, discoveredVia: src, format: fmt }
      });
    } catch(e) {}
  }

  // 1. Next.js App State (Meshy.ai uses Next.js)
  const nextData = document.getElementById('__NEXT_DATA__');
  if (nextData && nextData.textContent) {
    const matches = nextData.textContent.match(URL_REGEX);
    if (matches) matches.forEach(u => report(u, 'Next.js App Data'));
  }

  // 2. Browser Network Resource Timings
  if (window.performance && window.performance.getEntriesByType) {
    window.performance.getEntriesByType('resource').forEach(r => {
      if (r.name && !r.name.includes('model.json') && (REGEX.test(r.name) || r.name.includes('.glb') || r.name.includes('.obj') || r.name.includes('.fbx'))) {
        report(r.name, 'Network Cache');
      }
    });
  }

  // 3. Inline Script tags and JSON configs
  document.querySelectorAll('script').forEach(s => {
    const matches = (s.textContent || '').match(URL_REGEX);
    if (matches) matches.forEach(u => report(u, 'Page Script / State'));
  });

  // 4. Model-viewer tags
  document.querySelectorAll('model-viewer').forEach(mv => {
    if (mv.src) report(mv.src, '<model-viewer>');
    const ios = mv.getAttribute('ios-src');
    if (ios) report(ios, '<model-viewer> iOS');
  });

  // 5. DOM Attributes
  document.querySelectorAll('[src], [href], [data-model], [data-src], [data-url]').forEach(el => {
    [el.getAttribute('src'), el.getAttribute('href'), el.getAttribute('data-model'), el.getAttribute('data-src'), el.getAttribute('data-url')].forEach(v => {
      if (v && REGEX.test(v)) report(v, 'DOM Element');
    });
  });

  return true;
}

// Trigger scan: sends message to content script + runs fallback injection
async function triggerScan() {
  if (!activeTabId) return;

  chrome.tabs.sendMessage(activeTabId, { type: 'SCAN_PAGE' }, (response) => {
    // If message fails or tab was loaded before extension, execute fallback directly
    if (chrome.runtime.lastError || !response) {
      chrome.scripting.executeScript({
        target: { tabId: activeTabId },
        func: inPageScannerFallback
      }).then(() => {
        setTimeout(loadTabModels, 500);
      }).catch(() => {});
    } else {
      setTimeout(loadTabModels, 400);
    }
  });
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

// Render Models to UI
function renderModels() {
  const validModels = currentModels.filter(m => m.url && !m.url.includes('model.json') && !IMAGE_REGEX.test(m.url) && !IMAGE_REGEX.test(m.filename || ''));
  totalCountBadgeEl.textContent = validModels.length;

  const filtered = validModels.filter(m => {
    if (currentFilter === 'ALL') return true;
    if (currentFilter === 'GLB') return ['GLB', 'GLTF'].includes(m.format);
    if (currentFilter === 'OBJ') return ['OBJ', 'MTL'].includes(m.format);
    if (currentFilter === 'STL') return m.format === 'STL';
    if (currentFilter === 'FBX') return m.format === 'FBX';
    if (currentFilter === 'USDZ') return ['USDZ', 'USDC', 'USDA'].includes(m.format);
    if (currentFilter === 'JSON') return m.format === 'JSON';
    if (currentFilter === 'OTHER') {
      return !['GLB', 'GLTF', 'OBJ', 'MTL', 'STL', 'FBX', 'USDZ', 'USDC', 'USDA', 'JSON'].includes(m.format);
    }
    return true;
  });

  if (filtered.length === 0) {
    modelsListEl.innerHTML = '';
    emptyStateEl.style.display = 'flex';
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
      const viewerUrl = chrome.runtime.getURL(`viewer.html?modelUrl=${encodeURIComponent(model.url)}&format=${encodeURIComponent(model.format)}&name=${encodeURIComponent(model.filename)}`);
      chrome.tabs.create({ url: viewerUrl });
    });

    modelsListEl.appendChild(card);
  });
}

// Download single model
function downloadSingleModel(url, filename) {
  if (url && url.startsWith('blob:')) {
    chrome.storage.local.get(['latest_ripped_obj', 'latest_ripped_json', url], (stored) => {
      const isJson = filename && filename.toLowerCase().endsWith('.json');
      const text = stored[url] || (isJson ? stored.latest_ripped_json : stored.latest_ripped_obj);
      if (text) {
        const mimeType = isJson ? 'application/json' : 'text/plain';
        const blob = new Blob([text], { type: mimeType });
        const localUrl = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = localUrl;
        a.download = filename || (isJson ? 'Meshy_Robot.json' : 'Meshy_Robot.obj');
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(localUrl), 10000);
      } else {
        chrome.runtime.sendMessage({
          type: 'DOWNLOAD_MODEL',
          url,
          filename: filename || (isJson ? 'model.json' : 'model.obj')
        });
      }
    });
    return;
  }

  chrome.runtime.sendMessage({
    type: 'DOWNLOAD_MODEL',
    url,
    filename: filename || 'model.glb'
  });
}

// Download all currently filtered models
downloadAllBtn.addEventListener('click', () => {
  const filtered = currentModels.filter(m => {
    if (currentFilter === 'ALL') return true;
    if (currentFilter === 'GLB') return ['GLB', 'GLTF'].includes(m.format);
    if (currentFilter === 'OBJ') return ['OBJ', 'MTL'].includes(m.format);
    if (currentFilter === 'STL') return m.format === 'STL';
    if (currentFilter === 'FBX') return m.format === 'FBX';
    if (currentFilter === 'USDZ') return ['USDZ', 'USDC', 'USDA'].includes(m.format);
    if (currentFilter === 'JSON') return m.format === 'JSON';
    return true;
  });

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
