document.addEventListener('DOMContentLoaded', () => {
  const params = new URLSearchParams(window.location.search);
  const rawModelUrl = params.get('modelUrl');
  let currentFormat = (params.get('format') || '3D').toUpperCase();
  let currentName = params.get('name') || 'model.3d';

  // UI Elements
  const threeCanvas = document.getElementById('threeCanvas');
  const viewerArea = document.getElementById('viewerArea');
  const modelTitle = document.getElementById('modelTitle');
  const formatTag = document.getElementById('formatTag');
  const urlDisplay = document.getElementById('urlDisplay');
  const statFormat = document.getElementById('statFormat');
  const statStatus = document.getElementById('statStatus');
  const statTriangles = document.getElementById('statTriangles');
  const statVertices = document.getElementById('statVertices');
  const loadingSpinner = document.getElementById('loadingSpinner');
  const spinnerText = document.getElementById('spinnerText');
  const dropOverlay = document.getElementById('dropOverlay');

  // Notice Overlay Elements
  const noticeOverlay = document.getElementById('noticeOverlay');
  const noticeIcon = document.getElementById('noticeIcon');
  const noticeTitle = document.getElementById('noticeTitle');
  const noticeText = document.getElementById('noticeText');
  const noticeExtraContent = document.getElementById('noticeExtraContent');
  const noticeStatsRow = document.getElementById('noticeStatsRow');
  const noticeFaces = document.getElementById('noticeFaces');
  const noticeVerts = document.getElementById('noticeVerts');
  const btnExtractActiveCanvas = document.getElementById('btnExtractActiveCanvas');
  const noticeOpenFileBtn = document.getElementById('noticeOpenFileBtn');

  // Control Elements
  const autoRotateToggle = document.getElementById('autoRotateToggle');
  const wireframeToggle = document.getElementById('wireframeToggle');
  const gridToggle = document.getElementById('gridToggle');
  const exposureSlider = document.getElementById('exposureSlider');
  const resetCamBtn = document.getElementById('resetCamBtn');
  const snapshotBtn = document.getElementById('snapshotBtn');
  const downloadBtn = document.getElementById('downloadBtn');
  const downloadGlbBtn = document.getElementById('downloadGlbBtn');
  const downloadJsonBtn = document.getElementById('downloadJsonBtn');
  const downloadStlBtn = document.getElementById('downloadStlBtn');
  const downloadPlyBtn = document.getElementById('downloadPlyBtn');
  const downloadTexBtn = document.getElementById('downloadTexBtn');
  const sideDownloadTexBtn = document.getElementById('sideDownloadTexBtn');
  const openFileBtn = document.getElementById('openFileBtn');
  const localFileInput = document.getElementById('localFileInput');

  // Bottom dock additions
  const turntableSpeed = document.getElementById('turntableSpeed');
  const textureToggle = document.getElementById('textureToggle');
  const flipYToggle = document.getElementById('flipYToggle');
  const dockFlipYToggle = document.getElementById('dockFlipYToggle');
  const axesToggle = document.getElementById('axesToggle');
  const bboxToggle = document.getElementById('bboxToggle');

  // Sidebar texture inspector
  const statTexture = document.getElementById('statTexture');
  const textureThumbnailSection = document.getElementById('textureThumbnailSection');
  const textureThumbnailImg = document.getElementById('textureThumbnailImg');
  const textureResolutionText = document.getElementById('textureResolutionText');

  // Camera preset buttons
  const btnIso = document.getElementById('btnIso');
  const btnFront = document.getElementById('btnFront');
  const btnSide = document.getElementById('btnSide');
  const btnTop = document.getElementById('btnTop');

  // 1. Initialize Three.js Scene, Camera, Renderer, Controls
  const scene = new THREE.Scene();
  const width = viewerArea.clientWidth || window.innerWidth;
  const height = viewerArea.clientHeight || window.innerHeight;

  const camera = new THREE.PerspectiveCamera(45, width / height, 0.05, 1000);
  camera.position.set(3, 2.5, 4);

  const renderer = new THREE.WebGLRenderer({
    canvas: threeCanvas,
    antialias: true,
    alpha: true,
    preserveDrawingBuffer: true
  });
  renderer.setSize(width, height);
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.outputEncoding = THREE.sRGBEncoding;

  const controls = new THREE.OrbitControls(camera, threeCanvas);
  controls.enableDamping = true;
  controls.dampingFactor = 0.08;
  controls.screenSpacePanning = true;

  // Lighting Setup
  const hemiLight = new THREE.HemisphereLight(0xffffff, 0x334155, 0.8);
  hemiLight.position.set(0, 20, 0);
  scene.add(hemiLight);

  const dirLight1 = new THREE.DirectionalLight(0xffffff, 1.2);
  dirLight1.position.set(5, 10, 7);
  scene.add(dirLight1);

  const dirLight2 = new THREE.DirectionalLight(0x818cf8, 0.5);
  dirLight2.position.set(-5, -5, -5);
  scene.add(dirLight2);

  // Floor Grid (Hidden by default - model only)
  const gridHelper = new THREE.GridHelper(10, 20, 0x6366f1, 0x334155);
  gridHelper.position.y = -0.01;
  gridHelper.visible = false;
  scene.add(gridHelper);

  // Coordinate Axes Helper (XYZ RGB lines)
  const axesHelper = new THREE.AxesHelper(1.8);
  axesHelper.visible = false;
  scene.add(axesHelper);

  let boxHelper = null;
  let currentModelGroup = null;
  let currentAsset = null;
  let isWireframe = false;
  let currentShadingMode = 'unlit'; // Default to Unlit: model without lights/shadows
  let currentModelColor = null;
  let currentRoughness = null;
  let currentMetalness = null;
  let currentTurntableSpeed = 1.0;
  let isTextureEnabled = true;
  let isFlipY = false; // WebGL / glTF models use standard non-inverted UV mapping
  let currentTextureDataUrl = null;
  let currentTextureObject = null;

  const animationPanel = document.getElementById('animationPanel');
  const clipSelect = document.getElementById('clipSelect');
  const playBtn = document.getElementById('playBtn');
  const clock = new THREE.Clock();
  let mixer = null;
  let action = null;
  let clips = [];

  function selectClip() {
    mixer.stopAllAction();
    action = mixer.clipAction(clips[clipSelect.selectedIndex]).play();
    playBtn.textContent = 'Pause';
  }
  clipSelect.addEventListener('change', selectClip);
  playBtn.addEventListener('click', () => {
    action.paused = !action.paused;
    playBtn.textContent = action.paused ? 'Play' : 'Pause';
  });

  function prepareAnimation(asset) {
    mixer?.stopAllAction();
    const unique = new Map();
    const bones = new Set();
    asset.traverse(node => {
      if (node.isSkinnedMesh) node.skeleton.bones.forEach(bone => bones.add(bone));
      for (const clip of node.animations || []) unique.set(clip.uuid, clip);
    });
    clips = [];
    for (const clip of unique.values()) {
      const tracks = clip.tracks.filter(track => {
        let binding;
        try {
          binding = THREE.PropertyBinding.parseTrackName(track.name);
        } catch {
          return false;
        }
        const node = THREE.PropertyBinding.findNode(asset, binding.nodeName);
        if (!node || !['position','quaternion','scale','morphTargetInfluences'].includes(binding.propertyName)) return false;
        if (binding.objectName === 'bones') return !!node.skeleton?.getBoneByName(binding.objectIndex);
        if (binding.propertyIndex !== undefined && binding.propertyName !== 'morphTargetInfluences') return false;
        return !binding.objectName && node[binding.propertyName] !== undefined;
      });
      if (tracks.length) clips.push(new THREE.AnimationClip(clip.name, clip.duration, tracks, clip.blendMode));
    }
    document.getElementById('rigInfo').textContent = bones.size + ' bones · ' + clips.length + ' clips';
    animationPanel.hidden = !clips.length;
    clipSelect.replaceChildren(...clips.map((clip, i) => new Option(clip.name || 'Clip ' + (i + 1), i)));
    mixer = clips.length ? new THREE.AnimationMixer(asset) : null;
    action = null;
    if (mixer) selectClip();
  }

  // Resize handler
  window.addEventListener('resize', () => {
    const w = viewerArea.clientWidth;
    const h = viewerArea.clientHeight;
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    renderer.setSize(w, h);
  });

  // Render loop
  function animate() {
    requestAnimationFrame(animate);
    const delta = clock.getDelta();
    mixer?.update(Math.min(delta, 0.1));

    if (autoRotateToggle.checked && currentModelGroup) {
      currentModelGroup.rotation.y += 0.006 * currentTurntableSpeed;
      if (boxHelper && boxHelper.visible) {
        boxHelper.update();
      }
    }

    controls.update();
    renderer.render(scene, camera);
  }
  animate();

  function updateTextureUI(texUrl, imgWidth = 1024, imgHeight = 1024) {
    if (statTexture) {
      statTexture.textContent = `Embedded (${imgWidth}×${imgHeight})`;
      statTexture.style.color = '#34d399';
    }
    if (textureThumbnailSection) {
      textureThumbnailSection.style.display = 'block';
    }
    if (textureThumbnailImg) {
      textureThumbnailImg.src = texUrl;
    }
    if (textureResolutionText) {
      textureResolutionText.textContent = `${imgWidth}×${imgHeight} PNG`;
    }
    if (downloadTexBtn) {
      downloadTexBtn.style.display = 'inline-flex';
    }
  }

  async function applyTexture(dataUrl) {
    if (!dataUrl) return;

    const target = currentModelGroup;
    let safeDataUrl = dataUrl;
    if (!safeDataUrl.startsWith('data:')) {
      try {
        const resp = await fetch(safeDataUrl);
        const b = await resp.blob();
        safeDataUrl = await new Promise((resolve) => {
          const reader = new FileReader();
          reader.onloadend = () => resolve(reader.result);
          reader.readAsDataURL(b);
        });
      } catch (e) {
        console.warn('Failed to fetch texture in viewer:', e);
      }
    }

    if (target !== currentModelGroup) return;
    currentTextureDataUrl = safeDataUrl;
    const loader = new THREE.TextureLoader();
    loader.load(
      safeDataUrl,
      (tex) => {
        if (target !== currentModelGroup) return;
        tex.wrapS = THREE.RepeatWrapping;
        tex.wrapT = THREE.RepeatWrapping;
        tex.flipY = isFlipY;
        tex.encoding = THREE.sRGBEncoding;
        currentTextureObject = tex;

        if (currentModelGroup) {
          currentModelGroup.traverse((child) => {
            if (child.isMesh) {
              if (!child._origMaterial) child._origMaterial = child.material;
              child._origTexture = tex;
            }
          });
          applyShadingMode(currentShadingMode);
        }

        const img = tex.image;
        const w = (img && img.naturalWidth) || (img && img.width) || 1024;
        const h = (img && img.naturalHeight) || (img && img.height) || 1024;
        updateTextureUI(safeDataUrl, w, h);
      },
      undefined,
      (err) => {
        console.warn('Failed to load texture map:', err);
        if (statTexture) {
          statTexture.textContent = 'None / Untextured';
          statTexture.style.color = '#9ca3af';
        }
      }
    );
  }

  // Helper: Display and center 3D model
  function attachModel(object, formatName, fileName) {
    if (currentModelGroup) {
      scene.remove(currentModelGroup);
    }

    noticeOverlay.style.display = 'none';
    currentName = fileName;
    currentTextureDataUrl = null;
    currentTextureObject = null;
    textureThumbnailSection.style.display = 'none';
    downloadTexBtn.style.display = 'none';
    statTexture.textContent = 'None';
    // Fit a wrapper to the viewport while keeping the imported transforms intact.
    currentAsset = object;
    prepareAnimation(object);
    const pivot = new THREE.Group();
    pivot.add(currentAsset);
    object = new THREE.Group();
    object.add(pivot);
    currentModelGroup = object;

    // Sanitize all parsed mesh geometries: strictly eliminate any NaN coordinates
    object.traverse((child) => {
      if (child.isMesh && child.geometry) {
        const geom = child.geometry;
        const pos = geom.getAttribute ? geom.getAttribute('position') : geom.attributes?.position;
        if (pos && pos.array) {
          let hasNaN = false;
          for (let i = 0; i < pos.array.length; i++) {
            if (!Number.isFinite(pos.array[i])) {
              pos.array[i] = 0;
              hasNaN = true;
            }
          }
          if (hasNaN) {
            pos.needsUpdate = true;
          }
        }
        try {
          geom.computeBoundingBox();
          geom.computeBoundingSphere();
        } catch (e) {}
      }
    });

    scene.add(object);

    // Compute bounding box and auto-center
    const box = new THREE.Box3().setFromObject(object);
    const center = box.getCenter(new THREE.Vector3());
    const size = box.getSize(new THREE.Vector3());

    const maxDim = Math.max(size.x, size.y, size.z);
    if (Number.isFinite(maxDim) && maxDim > 0) {
      const scale = 2.8 / maxDim;
      object.scale.setScalar(scale);
      pivot.position.copy(center).negate();
    }

    // Adjust grid to be just below the bottom of the model
    const newBox = new THREE.Box3().setFromObject(object);
    if (Number.isFinite(newBox.min.y)) {
      gridHelper.position.y = newBox.min.y - 0.02;
    }

    // Setup or update Bounding Box Helper
    if (boxHelper) scene.remove(boxHelper);
    boxHelper = new THREE.BoxHelper(object, 0x6366f1);
    boxHelper.visible = bboxToggle ? bboxToggle.checked : false;
    scene.add(boxHelper);

    // Count vertices and faces
    let totalVerts = 0;
    let totalFaces = 0;

    object.traverse((child) => {
      if (child.isMesh && child.geometry) {
        const geom = child.geometry;
        const pos = geom.attributes.position;
        if (pos) totalVerts += pos.count;
        if (geom.index) {
          totalFaces += geom.index.count / 3;
        } else if (pos) {
          totalFaces += pos.count / 3;
        }

        // Cache original material
        if (!child._origMaterial) {
          child._origMaterial = child.material || new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.4, metalness: 0.2 });
        }
      }
    });

    // Check if any mesh already contains an embedded texture map (e.g. from GLB)
    let foundTexture = null;
    object.traverse((child) => {
      if (child.isMesh && child.material) {
        for (const m of [child.material].flat()) {
          if (m.map?.image) foundTexture = m.map;
        }
      }
    });

    if (foundTexture) {
      currentTextureObject = foundTexture;
      statTexture.textContent = "Embedded";
      if (foundTexture.image && foundTexture.image.src) {
        currentTextureDataUrl = foundTexture.image.src;
        updateTextureUI(foundTexture.image.src, foundTexture.image.width || 1024, foundTexture.image.height || 1024);
      }
    }

    // Apply active studio shading mode (Unlit by default for a clear preview)
    applyShadingMode(currentShadingMode);

    // Update UI Stats
    statFormat.textContent = formatName;
    statTriangles.textContent = totalFaces.toLocaleString();
    statVertices.textContent = totalVerts.toLocaleString();
    statStatus.textContent = 'Active (Live)';
    statStatus.style.color = '#10b981';
    formatTag.textContent = formatName;
    modelTitle.textContent = fileName || '3D Model';

    loadingSpinner.style.display = 'none';

    // Focus camera
    camera.position.set(2.5, 2.0, 3.5);
    controls.target.set(0, 0, 0);
    controls.update();
  }

  const sourceTabId = Number(params.get('sourceTab'));
  btnExtractActiveCanvas.hidden = !sourceTabId;
  async function previewScene(download = false) {
    btnExtractActiveCanvas.disabled = true;
    noticeOverlay.style.display = 'none';
    loadingSpinner.style.display = 'flex';
    spinnerText.textContent = 'Reading the visible model…';
    try {
      const snapshot = await readLiveScene(sourceTabId, percent => {
        spinnerText.textContent = 'Loading geometry · ' + percent + '%';
      });
      let mesh, textureFailed = false;
      if (snapshot.graph) {
        mesh = await restoreScene(snapshot);
      } else {
        const geometry = new THREE.BufferGeometry();
        geometry.setAttribute('position', new THREE.BufferAttribute(snapshot.positions, 3));
        geometry.setIndex(new THREE.BufferAttribute(snapshot.indices, 1));
        if (snapshot.uvs.length) geometry.setAttribute('uv', new THREE.BufferAttribute(snapshot.uvs, 2));
        mesh = asMesh(geometry);
        if (snapshot.texture && /^(data:image\/|https?:)/i.test(snapshot.texture)) {
          spinnerText.textContent = 'Loading texture…';
          try {
            const texture = await new THREE.TextureLoader().loadAsync(snapshot.texture);
            texture.flipY = Boolean(snapshot.flipY);
            texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
            texture.encoding = THREE.sRGBEncoding;
            mesh.material.map = texture;
          } catch {
            textureFailed = true;
          }
        }
      }
      const name = 'Scene_' + Date.now() + '.glb';
      attachModel(mesh, snapshot.graph ? 'Three.js scene' : 'Live mesh', name);
      if (textureFailed) statTexture.textContent = 'Texture unavailable';
      handleFlipYChange(Boolean(snapshot.graph ? currentTextureObject?.flipY : snapshot.flipY));
      autoRotateToggle.checked = false;
      btnFront.click();
      camera.position.z = 5.3 / Math.min(1, camera.aspect);
      controls.update();
      urlDisplay.textContent = snapshot.source;
      if (download) {
        history.replaceState(null, '', 'viewer.html?sourceTab=' + sourceTabId + '&scene=preview');
        exportSceneToGLB(mesh, name);
      }
    } catch (error) {
      showError(error.message);
    } finally {
      btnExtractActiveCanvas.disabled = false;
    }
  }
  btnExtractActiveCanvas.addEventListener('click', () => previewScene());

  noticeOpenFileBtn.addEventListener('click', () => localFileInput.click());

  function showError(message, stats = {}) {
    loadingSpinner.style.display = 'none';
    statStatus.textContent = 'Preview unavailable';
    statStatus.style.color = '#f59e0b';
    noticeTitle.textContent = 'Preview unavailable';
    noticeIcon.textContent = '◇';
    noticeText.textContent = message;
    noticeExtraContent.style.display = 'none';
    noticeStatsRow.style.display = (stats.faces_count != null || stats.verts_count != null) ? 'flex' : 'none';
    noticeFaces.textContent = stats.faces_count?.toLocaleString() ?? '—';
    noticeVerts.textContent = stats.verts_count?.toLocaleString() ?? '—';
    noticeOverlay.style.display = 'flex';
  }

  function asMesh(geometry) {
    if (!geometry.attributes.normal) geometry.computeVertexNormals();
    return new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({ vertexColors: !!geometry.attributes.color }));
  }

  const draco = new THREE.DRACOLoader();
  async function parseModel(buffer, format, base = '') {
    const decoder = new TextDecoder();
    const header = decoder.decode(buffer.slice(0, 100)).trim();
    if (header.startsWith('glTF') || format === 'GLTF' || format === 'GLB' || format === 'VRM') {
      return new Promise((resolve, reject) => {
        new THREE.GLTFLoader().setDRACOLoader(draco).parse(buffer, base, gltf => {
          const asset = gltf.scene || gltf.scenes[0];
          asset.animations = gltf.animations;
          resolve(asset);
        }, reject);
      });
    }
    if (format === 'DRC') {
      const geometry = await draco.decodeGeometry(buffer, {
        attributeIDs: draco.defaultAttributeIDs, attributeTypes: { ...draco.defaultAttributeTypes }, useUniqueIDs: false
      });
      return asMesh(geometry);
    }
    if (format === 'OBJ') return new THREE.OBJLoader().parse(decoder.decode(buffer));
    if (format === 'STL') return asMesh(new THREE.STLLoader().parse(buffer));
    if (format === 'PLY') return asMesh(new THREE.PLYLoader().parse(buffer));
    if (format === 'FBX') return new THREE.FBXLoader().parse(buffer, base);
    if (format === 'JSON' || header.startsWith('{')) {
      const json = JSON.parse(decoder.decode(buffer));
      if (json.asset?.version) return parseModel(buffer, 'GLTF', base);
      if (json.metadata?.type === 'BufferGeometry') return asMesh(new THREE.BufferGeometryLoader().parse(json));
      if (['Object', 'Scene'].includes(json.metadata?.type)) return new THREE.ObjectLoader().parse(json);
      showError('This JSON contains metadata or an unsupported scene. Try capturing the rendered model.', json);
      return null;
    }
    throw new Error(format + ' is available for direct download. Try capturing the scene to preview its geometry.');
  }

  let loadId = 0;
  async function loadModelFromUrl(url, format, name, file) {
    const request = ++loadId;
    loadingSpinner.style.display = 'flex';
    spinnerText.textContent = 'Loading model…';
    let data, texture, base = '';
    try {
      if (file) {
        data = await file.arrayBuffer();
      } else if (url.startsWith('blob:local/')) {
        const key = url + ':texture';
        const stored = await chrome.storage.local.get([url, key]);
        if (!stored[url]) throw new Error('Capture expired. Capture the model again from its original tab.');
        data = new TextEncoder().encode(stored[url]).buffer;
        if (stored[key]) texture = (await chrome.storage.local.get(stored[key]))[stored[key]];
      } else if (url.startsWith('blob:')) {
        const blob = await readPageBlob(sourceTabId, Number(params.get('frame')), url);
        data = await blob.arrayBuffer();
      } else {
        if (!/^(https?|file):/i.test(url)) throw new Error('Unsupported model address.');
        const response = await fetch(url);
        if (!response.ok) throw new Error('Download failed (HTTP ' + response.status + '). Rescan the source tab for a fresh link.');
        if (response.headers.get('content-type')?.includes('text/html')) {
          throw new Error('This link opens a web page. Use the visible scene to preview the model.');
        }
        base = new URL('.', response.url || url).href;
        data = await response.arrayBuffer();
      }
      const object = await parseModel(data, format, base);
      if (!object || request !== loadId) return;
      let hasGeometry = false;
      object.traverse(child => {
        if (child.geometry?.attributes.position?.count) hasGeometry = true;
      });
      if (!hasGeometry) throw new Error('This file has no supported geometry.');
      attachModel(object, format, name);
      urlDisplay.textContent = url || name;
      if (texture) applyTexture(texture);
    } catch (error) {
      if (request === loadId) showError(error.message || 'Unable to load this model or its dependencies.');
    }
  }

  // 2. Camera View Presets
  btnIso.addEventListener('click', () => {
    setActivePreset(btnIso);
    camera.position.set(2.5, 2.0, 3.5);
    controls.target.set(0, 0, 0);
  });
  btnFront.addEventListener('click', () => {
    setActivePreset(btnFront);
    camera.position.set(0, 0, 4.5);
    controls.target.set(0, 0, 0);
  });
  btnSide.addEventListener('click', () => {
    setActivePreset(btnSide);
    camera.position.set(4.5, 0, 0);
    controls.target.set(0, 0, 0);
  });
  btnTop.addEventListener('click', () => {
    setActivePreset(btnTop);
    camera.position.set(0, 5, 0);
    controls.target.set(0, 0, 0);
  });

  function setActivePreset(btn) {
    document.querySelectorAll('.preset-btn').forEach(b => b.classList.remove('active'));
    btn.classList.add('active');
  }

  // Interactive Shading & Lighting Modes
  function mapMaterials(material, transform) {
    return Array.isArray(material) ? material.map(transform) : transform(material);
  }

  function applyShadingMode(mode) {
    currentShadingMode = mode;
    if (!currentModelGroup) return;
    currentModelGroup.traverse(child => {
      if (!child.isMesh) return;
      if (child.material !== child._origMaterial) {
        mapMaterials(child.material, material => material.dispose());
      }
      child.material = mapMaterials(child._origMaterial, original => {
        const map = isTextureEnabled ? child._origTexture || original.map : null;
        const color = currentModelColor ?? original.color ?? 0xffffff;
        let material;
        if (mode === 'pbr') {
          material = original.isMeshStandardMaterial ? original.clone() : new THREE.MeshStandardMaterial();
          material.map = map || null;
          material.color.set(color);
          material.roughness = currentRoughness ?? original.roughness ?? 0.4;
          material.metalness = currentMetalness ?? original.metalness ?? 0.2;
        } else if (mode === 'unlit') {
          material = new THREE.MeshBasicMaterial({ color, map: map || null });
        } else if (mode === 'clay') {
          material = new THREE.MeshLambertMaterial({ color: 0xd1d5db });
        } else {
          material = new THREE.MeshNormalMaterial();
        }
        material.side = original.side;
        material.wireframe = isWireframe;
        material.skinning = !!child.isSkinnedMesh;
        material.morphTargets = !!child.morphTargetInfluences;
        material.morphNormals = !!child.geometry.morphAttributes.normal;
        if (mode === 'pbr' || mode === 'unlit') {
          material.vertexColors = !!child.geometry.attributes.color;
          material.transparent = original.transparent;
          material.opacity = original.opacity;
          material.alphaTest = original.alphaTest;
        }
        return material;
      });
    });
  }

  // r128 reads scene data synchronously, then encodes the GLB asynchronously.
  function withAssetMaterials(asset, serialize, pack = false) {
    const previews = new Map();
    const paused = action?.paused;
    const time = action?.time;
    try {
      action?.stop();
      asset.updateMatrixWorld(true);
      asset.traverse(child => {
        if (!child.isMesh) return;
        previews.set(child, child.material);
        child.material = mapMaterials(child._origMaterial, original => {
          const material = original.clone();
          if (child._origTexture) material.map = child._origTexture;
          if (pack) packMetalRough(material);
          return material;
        });
      });
      return serialize();
    } finally {
      for (const [child, material] of previews) child.material = material;
      if (action) {
        action.play();
        action.time = time;
        action.paused = paused;
        mixer.update(0);
      }
    }
  }

  // Shading Mode Buttons
  const modeUnlitBtn = document.getElementById('modeUnlitBtn');
  const modePbrBtn = document.getElementById('modePbrBtn');
  const modeClayBtn = document.getElementById('modeClayBtn');
  const modeNormalBtn = document.getElementById('modeNormalBtn');
  const lightingControlsContainer = document.getElementById('lightingControlsContainer');

  function setActiveModeBtn(btn) {
    [modeUnlitBtn, modePbrBtn, modeClayBtn, modeNormalBtn].forEach(b => {
      if (b) b.classList.remove('active');
    });
    if (btn) btn.classList.add('active');
  }

  if (modeUnlitBtn) {
    modeUnlitBtn.addEventListener('click', () => {
      setActiveModeBtn(modeUnlitBtn);
      applyShadingMode('unlit');
      if (lightingControlsContainer) lightingControlsContainer.style.opacity = '0.5';
    });
  }
  if (modePbrBtn) {
    modePbrBtn.addEventListener('click', () => {
      setActiveModeBtn(modePbrBtn);
      applyShadingMode('pbr');
      if (lightingControlsContainer) lightingControlsContainer.style.opacity = '1';
    });
  }
  if (modeClayBtn) {
    modeClayBtn.addEventListener('click', () => {
      setActiveModeBtn(modeClayBtn);
      applyShadingMode('clay');
      if (lightingControlsContainer) lightingControlsContainer.style.opacity = '1';
    });
  }
  if (modeNormalBtn) {
    modeNormalBtn.addEventListener('click', () => {
      setActiveModeBtn(modeNormalBtn);
      applyShadingMode('normals');
      if (lightingControlsContainer) lightingControlsContainer.style.opacity = '0.5';
    });
  }

  // Interactive Light Angle (Orbit around model 360°)
  const lightAngleSlider = document.getElementById('lightAngleSlider');
  const lightAngleVal = document.getElementById('lightAngleVal');
  if (lightAngleSlider) {
    lightAngleSlider.addEventListener('input', (e) => {
      const deg = parseFloat(e.target.value);
      if (lightAngleVal) lightAngleVal.textContent = `${deg}°`;
      const rad = (deg * Math.PI) / 180;
      const dist = 10;
      dirLight1.position.set(dist * Math.cos(rad), 8, dist * Math.sin(rad));
    });
  }

  // Key Light Intensity
  const keyLightSlider = document.getElementById('keyLightSlider');
  const keyLightVal = document.getElementById('keyLightVal');
  if (keyLightSlider) {
    keyLightSlider.addEventListener('input', (e) => {
      const val = parseFloat(e.target.value);
      if (keyLightVal) keyLightVal.textContent = val.toFixed(1);
      dirLight1.intensity = val;
    });
  }

  // Ambient Light Intensity
  const ambientLightSlider = document.getElementById('ambientLightSlider');
  const ambientLightVal = document.getElementById('ambientLightVal');
  if (ambientLightSlider) {
    ambientLightSlider.addEventListener('input', (e) => {
      const val = parseFloat(e.target.value);
      if (ambientLightVal) ambientLightVal.textContent = val.toFixed(1);
      hemiLight.intensity = val;
    });
  }

  // Model Color Swatches
  document.querySelectorAll('#modelColorPicker .color-swatch').forEach(swatch => {
    swatch.addEventListener('click', () => {
      document.querySelectorAll('#modelColorPicker .color-swatch').forEach(s => s.classList.remove('active'));
      swatch.classList.add('active');
      const hex = swatch.dataset.color;
      currentModelColor = parseInt(hex.replace('#', '0x'), 16);
      applyShadingMode(currentShadingMode);
    });
  });

  // Roughness & Metalness
  const roughnessSlider = document.getElementById('roughnessSlider');
  const roughnessVal = document.getElementById('roughnessVal');
  if (roughnessSlider) {
    roughnessSlider.addEventListener('input', (e) => {
      currentRoughness = parseFloat(e.target.value);
      if (roughnessVal) roughnessVal.textContent = currentRoughness.toFixed(2);
      applyShadingMode(currentShadingMode);
    });
  }

  const metalnessSlider = document.getElementById('metalnessSlider');
  const metalnessVal = document.getElementById('metalnessVal');
  if (metalnessSlider) {
    metalnessSlider.addEventListener('input', (e) => {
      currentMetalness = parseFloat(e.target.value);
      if (metalnessVal) metalnessVal.textContent = currentMetalness.toFixed(2);
      applyShadingMode(currentShadingMode);
    });
  }

  // Reset Camera
  resetCamBtn.addEventListener('click', () => {
    camera.position.set(2.5, 2.0, 3.5);
    controls.target.set(0, 0, 0);
    controls.update();
  });

  // Wireframe Toggle
  wireframeToggle.addEventListener('change', (e) => {
    isWireframe = e.target.checked;
    applyShadingMode(currentShadingMode);
  });

  // Grid Toggle (Off by default for an uncluttered viewport)
  if (gridToggle) {
    gridToggle.checked = false;
    gridToggle.addEventListener('change', (e) => {
      gridHelper.visible = e.target.checked;
    });
  }

  // Turntable Speed Slider
  if (turntableSpeed) {
    turntableSpeed.addEventListener('input', (e) => {
      currentTurntableSpeed = parseFloat(e.target.value);
    });
  }

  // Texture On/Off Toggle
  if (textureToggle) {
    textureToggle.addEventListener('change', (e) => {
      isTextureEnabled = e.target.checked;
      applyShadingMode(currentShadingMode);
    });
  }

  // Flip Texture (Vertical Y) Handler
  function handleFlipYChange(newFlipY) {
    isFlipY = newFlipY;
    if (flipYToggle) flipYToggle.checked = isFlipY;
    if (dockFlipYToggle) dockFlipYToggle.checked = isFlipY;

    if (currentTextureObject) {
      currentTextureObject.flipY = isFlipY;
      currentTextureObject.needsUpdate = true;
    }
    if (currentModelGroup) {
      currentModelGroup.traverse((child) => {
        if (child.isMesh && child.material) {
          child.material.needsUpdate = true;
        }
      });
    }
  }

  if (flipYToggle) {
    flipYToggle.checked = isFlipY;
    flipYToggle.addEventListener('change', (e) => handleFlipYChange(e.target.checked));
  }
  if (dockFlipYToggle) {
    dockFlipYToggle.checked = isFlipY;
    dockFlipYToggle.addEventListener('change', (e) => handleFlipYChange(e.target.checked));
  }

  // Axes Helper Toggle
  if (axesToggle) {
    axesToggle.addEventListener('change', (e) => {
      axesHelper.visible = e.target.checked;
    });
  }

  // Bounding Box Helper Toggle
  if (bboxToggle) {
    bboxToggle.addEventListener('change', (e) => {
      if (boxHelper) boxHelper.visible = e.target.checked;
    });
  }

  // Exposure Slider
  exposureSlider.addEventListener('input', (e) => {
    const val = parseFloat(e.target.value);
    dirLight1.intensity = val;
    hemiLight.intensity = val * 0.7;
  });

  // Studio Background Color Swatches
  document.querySelectorAll('#bgColorPicker .color-swatch').forEach(swatch => {
    swatch.addEventListener('click', () => {
      document.querySelectorAll('#bgColorPicker .color-swatch').forEach(s => s.classList.remove('active'));
      swatch.classList.add('active');
      viewerArea.style.background = swatch.dataset.bg;
    });
  });

  // HD Snapshot
  snapshotBtn.addEventListener('click', () => {
    renderer.render(scene, camera);
    const dataUrl = renderer.domElement.toDataURL('image/png');
    const a = document.createElement('a');
    a.href = dataUrl;
    a.download = `${modelTitle.textContent.replace(/\.[^/.]+$/, '')}_HD_Snapshot.png`;
    a.click();
  });

  // Download GLB (Binary glTF with embedded textures)
  if (downloadGlbBtn) {
    downloadGlbBtn.addEventListener('click', () => {
      if (!currentModelGroup) {
        showError('Pehle 3D model load karein.');
        return;
      }
      const outName = (currentName.replace(/\.[^/.]+$/, '') || 'model') + '.glb';
      exportSceneToGLB(currentAsset, outName);
    });
  }

  // Download Model File (OBJ)
  downloadBtn.addEventListener('click', () => {
    if (currentModelGroup) {
      exportSceneToOBJ(currentModelGroup, (currentName.replace(/\.[^/.]+$/, '') || 'model') + '.obj');
    }
  });

  // Download STL (3D Printing binary format)
  if (downloadStlBtn) {
    downloadStlBtn.addEventListener('click', () => {
      if (!currentModelGroup) {
        showError('Pehle 3D model load karein.');
        return;
      }
      exportSceneToSTL(currentModelGroup, (currentName.replace(/\.[^/.]+$/, '') || 'model') + '.stl');
    });
  }

  // Download JSON (Three.js Object3D / BufferGeometry format)
  if (downloadJsonBtn) {
    downloadJsonBtn.addEventListener('click', () => {
      if (!currentModelGroup) {
        showError('Pehle 3D model load karein.');
        return;
      }
      exportSceneToJSON(currentAsset, (currentName.replace(/\.[^/.]+$/, '') || 'model') + '.json');
    });
  }

  // Download PLY
  if (downloadPlyBtn) {
    downloadPlyBtn.addEventListener('click', () => {
      if (!currentModelGroup) {
        showError('Pehle 3D model load karein.');
        return;
      }
      exportSceneToPLY(currentModelGroup, (currentName.replace(/\.[^/.]+$/, '') || 'model') + '.ply');
    });
  }

  // Download Texture PNG
  function triggerDownloadTexture() {
    if (!currentTextureDataUrl) {
      showError('Texture map image available nahi hai.');
      return;
    }
    const a = document.createElement('a');
    a.href = currentTextureDataUrl;
    a.download = (currentName.replace(/\.[^/.]+$/, '') || 'model') + '_texture.png';
    document.body.appendChild(a);
    a.click();
    a.remove();
  }

  if (downloadTexBtn) downloadTexBtn.addEventListener('click', triggerDownloadTexture);
  if (sideDownloadTexBtn) sideDownloadTexBtn.addEventListener('click', triggerDownloadTexture);

  function exportSceneToGLB(sceneObject, fileName = 'model.glb') {
    if (!window.THREE || !window.THREE.GLTFExporter) {
      showError('GLTFExporter script missing.');
      return;
    }
    const exporter = new THREE.GLTFExporter();
    try {
      withAssetMaterials(sceneObject, () => exporter.parse(
        sceneObject,
        (glbBuffer) => {
          const blob = new Blob([glbBuffer], { type: 'model/gltf-binary' });
          const a = document.createElement('a');
          a.href = URL.createObjectURL(blob);
          setTimeout(() => URL.revokeObjectURL(a.href), 30000);
          a.download = fileName;
          document.body.appendChild(a);
          a.click();
          a.remove();
        },
        { binary: true, embedImages: true, animations: clips, onlyVisible: false }
      ), true);
    } catch (error) {
      showError("GLB export failed: " + error.message);
    }
  }

  function exportSceneToJSON(sceneObject, fileName = 'model.json') {
    if (!sceneObject) {
      showError('Pehle 3D model load karein.');
      return;
    }
    try {
      const json = withAssetMaterials(sceneObject, () => sceneObject.toJSON());
      const jsonString = JSON.stringify(json, null, 2);
      const blob = new Blob([jsonString], { type: 'application/json' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = fileName;
      document.body.appendChild(a);
      a.click();
      a.remove();
    } catch (err) {
      showError('JSON Export failed: ' + err.message);
    }
  }

  // Remove only the viewer's centering, scale and turntable rotation during export.
  function toAssetSpace(child) {
    child.updateWorldMatrix(true, false);
    return currentAsset.parent.matrixWorld.clone().invert().multiply(child.matrixWorld).elements;
  }

  function exportSceneToOBJ(sceneObject, fileName = 'model.obj') {
    let verts = [];
    let uvs = [];
    let faces = [];
    let vOffset = 0;
    const baseName = fileName.replace(/\.[^/.]+$/, '');

    sceneObject.traverse((child) => {
      if (child.isMesh && child.geometry) {
        const geom = child.geometry;
        const pos = geom.attributes.position;
        const uvAttr = geom.attributes.uv;
        if (!pos) return;
        const m = toAssetSpace(child);

        for (let i = 0; i < pos.count; i++) {
          let x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
          if (m && m.length >= 16) {
            const nx = m[0]*x + m[4]*y + m[8]*z + m[12];
            const ny = m[1]*x + m[5]*y + m[9]*z + m[13];
            const nz = m[2]*x + m[6]*y + m[10]*z + m[14];
            if (Number.isFinite(nx) && Number.isFinite(ny) && Number.isFinite(nz)) {
              x = nx; y = ny; z = nz;
            }
          }
          const fx = Number.isFinite(x) ? x : 0;
          const fy = Number.isFinite(y) ? y : 0;
          const fz = Number.isFinite(z) ? z : 0;
          verts.push(`v ${fx.toFixed(5)} ${fy.toFixed(5)} ${fz.toFixed(5)}`);

          if (!uvAttr) uvs.push("vt 0 0");
          if (uvAttr) {
            let u = uvAttr.getX(i);
            let v = uvAttr.getY(i);
            uvs.push(`vt ${Number.isFinite(u) ? u.toFixed(5) : '0.00000'} ${Number.isFinite(v) ? v.toFixed(5) : '0.00000'}`);
          }
        }

        const hasUv = Boolean(uvAttr);
        if (geom.index) {
          for (let i = 0; i < geom.index.count; i += 3) {
            const i1 = geom.index.getX(i) + 1 + vOffset;
            const i2 = geom.index.getX(i + 1) + 1 + vOffset;
            const i3 = geom.index.getX(i + 2) + 1 + vOffset;
            if (hasUv) {
              faces.push(`f ${i1}/${i1} ${i2}/${i2} ${i3}/${i3}`);
            } else {
              faces.push(`f ${i1} ${i2} ${i3}`);
            }
          }
        } else {
          for (let i = 0; i < pos.count; i += 3) {
            const i1 = i + 1 + vOffset;
            const i2 = i + 2 + vOffset;
            const i3 = i + 3 + vOffset;
            if (hasUv) {
              faces.push(`f ${i1}/${i1} ${i2}/${i2} ${i3}/${i3}`);
            } else {
              faces.push(`f ${i1} ${i2} ${i3}`);
            }
          }
        }
        vOffset += pos.count;
      }
    });

    let header = `# Exported 3D Model\n`;
    if (currentTextureDataUrl) {
      header += `mtllib ${baseName}.mtl\nusemtl material_0\n`;
    }
    const objText = `${header}${verts.join('\n')}\n${uvs.join('\n')}\n${faces.join('\n')}\n`;
    const blob = new Blob([objText], { type: 'text/plain' });
    const link = document.createElement('a');
    link.href = URL.createObjectURL(blob);
    link.download = fileName;
    document.body.appendChild(link);
    link.click();
    link.remove();

    // If texture is present, also download the accompanying .mtl file!
    if (currentTextureDataUrl) {
      const mtlText = `# Material for ${fileName}\nnewmtl material_0\nKa 1.000 1.000 1.000\nKd 1.000 1.000 1.000\nKs 0.000 0.000 0.000\nd 1.0\nillum 2\nmap_Kd ${baseName}_texture.png\n`;
      const mtlBlob = new Blob([mtlText], { type: 'text/plain' });
      const mtlLink = document.createElement('a');
      mtlLink.href = URL.createObjectURL(mtlBlob);
      mtlLink.download = `${baseName}.mtl`;
      document.body.appendChild(mtlLink);
      mtlLink.click();
      mtlLink.remove();
    }
  }

  function exportSceneToPLY(sceneObject, fileName = 'model.ply') {
    let verts = [];
    let faces = [];
    let vOffset = 0;

    sceneObject.traverse((child) => {
      if (child.isMesh && child.geometry) {
        const geom = child.geometry;
        const pos = geom.attributes.position;
        if (!pos) return;
        const m = toAssetSpace(child);

        for (let i = 0; i < pos.count; i++) {
          let x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
          if (m && m.length >= 16) {
            const nx = m[0]*x + m[4]*y + m[8]*z + m[12];
            const ny = m[1]*x + m[5]*y + m[9]*z + m[13];
            const nz = m[2]*x + m[6]*y + m[10]*z + m[14];
            if (Number.isFinite(nx) && Number.isFinite(ny) && Number.isFinite(nz)) {
              x = nx; y = ny; z = nz;
            }
          }
          verts.push(`${x.toFixed(5)} ${y.toFixed(5)} ${z.toFixed(5)}`);
        }

        if (geom.index) {
          for (let i = 0; i < geom.index.count; i += 3) {
            faces.push(`3 ${geom.index.getX(i) + vOffset} ${geom.index.getX(i + 1) + vOffset} ${geom.index.getX(i + 2) + vOffset}`);
          }
        } else {
          for (let i = 0; i < pos.count; i += 3) {
            faces.push(`3 ${i + vOffset} ${i + 1 + vOffset} ${i + 2 + vOffset}`);
          }
        }
        vOffset += pos.count;
      }
    });

    const header = [
      'ply',
      'format ascii 1.0',
      `element vertex ${verts.length}`,
      'property float x',
      'property float y',
      'property float z',
      `element face ${faces.length}`,
      'property list uchar int vertex_indices',
      'end_header\n'
    ].join('\n');

    const plyText = header + verts.join('\n') + '\n' + faces.join('\n') + '\n';
    const blob = new Blob([plyText], { type: 'text/plain' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = fileName;
    document.body.appendChild(a);
    a.click();
    a.remove();
  }

  function exportSceneToSTL(sceneObject, fileName = 'model.stl') {
    let triangles = [];
    sceneObject.traverse((child) => {
      if (child.isMesh && child.geometry) {
        const geom = child.geometry;
        const pos = geom.attributes.position;
        if (!pos) return;
        const m = toAssetSpace(child);

        function getV(idx) {
          let x = pos.getX(idx), y = pos.getY(idx), z = pos.getZ(idx);
          if (m) {
            return {
              x: m[0]*x + m[4]*y + m[8]*z + m[12],
              y: m[1]*x + m[5]*y + m[9]*z + m[13],
              z: m[2]*x + m[6]*y + m[10]*z + m[14]
            };
          }
          return { x, y, z };
        }

        if (geom.index) {
          for (let i = 0; i < geom.index.count; i += 3) {
            triangles.push([getV(geom.index.getX(i)), getV(geom.index.getX(i+1)), getV(geom.index.getX(i+2))]);
          }
        } else {
          for (let i = 0; i < pos.count; i += 3) {
            triangles.push([getV(i), getV(i+1), getV(i+2)]);
          }
        }
      }
    });

    if (triangles.length === 0) return;

    const buffer = new ArrayBuffer(84 + (50 * triangles.length));
    const view = new DataView(buffer);
    view.setUint32(80, triangles.length, true);

    let offset = 84;
    for (const [v1, v2, v3] of triangles) {
      const ax = v2.x - v1.x, ay = v2.y - v1.y, az = v2.z - v1.z;
      const bx = v3.x - v1.x, by = v3.y - v1.y, bz = v3.z - v1.z;
      const nx = ay * bz - az * by;
      const ny = az * bx - ax * bz;
      const nz = ax * by - ay * bx;
      const len = Math.hypot(nx, ny, nz) || 1;

      view.setFloat32(offset, nx / len, true); offset += 4;
      view.setFloat32(offset, ny / len, true); offset += 4;
      view.setFloat32(offset, nz / len, true); offset += 4;

      view.setFloat32(offset, v1.x, true); offset += 4;
      view.setFloat32(offset, v1.y, true); offset += 4;
      view.setFloat32(offset, v1.z, true); offset += 4;

      view.setFloat32(offset, v2.x, true); offset += 4;
      view.setFloat32(offset, v2.y, true); offset += 4;
      view.setFloat32(offset, v2.z, true); offset += 4;

      view.setFloat32(offset, v3.x, true); offset += 4;
      view.setFloat32(offset, v3.y, true); offset += 4;
      view.setFloat32(offset, v3.z, true); offset += 4;

      view.setUint16(offset, 0, true); offset += 2;
    }

    const blob = new Blob([buffer], { type: 'application/octet-stream' });
    const link = document.createElement('a');
    link.href = URL.createObjectURL(blob);
    link.download = fileName;
    link.click();
  }

  // Open Local File
  openFileBtn.addEventListener('click', () => {
    localFileInput.click();
  });

  localFileInput.addEventListener('change', (e) => {
    const file = e.target.files[0];
    if (file) parseLocalFile(file);
  });

  // Drag and Drop support
  window.addEventListener('dragover', (e) => {
    e.preventDefault();
    dropOverlay.style.display = 'flex';
  });
  window.addEventListener('dragleave', (e) => {
    if (e.target === dropOverlay) dropOverlay.style.display = 'none';
  });
  window.addEventListener('drop', (e) => {
    e.preventDefault();
    dropOverlay.style.display = 'none';
    const file = e.dataTransfer.files[0];
    if (file) parseLocalFile(file);
  });

  function parseLocalFile(file) {
    const format = file.name.split('.').pop().toUpperCase();
    if (['PNG', 'JPG', 'JPEG', 'WEBP'].includes(format)) {
      const reader = new FileReader();
      reader.onload = () => applyTexture(reader.result);
      reader.readAsDataURL(file);
      return;
    }
    loadModelFromUrl('', format, file.name, file);
  }

  // Initial Load
  if (params.has('scene')) {
    previewScene(params.get('scene') === 'download');
  } else if (rawModelUrl) {
    urlDisplay.textContent = rawModelUrl;
    loadModelFromUrl(rawModelUrl, currentFormat, currentName);
  } else {
    loadingSpinner.style.display = 'none';
    statStatus.textContent = 'Ready (Open or Drag File)';
  }
});
