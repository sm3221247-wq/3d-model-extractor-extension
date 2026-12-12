// Rebuild only known Three.js types. The source frame supplies data, never constructors.
async function restoreScene({ graph, buffer }) {
  const types = new Map([Float32Array, Uint32Array, Uint16Array, Uint8Array, Int8Array, Int16Array]
    .map(type => [type.name, type]));
  function attribute(entry) {
    const Type = types.get(entry.type);
    if (!Type) throw new Error('Unsupported vertex data: ' + entry.type);
    let array = new Type(buffer, entry.offset, entry.length);
    // r128 CPU geometry operations expect floats for normalized vertex data.
    if (entry.normalized && Type !== Float32Array) {
      const signed = Type === Int16Array || Type === Int8Array;
      const max = 2 ** (Type.BYTES_PER_ELEMENT * 8 - Number(signed)) - 1;
      array = Float32Array.from(array, value => Math.max(-1, value / max));
    }
    const attr = new THREE.BufferAttribute(array, entry.size);
    attr.name = entry.name || '';
    return attr;
  }
  const geometries = graph.geometries.map(data => {
    const geometry = new THREE.BufferGeometry();
    for (const key of ['position','normal','tangent','uv','uv2','color','skinIndex','skinWeight']) {
      const entry = key === 'uv2' ? data.attributes.uv1 || data.attributes.uv2 : data.attributes[key];
      if (entry) geometry.setAttribute(key, attribute(entry));
    }
    if (data.index) geometry.setIndex(attribute(data.index));
    for (const key of ['position','normal']) {
      if (data.morph[key]) geometry.morphAttributes[key] = data.morph[key].map(attribute);
    }
    geometry.morphTargetsRelative = data.relative;
    geometry.groups = data.groups;
    if (!geometry.attributes.normal) geometry.computeVertexNormals();
    return geometry;
  });
  const textures = await Promise.all(graph.textures.map(async data => {
    if (!/^data:image\//i.test(data.image)) return null;
    try {
      const texture = await new THREE.TextureLoader().loadAsync(data.image);
      texture.offset.fromArray(data.offset);
      texture.repeat.fromArray(data.repeat);
      texture.center.fromArray(data.center);
      for (const key of ['rotation','wrapS','wrapT','flipY']) texture[key] = data[key];
      return texture;
    } catch {
      return null;
    }
  }));
  const materials = graph.materials.map(data => {
    const material = new THREE.MeshStandardMaterial();
    for (const key of ['name','emissiveIntensity','aoMapIntensity','roughness','metalness',
      'opacity','transparent','alphaTest','side','vertexColors']) {
      if (data[key] !== undefined) material[key] = data[key];
    }
    for (const key of ['color','emissive','normalScale']) {
      if (data[key]) material[key].fromArray(data[key]);
    }
    for (const slot of ['map','normalMap','metalnessMap','roughnessMap','aoMap','emissiveMap']) {
      const texture = textures[data.maps[slot]];
      if (!texture) continue;
      if (slot === 'map' || slot === 'emissiveMap') texture.encoding = THREE.sRGBEncoding;
      material[slot] = texture;
    }
    return material;
  });

  const nodes = new Map();
  for (const item of graph.objects) {
    let node;
    if (item.geometry !== undefined) {
      const material = Array.isArray(item.material) ? item.material.map(id => materials[id]) : materials[item.material];
      const Mesh = item.skin ? THREE.SkinnedMesh : THREE.Mesh;
      node = new Mesh(geometries[item.geometry], material);
      const attributes = node.geometry.attributes;
      if (attributes.uv && !attributes.uv2 && [material].flat().some(m => m.aoMap)) {
        node.geometry.setAttribute('uv2', attributes.uv);
      }
      if (item.weights) node.morphTargetInfluences = item.weights;
      if (item.dictionary) node.morphTargetDictionary = item.dictionary;
      if (item.skin) node.bindMode = item.skin.mode;
    } else {
      node = item.bone ? new THREE.Bone() : new THREE.Group();
    }
    node.name = item.name;
    node.uuid = item.uuid;
    node.matrix.fromArray(item.matrix).decompose(node.position, node.quaternion, node.scale);
    nodes.set(item.uuid, node);
  }
  const root = new THREE.Group();
  for (const item of graph.objects) {
    const node = nodes.get(item.uuid);
    (nodes.get(item.parent) || root).add(node);
    if (item.skin) {
      const bones = item.skin.bones.map(uuid => nodes.get(uuid));
      const inverses = item.skin.inverses.map(m => new THREE.Matrix4().fromArray(m));
      node.bind(new THREE.Skeleton(bones, inverses), new THREE.Matrix4().fromArray(item.skin.bind));
    }
  }
  root.animations = graph.clips.map(clip => THREE.AnimationClip.parse(clip));
  return root;
}

// glTF shares one texture for roughness (green) and metalness (blue).
function packMetalRough(material) {
  const rough = material.roughnessMap, metal = material.metalnessMap;
  if (rough === metal) return;
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(rough?.image.width || 0, metal?.image.width || 0);
  canvas.height = Math.max(rough?.image.height || 0, metal?.image.height || 0);
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  const { width, height } = canvas;
  const source = rough || metal;
  const pixels = ctx.createImageData(width, height);
  pixels.data.fill(255);
  for (const [texture, channel] of [[rough, 1], [metal, 2]]) {
    if (!texture) continue;
    ctx.clearRect(0, 0, width, height);
    ctx.save();
    if (texture.flipY !== source.flipY) {
      ctx.translate(0, height);
      ctx.scale(1, -1);
    }
    ctx.drawImage(texture.image, 0, 0, width, height);
    ctx.restore();
    const data = ctx.getImageData(0, 0, width, height).data;
    for (let i = channel; i < data.length; i += 4) pixels.data[i] = data[i];
  }
  ctx.putImageData(pixels, 0, 0);
  const packed = source.clone();
  packed.image = canvas;
  material.roughnessMap = material.metalnessMap = packed;
}
