// Serialize triangle positions and optional UVs to Wavefront OBJ.
function formatGeometryToOBJ(geom, modelName = 'Model') {
  const rawVerts = geom.verts || [];
  const rawUvs = geom.uvs || [];
  const faces = geom.faces || [];
  const hasUvs = rawUvs.length >= 2;

  // Keep vertex numbering stable when a position is invalid.
  const cleanVerts = [];
  for (let i = 0; i < rawVerts.length; i += 3) {
    let x = rawVerts[i], y = rawVerts[i + 1], z = rawVerts[i + 2];
    if (Number.isFinite(x) && Number.isFinite(y) && Number.isFinite(z)) {
      cleanVerts.push(x, y, z);
    } else {
      cleanVerts.push(0, 0, 0);
    }
  }

  const chunks = [];
  let chunk = `# Universal 3D Model Extractor\n# Model: ${modelName}\n# ExtractedVia: ${geom.source || 'GPU'}\n# Vertices: ${cleanVerts.length / 3}\n# Triangles: ${faces.length / 3}\n`;

  if (geom.textureDataUrl) {
    chunk += `mtllib ${modelName}.mtl\nusemtl material_0\n`;
  }

  // Vertices (v)
  for (let i = 0; i < cleanVerts.length; i += 3) {
    const vx = cleanVerts[i];
    const vy = cleanVerts[i + 1];
    const vz = cleanVerts[i + 2];
    chunk += `v ${vx} ${vy} ${vz}\n`;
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

  return JSON.stringify(json);
}

// In-page direct execution ripper (Injected on-the-fly, works even without page refresh)
function inPageDirectRip(transferId) {
  const meshViewer = /(^|\.)meshy\.ai$/i.test(location.hostname);
  // Script results pass through JSON. Keep large buffers in the source frame until
  // the inspector reads them, so the browser never serializes millions of numbers.
  function finishCapture(geom) {
    if (!transferId) return geom;
    const positions = geom.verts instanceof Float32Array ? geom.verts : new Float32Array(geom.verts);
    const uv = geom.uvs instanceof Float32Array ? geom.uvs : new Float32Array(geom.uvs || []);
    const index = geom.faces instanceof Uint32Array ? geom.faces : new Uint32Array(geom.faces);
    for (let i = 0; i < index.length; i++) index[i]--;
    const texture = geom.textureDataUrl || '';
    const blob = new Blob([positions, uv, index, texture]);
    const timer = setTimeout(() => { delete window[transferId]; }, 180000);
    window[transferId] = { blob, timer };
    return {
      success: true, source: geom.source, facesCount: index.length / 3,
      flipY: geom.flipY, size: blob.size, positions: positions.length, uvs: uv.length, indices: index.length
    };
  }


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
  const externalClips = new Map();
  function addAsset(asset) {
    if (!isThree(asset?.scene)) return;
    addCandidate(asset.scene);
    if (Array.isArray(asset.animations)) externalClips.set(asset.scene, asset.animations);
  }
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
      addAsset(val);
      if (isThree(val.current)) addCandidate(val.current);
      if (isThree(val.model)) addCandidate(val.model);
      if (isThree(val.object)) addCandidate(val.object);
      addAsset(val.gltf);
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
  for (const n of ['scene', 'threeScene', '__THREE__', 'viewer', 'app', 'editor', 'three', 'gltf']) {
    if (window[n]) {
      addAsset(window[n]);
      addAsset(window[n].gltf);
      addCandidate(window[n]);
    }
  }

  // Prefer the most detailed scene in this frame.
  let bestScene = null;
  let maxVertCount = 0;

  for (const s of candidateScenes) {
    if (typeof s.traverse !== 'function') continue;
    let count = 0;
    try {
      s.traverse((node) => {
        if ((node.isMesh || node.geometry) && node.geometry) {
          const p = node.geometry.getAttribute ? node.geometry.getAttribute('position') : node.geometry.attributes?.position;
          if (p && p.count && p.count >= 3) {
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
    let flipY = false;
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
      if (!pos || pos.count < 3 || node.isLine || node.isPoints || node.isSprite) return;
      // The Meshy stage includes a floor and a backdrop, each a two-triangle quad.
      if (meshViewer && pos.count === 4 && geom.index?.count === 6 && maxVertCount > 12) return;
      if (/^(shadow|ground|floor|grid|backdrop|outline|collider|depth)([_ .-]|$)/i.test(node.name)) return;
      candidateMeshes.push(node);
    });

    // Keep local transforms, skin and material boundaries for the inspector.
    // Binary attributes share the same chunked transfer as static snapshots.
    function captureGraph() {
      const nodes = new Set();
      function include(node) {
        while (node && !nodes.has(node)) {
          nodes.add(node);
          if (node === scene) break;
          node = node.parent;
        }
      }
      for (const mesh of candidateMeshes) {
        include(mesh);
        mesh.skeleton?.bones.forEach(include);
      }
      const parts = [];
      let offset = 0;
      function attribute(attr) {
        let array = attr.array;
        if (attr.isInterleavedBufferAttribute) {
          array = new array.constructor(attr.count * attr.itemSize);
          for (let i = 0; i < attr.count; i++) {
            const start = i * attr.data.stride + attr.offset;
            array.set(attr.array.subarray(start, start + attr.itemSize), i * attr.itemSize);
          }
        }
        const padding = (4 - offset % 4) % 4;
        if (padding) parts.push(new Uint8Array(padding));
        offset += padding;
        const entry = { offset, length: array.length, type: array.constructor.name,
          size: attr.itemSize, normalized: attr.normalized, name: attr.name };
        offset += array.byteLength;
        parts.push(array);
        return entry;
      }

      const geometries = new Map(), materials = new Map(), textures = new Map();
      const slots = ['map', 'normalMap', 'roughnessMap', 'metalnessMap', 'aoMap', 'emissiveMap'];
      function materialId(mat) {
        if (materials.has(mat)) return materials.get(mat).id;
        const maps = {};
        for (const slot of slots) {
          const tex = mat[slot];
          if (!tex?.image) continue;
          if (!textures.has(tex)) {
            const image = extractImageAsDataUrl(tex.image);
            if (!image?.startsWith('data:image/')) continue;
            textures.set(tex, { id: textures.size, image, flipY: tex.flipY,
              offset: tex.offset.toArray(), repeat: tex.repeat.toArray(), center: tex.center.toArray(),
              rotation: tex.rotation, wrapS: tex.wrapS, wrapT: tex.wrapT });
          }
          maps[slot] = textures.get(tex).id;
        }
        const id = materials.size;
        materials.set(mat, { id, maps, name: mat.name, color: mat.color?.toArray(),
          emissive: mat.emissive?.toArray(), emissiveIntensity: mat.emissiveIntensity,
          normalScale: mat.normalScale?.toArray(), aoMapIntensity: mat.aoMapIntensity,
          metalness: mat.metalness, roughness: mat.roughness, side: mat.side,
          opacity: mat.opacity, transparent: mat.transparent, alphaTest: mat.alphaTest,
          vertexColors: mat.vertexColors });
        return id;
      }

      let facesCount = 0;
      const selected = new Set(candidateMeshes);
      const clips = new Map();
      const objects = Array.from(nodes, node => {
        const item = { uuid: node.uuid, name: node.name, bone: node.isBone,
          parent: nodes.has(node.parent) ? node.parent.uuid : null, matrix: node.matrix.toArray() };
        for (const clip of [...(node.animations || []), ...(externalClips.get(node) || [])]) {
          if (clip?.toJSON && !clips.has(clip.uuid)) clips.set(clip.uuid, clip.toJSON());
        }
        if (!selected.has(node)) return item;
        const g = node.geometry;
        facesCount += (g.index || g.attributes.position).count / 3;
        if (!geometries.has(g)) {
          const attributes = {}, morph = {};
          for (const key of ['position','normal','tangent','uv','uv1','uv2','color','skinIndex','skinWeight']) {
            if (g.attributes[key]) attributes[key] = attribute(g.attributes[key]);
          }
          for (const key of ['position','normal']) {
            if (g.morphAttributes[key]) morph[key] = g.morphAttributes[key].map(attribute);
          }
          geometries.set(g, { id: geometries.size, attributes, morph, relative: g.morphTargetsRelative,
            index: g.index && attribute(g.index), groups: g.groups });
        }
        item.geometry = geometries.get(g).id;
        item.material = Array.isArray(node.material) ? node.material.map(materialId) : materialId(node.material);
        item.weights = node.morphTargetInfluences;
        item.dictionary = node.morphTargetDictionary;
        if (node.skeleton) {
          item.skin = { bones: node.skeleton.bones.map(bone => bone.uuid),
            inverses: node.skeleton.boneInverses.map(m => m.toArray()), bind: node.bindMatrix.toArray(),
            mode: node.bindMode };
        }
        return item;
      });
      const metadata = { objects, geometries: [...geometries.values()], materials: [...materials.values()],
        textures: [...textures.values()], clips: [...clips.values()] };
      parts.push(JSON.stringify(metadata));
      const blob = new Blob(parts);
      const timer = setTimeout(() => { delete window[transferId]; }, 180000);
      window[transferId] = { blob, timer };
      return { success: true, source: 'Three.js scene', graphOffset: offset, facesCount, size: blob.size };
    }

    if (transferId && candidateMeshes.length && !candidateMeshes.some(mesh =>
      mesh.isInstancedMesh || mesh.geometry.attributes.position.isGLBufferAttribute ||
      mesh.geometry.attributes.position.isFloat16BufferAttribute ||
      (meshViewer && !mesh.isSkinnedMesh && mesh.geometry.attributes.position.normalized) ||
      [mesh.material].flat().some(m => m?.isShaderMaterial))) {
      try {
        return captureGraph();
      } catch {
        // Custom geometry and engine-specific materials can still use the static path.
      }
    }


    // A shared geometry may occur at several world transforms. Only discard exact repeats.
    const validMeshes = [];
    const transforms = new Map();
    for (const node of candidateMeshes) {
      if (node.isInstancedMesh && node.getMatrixAt) {
        for (let i = 0; i < node.count; i++) {
          const instance = node.matrixWorld.clone();
          node.getMatrixAt(i, instance);
          instance.premultiply(node.matrixWorld);
          validMeshes.push({ geometry: node.geometry, material: node.material, matrixWorld: instance });
        }
        continue;
      }
      const key = node.matrixWorld?.elements?.join(',');
      if (key && !node.isSkinnedMesh) {
        if (!transforms.has(node.geometry)) transforms.set(node.geometry, new Set());
        const placements = transforms.get(node.geometry);
        if (placements.has(key)) continue;
        placements.add(key);
      }
      validMeshes.push(node);
    }

    let indexOffset = 0;
    if (transferId) {
      let vertexCount = 0, indexCount = 0;
      for (const { geometry } of validMeshes) {
        const count = geometry.attributes.position.count;
        vertexCount += count;
        indexCount += geometry.index?.count ?? count;
      }
      verts = new Float32Array(vertexCount * 3);
      uvs = new Float32Array(vertexCount * 2);
      faces = new Uint32Array(indexCount);
    }

    // 3. Extract vertices, UVs, and highest-resolution texture map from valid meshes
    for (const node of validMeshes) {
      const geom = node.geometry;
      const pos = geom.getAttribute ? geom.getAttribute('position') : (geom.attributes ? geom.attributes.position : null);
      if (!pos || !pos.count) continue;
      const vCount = pos.count;

      let colorMap;
      // Extract Texture Map from material
      if (node.material) {
        const mats = Array.isArray(node.material) ? node.material : [node.material];
        for (const m of mats) {
          if (!m) continue;
          for (const key of ['map', 'baseColorTexture', 'albedoMap', 'colorMap', 'diffuseMap']) {
            const tex = m[key] || (m.uniforms && m.uniforms[key] && m.uniforms[key].value);
            if (tex) {
              colorMap ||= tex;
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
                    flipY = tex.flipY === true;
                  }
                }
              }
            }
          }
        }
      }

      const m = (node.matrixWorld && node.matrixWorld.elements) ? node.matrixWorld.elements : null;

      let tempVec = null;
      if (node.isSkinnedMesh && node.skeleton) {
        try {
          const V3 = node.position ? node.position.constructor : (window.THREE ? window.THREE.Vector3 : null);
          if (V3) tempVec = new V3();
        } catch (e) {}
      }

      const uvName = colorMap?.channel ? 'uv' + colorMap.channel : 'uv';
      const uvAttr = geom.attributes?.[uvName] || geom.attributes?.uv;
      // Bake the source UV transform, including scale and offsets for quantized glTF.
      if (colorMap?.matrixAutoUpdate) colorMap.updateMatrix?.();
      const transform = colorMap?.matrix?.elements;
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
            tempVec.set(x, y, z);
            if (node.applyBoneTransform) node.applyBoneTransform(i, tempVec);
            else node.boneTransform(i, tempVec);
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

        const vertex = vOffset + i;
        verts[vertex * 3] = Number.isFinite(x) ? x : 0;
        verts[vertex * 3 + 1] = Number.isFinite(y) ? y : 0;
        verts[vertex * 3 + 2] = Number.isFinite(z) ? z : 0;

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

          // Newer Three.js releases already normalize getX/getY.
          if (uvAttr.normalized && uvAttr.array && uvAttr.array.BYTES_PER_ELEMENT <= 2) {
            const array = uvAttr.array;
            const start = uvAttr.isInterleavedBufferAttribute ? i * uvAttr.data.stride + uvAttr.offset : i * uvAttr.itemSize;
            const signed = array instanceof Int8Array || array instanceof Int16Array;
            const max = 2 ** (array.BYTES_PER_ELEMENT * 8 - (signed ? 1 : 0)) - 1;
            u = Math.max(-1, array[start] / max);
            v = Math.max(-1, array[start + 1] / max);
          }
        }
        if (transform) {
          const tx = transform[0] * u + transform[3] * v + transform[6];
          v = transform[1] * u + transform[4] * v + transform[7];
          u = tx;
        }
        uvs[vertex * 2] = Number.isFinite(u) ? u : 0;
        uvs[vertex * 2 + 1] = Number.isFinite(v) ? v : 0;
      }

      const idxAttr = geom.getIndex ? geom.getIndex() : geom.index;
      const available = idxAttr ? (idxAttr.count ?? idxAttr.length) : vCount;
      const start = Math.max(0, geom.drawRange?.start ?? 0);
      const end = Math.min(available, start + (geom.drawRange?.count ?? Infinity));
      const mirrored = node.matrixWorld?.determinant?.() < 0;
      function indexAt(i) {
        if (!idxAttr) return i;
        return idxAttr.getX ? idxAttr.getX(i) : (idxAttr.array || idxAttr)[i];
      }
      for (let i = start; i + 2 < end; i += 3) {
        const a = indexAt(i), b = indexAt(i + 1), c = indexAt(i + 2);
        if (a >= 0 && a < vCount && b >= 0 && b < vCount && c >= 0 && c < vCount) {
          const base = vOffset + 1;
          faces[indexOffset++] = a + base;
          faces[indexOffset++] = (mirrored ? c : b) + base;
          faces[indexOffset++] = (mirrored ? b : c) + base;
        }
      }
      vOffset += vCount;
    }

    if (indexOffset >= 3) {
      if (transferId) faces = faces.subarray(0, indexOffset);
      return finishCapture({
        success: true,
        verts,
        uvs,
        faces,
        textureDataUrl,
        flipY,
        vertsCount: Math.round(verts.length / 3),
        facesCount: Math.round(faces.length / 3),
        source: 'Three.js Scene Graph'
      });
    }
  }

  // Babylon.js exposes world matrices and mesh buffers through its public scene API.
  const babylon = window.BABYLON?.EngineStore?.LastCreatedScene || window.scene || window.viewer?.scene;
  if (Array.isArray(babylon?.meshes)) {
    const verts = [], uvs = [], faces = [];
    for (const mesh of babylon.meshes) {
      if (!mesh.isVisible || mesh.visibility === 0 || mesh.isEnabled?.() === false) continue;
      const points = mesh.getVerticesData?.('position');
      if (!points?.length) continue;
      const uv = mesh.getVerticesData('uv');
      const indices = mesh.getIndices?.();
      const m = mesh.computeWorldMatrix(true).m;
      const base = verts.length / 3 + 1;
      for (let i = 0; i < points.length; i += 3) {
        const x = points[i], y = points[i + 1], z = points[i + 2];
        verts.push(m[0]*x + m[4]*y + m[8]*z + m[12],
          m[1]*x + m[5]*y + m[9]*z + m[13], m[2]*x + m[6]*y + m[10]*z + m[14]);
        if (uv) uvs.push(uv[i / 3 * 2], uv[i / 3 * 2 + 1]);
        else uvs.push(0, 0);
      }
      const total = indices?.length || points.length / 3;
      const index = i => base + (indices?.length ? indices[i] : i);
      for (let i = 0; i + 2 < total; i += 3) {
        if (babylon.useRightHandedSystem) faces.push(index(i), index(i + 1), index(i + 2));
        else faces.push(index(i), index(i + 2), index(i + 1));
      }
    }
    if (faces.length) return finishCapture({ success: true, verts, uvs, faces, facesCount: faces.length / 3, source: 'Babylon.js' });
  }

  // Raw WebGL has no scene graph. Use object-space triangles from the largest visible canvas.
  const candidates = canvases.filter(canvas => canvas.isConnected && canvas.__modelDraws?.length);
  candidates.sort((a, b) => b.clientWidth * b.clientHeight - a.clientWidth * a.clientHeight);
  for (const canvas of candidates) {
    const verts = [], faces = [];
    const seen = new Map();
    for (const draw of canvas.__modelDraws) {
      const { pos, attr, indices, first, count, bytesPerIndex, offset } = draw;
      if (!seen.has(pos)) seen.set(pos, []);
      const previous = seen.get(pos);
      if (previous.some(d => d.baseVertex === draw.baseVertex && d.indices === indices && d.first === first && d.offset === offset &&
          d.count === count && d.attr.offset === attr.offset && d.attr.stride === attr.stride)) continue;
      previous.push(draw);
      const data = new DataView(pos.buffer, pos.byteOffset, pos.byteLength);
      const index = indices && new DataView(indices.buffer, indices.byteOffset, indices.byteLength);
      const stride = attr.stride || 12;
      if (index && offset + count * bytesPerIndex > index.byteLength) continue;
      if (!index && attr.offset + (first + count - 1) * stride + 12 > data.byteLength) continue;
      const remap = new Map();
      function readVertex(i) {
        const p = offset + i * bytesPerIndex;
        let id = first + i;
        if (index) {
          if (bytesPerIndex === 4) id = index.getUint32(p, true);
          else if (bytesPerIndex === 2) id = index.getUint16(p, true);
          else id = index.getUint8(p);
          id += draw.baseVertex || 0;
          if (id < 0) return 0;
        }
        if (remap.has(id)) return remap.get(id);
        const start = attr.offset + id * stride;
        if (start + 12 > data.byteLength) return 0;
        verts.push(data.getFloat32(start, true), data.getFloat32(start + 4, true), data.getFloat32(start + 8, true));
        remap.set(id, verts.length / 3);
        return verts.length / 3;
      }
      for (let i = 0; i + 2 < count; i += 3) {
        const a = readVertex(i), b = readVertex(i + 1), c = readVertex(i + 2);
        if (a && b && c) faces.push(a, b, c);
      }
    }
    if (faces.length) return finishCapture({ success: true, verts, faces, facesCount: faces.length / 3, source: canvas.__modelDraws[0].webgpu ? 'WebGPU triangles' : 'WebGL triangles' });
  }
  return { success: false };
}

// Transfer a snapshot to the inspector in bounded chunks. Source objects are
// frame-specific and expire even when the inspector closes during a transfer.
async function readLiveScene(tabId, onProgress) {
  if (!Number.isInteger(tabId) || tabId <= 0) throw new Error('Open the extension on a model page.');
  const transferId = '__model_' + crypto.randomUUID();
  const frames = await chrome.scripting.executeScript({
    target: { tabId, allFrames: true }, world: 'MAIN', func: inPageDirectRip, args: [transferId]
  });
  const available = frames.filter(frame => frame.result?.success);
  available.sort((a, b) => b.result.facesCount - a.result.facesCount);
  if (!available.length) throw new Error('Open the 3D model, rotate it once and retry. Reload the model page if the extension was just updated.');
  const { frameId, result } = available[0];
  try {
    const { positions = 0, uvs = 0, indices = 0, size, source, graphOffset } = result;
    const textureStart = (positions + uvs + indices) * 4;
    if (!Number.isSafeInteger(size) || size < textureStart || size > 512 * 1024 * 1024 ||
        positions % 3 || indices % 3 || (uvs && uvs !== positions / 3 * 2)) {
      throw new Error('The scene is too large or its geometry is invalid.');
    }
    const bytes = new Uint8Array(size);
    const step = 3 * 1024 * 1024;
    for (let offset = 0; offset < size; offset += step) {
      onProgress(Math.floor(100 * offset / size));
      const [part] = await chrome.scripting.executeScript({
        target: { tabId, frameIds: [frameId] }, world: 'MAIN',
        args: [transferId, offset, step],
        func: async (id, start, length) => {
          const blob = window[id]?.blob;
          if (!blob) return null;
          return new Promise(resolve => {
            const reader = new FileReader();
            reader.onload = () => resolve(reader.result.split(',')[1]);
            reader.onerror = () => resolve(null);
            reader.readAsDataURL(blob.slice(start, start + length));
          });
        }
      });
      if (!part?.result) throw new Error('Source tab changed during capture. Reopen the model and retry.');
      const chunk = Uint8Array.fromBase64 ? Uint8Array.fromBase64(part.result) :
        Uint8Array.from(atob(part.result), ch => ch.charCodeAt(0));
      if (chunk.length !== Math.min(size - offset, step)) throw new Error('Incomplete model data. Retry capture.');
      bytes.set(chunk, offset);
    }
    if (graphOffset !== undefined) {
      const graph = JSON.parse(new TextDecoder().decode(bytes.subarray(graphOffset)));
      return { graph, buffer: bytes.buffer, source };
    }
    return {
      positions: new Float32Array(bytes.buffer, 0, positions),
      uvs: new Float32Array(bytes.buffer, positions * 4, uvs),
      indices: new Uint32Array(bytes.buffer, (positions + uvs) * 4, indices),
      flipY: result.flipY,
      texture: new TextDecoder().decode(bytes.subarray(textureStart)),
      source
    };
  } finally {
    await chrome.scripting.executeScript({
      target: { tabId, frameIds: available.map(frame => frame.frameId) },
      world: 'MAIN', args: [transferId],
      func: id => {
        clearTimeout(window[id]?.timer);
        delete window[id];
      }
    }).catch(() => {});
  }
}

async function captureScene(tabId) {
  if (!Number.isInteger(tabId) || tabId < 1) throw new Error('Open the extension from the model tab first.');
  const frames = await chrome.scripting.executeScript({
    target: { tabId, allFrames: true }, world: 'MAIN', func: inPageDirectRip
  });
  const results = frames.map(frame => frame.result).filter(result => result?.success);
  results.sort((a, b) => b.facesCount - a.facesCount);
  const geometry = results[0];
  if (!geometry) throw new Error('No supported scene found. Rotate the model, then retry or select a detected file.');
  const id = crypto.randomUUID();
  const base = 'model_' + id;
  const storage = {};
  const textureKey = 'texture:' + id;
  if (geometry.textureDataUrl) storage[textureKey] = geometry.textureDataUrl;
  const models = ['OBJ', 'JSON'].map(format => {
    const filename = base + '.' + format.toLowerCase();
    const url = 'blob:local/' + filename;
    const data = format === 'OBJ' ? formatGeometryToOBJ(geometry, base) : formatGeometryToThreeJSON(geometry, base);
    storage[url] = data;
    storage[url + ':texture'] = textureKey;
    return { url, filename, format, sizeBytes: new Blob([data]).size, textureKey,
      discoveredVia: geometry.source + ' · ' + geometry.facesCount.toLocaleString() + ' triangles' };
  });
  await chrome.storage.local.set(storage);
  try {
    const response = await chrome.runtime.sendMessage({ type: 'RECORD_CAPTURE', tabId, models });
    if (!response?.success) throw new Error(response?.error || 'Unable to save the capture.');
  } catch (error) {
    await chrome.storage.local.remove(Object.keys(storage));
    throw error;
  }
  const [obj] = models;
  const link = document.createElement('a');
  link.href = URL.createObjectURL(new Blob([storage[obj.url]], { type: 'text/plain' }));
  link.download = obj.filename;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 10000);
  return obj;
}

// Read a temporary model in the same tab and frame that created its object URL.
async function readPageBlob(tabId, frameId, url) {
  const [frame] = await chrome.scripting.executeScript({
    target: { tabId, frameIds: [frameId] },
    args: [url],
    func: async address => {
      if (!address.startsWith('blob:') || new URL(address).origin !== location.origin) return null;
      const response = await fetch(address);
      if (!response.ok) return null;
      const blob = await response.blob();
      return new Promise(resolve => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result);
        reader.onerror = () => resolve(null);
        reader.readAsDataURL(blob);
      });
    }
  });
  if (!frame?.result) throw new Error('Temporary link expired. Reopen the model in its source tab.');
  return (await fetch(frame.result)).blob();
}
