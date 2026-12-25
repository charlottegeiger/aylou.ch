// The part of WebGL2 that the renderer uses, on the graphics driver itself: OpenGL ES through EGL, without
// a window or a browser. Framebuffer null is an image in memory, which `read` hands over.
import koffi from 'koffi';

const egl = koffi.load('libEGL.so.1'), es = koffi.load('libGLESv2.so.2');
const E = (signature) => egl.func(signature), G = (signature) => es.func(signature);
const CONSTANTS = {
  ARRAY_BUFFER: 0x8892, BLEND: 0x0be2, CLAMP_TO_EDGE: 0x812f, COLOR_ATTACHMENT0: 0x8ce0, COLOR_BUFFER_BIT: 0x4000, COMPARE_REF_TO_TEXTURE: 0x884e, COMPILE_STATUS: 0x8b81,
  DEPTH_ATTACHMENT: 0x8d00, DEPTH_BUFFER_BIT: 0x100, DEPTH_COMPONENT24: 0x81a6, DEPTH_TEST: 0x0b71, DRAW_FRAMEBUFFER: 0x8ca9, DYNAMIC_COPY: 0x88ea, DYNAMIC_DRAW: 0x88e8,
  ELEMENT_ARRAY_BUFFER: 0x8893, FLOAT: 0x1406, FRAGMENT_SHADER: 0x8b30, FRAMEBUFFER: 0x8d40, INTERLEAVED_ATTRIBS: 0x8c8c, LEQUAL: 0x0203, LINEAR: 0x2601, LINEAR_MIPMAP_LINEAR: 0x2703,
  LINK_STATUS: 0x8b82, NEAREST: 0x2600, NONE: 0, ONE: 1, ONE_MINUS_SRC_ALPHA: 0x0303, PIXEL_PACK_BUFFER: 0x88eb, POINTS: 0, RASTERIZER_DISCARD: 0x8c89, READ_FRAMEBUFFER: 0x8ca8, RENDERBUFFER: 0x8d41,
  RGBA: 0x1908, RGBA16F: 0x881a, RGBA32F: 0x8814, RGBA8: 0x8058, STATIC_DRAW: 0x88e4, STREAM_READ: 0x88e1, TEXTURE0: 0x84c0, TEXTURE2: 0x84c2, TEXTURE3: 0x84c3, TEXTURE5: 0x84c5, TEXTURE_2D: 0x0de1,
  TEXTURE_2D_ARRAY: 0x8c1a, TEXTURE_COMPARE_FUNC: 0x884d, TEXTURE_COMPARE_MODE: 0x884c, TEXTURE_MAG_FILTER: 0x2800, TEXTURE_MIN_FILTER: 0x2801, TEXTURE_WRAP_S: 0x2802, TEXTURE_WRAP_T: 0x2803,
  TRANSFORM_FEEDBACK_BUFFER: 0x8c8e, TRIANGLES: 4, TRIANGLE_STRIP: 5, UNSIGNED_BYTE: 0x1401, UNSIGNED_INT: 0x1405, VERTEX_SHADER: 0x8b31,
};

function openDriver() {
  const address = E('void *eglGetProcAddress(const char *name)');
  const query = koffi.proto('int eglQueryDevicesEXT_t(int max, _Out_ void **devices, _Out_ int *count)'), platform = koffi.proto('void *eglGetPlatformDisplayEXT_t(uint platform, void *device, const int *attributes)');
  const found = new Array(8).fill(null), count = [0]; koffi.call(address('eglQueryDevicesEXT'), query, 8, found, count);
  const initialize = E('int eglInitialize(void *display, _Out_ int *major, _Out_ int *minor)'), choose = E('int eglChooseConfig(void *display, const int *attributes, _Out_ void **configs, int size, _Out_ int *count)');
  const bind = E('int eglBindAPI(uint api)'), create = E('void *eglCreateContext(void *display, void *config, void *share, const int *attributes)'), current = E('int eglMakeCurrent(void *display, void *draw, void *read, void *context)');
  const name = G('const char *glGetString(uint name)');
  for (const device of found.slice(0, count[0])) {
    const display = koffi.call(address('eglGetPlatformDisplayEXT'), platform, 0x313f, device, null); if (!display || !initialize(display, [0], [0])) continue;
    const config = [null], n = [0]; if (!choose(display, new Int32Array([0x3033, 0x0001, 0x3040, 0x0040, 0x3038]), config, 1, n) || !n[0]) continue;
    bind(0x30a0); const context = create(display, config[0], null, new Int32Array([0x3098, 3, 0x30fb, 2, 0x3038])); if (!context) continue;
    if (current(display, null, null, context)) return name(0x1f01);
  }
  throw new Error('no graphics device offers OpenGL ES 3.2');
}

/** A canvas of fixed size for the renderer, and `read(give)`, which gives the pixels drawn LAG frames ago, bottom row first. */
export function nativeCanvas(width, height) {
  const device = openDriver(), gl = { ...CONSTANTS };
  const plain = {
    activeTexture: 'uint', attachShader: 'uint,uint', beginTransformFeedback: 'uint', bindBuffer: 'uint,uint', bindBufferBase: 'uint,uint,uint', bindRenderbuffer: 'uint,uint', bindTexture: 'uint,uint', bindVertexArray: 'uint', blendFunc: 'uint,uint',
    blitFramebuffer: 'int,int,int,int,int,int,int,int,uint,uint', clear: 'uint', compileShader: 'uint', depthMask: 'uchar', disable: 'uint', drawArrays: 'uint,int,int', drawArraysInstanced: 'uint,int,int,int', enable: 'uint', enableVertexAttribArray: 'uint',
    endTransformFeedback: 'void', framebufferRenderbuffer: 'uint,uint,uint,uint', framebufferTexture2D: 'uint,uint,uint,uint,int', framebufferTextureLayer: 'uint,uint,uint,int,int', generateMipmap: 'uint', linkProgram: 'uint', readBuffer: 'uint',
    renderbufferStorageMultisample: 'uint,int,uint,int,int', texParameterf: 'uint,uint,float', texParameteri: 'uint,uint,int', texStorage2D: 'uint,int,uint,int,int', texStorage3D: 'uint,int,uint,int,int,int', uniform1f: 'int,float', uniform1i: 'int,int',
    uniform2f: 'int,float,float', uniform2i: 'int,int,int', useProgram: 'uint', vertexAttribDivisor: 'uint,uint', viewport: 'int,int,int,int',
  };
  const symbol = (name) => 'gl' + name[0].toUpperCase() + name.slice(1);
  for (const [name, types] of Object.entries(plain)) { const f = G(`void ${symbol(name)}(${types})`); gl[name] = (...a) => f(...a.map((x) => x ?? 0)); }
  for (const kind of ['Buffer', 'Framebuffer', 'Renderbuffer', 'Texture', 'VertexArray']) {
    const make = G(`void glGen${kind}s(int n, _Out_ uint *names)`), drop = G(`void glDelete${kind}s(int n, const uint *names)`);
    gl['create' + kind] = () => { const o = [0]; make(1, o); return o[0]; }; gl['delete' + kind] = (o) => drop(1, new Uint32Array([o]));
  }
  gl.createProgram = G('uint glCreateProgram()'); gl.createShader = G('uint glCreateShader(uint)'); gl.getUniformLocation = G('int glGetUniformLocation(uint, const char *)');
  const source = G('void glShaderSource(uint, int, const char **, const int *)'); gl.shaderSource = (s, text) => source(s, 1, [text], null);
  const captured = G('void glTransformFeedbackVaryings(uint, int, const char **, uint)'); gl.transformFeedbackVaryings = (p, names, mode) => captured(p, names.length, names, mode);
  for (const kind of ['Shader', 'Program']) {
    const parameter = G(`void glGet${kind}iv(uint, uint, _Out_ int *)`), log = G(`void glGet${kind}InfoLog(uint, int, _Out_ int *, _Out_ uint8_t *)`);
    gl[`get${kind}Parameter`] = (o, k) => { const v = [0]; parameter(o, k, v); return v[0]; }; gl[`get${kind}InfoLog`] = (o) => { const b = Buffer.alloc(8192), n = [0]; log(o, b.length, n, b); return b.toString('utf8', 0, n[0]); };
  }
  for (const n of [2, 3]) { const f = G(`void glUniform${n}fv(int, int, const float *)`); gl[`uniform${n}fv`] = (l, v) => f(l, v.length / n, Float32Array.from(v)); }
  const matrix = G('void glUniformMatrix4fv(int, int, uchar, const float *)'); gl.uniformMatrix4fv = (l, transpose, v) => matrix(l, 1, 0, v);
  const fill = G('void glBufferData(uint, intptr_t, const void *, uint)'); gl.bufferData = (target, data, usage) => (typeof data === 'number' ? fill(target, data, null, usage) : fill(target, data.byteLength, data, usage));
  const image = G('void glTexImage2D(uint, int, int, int, int, int, uint, uint, const void *)'); gl.texImage2D = image;
  const elements = G('void glDrawElements(uint, int, uint, intptr_t)'); gl.drawElements = elements;
  const attribute = G('void glVertexAttribPointer(uint, int, uint, uchar, int, intptr_t)'); gl.vertexAttribPointer = (l, n, type, normalized, stride, offset) => attribute(l, n, type, 0, stride, offset);
  const targets = G('void glDrawBuffers(int, const uint *)'); gl.drawBuffers = (list) => targets(list.length, new Uint32Array(list));
  const anisotropy = { TEXTURE_MAX_ANISOTROPY_EXT: 0x84fe }; gl.getExtension = (name) => (name === 'EXT_texture_filter_anisotropic' ? anisotropy : {});

  const bindFramebuffer = G('void glBindFramebuffer(uint, uint)'), screen = gl.createFramebuffer(), colour = gl.createRenderbuffer(), storage = G('void glRenderbufferStorage(uint, uint, int, int)');
  gl.bindFramebuffer = (target, f) => bindFramebuffer(target, f ?? screen);
  gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.bindRenderbuffer(gl.RENDERBUFFER, colour); storage(gl.RENDERBUFFER, gl.RGBA8, width, height); gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.RENDERBUFFER, colour);

  // Frames come back through a ring of buffers, so that the processor never waits for the frame being drawn.
  const LAG = 2, bytes = width * height * 4, ring = Array.from({ length: LAG + 1 }, () => { const b = gl.createBuffer(); gl.bindBuffer(gl.PIXEL_PACK_BUFFER, b); gl.bufferData(gl.PIXEL_PACK_BUFFER, bytes, gl.STREAM_READ); return b; });
  const readPixels = G('void glReadPixels(int, int, int, int, uint, uint, intptr_t)'), map = G('void *glMapBufferRange(uint, intptr_t, intptr_t, uint)'), unmap = G('uchar glUnmapBuffer(uint)'), error = G('uint glGetError()'); let n = 0;
  const give = (k, use) => { gl.bindBuffer(gl.PIXEL_PACK_BUFFER, ring[k % ring.length]); use(new Uint8Array(koffi.view(map(gl.PIXEL_PACK_BUFFER, 0, bytes, 1), bytes))); unmap(gl.PIXEL_PACK_BUFFER); gl.bindBuffer(gl.PIXEL_PACK_BUFFER, 0); };
  gl.bindBuffer(gl.PIXEL_PACK_BUFFER, 0);
  return {
    device, width, height, clientWidth: width, clientHeight: height, getContext: () => gl,
    read(use) {
      const e = error(); if (e) throw new Error(`OpenGL error 0x${e.toString(16)}`);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.bindBuffer(gl.PIXEL_PACK_BUFFER, ring[n % ring.length]); readPixels(0, 0, width, height, gl.RGBA, gl.UNSIGNED_BYTE, 0); gl.bindBuffer(gl.PIXEL_PACK_BUFFER, 0);
      if (n >= LAG) give(n - LAG, use); n++;
    },
    finish(use) { for (let k = Math.max(n - LAG, 0); k < n; k++) give(k, use); },
  };
}
