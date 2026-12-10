# 3D Model Sniffer & Downloader (Chrome/Edge/Brave Extension)

A Manifest V3 browser extension to automatically detect, inspect, rip from live WebGL/Three.js canvases, and download 3D models in multiple formats (`.glb`, `.gltf`, `.obj`, `.json`, `.stl`, `.ply`, `.fbx`, `.usdz`, plus extracted PNG diffuse textures).

---

## Key Features

1. **Multi-Layer 3D Detection**:
   - **Network Sniffer (`chrome.webRequest`)**: Captures 3D asset requests via URL patterns, `Content-Type`, and `Content-Disposition` headers.
   - **In-Page Fetch / XHR / Three.js Hook (`inject.js`)**: Intercepts runtime streams and hooks live Three.js / React Three Fiber scenes.
   - **Performance Resource Timing & DOM Observer**: Detects `<model-viewer>`, `<a-scene>`, and cached assets loaded before opening the popup.

2. **Live WebGL Canvas Ripper (`Rip from Canvas`)**:
   - Extracts geometry (vertices, faces, UVs) and diffuse textures directly from live Three.js / WebGL scenes.
   - Filters out ground planes, shadow sheets, helpers, and duplicate coincident/depth-pass meshes to prevent Z-fighting.
   - Converts in-page blob/CDN textures to Data URLs for local inspection and export.

3. **Built-in 3D Studio Inspector (`viewer.html`)**:
   - Powered locally by bundled Three.js (`three.min.js`, `OrbitControls.js`, `GLTFLoader.js`, `OBJLoader.js`, `GLTFExporter.js`) with zero external CDN dependencies.
   - Shading modes: `Unlit`, `Studio PBR`, `Clay`, `Normals`, wireframe, grid, coordinate axes, bounding box, turntable rotation + speed, brightness, and `Flip Texture (Vertical Y)`.
   - Multi-format client-side export: **GLB (embedded textures)**, **OBJ (+ MTL)**, **Three.js JSON**, **STL**, **PLY**, **PNG texture**, and HD canvas snapshot.
   - Supports drag-and-drop / local file loading (`.glb`, `.gltf`, `.obj`, `.json`).

---

## Installation (Load Unpacked)

1. Clone or download this repository:
   ```bash
   git clone https://github.com/sm3221247-wq/3d-model-extractor-extension.git
   ```
2. Open Chrome, Edge, or Brave and navigate to:
   ```text
   chrome://extensions/
   ```
3. Enable **Developer mode** (top-right toggle).
4. Click **Load unpacked** and select the cloned `3d-model-extractor-extension` directory.
5. Pin **3D Model Sniffer & Downloader** to your browser toolbar.

---

## Testing

1. Open `test-page/test.html` in your browser (or visit any WebGL / `<model-viewer>` showcase page).
2. Click the extension icon to view detected models, preview them in the 3D Studio Inspector, or click **Rip from Canvas** on live Three.js canvases.
