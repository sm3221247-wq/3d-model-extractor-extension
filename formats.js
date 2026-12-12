// Used by the service worker and isolated content scripts.
var ModelFormats = (() => {
  const formats = new Set(('glb gltf obj mtl fbx stl ply usdz usd usdc usda 3mf dae splat ksplat spz vrm drc blend wrl step stp iges igs babylon json').split(' '));
  const types = {
    'model/gltf-binary': 'glb', 'model/gltf+json': 'gltf', 'model/obj': 'obj',
    'model/stl': 'stl', 'application/sla': 'stl', 'application/x-tgif': 'obj',
    'model/vnd.usdz+zip': 'usdz', 'model/3mf': '3mf', 'model/vrm': 'vrm',
    'model/vnd.collada+xml': 'dae', 'application/x-fbx': 'fbx', 'model/ply': 'ply'
  };

  function decode(text) {
    try { return decodeURIComponent(text); } catch { return text; }
  }

  function extension(name) {
    const ext = name.toLowerCase().split('.').pop();
    if (!name.includes('.') || !formats.has(ext)) return null;
    if (ext === 'json' && !/(model|mesh|scene|geometry|gltf|3d)/i.test(name)) return null;
    return ext.toUpperCase();
  }

  function detect(url, mime = '', filename = '', hint = '') {
    const type = types[mime.split(';')[0].trim().toLowerCase()];
    if (type) return type.toUpperCase();
    const path = decode(url.pathname);
    if (/\.(png|jpe?g|webp|gif|svg|ico|bmp|tiff|mp4|avif|html?|css|js)$/i.test(path)) return null;
    const explicit = extension(filename) || extension(path);
    if (explicit) return explicit;
    for (const [key, value] of url.searchParams) {
      if (/^(format|ext|type|file_?type|output_?format|extension)$/i.test(key) && formats.has(value.toLowerCase()) && value.toLowerCase() !== 'json') {
        return value.toUpperCase();
      }
      if (/^(file|name|filename|download|response-content-disposition)$/i.test(key)) {
        const ext = extension(value.replace(/["']+$/, ''));
        if (ext) return ext;
      }
    }
    return typeof hint === 'string' && formats.has(hint.toLowerCase()) ? hint.toUpperCase() : null;
  }

  function identify(value, options = {}) {
    if (typeof value !== 'string' || !value.trim()) return null;
    let url;
    try { url = new URL(value, options.base); } catch { return null; }
    if (!['http:', 'https:', 'file:', 'blob:'].includes(url.protocol)) return null;
    if (url.protocol === 'blob:' && !/^blob:https?:\/\//.test(url.href)) return null;
    const { mime, filename, hint } = options;
    const format = detect(url, mime, filename, hint);
    if (!format) return null;
    url.hash = '';
    let name = filename || decode(url.pathname.split('/').pop()) || 'model';
    name = name.split(/[\\/]/).pop().replace(/[<>:"|?*\x00-\x1f]/g, '_').replace(/^[. ]+|[. ]+$/g, '') || 'model';
    if (!extension(name)) name = name.slice(0, 150) + '.' + format.toLowerCase();
    return { url: url.href, format, filename: name };
  }
  return { identify, decode };
})();
