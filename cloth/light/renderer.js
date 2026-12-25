// The renderer for slow machines: a small shadow map, a small backdrop, then the cloth and the dust in one pass, straight to the screen.
import { fieldOfView, projection } from '../scenery.js';
import { STRIDE } from './grains.js';
import { BACKDROP, DUST, LINEN, SHADOW, SUBDIVISION, WALL } from './shaders.js';

const TILE = 1.5; // m, side of the woven square
const UNIT = { points: 0, weave: 1, shadow: 2, backdrop: 3, grain: 4 }; // texture units

/** The tint of the linen, as an image. */
export const loadWeave = async () => createImageBitmap(await (await fetch(new URL('linen.webp', import.meta.url))).blob());

export class Renderer {
  /** cloth: { nx, ny, spacing } */
  constructor(canvas, cloth, weave) {
    this.canvas = canvas; this.cloth = cloth; const gl = this.gl = canvas.getContext('webgl2', { alpha: false, antialias: true, powerPreference: 'low-power' });
    if (!gl) throw new Error('WebGL2 unavailable');
    this.nothing = gl.createVertexArray(); this.shadowFbo = gl.createFramebuffer(); this.backdropFbo = gl.createFramebuffer();
    this.meshes = [1, 2].map((step) => this.mesh(step)); // every facet for the eye, one in four for the shadow
    this.dustVao = gl.createVertexArray(); this.dustBuffer = gl.createBuffer(); gl.bindVertexArray(this.dustVao); gl.bindBuffer(gl.ARRAY_BUFFER, this.dustBuffer);
    for (let l = 0; l < 3; l++) { gl.enableVertexAttribArray(l); gl.vertexAttribPointer(l, 4, gl.FLOAT, false, 4 * STRIDE, 16 * l); gl.vertexAttribDivisor(l, 1); }
    this.texture(UNIT.points, gl.NEAREST, gl.NEAREST, gl.CLAMP_TO_EDGE); gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA32F, cloth.nx + 2, cloth.ny + 2);
    this.texture(UNIT.weave, gl.LINEAR_MIPMAP_LINEAR, gl.LINEAR, gl.REPEAT); gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, gl.RED, gl.UNSIGNED_BYTE, weave); gl.generateMipmap(gl.TEXTURE_2D);
    this.texture(UNIT.grain, gl.NEAREST, gl.NEAREST, gl.REPEAT); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB8, 256, 256, 0, gl.RGB, gl.UNSIGNED_BYTE, filmGrain(256));
  }
  mesh(step) {
    const { gl, cloth } = this, lx = (cloth.nx - 1) * SUBDIVISION + 1, ly = (cloth.ny - 1) * SUBDIVISION + 1, f = [];
    for (let j = 0; j < ly - 1; j += step) for (let i = 0; i < lx - 1; i += step) { const k = j * lx + i, b = k + step * lx; f.push(k, b, k + step, k + step, b, b + step); }
    const vao = gl.createVertexArray(); gl.bindVertexArray(vao); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array(f), gl.STATIC_DRAW); gl.bindVertexArray(null);
    return { vao, n: f.length };
  }
  texture(unit, small, large, wrap) {
    const { gl } = this, t = gl.createTexture(); gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, t);
    for (const [k, v] of [['MIN_FILTER', small], ['MAG_FILTER', large], ['WRAP_S', wrap], ['WRAP_T', wrap]]) gl.texParameteri(gl.TEXTURE_2D, gl['TEXTURE_' + k], v);
    return t;
  }
  program([v, f], constants = '') {
    const { gl, cloth } = this, p = gl.createProgram();
    for (const [t, c] of [[gl.VERTEX_SHADER, v], [gl.FRAGMENT_SHADER, f]]) { const s = gl.createShader(t); gl.shaderSource(s, c.replace('\n', `\n${constants}`)); gl.compileShader(s); gl.attachShader(p, s); }
    gl.linkProgram(p); if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p) + gl.getAttachedShaders(p).map((s) => gl.getShaderInfoLog(s)).join(''));
    const l = {}, u = (n) => l[n] ??= gl.getUniformLocation(p, n); gl.useProgram(p);
    for (const [name, unit] of Object.entries(UNIT)) gl.uniform1i(u('u' + name[0].toUpperCase() + name.slice(1)), unit);
    gl.uniform2i(u('uGrid'), cloth.nx, cloth.ny); gl.uniform1f(u('uSpacing'), cloth.spacing); gl.uniform1f(u('uTile'), TILE); gl.uniform2f(u('uSize'), (cloth.nx - 1) * cloth.spacing, (cloth.ny - 1) * cloth.spacing);
    return { p, u };
  }

  /** level: { pixels: most of them on screen, shadow: side of the shadow map, backdrop: its height, steps: samples of the haze along a ray }. */
  set(level) {
    const { gl } = this; for (const t of this.targets ?? []) gl.deleteTexture(t); for (const { p } of Object.values(this.programs ?? {})) gl.deleteProgram(p);
    this.level = level; this.canvas.width = 0; // forgets the size
    const shadow = this.texture(UNIT.shadow, gl.LINEAR, gl.LINEAR, gl.CLAMP_TO_EDGE); gl.texStorage2D(gl.TEXTURE_2D, 1, gl.DEPTH_COMPONENT16, level.shadow, level.shadow);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_COMPARE_MODE, gl.COMPARE_REF_TO_TEXTURE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_COMPARE_FUNC, gl.LEQUAL);
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.shadowFbo); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, shadow, 0); gl.drawBuffers([gl.NONE]); gl.readBuffer(gl.NONE);
    const size = this.backdropSize = [Math.round(level.backdrop * 16 / 9), level.backdrop], backdrop = this.texture(UNIT.backdrop, gl.LINEAR, gl.LINEAR, gl.CLAMP_TO_EDGE); gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, ...size);
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.backdropFbo); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, backdrop, 0);
    this.targets = [shadow, backdrop];
    this.programs = { shadow: this.program(SHADOW), backdrop: this.program(BACKDROP, `#define STEPS ${level.steps}\n`), wall: this.program(WALL), linen: this.program(LINEN), dust: this.program(DUST) };
  }
  resize() {
    const c = this.canvas, most = Math.sqrt(this.level.pixels / Math.max(c.clientWidth * c.clientHeight, 1)), scale = Math.min(devicePixelRatio, most), w = Math.max(Math.round(c.clientWidth * scale), 1), h = Math.max(Math.round(c.clientHeight * scale), 1);
    if (c.width === w && c.height === h) return;
    c.width = w; c.height = h; this.fov = fieldOfView(w / h); this.view = projection(this.fov);
  }

  /** points: the simulated points, padded, see Cloth.texture; dust: see Grains; time: of the dust; frame: of the film. */
  render(points, dust, time, settings, frame) {
    const { gl, cloth, programs: P, meshes: [fine, coarse] } = this; this.resize(); dust.resize(this.fov);
    gl.activeTexture(gl.TEXTURE0 + UNIT.points); gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, cloth.nx + 2, cloth.ny + 2, gl.RGBA, gl.FLOAT, points);
    for (const { p, u } of Object.values(P)) { gl.useProgram(p); gl.uniform1f(u('uBeam'), settings.beam); gl.uniform1f(u('uAmbient'), settings.ambient); gl.uniform1f(u('uHaze'), settings.haze); gl.uniform1f(u('uFilm'), settings.film); gl.uniform2fv(u('uFov'), this.fov); }
    for (const { p, u } of [P.linen, P.dust]) { gl.useProgram(p); gl.uniformMatrix4fv(u('uView'), false, this.view); gl.uniform1f(u('uHeight'), this.canvas.height); gl.uniform1f(u('uPupil'), settings.aperture / 200); gl.uniform1f(u('uFocus'), settings.focus); }
    for (const { p, u } of [P.linen, P.wall]) { gl.useProgram(p); gl.uniform2f(u('uGrainShift'), frame * 97 % 256, frame * 57 % 256); }
    const start = (fbo, w, h, program, vao) => { gl.bindFramebuffer(gl.FRAMEBUFFER, fbo); gl.viewport(0, 0, w, h); gl.useProgram(program.p); gl.bindVertexArray(vao); };
    // The shadow, which the programs may not read while it is drawn.
    gl.enable(gl.DEPTH_TEST); gl.depthMask(true); start(this.shadowFbo, this.level.shadow, this.level.shadow, P.shadow, coarse.vao); gl.clear(gl.DEPTH_BUFFER_BIT); gl.drawElements(gl.TRIANGLES, coarse.n, gl.UNSIGNED_SHORT, 0);
    gl.disable(gl.DEPTH_TEST); start(this.backdropFbo, ...this.backdropSize, P.backdrop, this.nothing); gl.drawArrays(gl.TRIANGLES, 0, 3);
    // The screen: cloth first, so that the wall is drawn only where it shows.
    gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LEQUAL); start(null, this.canvas.width, this.canvas.height, P.wall, this.nothing); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT); gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.useProgram(P.linen.p); gl.bindVertexArray(fine.vao); gl.enable(gl.SAMPLE_ALPHA_TO_COVERAGE); gl.drawElements(gl.TRIANGLES, fine.n, gl.UNSIGNED_SHORT, 0); gl.disable(gl.SAMPLE_ALPHA_TO_COVERAGE);
    gl.useProgram(P.dust.p); gl.uniform1f(P.dust.u('uTime'), time); gl.bindVertexArray(this.dustVao); gl.bindBuffer(gl.ARRAY_BUFFER, this.dustBuffer); gl.bufferData(gl.ARRAY_BUFFER, dust.t, gl.STREAM_DRAW);
    gl.depthMask(false); gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_COLOR); gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, dust.count(settings.dust)); gl.disable(gl.BLEND); gl.depthMask(true);
  }
  /** Waits until the graphics card has drawn everything. */
  finish() { const { gl } = this; gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4)); }
}

/** Clumps of silver grains, mostly grey with a little colour: a square of n × n pixels. */
function filmGrain(n) {
  const noise = () => { const a = Float32Array.from({ length: n * n }, () => Math.random() - 0.5); return (x, y) => 0.42 * a[y * n + x] + 0.3 * (a[y * n + (x + 1) % n] + a[(y + 1) % n * n + x]) + 0.2 * a[(y + 1) % n * n + (x + 1) % n]; };
  const grey = noise(), tint = [noise(), noise(), noise()], t = new Uint8Array(3 * n * n);
  for (let y = 0, p = 0; y < n; y++) for (let x = 0; x < n; x++) for (let d = 0; d < 3; d++) t[p++] = 127.5 + 127.5 * (1.3 * grey(x, y) + 0.35 * tint[d](x, y));
  return t;
}
