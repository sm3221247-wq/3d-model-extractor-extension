# Universal 3D Model Extractor 2.1.0

Find 3D model files, capture supported scenes and inspect the result locally in Chrome, Edge or Brave.

## Preview and export

Open the interactive model, click the extension and choose **Preview 3D** or **Download GLB**. Keep the source tab open until the inspector finishes loading. **Rig & animation** shows the bone and clip counts. Select a clip to play it, or pause to inspect the pose. Use **PBR** for material inspection.

## What's new in 2.1

- GLB export includes available skeletons, skin weights, morph targets and compatible transform and morph clips. The viewer reads clips from glTF, GLB, FBX and supported Three.js scenes. A visible pose alone cannot supply missing animation tracks.
- GLB uses the source materials even in wireframe, clay or unlit preview. Base color, normal, ambient occlusion, emissive, roughness and metalness maps are supported. Separate roughness and metalness images share one UV transform when packed for glTF. A replacement texture supplied in the viewer overrides base color.
- WebGPU triangle capture supports canvas render passes with CPU-uploaded float32x3 positions, including indexed draws. Reload the page after installing the extension.

## What's new in 2.0

- The inspector remembers the tab you opened it from, including models displayed inside frames.
- The scanner follows dynamically added links, API responses, temporary blob URLs and GLB streams with extensionless URLs.
- Capture preserves repeated parts at different positions and stores textures separately for each capture. Concurrent discoveries are queued per tab.
- The inspector adds FBX, STL, PLY and Draco support. It can open the Three.js JSON saved with each capture.

## Install

1. Extract the 2.1.0 ZIP to a permanent folder.
2. Open `chrome://extensions`, `brave://extensions` or `edge://extensions` and turn on **Developer mode**.
3. Choose **Load unpacked** and select the folder containing `manifest.json`. Keep this folder in place while the extension is installed.
4. Reload any model tabs that were already open.

**Upgrading an unpacked copy** — Update the files in the folder listed on the extension's **Details** page. Click **Reload** on the extension card and refresh the model page. The card should show **Universal 3D Model Extractor 2.1.0**.

## Use

1. Open a model you can export and wait for the preview to load. Click the extension icon and select **Rescan** if necessary.
2. For an original file, choose **Download** on the matching entry. Signed and temporary links may expire. Keep the source tab open. A separate glTF file can reference external buffers or textures.
3. Use **Preview 3D** for live scene inspection and **Download GLB** for animated assets. **Capture OBJ** saves a static mesh and lists an additional Three.js JSON file.
4. The inspector provides orbit controls, lighting, shading, wireframe, grid, axes, texture orientation, snapshots and local file loading. **Clear List** clears the active tab's list and cached captures.

## Format support

- Preview GLB, glTF including Draco-compressed geometry, OBJ, mesh FBX, STL, PLY, DRC, compatible VRM geometry and Three.js JSON. Local files should include their dependencies. External materials, codecs and application-specific extensions can affect rendering.
- Export GLB, OBJ, Three.js JSON, STL and PLY. The inspector offers a separate texture download when available.
- Other recognized resources such as USDZ, 3MF, DAE, STEP and splat files can be downloaded directly. A link may point to metadata or an unavailable resource.

## Scene support and limits

Three.js capture uses accessible scene nodes, attached clips and readable images. Custom shaders and instancing can trigger static capture. Babylon.js supplies visible geometry and UVs. Capture chooses the most detailed successful frame. Raw WebGL and WebGPU return static object-space triangles. The WebGPU path reads direct draws with vertex/index data from writeBuffer or mapped ranges up to 64 MiB per buffer. Compute-generated vertices, indirect draws, offscreen workers, shader transforms, textures and skeletons require additional source data.

## Local test

Enable **Allow access to file URLs** for local files or serve this folder on localhost. Use **Preview 3D** on each page.

- `test-page/test.html` shows two cubes with 24 triangles before loading the optional astronaut.
- `test-page/rig.html` shows two bones and two clips. Select the second clip, pause, choose clay shading and export GLB. Reopen the GLB and check both clips and the original PBR material.
- `test-page/webgpu.html` uses one direct and one indexed draw. Expect two triangles on browsers with an available WebGPU adapter.

## Compatibility checks

| Test in Edge | Verified behavior |
| --- | --- |
| [model-viewer examples](https://modelviewer.dev/examples/loading/) | Detected and previewed GLB and Draco-compressed glTF |
| [Three.js FBX demo](https://threejs.org/examples/webgl_loader_fbx.html) | Detected and previewed FBX geometry |
| Local Three.js scene | Both cubes survived export and reimport as OBJ, GLB, STL, PLY and JSON |
| Local Babylon.js, WebGL2 and iframe examples | Captured mesh geometry, indexed and non-indexed triangle draws, and a nested scene |

The 2.1.0 Brave tests covered the local scenes above and a RobotExpressive GLB export with 43 bones and 14 clips. The glTF validator reported no errors and warned about skinned meshes below parent nodes. Check transforms in the destination application.

Public site checks in an isolated browser reached verification pages on Meshy and Tripo, a login page on Hunyuan and no generated scene on Hyper3D. The 3D AI Studio homepage yielded only a two-triangle surface. Generated-model export on these platforms still needs testing with accessible projects. The previous Meshy check was on an earlier version.

## Permissions and storage

The extension runs on matching pages and frames to observe model requests, page data and rendering. It uses tab and scripting access to scan and capture, download access to save files, and local storage for detected URLs and captured geometry and textures. URLs can contain temporary access tokens. **Clear List** removes that tab's cached entries. Exported files remain in your downloads folder.

## Components

- `formats.js`, `background.js` and `content.js` handle detection, tab storage, scanning and downloads.
- `inject.js` and `webgpu.js` observe page responses and rendering. `capture.js` handles capture and transfer. `scene.js` rebuilds the scene and packs material maps for export.
- `popup.html` and `viewer.html` load local JavaScript. No build step is needed.
- Bundled Three.js r128 and loaders, fflate 0.6.9 and the Draco decoder use the licenses shipped with this folder. The Draco worker is packaged as a separate local script for Manifest V3.
