// The renderer, light enough for slow machines: a shadow map, a small image of the haze and of the wall, then the cloth and the dust in one pass, straight to the screen.
import { fieldOfView, projection } from './scenery.js';
import { BACKDROP, DUST, HAZE, LINEN, SHADOW, WALL } from './shaders.js';
import { STRIDE } from './world.js';

const TILE = 1.5; // m, side of the woven square
const UNIT = { points: 0, weave: 1, shadow: 2, backdrop: 3, grain: 4, rawHaze: 5, slices: 6 }; // texture units

/** The tint of the linen, as an image. */
export const loadWeave = async () =>
  createImageBitmap(await (await fetch(new URL('linen.webp', import.meta.url))).blob());

export class Renderer {
  /** cloth: { nx, ny, spacing } */
  constructor(canvas, cloth, weave) {
    this.canvas = canvas;
    this.cloth = cloth;
    const gl = (this.gl = canvas.getContext('webgl2', { alpha: false, antialias: true, powerPreference: 'low-power' }));
    if (!gl) throw new Error('WebGL2 unavailable');
    this.nothing = gl.createVertexArray();
    [this.shadowFbo, this.hazeFbo, this.backdropFbo] = [0, 0, 0].map(() => gl.createFramebuffer());
    this.dustVao = gl.createVertexArray();
    this.dustBuffer = gl.createBuffer();
    gl.bindVertexArray(this.dustVao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.dustBuffer);
    for (let l = 0; l < 3; l++) {
      gl.enableVertexAttribArray(l);
      gl.vertexAttribPointer(l, 4, gl.FLOAT, false, 4 * STRIDE, 16 * l);
      gl.vertexAttribDivisor(l, 1);
    }
    this.texture(UNIT.points, gl.NEAREST, gl.NEAREST, gl.CLAMP_TO_EDGE);
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA32F, cloth.nx + 2, cloth.ny + 2);
    this.texture(UNIT.weave, gl.LINEAR_MIPMAP_LINEAR, gl.LINEAR, gl.REPEAT);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, gl.RED, gl.UNSIGNED_BYTE, weave);
    gl.generateMipmap(gl.TEXTURE_2D);
    this.texture(UNIT.grain, gl.NEAREST, gl.NEAREST, gl.REPEAT);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB8, 256, 256, 0, gl.RGB, gl.UNSIGNED_BYTE, filmGrain(256));
  }
  /** The facets of the cloth: the whole, the inside and the border. */
  meshes(perCell) {
    const { gl, cloth } = this,
      w = (cloth.nx - 1) * perCell,
      h = (cloth.ny - 1) * perCell,
      border = (i, j) => i === 0 || j === 0 || i === w - 1 || j === h - 1;
    const [whole, inside, edge] = [() => true, (i, j) => !border(i, j), border].map((kept) => {
      const f = [];
      for (let j = 0; j < h; j++)
        for (let i = 0; i < w; i++)
          if (kept(i, j)) {
            const k = j * (w + 1) + i,
              b = k + w + 1;
            f.push(k, b, k + 1, k + 1, b, b + 1);
          }
      const vao = gl.createVertexArray(),
        buffer = gl.createBuffer();
      gl.bindVertexArray(vao);
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, buffer);
      gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array(f), gl.STATIC_DRAW);
      gl.bindVertexArray(null);
      return { vao, buffer, n: f.length };
    });
    return { whole, inside, border: edge };
  }
  texture(unit, small, large, wrap) {
    const { gl } = this,
      t = gl.createTexture();
    gl.activeTexture(gl.TEXTURE0 + unit);
    gl.bindTexture(gl.TEXTURE_2D, t);
    for (const [k, v] of [
      ['MIN_FILTER', small],
      ['MAG_FILTER', large],
      ['WRAP_S', wrap],
      ['WRAP_T', wrap],
    ])
      gl.texParameteri(gl.TEXTURE_2D, gl[`TEXTURE_${k}`], v);
    return t;
  }
  program([v, f], constants = '') {
    const { gl, cloth } = this,
      p = gl.createProgram();
    for (const [t, c] of [
      [gl.VERTEX_SHADER, v],
      [gl.FRAGMENT_SHADER, f],
    ]) {
      const s = gl.createShader(t);
      gl.shaderSource(s, c.replace('\n', `\n${constants}`));
      gl.compileShader(s);
      gl.attachShader(p, s);
    }
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS))
      throw new Error(
        gl.getProgramInfoLog(p) +
          gl
            .getAttachedShaders(p)
            .map((s) => gl.getShaderInfoLog(s))
            .join(''),
      );
    const l = {},
      u = (n) => (l[n] ??= gl.getUniformLocation(p, n));
    gl.useProgram(p);
    for (const [name, unit] of Object.entries(UNIT)) gl.uniform1i(u(`u${name[0].toUpperCase()}${name.slice(1)}`), unit);
    gl.uniform1i(u('uFacets'), this.level.facets);
    gl.uniform2i(u('uGrid'), cloth.nx, cloth.ny);
    gl.uniform1f(u('uSpacing'), cloth.spacing);
    gl.uniform1f(u('uTile'), TILE);
    gl.uniform2f(u('uSize'), (cloth.nx - 1) * cloth.spacing, (cloth.ny - 1) * cloth.spacing);
    return { p, u };
  }

  /** level: { pixels: most of them on screen, facets: per side of a simulated cell, shadow: side of the shadow map, backdrop: height of the images of the haze and the wall, steps: samples of the haze along a ray }. */
  set(level) {
    const { gl } = this;
    for (const t of this.targets ?? []) gl.deleteTexture(t);
    for (const { p } of Object.values(this.programs ?? {})) gl.deleteProgram(p);
    for (const { vao, buffer } of Object.values(this.cloths ?? {})) {
      gl.deleteVertexArray(vao);
      gl.deleteBuffer(buffer);
    }
    this.level = level;
    this.cloths = this.meshes(level.facets);
    const shadow = this.texture(UNIT.shadow, gl.LINEAR, gl.LINEAR, gl.CLAMP_TO_EDGE);
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.DEPTH_COMPONENT16, level.shadow, level.shadow);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_COMPARE_MODE, gl.COMPARE_REF_TO_TEXTURE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_COMPARE_FUNC, gl.LEQUAL);
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.shadowFbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, shadow, 0);
    gl.drawBuffers([gl.NONE]);
    gl.readBuffer(gl.NONE);
    const size = (this.backdropSize = [Math.round((level.backdrop * 16) / 9), level.backdrop]),
      small = (unit, fbo, slot) => {
        const t = this.texture(unit, gl.LINEAR, gl.LINEAR, gl.CLAMP_TO_EDGE);
        gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, ...size);
        gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
        gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0 + slot, gl.TEXTURE_2D, t, 0);
        return t;
      };
    this.targets = [
      shadow,
      small(UNIT.rawHaze, this.hazeFbo, 0),
      small(UNIT.slices, this.backdropFbo, 0),
      small(UNIT.backdrop, this.backdropFbo, 1),
    ];
    gl.drawBuffers([gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT1]);
    this.programs = {
      shadow: this.program(SHADOW),
      haze: this.program(HAZE, `#define STEPS ${level.steps}\n`),
      backdrop: this.program(BACKDROP),
      wall: this.program(WALL),
      linen: this.program(LINEN),
      dust: this.program(DUST),
    };
  }
  resize(zoom) {
    const c = this.canvas,
      most = Math.sqrt(this.level.pixels / Math.max(c.clientWidth * c.clientHeight, 1)),
      scale = Math.min(devicePixelRatio, most),
      w = Math.max(Math.round(c.clientWidth * scale), 1),
      h = Math.max(Math.round(c.clientHeight * scale), 1);
    if (c.width !== w || c.height !== h) {
      c.width = w;
      c.height = h;
    }
    this.fov = fieldOfView(w / h, zoom);
    this.view = projection(this.fov);
  }

  /** progress: from the step before last, 0, to the last one, 1; frame: of the film. */
  render(world, progress, settings, frame) {
    const {
      gl,
      cloth,
      programs: P,
      cloths: { whole, inside, border },
    } = this;
    this.resize(settings.zoom);
    world.look(this.fov);
    gl.activeTexture(gl.TEXTURE0 + UNIT.points);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, cloth.nx + 2, cloth.ny + 2, gl.RGBA, gl.FLOAT, world.points(progress));
    for (const { p, u } of Object.values(P)) {
      gl.useProgram(p);
      gl.uniform1f(u('uBeam'), settings.beam);
      gl.uniform1f(u('uAmbient'), settings.ambient);
      gl.uniform1f(u('uHaze'), settings.haze);
      gl.uniform1f(u('uFilm'), settings.film);
      gl.uniform2fv(u('uFov'), this.fov);
    }
    for (const { p, u } of [P.linen, P.dust]) {
      gl.useProgram(p);
      gl.uniformMatrix4fv(u('uView'), false, this.view);
      gl.uniform1f(u('uHeight'), this.canvas.height);
      gl.uniform1f(u('uPupil'), settings.aperture / 200);
      gl.uniform1f(u('uFocus'), settings.focus);
    }
    for (const { p, u } of [P.linen, P.wall]) {
      gl.useProgram(p);
      gl.uniform2f(u('uGrainShift'), (frame * 97) % 256, (frame * 57) % 256);
    }
    const start = (fbo, w, h, program, vao) => {
      gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
      gl.viewport(0, 0, w, h);
      gl.useProgram(program.p);
      gl.bindVertexArray(vao);
    };
    // The shadow, which the programs may not read while it is drawn.
    gl.enable(gl.DEPTH_TEST);
    gl.depthMask(true);
    start(this.shadowFbo, this.level.shadow, this.level.shadow, P.shadow, whole.vao);
    gl.clear(gl.DEPTH_BUFFER_BIT);
    gl.drawElements(gl.TRIANGLES, whole.n, gl.UNSIGNED_SHORT, 0);
    gl.disable(gl.DEPTH_TEST);
    start(this.hazeFbo, ...this.backdropSize, P.haze, this.nothing);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    start(this.backdropFbo, ...this.backdropSize, P.backdrop, this.nothing);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    // The screen: the wall, the cloth, then its border, which lets what is behind show through.
    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LEQUAL);
    start(null, this.canvas.width, this.canvas.height, P.wall, this.nothing);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.useProgram(P.linen.p);
    gl.bindVertexArray(inside.vao);
    gl.drawElements(gl.TRIANGLES, inside.n, gl.UNSIGNED_SHORT, 0);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    gl.bindVertexArray(border.vao);
    gl.drawElements(gl.TRIANGLES, border.n, gl.UNSIGNED_SHORT, 0);
    const dust = world.dust(settings.dust);
    gl.useProgram(P.dust.p);
    gl.uniform1f(P.dust.u('uTime'), world.time - (1 - progress) * world.dt);
    gl.bindVertexArray(this.dustVao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.dustBuffer);
    gl.bufferData(gl.ARRAY_BUFFER, dust, gl.STREAM_DRAW);
    gl.depthMask(false);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_COLOR);
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, dust.length / STRIDE);
    gl.disable(gl.BLEND);
    gl.depthMask(true);
  }
  /** Waits until the graphics card has drawn everything. */
  finish() {
    const { gl } = this;
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4));
  }
}

/** Clumps of silver grains, mostly grey with a little colour: a square of n × n pixels. */
function filmGrain(n) {
  const noise = () => {
    const a = Float32Array.from({ length: n * n }, () => Math.random() - 0.5);
    return (x, y) =>
      0.42 * a[y * n + x] +
      0.3 * (a[y * n + ((x + 1) % n)] + a[((y + 1) % n) * n + x]) +
      0.2 * a[((y + 1) % n) * n + ((x + 1) % n)];
  };
  const grey = noise(),
    tint = [noise(), noise(), noise()],
    t = new Uint8Array(3 * n * n);
  for (let y = 0, p = 0; y < n; y++)
    for (let x = 0; x < n; x++)
      for (let d = 0; d < 3; d++) t[p++] = 127.5 + 127.5 * (1.3 * grey(x, y) + 0.35 * tint[d](x, y));
  return t;
}
