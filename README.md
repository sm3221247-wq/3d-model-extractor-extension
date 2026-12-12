# Universal 3D Model Extractor 2.0.1

Find 3D model files, capture a static mesh from a supported scene and inspect the result locally in Chrome, Edge or Brave. This Manifest V3 extension works across sites by recognizing model files and rendering engines.

## Meshy preview and download

Open the generated model in Meshy's 3D viewer. Click the extension, then **Preview 3D** or **Download GLB**. Keep the source tab open while the inspector reads the scene. The download starts after the mesh and available diffuse texture load.

Version 2.0.1 skips bare filenames and storage keys in Meshy responses. It transfers the displayed mesh in chunks, excludes the stage quads and applies the texture's UV transform. The GLB is a static export of the visible scene. Original animation, rigging and individual material maps may differ.

## What's new in 2.0

- The inspector remembers the tab you opened it from, including models displayed inside frames.
- The scanner follows dynamically added links, API responses, temporary blob URLs and GLB streams with extensionless URLs.
- Capture preserves repeated parts at different positions and stores textures separately for each capture. Concurrent discoveries are queued per tab.
- The inspector adds FBX, STL, PLY and Draco support. It can open the Three.js JSON saved with each capture.

## Install

1. [Download the source ZIP](https://github.com/sm3221247-wq/3d-model-extractor-extension/archive/refs/heads/main.zip) and extract it to a permanent folder, or clone the repository.
2. Open `chrome://extensions`, `brave://extensions` or `edge://extensions` and turn on **Developer mode**.
3. Choose **Load unpacked** and select the folder containing `manifest.json`. Keep this folder in place while the extension is installed.
4. Reload any model tabs that were already open.

**Upgrading an unpacked copy** — Update the files in the folder listed on the extension's **Details** page. For a clean Git checkout on `main`, run `git pull --ff-only` there. Click **Reload** on the extension card and refresh the model page. The card should show **Universal 3D Model Extractor 2.0.1**.

## Use

1. Open a model you can export and wait for the preview to load. Click the extension icon and select **Rescan** if necessary.
2. For an original file, choose **Download** on the matching entry. Signed and temporary links may expire. Keep the source tab open. A separate glTF file can reference external buffers or textures.
3. For a supported live scene, use **Capture 3D**. The extension saves a static OBJ, opens the inspector and lists an additional Three.js JSON file. Use **Download GLB (Textures)** for a single textured file when a diffuse map is available.
4. The inspector provides orbit controls, lighting, shading, wireframe, grid, axes, texture orientation, snapshots and local file loading. **Clear List** clears the active tab's list and cached captures.

## Format support

- Preview GLB, glTF including Draco-compressed geometry, OBJ, mesh FBX, STL, PLY, DRC, compatible VRM geometry and Three.js JSON. Local files should include their dependencies. External materials, codecs and application-specific extensions can affect rendering.
- Export GLB, OBJ, Three.js JSON, STL and PLY. The inspector offers a separate texture download when available.
- Other recognized resources such as USDZ, 3MF, DAE, STEP and splat files can be downloaded directly. A link may point to metadata or an unavailable resource.

## Scene support and limits

Three.js and React Three Fiber capture uses accessible scene objects, world transforms, UVs and one diffuse image. Babylon.js support reads visible mesh geometry and UVs from accessible scenes. Capture selects the most detailed successful frame. The WebGL fallback reads float positions from triangle draws on the largest matching canvas. Shader transforms, materials, animation, instancing and offscreen or WebGPU rendering can limit this fallback. Access to a file depends on what the site makes available to the browser.

## Local test

Enable **Allow access to file URLs** for the extension before opening `test-page/test.html` locally. **Capture 3D** should produce two cubes with 24 triangles. The model-viewer and fetch examples require internet access.

## Compatibility checks

| Test in Edge | Verified behavior |
| --- | --- |
| [model-viewer examples](https://modelviewer.dev/examples/loading/) | Detected and previewed GLB and Draco-compressed glTF |
| [Three.js FBX demo](https://threejs.org/examples/webgl_loader_fbx.html) | Detected and previewed FBX geometry |
| Local Three.js scene | Both cubes survived export and reimport as OBJ, GLB, STL, PLY and JSON |
| Local Babylon.js, WebGL2 and iframe examples | Captured mesh geometry, indexed and non-indexed triangle draws, and a nested scene |

For AI generators such as Meshy, Tripo, Hyper3D Rodin, Hunyuan 3D and 3D AI Studio, open the actual generated model. A gallery thumbnail or video may contain only an image or video stream. Meshy preview was tested in Brave on a scene with 3,616,276 faces and an 8192 × 8192 texture. Other signed-in generator workflows remain unverified.

## Permissions and storage

The extension runs on matching pages and frames to observe model requests, page data and rendering. It uses tab and scripting access to scan and capture, download access to save files, and local storage for detected URLs and captured geometry and textures. URLs can contain temporary access tokens. **Clear List** removes that tab's cached entries. Exported files remain in your downloads folder.

## Components

- `formats.js`, `background.js` and `content.js` handle detection, tab storage, scanning and downloads.
- `inject.js` observes page responses and rendering. `capture.js` implements shared capture and conversion for the popup and inspector.
- `popup.html` and `viewer.html` load local JavaScript. No build step is needed.
- Bundled Three.js r128 and loaders, fflate 0.6.9 and the Draco decoder use the licenses shipped with this folder. The Draco worker is packaged as a separate local script for Manifest V3.
