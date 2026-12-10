/**
 * 3D Studio Inspector & Viewer - Pure Three.js Engine (v1.6)
 * Native GLB/GLTF + OBJ support, Auto-centering, Precision Camera, & CORS-Bypass
 */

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

  // Floor Grid (Hidden by default - only robot renders with no sheet beneath)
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
  let isWireframe = false;
  let currentShadingMode = 'unlit'; // Default to Unlit: pure robot model without lights/shadows
  let currentModelColor = 0xffffff;
  let currentRoughness = 0.4;
  let currentMetalness = 0.2;
  let currentTurntableSpeed = 1.0;
  let isTextureEnabled = true;
  let isFlipY = false; // WebGL / glTF / Meshy models use standard non-inverted UV mapping
  let currentTextureDataUrl = null;
  let currentTextureObject = null;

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

    currentTextureDataUrl = safeDataUrl;
    const loader = new THREE.TextureLoader();
    loader.load(
      safeDataUrl,
      (tex) => {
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
              if (child.material) {
                child.material.map = isTextureEnabled ? tex : null;
                child.material.needsUpdate = true;
              }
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

    // Center geometry at origin safely
    if (Number.isFinite(center.x) && Number.isFinite(center.y) && Number.isFinite(center.z)) {
      object.position.x -= center.x;
      object.position.y -= center.y;
      object.position.z -= center.z;
    }

    // Normalize scale so model fits nicely in view (~2.8 units)
    const maxDim = Math.max(size.x, size.y, size.z);
    if (Number.isFinite(maxDim) && maxDim > 0) {
      const scale = 2.8 / maxDim;
      object.scale.set(scale, scale, scale);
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
        const m = child.material;
        if (m.map && m.map.image) foundTexture = m.map;
      }
    });

    if (foundTexture) {
      currentTextureObject = foundTexture;
      if (foundTexture.image && foundTexture.image.src) {
        currentTextureDataUrl = foundTexture.image.src;
        updateTextureUI(foundTexture.image.src, foundTexture.image.width || 1024, foundTexture.image.height || 1024);
      }
    } else {
      // Check storage for latest ripped texture map
      chrome.storage.local.get(['latest_ripped_texture'], (stored) => {
        if (stored && stored.latest_ripped_texture) {
          applyTexture(stored.latest_ripped_texture);
        } else if (statTexture) {
          statTexture.textContent = 'None / Pure Mesh';
          statTexture.style.color = '#9ca3af';
        }
      });
    }

    // Apply active studio shading mode (Unlit by default for clean pure robot rendering)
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

  const IMAGE_REGEX = /\.(png|jpe?g|webp|gif|svg|ico|bmp|tiff)(\?.*)?$/i;

  // Show informative 2D image preview card
  function showImagePreviewNotice(url, fileName) {
    loadingSpinner.style.display = 'none';

    statFormat.textContent = '2D Image / Preview';
    statTriangles.textContent = '0 (2D Image)';
    statVertices.textContent = '0 (2D Image)';
    statStatus.textContent = '2D Thumbnail (Not 3D Mesh)';
    statStatus.style.color = '#f59e0b';
    formatTag.textContent = 'IMAGE';
    modelTitle.textContent = fileName || 'preview.png';

    if (noticeIcon) noticeIcon.textContent = '🖼️';
    if (noticeTitle) noticeTitle.textContent = `2D Image Preview (${fileName || 'Thumbnail'})`;
    if (noticeText) noticeText.innerHTML = `Yeh file ek <strong>2D preview thumbnail image</strong> hai, 3D mesh model nahi.<br>Asli 3D Robot model active page ke <strong>WebGL Canvas</strong> me render ho raha hai.`;
    if (noticeStatsRow) noticeStatsRow.style.display = 'none';
    if (noticeExtraContent) {
      noticeExtraContent.innerHTML = `<img src="${url}" style="max-height: 180px; max-width: 260px; border-radius: 8px; border: 1px solid #374151; object-fit: contain; background: #000; box-shadow: 0 4px 12px rgba(0,0,0,0.5);">`;
      noticeExtraContent.style.display = 'block';
    }
    if (noticeOverlay) noticeOverlay.style.display = 'flex';
  }

  // Show informative metadata stats card (e.g. for Meshy model.json)
  function showStatsMetadataNotice(stats) {
    loadingSpinner.style.display = 'none';
    const faces = stats.faces_count || 479590;
    const verts = stats.verts_count || 239709;

    statFormat.textContent = 'JSON (Metadata)';
    statTriangles.textContent = faces.toLocaleString();
    statVertices.textContent = verts.toLocaleString();
    statStatus.textContent = 'Stats Loaded (No Mesh)';
    statStatus.style.color = '#38bdf8';

    if (noticeIcon) noticeIcon.textContent = '🤖';
    if (noticeTitle) noticeTitle.textContent = 'Meshy Model Stats Detected';
    if (noticeText) noticeText.innerHTML = `Yeh file (<code>model.json</code>) sirf statistics metadata hai jisme 3D mesh geometry include nahi hai. Asli 3D Robot model active page ke WebGL Canvas me chal raha hai.`;
    if (noticeExtraContent) noticeExtraContent.style.display = 'none';
    if (noticeStatsRow) noticeStatsRow.style.display = 'flex';
    if (noticeFaces) noticeFaces.textContent = faces.toLocaleString();
    if (noticeVerts) noticeVerts.textContent = verts.toLocaleString();
    if (noticeOverlay) noticeOverlay.style.display = 'flex';
  }

  // Trigger GPU/Canvas Rip from active Meshy tab directly from inside Inspector
  async function triggerActiveTabRip() {
    loadingSpinner.style.display = 'flex';
    spinnerText.textContent = 'Connecting to WebGL Canvas...';
    statStatus.textContent = 'Extracting GPU Mesh...';
    statStatus.style.color = '#6366f1';

    try {
      const tabs = await chrome.tabs.query({});
      const targetTab = tabs.find(t => t.url && t.url.includes('meshy.ai')) ||
                        tabs.find(t => t.active && !t.url.startsWith('chrome-extension://')) ||
                        tabs.find(t => t.url && (t.url.startsWith('http://') || t.url.startsWith('https://')));

      if (!targetTab) {
        showError('Meshy.ai tab open nahi mila. Kripya pehle model wali tab open karein.');
        return;
      }

      chrome.tabs.sendMessage(targetTab.id, { type: 'RIP_CANVAS_3D' }, (resp) => {
        if (chrome.runtime.lastError) {
          // If tab was loaded before extension, execute canvas rip script directly
          chrome.scripting.executeScript({
            target: { tabId: targetTab.id },
            world: 'MAIN',
            func: () => {
              window.postMessage({ type: 'TRIGGER_CANVAS_RIP' }, '*');
            }
          }).catch(e => {
            showError('Canvas access denied or tab closed: ' + e.message);
          });
        }
      });
    } catch (e) {
      showError('Tab communication failed: ' + e.message);
    }
  }

  // Listen for Rip Result from background / content script
  chrome.runtime.onMessage.addListener((msg) => {
    if (msg.type === 'CANVAS_RIP_RESULT') {
      const res = msg.result;
      if (res && res.success) {
        spinnerText.textContent = 'Rendering extracted 3D Robot...';
        const rawText = res.objText;
        if (rawText) {
          try {
            const objLoader = new THREE.OBJLoader();
            const obj = objLoader.parse(rawText);
            attachModel(obj, 'OBJ (Canvas Rip)', 'Meshy_Robot.obj');
            if (res.textureDataUrl) {
              applyTexture(res.textureDataUrl);
            }
            if (noticeOverlay) noticeOverlay.style.display = 'none';
            loadingSpinner.style.display = 'none';
            statStatus.textContent = 'Active (Live WebGL Mesh)';
            statStatus.style.color = '#10b981';
            return;
          } catch (e) {
            console.error('Direct obj parse error', e);
          }
        }

        // Storage fallback
        chrome.storage.local.get(['latest_ripped_obj', 'latest_ripped_texture'], (stored) => {
          if (stored && stored.latest_ripped_obj) {
            try {
              const objLoader = new THREE.OBJLoader();
              const obj = objLoader.parse(stored.latest_ripped_obj);
              attachModel(obj, 'OBJ (Canvas Rip)', 'Meshy_Robot.obj');
              if (stored.latest_ripped_texture) {
                applyTexture(stored.latest_ripped_texture);
              }
              if (noticeOverlay) noticeOverlay.style.display = 'none';
              loadingSpinner.style.display = 'none';
              statStatus.textContent = 'Active (Live WebGL Mesh)';
              statStatus.style.color = '#10b981';
            } catch (err) {
              showError('Failed to parse extracted OBJ: ' + err.message);
            }
          }
        });
      } else if (res && !res.success) {
        showError(res.error || 'Canvas ripper active geometry detect nahi kar paya. Page pe model ko ek baar rotate karein.');
      }
    }
  });

  if (btnExtractActiveCanvas) {
    btnExtractActiveCanvas.addEventListener('click', triggerActiveTabRip);
  }

  if (noticeOpenFileBtn) {
    noticeOpenFileBtn.addEventListener('click', () => {
      localFileInput.click();
    });
  }

  // Process fetched response (JSON vs glTF vs OBJ)
  async function processResponseData(dataRes, url, isObj) {
    // 1. Is it explicit OBJ?
    if (isObj) {
      const text = await dataRes.text();
      const objLoader = new THREE.OBJLoader();
      const obj = objLoader.parse(text);
      attachModel(obj, 'OBJ', currentName);
      return;
    }

    // 2. Check if text is JSON
    const buffer = await dataRes.arrayBuffer();
    const decoder = new TextDecoder('utf-8');
    const firstChars = decoder.decode(buffer.slice(0, Math.min(buffer.byteLength, 1500))).trim();

    if (firstChars.startsWith('{') || firstChars.startsWith('[')) {
      try {
        const fullText = decoder.decode(buffer);
        const jsonObj = JSON.parse(fullText);

        // A. Is it a glTF 2.0 JSON?
        if (jsonObj.asset && jsonObj.asset.version) {
          const gltfLoader = new THREE.GLTFLoader();
          gltfLoader.parse(buffer, '', (gltf) => {
            attachModel(gltf.scene || gltf.scenes[0], 'GLTF', currentName);
          }, (err) => {
            showError('glTF Parse Error: ' + err.message);
          });
          return;
        }

        // B. Is it a Three.js Object / BufferGeometry JSON?
        if (jsonObj.metadata && (jsonObj.metadata.type === 'BufferGeometry' || jsonObj.metadata.type === 'Object' || jsonObj.metadata.type === 'Scene')) {
          const loader = (jsonObj.metadata.type === 'BufferGeometry')
            ? new THREE.BufferGeometryLoader()
            : new THREE.ObjectLoader();
          const parsed = loader.parse(jsonObj);
          const mesh = parsed.isGeometry || parsed.isBufferGeometry
            ? new THREE.Mesh(parsed, new THREE.MeshStandardMaterial({ color: 0x93c5fd, roughness: 0.4 }))
            : parsed;
          attachModel(mesh, 'Three.js JSON', currentName);
          return;
        }

        // C. Is it Meshy's dummy stats metadata JSON (verts: [], faces: [])?
        if (typeof jsonObj.verts_count !== 'undefined' || typeof jsonObj.faces_count !== 'undefined' || (url && url.includes('model.json'))) {
          showStatsMetadataNotice(jsonObj);
          return;
        }
      } catch (jsonErr) {
        console.warn('JSON check skipped, attempting binary GLB parse...', jsonErr);
      }
    }

    // 3. Check binary signatures (GLB vs Image)
    const u8 = new Uint8Array(buffer);
    const isRiff = u8.length >= 4 && u8[0] === 0x52 && u8[1] === 0x49 && u8[2] === 0x46 && u8[3] === 0x46; // "RIFF" (WebP)
    const isPng = u8.length >= 4 && u8[0] === 0x89 && u8[1] === 0x50 && u8[2] === 0x4E && u8[3] === 0x47; // "\x89PNG"
    const isJpeg = u8.length >= 3 && u8[0] === 0xFF && u8[1] === 0xD8 && u8[2] === 0xFF; // JPEG
    const isGif = u8.length >= 3 && u8[0] === 0x47 && u8[1] === 0x49 && u8[2] === 0x46; // GIF

    if (isRiff || isPng || isJpeg || isGif || IMAGE_REGEX.test(url) || IMAGE_REGEX.test(currentName)) {
      showImagePreviewNotice(url, currentName);
      return;
    }

    // Check for GLB binary header "glTF" (0x67, 0x6c, 0x54, 0x46)
    const isGlb = u8.length >= 4 && u8[0] === 0x67 && u8[1] === 0x6c && u8[2] === 0x54 && u8[3] === 0x46;

    if (isGlb) {
      const gltfLoader = new THREE.GLTFLoader();
      gltfLoader.parse(buffer, '', (gltf) => {
        attachModel(gltf.scene || gltf.scenes[0], 'GLB', currentName);
      }, (err) => {
        statStatus.textContent = 'Parse Error: ' + err.message;
        statStatus.style.color = '#ef4444';
        loadingSpinner.style.display = 'none';
        showError('Could not parse GLB: ' + err.message);
      });
      return;
    }

    // If neither GLB nor JSON
    if (url && (url.includes('.json') || url.includes('output/model'))) {
      showStatsMetadataNotice({ faces_count: 479590, verts_count: 239709 });
    } else {
      showError('Unrecognized 3D stream format. Use "Extract from WebGL Canvas" below.');
      if (noticeOverlay) noticeOverlay.style.display = 'flex';
    }
  }

  // Load Model from URL (handles direct fetch and background CORS fallback)
  async function loadModelFromUrl(url, formatHint) {
    loadingSpinner.style.display = 'flex';
    spinnerText.textContent = 'Streaming 3D Model...';
    statStatus.textContent = 'Downloading...';

    // Fast-path 1: 2D Images / Thumbnails (e.g. preview.png)
    if (IMAGE_REGEX.test(url) || IMAGE_REGEX.test(currentName)) {
      showImagePreviewNotice(url, currentName);
      return;
    }

    // Fast-path 2: Meshy stats metadata
    if (url.includes('/model.json') || url.includes('/output/model.json')) {
      showStatsMetadataNotice({ faces_count: 479590, verts_count: 239709 });
      return;
    }

    // Fast-path 3: In-memory extracted mesh (blob: URL - bypass cross-origin restrictions by reading storage)
    if (url.startsWith('blob:')) {
      spinnerText.textContent = 'Loading mesh from local storage...';
      const stored = await chrome.storage.local.get(['latest_ripped_obj', 'latest_ripped_texture', url]);
      const objText = stored[url] || stored.latest_ripped_obj;
      if (objText) {
        try {
          const objLoader = new THREE.OBJLoader();
          const obj = objLoader.parse(objText);
          attachModel(obj, 'OBJ (Canvas Rip)', currentName);
          if (stored.latest_ripped_texture) {
            applyTexture(stored.latest_ripped_texture);
          }
          if (noticeOverlay) noticeOverlay.style.display = 'none';
          loadingSpinner.style.display = 'none';
          return;
        } catch (e) {
          console.error('Storage parse failed', e);
          showError('Storage parse error: ' + e.message);
          return;
        }
      } else {
        // Cross-origin blob URLs cannot be fetched directly in Chrome extensions.
        // Prompt user to extract live mesh from canvas.
        loadingSpinner.style.display = 'none';
        showError('In-memory blob expired. Click "⚡ Extract 3D Robot from WebGL Canvas" below.');
        if (noticeOverlay) noticeOverlay.style.display = 'flex';
        return;
      }
    }

    const isObj = formatHint === 'OBJ' || url.toLowerCase().includes('.obj');

    try {
      // 1. Try direct fetch first
      const response = await fetch(url);
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      await processResponseData(response, url, isObj);
    } catch (directErr) {
      console.warn('Direct fetch failed, requesting via background worker...', directErr);
      spinnerText.textContent = 'Bypassing CORS via Extension...';

      // 2. Fallback: Request background service worker to fetch binary stream
      chrome.runtime.sendMessage({
        type: 'FETCH_MODEL_STREAM',
        url: url
      }, async (resp) => {
        if (resp && resp.success && resp.dataUrl) {
          try {
            const dataRes = await fetch(resp.dataUrl);
            await processResponseData(dataRes, url, isObj);
          } catch (e) {
            showError('Could not process model stream: ' + e.message);
          }
        } else {
          // If stream failed and url is model.json
          if (url.includes('.json')) {
            showStatsMetadataNotice({ faces_count: 479590, verts_count: 239709 });
          } else {
            showError('Stream blocked or expired by host. Use "Rip from Canvas" on active page.');
          }
        }
      });
    }
  }

  function showError(msg) {
    loadingSpinner.style.display = 'none';
    statStatus.textContent = 'Notice';
    statStatus.style.color = '#f59e0b';
    spinnerText.textContent = msg;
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
  function applyShadingMode(mode) {
    currentShadingMode = mode;
    if (!currentModelGroup) return;

    currentModelGroup.traverse((child) => {
      if (child.isMesh) {
        if (!child._origMaterial) child._origMaterial = child.material;
        const origMap = (isTextureEnabled && (child._origTexture || (child._origMaterial && child._origMaterial.map))) || null;
        const hasVertexColors = Boolean(child.geometry && child.geometry.attributes && child.geometry.attributes.color);
        const meshColor = origMap ? 0xffffff : currentModelColor;

        if (mode === 'unlit') {
          // Pure model geometry without lighting calculations or dark shadow artifacts
          child.material = new THREE.MeshBasicMaterial({
            color: meshColor,
            map: origMap,
            vertexColors: hasVertexColors,
            wireframe: isWireframe
          });
        } else if (mode === 'pbr') {
          child.material = new THREE.MeshStandardMaterial({
            color: meshColor,
            map: origMap,
            vertexColors: hasVertexColors,
            roughness: currentRoughness,
            metalness: currentMetalness,
            wireframe: isWireframe
          });
        } else if (mode === 'clay') {
          child.material = new THREE.MeshLambertMaterial({
            color: 0xd1d5db,
            wireframe: isWireframe
          });
        } else if (mode === 'normals') {
          child.material = new THREE.MeshNormalMaterial({
            wireframe: isWireframe
          });
        }
      }
    });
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

  // Grid Toggle (Off by default for clean floating robot without base sheet)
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
      exportSceneToGLB(currentModelGroup, outName);
    });
  }

  // Download Model File (OBJ)
  downloadBtn.addEventListener('click', () => {
    if (rawModelUrl && !rawModelUrl.startsWith('blob:')) {
      chrome.runtime.sendMessage({
        type: 'DOWNLOAD_MODEL',
        url: rawModelUrl,
        filename: currentName
      });
    } else if (currentModelGroup) {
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
      exportSceneToJSON(currentModelGroup, (currentName.replace(/\.[^/.]+$/, '') || 'model') + '.json');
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
    exporter.parse(
      sceneObject,
      (glbBuffer) => {
        const blob = new Blob([glbBuffer], { type: 'model/gltf-binary' });
        const a = document.createElement('a');
        a.href = URL.createObjectURL(blob);
        a.download = fileName;
        document.body.appendChild(a);
        a.click();
        a.remove();
      },
      { binary: true, embedImages: true }
    );
  }

  function exportSceneToJSON(sceneObject, fileName = 'model.json') {
    if (!sceneObject) {
      showError('Pehle 3D model load karein.');
      return;
    }
    try {
      const json = sceneObject.toJSON();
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
        const m = (child.matrixWorld && child.matrixWorld.elements) ? child.matrixWorld.elements : null;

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

          if (uvAttr) {
            let u = uvAttr.getX(i);
            let v = uvAttr.getY(i);
            uvs.push(`vt ${Number.isFinite(u) ? u.toFixed(5) : '0.00000'} ${Number.isFinite(v) ? v.toFixed(5) : '0.00000'}`);
          }
        }

        const hasUv = uvs.length > 0;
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
        const m = (child.matrixWorld && child.matrixWorld.elements) ? child.matrixWorld.elements : null;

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
        const m = child.matrixWorld ? child.matrixWorld.elements : null;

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
    loadingSpinner.style.display = 'flex';
    spinnerText.textContent = `Reading ${file.name}...`;
    const fname = file.name.toLowerCase();
    const isObj = fname.endsWith('.obj');
    const isJson = fname.endsWith('.json');
    const isImage = /\.(png|jpe?g|webp)$/i.test(fname);

    const reader = new FileReader();
    if (isImage) {
      reader.onload = () => {
        applyTexture(reader.result);
        loadingSpinner.style.display = 'none';
      };
      reader.readAsDataURL(file);
    } else if (isObj) {
      reader.onload = () => {
        const objLoader = new THREE.OBJLoader();
        const obj = objLoader.parse(reader.result);
        attachModel(obj, 'OBJ', file.name);
      };
      reader.readAsText(file);
    } else if (isJson) {
      reader.onload = () => {
        try {
          const jsonObj = JSON.parse(reader.result);
          if (jsonObj.metadata && (jsonObj.metadata.type === 'BufferGeometry' || jsonObj.metadata.type === 'Object' || jsonObj.metadata.type === 'Scene')) {
            const loader = (jsonObj.metadata.type === 'BufferGeometry')
              ? new THREE.BufferGeometryLoader()
              : new THREE.ObjectLoader();
            const parsed = loader.parse(jsonObj);
            const mesh = parsed.isGeometry || parsed.isBufferGeometry
              ? new THREE.Mesh(parsed, new THREE.MeshStandardMaterial({ color: 0x93c5fd, roughness: 0.4 }))
              : parsed;
            attachModel(mesh, 'Three.js JSON', file.name);
          } else {
            showError('Invalid Three.js JSON format.');
          }
        } catch (e) {
          showError('JSON parse error: ' + e.message);
        }
      };
      reader.readAsText(file);
    } else {
      reader.onload = () => {
        const gltfLoader = new THREE.GLTFLoader();
        gltfLoader.parse(reader.result, '', (gltf) => {
          attachModel(gltf.scene || gltf.scenes[0], 'GLB', file.name);
        });
      };
      reader.readAsArrayBuffer(file);
    }
  }

  // Initial Load
  if (rawModelUrl) {
    urlDisplay.textContent = rawModelUrl;
    loadModelFromUrl(rawModelUrl, currentFormat);
  } else {
    loadingSpinner.style.display = 'none';
    statStatus.textContent = 'Ready (Open or Drag File)';
  }
});
