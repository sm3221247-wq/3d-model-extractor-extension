// Raw WebGPU fallback for CPU-uploaded triangle lists. Prefer engine scene data.
(() => {
  if (!window.GPUDevice || !window.GPURenderPassEncoder) return;
  const buffers = new WeakMap();
  const mappings = new WeakMap();
  const pipelines = new WeakMap();
  const passes = new WeakMap();
  const canvases = new WeakMap();
  const frames = new WeakMap();

  function observe(type, name, callback, before = false) {
    const original = type.prototype[name];
    if (!original) return;
    type.prototype[name] = function(...args) {
      if (before) {
        try { callback(this, null, ...args); } catch {}
      }
      const result = original.apply(this, args);
      if (!before) {
        try { callback(this, result, ...args); } catch {}
      }
      return result;
    };
  }

  function relevant(buffer) {
    return (buffer.usage & (GPUBufferUsage.VERTEX | GPUBufferUsage.INDEX)) && buffer.size <= 64 * 1024 * 1024;
  }
  function write(buffer, start, bytes) {
    if (!relevant(buffer) || start + bytes.length > buffer.size) return;
    if (!buffers.has(buffer)) buffers.set(buffer, new Uint8Array(buffer.size));
    buffers.get(buffer).set(bytes, start);
  }
  observe(GPUQueue, 'writeBuffer', (_, result, buffer, dest, data, offset = 0, size) => {
    if (!relevant(buffer)) return;
    const unit = data.BYTES_PER_ELEMENT || 1;
    const start = (data.byteOffset || 0) + offset * unit;
    const length = size === undefined ? data.byteLength - offset * unit : size * unit;
    write(buffer, dest, new Uint8Array(data.buffer || data, start, length));
  });
  observe(GPUBuffer, 'getMappedRange', (buffer, range, start = 0) => {
    if (!relevant(buffer)) return;
    if (!mappings.has(buffer)) mappings.set(buffer, []);
    mappings.get(buffer).push({ start, range });
  });
  observe(GPUBuffer, 'unmap', buffer => {
    for (const { start, range } of mappings.get(buffer) || []) write(buffer, start, new Uint8Array(range));
    mappings.delete(buffer);
  }, true);
  observe(GPUBuffer, 'destroy', buffer => {
    mappings.delete(buffer);
    buffers.delete(buffer);
  });

  function pipelineInfo(_, result, descriptor) {
    if ((descriptor.primitive?.topology || 'triangle-list') !== 'triangle-list') return;
    const layouts = descriptor.vertex.buffers || [];
    const positions = [];
    layouts.forEach((layout, slot) => {
      if (!layout || layout.stepMode === 'instance') return;
      for (const attr of layout.attributes) {
        if (attr.format === 'float32x3') positions.push({ slot, stride: layout.arrayStride,
          offset: attr.offset, location: attr.shaderLocation });
      }
    });
    const position = positions.find(p => p.location === 0) || positions[0];
    if (!position) return;
    if (result instanceof Promise) result.then(p => pipelines.set(p, position), () => {});
    else pipelines.set(result, position);
  }
  observe(GPUDevice, 'createRenderPipeline', pipelineInfo);
  observe(GPUDevice, 'createRenderPipelineAsync', pipelineInfo);
  observe(GPUCanvasContext, 'getCurrentTexture', (context, texture) => canvases.set(texture, context.canvas));
  observe(GPUTexture, 'createView', (texture, view) => {
    if (canvases.has(texture)) canvases.set(view, canvases.get(texture));
  });
  observe(GPUCommandEncoder, 'beginRenderPass', (_, pass, descriptor) => {
    for (const color of descriptor.colorAttachments) {
      const canvas = canvases.get(color?.resolveTarget) || canvases.get(color?.view);
      if (canvas) {
        passes.set(pass, { canvas, bindings: [] });
        break;
      }
    }
  });
  const encoder = GPURenderPassEncoder;
  observe(encoder, 'setPipeline', (pass, _, pipeline) => {
    const state = passes.get(pass);
    if (state) state.position = pipelines.get(pipeline);
  });
  observe(encoder, 'setVertexBuffer', (pass, _, slot, buffer, offset = 0) => {
    const state = passes.get(pass);
    if (state) state.bindings[slot] = { buffer, offset };
  });
  observe(encoder, 'setIndexBuffer', (pass, _, buffer, format, offset = 0) => {
    const state = passes.get(pass);
    if (state) state.index = { buffer, bytes: format === 'uint32' ? 4 : 2, offset };
  });

  function record(pass, count, first, indexed, baseVertex = 0) {
    const state = passes.get(pass);
    if (!state?.position || count < 3) return;
    const { position, canvas, index } = state;
    const binding = state.bindings[position.slot];
    const pos = buffers.get(binding?.buffer);
    const indices = indexed ? buffers.get(index?.buffer) : null;
    if (!pos || (indexed && !indices) || !position.stride) return;
    if (!frames.has(canvas)) {
      canvas.__modelDraws = [];
      frames.set(canvas, true);
      requestAnimationFrame(() => frames.delete(canvas));
    }
    if (canvas.__modelDraws.length >= 4096) return;
    canvas.__modelDraws.push({ pos, indices, count, first: indexed ? 0 : first, baseVertex,
      attr: { stride: position.stride, offset: binding.offset + position.offset },
      bytesPerIndex: indexed ? index.bytes : 1,
      offset: indexed ? index.offset + first * index.bytes : 0, webgpu: true });
  }
  observe(encoder, 'draw', (pass, _, count, instances = 1, first = 0) => {
    if (instances) record(pass, count, first, false);
  });
  observe(encoder, 'drawIndexed', (pass, _, count, instances = 1, first = 0, base = 0) => {
    if (instances) record(pass, count, first, true, base);
  });
})();
