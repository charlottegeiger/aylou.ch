// The renderer: B-spline surface of the grid, in a sunbeam falling from a distant opening.
// The remaining light has bounced off clay and sand: it comes from everywhere, mostly from below.
// Each direction has its shadow map; penumbrae and dark hollows come from their sum.
// Colours are linear light, with the distance to the lens in alpha; see lens.js for the rest.

import { STRIDE } from './dust.js';
import { Lens, PUPIL } from './lens.js';
import { FULLSCREEN } from './shaders.js';

const SUBDIVISION = 4; // displayed facets per simulated cell
const SUN_LIGHTS = 6, BOUNCE_LIGHTS = 36, LIGHTS = SUN_LIGHTS + BOUNCE_LIGHTS;
const BEAM_RADIUS = 0.85; // m
const EYE_DISTANCE = 6.2, WALL_DISTANCE = 8.3; // m, from the lens to the middle of the air and to the back wall
const DUST_REACH = 4.8, DUST_SPILL = 0.35; // m, half depth of the dusty air; share of sunlight in front of the beam
const SHADOW_SIZE = 1024, SHADOW_EXTENT = 3.1, SHADOW_DEPTH = 4.4; // pixels, half width and half depth in metres

const unit = (v) => { const n = Math.hypot(...v); return v.map((x) => x / n); };
/** Direct frame (right, up) around a direction. */
function frameOf([x, y, z]) { const d = unit(Math.abs(y) < 0.95 ? [z, 0, -x] : [0, -z, y]); return [d, [y * d[2] - z * d[1], z * d[0] - x * d[2], x * d[1] - y * d[0]]]; }

/** Where the sun comes from. */
const SUN = unit([-0.46, 0.86, 0.16]);

/** Directions and colours of the light, spread on a Fibonacci spiral. */
function createLights() {
  const golden = Math.PI * (3 - Math.sqrt(5)), directions = [], colors = [], [d, h] = frameOf(SUN);
  for (let i = 0; i < SUN_LIGHTS; i++) {
    const r = 0.028 * Math.sqrt((i + 0.5) / SUN_LIGHTS), u = r * Math.cos(i * golden), v = r * Math.sin(i * golden);
    directions.push(unit(SUN.map((x, k) => x + u * d[k] + v * h[k]))); colors.push([9.5, 7.2, 4.5].map((c) => c / SUN_LIGHTS));
  }
  for (let i = 0; i < BOUNCE_LIGHTS; i++) {
    const y = 1 - 2 * (i + 0.5) / BOUNCE_LIGHTS, r = Math.sqrt(1 - y * y), below = 0.5 - 0.5 * y;
    // Sunlit sand sends back orange light; the vault, a dim clay glow.
    directions.push([r * Math.cos(i * golden), y, r * Math.sin(i * golden)]);
    colors.push([0.62 + 1.25 * below, 0.25 + 0.62 * below, 0.125 + 0.26 * below].map((c) => c * 4 / BOUNCE_LIGHTS));
  }
  return { directions, colors };
}

const SURFACE = `#version 300 es
precision highp float; precision highp sampler2D; precision highp sampler2DShadow;
uniform sampler2D uPoints; uniform ivec2 uGrid; uniform float uSpacing;
out vec3 vP, vN; out vec2 vUV;
void bases(float f, out vec4 w, out vec4 d){
  float g = 1. - f;
  w = vec4(g*g*g, 3.*f*f*f - 6.*f*f + 4., -3.*f*f*f + 3.*f*f + 3.*f + 1., f*f*f) / 6.;
  d = vec4(-g*g, 3.*f*f - 4.*f, -3.*f*f + 2.*f + 1., f*f) / 2.;
}
void main(){
  ivec2 last = (uGrid - 1) * ${SUBDIVISION}; ivec2 id = ivec2(gl_VertexID % (last.x + 1), gl_VertexID / (last.x + 1));
  vec2 g = vec2(id) / ${SUBDIVISION}.; ivec2 b = min(ivec2(g), uGrid - 2); vec2 f = g - vec2(b);
  vec4 wx, dx, wy, dy; bases(f.x, wx, dx); bases(f.y, wy, dy);
  vec3 P = vec3(0), U = vec3(0), V = vec3(0);
  for (int j = 0; j < 4; j++) for (int i = 0; i < 4; i++){
    vec3 q = texelFetch(uPoints, clamp(b + ivec2(i, j), ivec2(0), uGrid + 1), 0).xyz;
    P += wx[i] * wy[j] * q; U += dx[i] * wy[j] * q; V += wx[i] * dy[j] * q;
  }
  vP = P; vN = normalize(cross(V, U)); vUV = g * uSpacing;
}`;
const PROJECT = `#version 300 es
layout(location = 0) in vec3 aP; layout(location = 1) in vec3 aN; layout(location = 2) in vec2 aUV;
uniform mat4 uView; out vec3 vP, vN; out vec2 vUV;
void main(){ vP = aP; vN = aN; vUV = aUV; gl_Position = uView * vec4(aP, 1); }`;
const EMPTY = `#version 300 es
precision highp float; void main(){}`;
const COMMON = `#version 300 es
precision highp float; precision highp sampler2DArrayShadow;
#define LIGHTS ${LIGHTS}
uniform sampler2DArrayShadow uShadows; uniform vec3 uL[LIGHTS], uRight[LIGHTS], uUp[LIGHTS], uColor[LIGHTS], uEye; uniform float uBeam, uAmbient, uHaze; out vec4 color;
float noise(vec2 p){ return fract(52.9829189 * fract(dot(p, vec2(.06711056, .00583715)))); }
/** Fraction of light k visible from P, averaged over a disc of given radius (in metres). */
float visible(int k, vec3 P, float radius, float a){
  vec3 s = vec3(dot(P, uRight[k]), dot(P, uUp[k]), -dot(P, uL[k])) / vec3(${SHADOW_EXTENT}, ${SHADOW_EXTENT}, ${SHADOW_DEPTH}) * .5 + .5;
  if (any(greaterThan(abs(s.xy - .5), vec2(.49)))) return 1.; // outside the map, nothing hides the light
  float o = 0., z = min(s.z, 1.) - .0009;
  for (int i = 0; i < 3; i++){ float r = radius * sqrt((float(i) + .5) / 3.) / ${(2 * SHADOW_EXTENT).toFixed(2)}, t = a + 2.39996 * float(i); o += texture(uShadows, vec4(s.xy + r * vec2(cos(t), sin(t)), float(k), z)); }
  return o / 3.;
}
/** The beam: its cross-section has the slightly irregular shape of the opening. */
float beam(vec3 P){
  vec2 q = vec2(dot(P, uRight[0]), dot(P, uUp[0])); float a = atan(q.y, q.x);
  return smoothstep(1.06, .90, length(q) / (${BEAM_RADIUS} * (1. + .10 * sin(2. * a + 1.) + .06 * sin(3. * a))));
}
/** Light scattered to the eye by the haze in the beam, up to the given distance. */
float haze(vec3 d, float far, float a){
  // The ray crosses the beam only between two distances, those of a cylinder.
  vec2 o = vec2(dot(uEye, uRight[0]), dot(uEye, uUp[0])), v = vec2(dot(d, uRight[0]), dot(d, uUp[0]));
  float A = dot(v, v), B = dot(o, v), D = B * B - A * (dot(o, o) - ${(1.3 * BEAM_RADIUS * BEAM_RADIUS).toFixed(3)}); if (D <= 0.) return 0.;
  D = sqrt(D); float t0 = max((-B - D) / A, 0.), t1 = min((-B + D) / A, far), s = 0.; if (t1 <= t0) return 0.;
  for (int i = 0; i < 24; i++){ vec3 P = uEye + d * mix(t0, t1, (float(i) + a) / 24.); s += beam(P) * visible(i % ${SUN_LIGHTS}, P, .01, float(i)); }
  return s / 24. * (t1 - t0) * uHaze * uBeam;
}
const vec3 HAZE_COLOR = vec3(.250, .128, .048);`;
const LINEN = COMMON + `
uniform sampler2D uWeave; uniform float uTile; uniform vec2 uSize;
in vec3 vP, vN; in vec2 vUV;
void main(){
  vec3 V = normalize(uEye - vP), N = normalize(vN); N *= dot(N, V) < 0. ? -1. : 1.;
  vec4 f = texture(uWeave, vUV / uTile);
  // Relief of the threads, in the plane of the cloth.
  vec3 dx = dFdx(vP), dy = dFdy(vP); vec2 ux = dFdx(vUV), uy = dFdy(vUV); float det = ux.x * uy.y - ux.y * uy.x;
  vec3 T = normalize((dx * uy.y - dy * ux.y) / det), B = normalize((dy * ux.x - dx * uy.x) / det);
  vec3 n = normalize(N - .75 * ((f.y - .5) * T + (f.z - .5) * B));
  float thread = f.x / .57; // 0.57 is the mean tint of the linen
  vec2 edge = min(vUV, uSize - vUV); float b = min(edge.x, edge.y);
  float hem = smoothstep(.030, .027, b), seam = smoothstep(.0035, .0015, abs(b - .029));
  vec3 linen = vec3(.262, .180, .118) * pow(vec3(thread), vec3(1.45, 1.55, 1.75)) * (1. - .10 * hem - .28 * seam);
  // front: light on the visible face; back: light coming through; lost: light hidden by the cloth.
  vec3 front = vec3(0), back = vec3(0), lost = vec3(0); float a = 6.2832 * noise(gl_FragCoord.xy), fuzz = 1. - max(dot(n, V), 0.); fuzz *= fuzz * fuzz;
  for (int k = 0; k < LIGHTS; k++){
    float c = dot(n, uL[k]), g = dot(N, uL[k]); bool sun = k < ${SUN_LIGHTS}; vec3 tint = uColor[k] * (sun ? uBeam * beam(vP) : uAmbient);
    float v = visible(k, vP + N * (g < 0. ? -.014 : .014), sun ? .008 : .03, a + float(k));
    // The fuzz of the linen catches grazing light.
    front += tint * v * (max(c, 0.) + .22 * fuzz * smoothstep(-.2, .3, g)); back += tint * v * max(-c, 0.); lost += tint * (1. - v) * max(c, 0.);
  }
  // What hides the light is the same linen, lit as well: it sends some back, tinted.
  vec3 c = linen * (front + 1.1 * linen * lost) + (.35 + .5 * f.w) * vec3(.30, .165, .075) * back * (1. - .5 * hem);
  vec3 d = vP - uEye; float far = length(d);
  color = vec4(c + HAZE_COLOR * haze(d / far, far, noise(gl_FragCoord.xy + 3.)), -d.z);
}`;
// The back wall: a small image holds its remaining ambient light and the haze in front of it.
const WALL_LIGHT = COMMON + `
in vec2 e; uniform vec2 uFov;
void main(){
  vec3 d = vec3(e * uFov, -1.), P = uEye + d * ${WALL_DISTANCE.toFixed(1)}; float received = 0., unoccluded = 0.;
  for (int k = ${SUN_LIGHTS}; k < LIGHTS; k++) if (uL[k].z > 0.) { float c = uColor[k].r * uL[k].z; unoccluded += c; for (int i = 0; i < 4; i++) received += c / 4. * visible(k, P, .05 + .04 * float(i), 1.05 * float(i) + float(k)); }
  color = vec4(received / unoccluded, haze(normalize(d), 12., .5), 0, 1);
}`;
const WALL = COMMON + `
in vec2 e; uniform vec2 uFov; uniform sampler2D uWallLight;
void main(){
  vec2 p = e * uFov * ${WALL_DISTANCE.toFixed(1)}, o = texture(uWallLight, e * .5 + .5).rg;
  // The clay brightens downwards, where the beam hits the sand out of frame.
  float glow = exp(-dot(p - vec2(1.0, -2.6), p - vec2(1.0, -2.6)) / 9.);
  vec3 c = mix(vec3(.042, .013, .007), vec3(.34, .115, .043), glow) * uAmbient * o.r + HAZE_COLOR * o.g;
  color = vec4(c, ${WALL_DISTANCE.toFixed(1)});
}`;
// A particle is a flat ellipse seen at an angle, spread by the lens: the covariances of the ellipse and
// of the pupil add up. In focus one sees the outline of the particle, out of focus that of the pupil.
const PARTICLE = `#version 300 es
layout(location = 0) in vec3 aA; layout(location = 1) in vec3 aB; layout(location = 2) in vec3 aC; layout(location = 3) in vec3 aShape;
uniform mat4 uView; uniform vec3 uEye; uniform float uPixel; out vec2 vQ; flat out vec3 vP, vInverse, vNormal; flat out vec4 vSpot;` + PUPIL + `
void main(){
  vec3 M = (aA + aB + aC) / 3., e = normalize(aC - aA), n = normalize(cross(aB - aA, aC - aA)), f = cross(n, e);
  vec2 a = e.xy * aShape.x, b = f.xy * aShape.y; float d = uEye.z - M.z, R = defocus(d), pixel = d * uPixel, thin = .0004;
  vec3 S = vec3(a.x * a.x + b.x * b.x, a.x * a.y + b.x * b.y, a.y * a.y + b.y * b.y) + vec3(thin * thin, 0, thin * thin);
  float area = sqrt(S.x * S.z - S.y * S.y), side = sqrt(area) + abs(R) + .6 * pixel;
  // The same light spread over a larger spot is paler; at the ends of the air it fades out.
  vSpot = vec4(R, pixel, area / (side * side) * smoothstep(${DUST_REACH.toFixed(1)}, ${(DUST_REACH - 0.6).toFixed(1)}, abs(M.z)), aShape.z);
  S.xz += .36 * pixel * pixel + R * R; vInverse = vec3(S.z, -S.y, S.x) / (S.x * S.z - S.y * S.y); vNormal = n; vP = M;
  vQ = (vec2(gl_VertexID & 1, gl_VertexID >> 1) * 2. - 1.) * (1.5 * sqrt(max(S.x, S.z)) + pixel);
  gl_Position = uView * vec4(M + vec3(vQ, 0), 1);
}`;
const DUST = COMMON + PUPIL + `
uniform sampler2D uScene; in vec2 vQ; flat in vec3 vP, vInverse, vNormal; flat in vec4 vSpot;
void main(){
  float d = uEye.z - vP.z; if (texelFetch(uScene, ivec2(gl_FragCoord.xy), 0).a < d) discard;
  float R = vSpot.x, pixel = vSpot.y, r = length(vQ) + 1e-6, side = R < 0. ? -1. : 1.; vec2 w = vQ / r; float a = atan(w.y, w.x), g = 6.2832 * vSpot.w;
  float size = 1. / sqrt(vInverse.x * w.x * w.x + 2. * vInverse.y * w.x * w.y + vInverse.z * w.y * w.y);
  float blurred = R * R / (size * size), outline = 1. + .20 * sin(2. * a + g) + .16 * sin(3. * a + 2.7 * g) + .10 * sin(5. * a + 5.1 * g);
  float whole = size * mix(outline, (.9 + .1 * outline) / blades(w * side), blurred), x = r / whole, soft = min(sqrt(1. - blurred) * blurred + pixel / whole, .5);
  vec2 ratio = vec2(uFov.x / uFov.y, 1), field = vP.xy / (d * uFov) * ratio / length(ratio);
  float alpha = smoothstep(1. + soft, 1. - soft, x) * mix(1., barrel(vQ / (R + side * 1e-5), field, .10) * rim(x, side), smoothstep(.4, .9, blurred)); if (alpha < .002) discard;
  // It flashes when its face mirrors the sun into the lens. In front of the beam, some light spills towards the camera.
  vec3 V = normalize(uEye - vP); float face = abs(dot(vNormal, uL[0])), mirror = abs(dot(vNormal, normalize(uL[0] + V)));
  float sun = (beam(vP) * visible(0, vP, .01, 0.) + ${DUST_SPILL} * smoothstep(1.2, 2.4, vP.z)) * uBeam;
  vec3 c = vec3(.80, .74, .62) * (uColor[0] * ${SUN_LIGHTS}. * sun * (.10 + .30 * face + 90. * pow(mirror, 24.)) + vec3(.30, .12, .06) * uAmbient);
  color = vec4(min(c * vSpot.z, 12.) * alpha, .3 * vSpot.z * alpha); // translucent: it adds to what it barely hides
}`;

const mul = (a, b) => { const r = new Float32Array(16); for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) for (let k = 0; k < 4; k++) r[4 * i + j] += a[4 * k + j] * b[4 * i + k]; return r; };

export class Renderer {
  constructor(canvas, cloth, weave) {
    this.canvas = canvas; const gl = this.gl = canvas.getContext('webgl2', { antialias: false, powerPreference: 'low-power' });
    if (!gl) throw new Error('WebGL2 unavailable');
    this.P = { shadow: this.program(PROJECT, EMPTY), linen: this.program(PROJECT, LINEN), wallLight: this.program(FULLSCREEN, WALL_LIGHT), wall: this.program(FULLSCREEN, WALL), surface: this.program(SURFACE, EMPTY, ['vP', 'vN', 'vUV']), dust: this.program(PARTICLE, DUST) };
    gl.getExtension('EXT_color_buffer_float'); this.lens = new Lens(gl, (v, f) => this.program(v, f));
    // The displayed mesh.
    const lx = (cloth.nx - 1) * SUBDIVISION + 1, ly = (cloth.ny - 1) * SUBDIVISION + 1;
    const triangulate = (p) => { const f = []; for (let j = 0; j < ly - 1; j += p) for (let i = 0; i < lx - 1; i += p) { const k = j * lx + i, b = k + p * lx; f.push(k, b, k + p, k + p, b, b + p); } return new Uint32Array(f); };
    this.vertexCount = lx * ly; this.emptyVao = gl.createVertexArray();
    this.vertices = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, this.vertices); gl.bufferData(gl.ARRAY_BUFFER, this.vertexCount * 32, gl.DYNAMIC_COPY); gl.bindBuffer(gl.ARRAY_BUFFER, null);
    // Two tessellations of the same vertices: all of them for the eye, every other one for shadows.
    [this.fineMesh, this.coarseMesh] = [1, 2].map((p) => {
      const vao = gl.createVertexArray(), f = triangulate(p); gl.bindVertexArray(vao); gl.bindBuffer(gl.ARRAY_BUFFER, this.vertices);
      [[3, 0], [3, 12], [2, 24]].forEach(([n, o], l) => { gl.enableVertexAttribArray(l); gl.vertexAttribPointer(l, n, gl.FLOAT, false, 32, o); });
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, f, gl.STATIC_DRAW); return { vao, n: f.length };
    });
    this.dustVao = gl.createVertexArray(); gl.bindVertexArray(this.dustVao); this.dustBuffer = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, this.dustBuffer);
    for (let l = 0; l < 4; l++) { gl.enableVertexAttribArray(l); gl.vertexAttribPointer(l, 3, gl.FLOAT, false, 4 * STRIDE, 12 * l); gl.vertexAttribDivisor(l, 1); }
    const tex = (u, filter) => { const t = gl.createTexture(); gl.activeTexture(gl.TEXTURE0 + u); gl.bindTexture(gl.TEXTURE_2D, t); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter); return t; };
    tex(0, gl.NEAREST); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    tex(1, gl.LINEAR); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, weave.n, weave.n, 0, gl.RGBA, gl.UNSIGNED_BYTE, weave.t); gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    const an = gl.getExtension('EXT_texture_filter_anisotropic'); if (an) gl.texParameterf(gl.TEXTURE_2D, an.TEXTURE_MAX_ANISOTROPY_EXT, 8);
    this.lights = createLights(); this.views = this.lights.directions.map((l) => {
      const [d, h] = frameOf(l), m = new Float32Array(16);
      for (let i = 0; i < 3; i++) { m[4 * i] = d[i] / SHADOW_EXTENT; m[4 * i + 1] = h[i] / SHADOW_EXTENT; m[4 * i + 2] = -l[i] / SHADOW_DEPTH; } m[15] = 1; return m;
    });
    const o = gl.createTexture(); gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_2D_ARRAY, o); gl.texStorage3D(gl.TEXTURE_2D_ARRAY, 1, gl.DEPTH_COMPONENT24, SHADOW_SIZE, SHADOW_SIZE, LIGHTS);
    for (const [k, v] of [['MIN_FILTER', gl.LINEAR], ['MAG_FILTER', gl.LINEAR], ['WRAP_S', gl.CLAMP_TO_EDGE], ['WRAP_T', gl.CLAMP_TO_EDGE], ['COMPARE_MODE', gl.COMPARE_REF_TO_TEXTURE], ['COMPARE_FUNC', gl.LEQUAL]]) gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl['TEXTURE_' + k], v);
    this.wallLightSize = [768, 512]; const q = gl.createTexture(); gl.activeTexture(gl.TEXTURE3); gl.bindTexture(gl.TEXTURE_2D, q); gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA16F, ...this.wallLightSize);
    for (const [k, v] of [['WRAP_S', gl.CLAMP_TO_EDGE], ['WRAP_T', gl.CLAMP_TO_EDGE], ['MIN_FILTER', gl.LINEAR]]) gl.texParameteri(gl.TEXTURE_2D, gl['TEXTURE_' + k], v);
    this.wallLightFbo = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, this.wallLightFbo); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, q, 0);
    this.fbos = this.views.map((_, k) => { const f = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, f); gl.framebufferTextureLayer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, o, 0, k); gl.drawBuffers([gl.NONE]); gl.readBuffer(gl.NONE); return f; });
    for (const g of [this.P.wallLight, this.P.wall, this.P.linen, this.P.dust]) {
      gl.useProgram(g.p); gl.uniform1i(g.u('uShadows'), 2);
      const { directions, colors } = this.lights, r = directions.map(frameOf);
      gl.uniform3fv(g.u('uL'), directions.flat()); gl.uniform3fv(g.u('uColor'), colors.flat()); gl.uniform3fv(g.u('uRight'), r.flatMap((x) => x[0])); gl.uniform3fv(g.u('uUp'), r.flatMap((x) => x[1]));
    }
  }
  /** varyings: what the vertex shader writes to a buffer, if it does. */
  program(v, f, varyings) {
    const gl = this.gl, p = gl.createProgram();
    for (const [t, c] of [[gl.VERTEX_SHADER, v], [gl.FRAGMENT_SHADER, f]]) { const s = gl.createShader(t); gl.shaderSource(s, c); gl.compileShader(s); if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s)); gl.attachShader(p, s); }
    if (varyings) gl.transformFeedbackVaryings(p, varyings, gl.INTERLEAVED_ATTRIBS);
    gl.linkProgram(p); if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
    const l = {}; return { p, u: (n) => l[n] ??= gl.getUniformLocation(p, n) };
  }
  resize() {
    const c = this.canvas, dpr = Math.min(devicePixelRatio, 1.75), l = Math.round(c.clientWidth * dpr), h = Math.round(c.clientHeight * dpr);
    if (c.width !== l || c.height !== h) { c.width = l; c.height = h; this.lens.resize(l, h); }
    const a = l / h, distance = EYE_DISTANCE, f = Math.max(0.205, 0.165 / a); // vertical half field of view, tangent
    this.fov = [f * a, f]; this.eye = [0, 0, distance];
    const n = 0.5, w = 12, proj = new Float32Array([1 / this.fov[0], 0, 0, 0, 0, 1 / f, 0, 0, 0, 0, -(w + n) / (w - n), -1, 0, 0, -2 * w * n / (w - n), 0]);
    this.view = mul(proj, new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, -distance, 1]));
  }
  /** Point of the plane z = 0 under the pointer. */
  unproject(x, y) { const b = this.canvas.getBoundingClientRect(); return [((x - b.left) / b.width * 2 - 1) * this.fov[0] * this.eye[2], (1 - (y - b.top) / b.height * 2) * this.fov[1] * this.eye[2]]; }

  /** count: visible dust particles; lights: { beam, ambient, haze }, relative intensities, and { aperture, focus, film, exposure }, see lens.js. */
  render(cloth, dust, count, lights, frame) {
    const { gl, P } = this; this.resize();
    for (const g of [P.wallLight, P.wall, P.linen, P.dust]) { gl.useProgram(g.p); gl.uniform1f(g.u('uBeam'), lights.beam); gl.uniform1f(g.u('uAmbient'), lights.ambient); gl.uniform1f(g.u('uHaze'), lights.haze); }
    gl.activeTexture(gl.TEXTURE0); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32F, cloth.nx + 2, cloth.ny + 2, 0, gl.RGBA, gl.FLOAT, cloth.texture());
    // The smoothed surface, once for all views.
    const s = P.surface; gl.useProgram(s.p); gl.uniform1i(s.u('uPoints'), 0); gl.uniform2i(s.u('uGrid'), cloth.nx, cloth.ny); gl.uniform1f(s.u('uSpacing'), cloth.spacing);
    gl.bindVertexArray(this.emptyVao); gl.bindBufferBase(gl.TRANSFORM_FEEDBACK_BUFFER, 0, this.vertices); gl.enable(gl.RASTERIZER_DISCARD);
    gl.beginTransformFeedback(gl.POINTS); gl.drawArrays(gl.POINTS, 0, this.vertexCount); gl.endTransformFeedback(); gl.disable(gl.RASTERIZER_DISCARD); gl.bindBufferBase(gl.TRANSFORM_FEEDBACK_BUFFER, 0, null);
    // One shadow map per light.
    gl.viewport(0, 0, SHADOW_SIZE, SHADOW_SIZE); gl.enable(gl.DEPTH_TEST); gl.useProgram(P.shadow.p); gl.bindVertexArray(this.coarseMesh.vao);
    this.views.forEach((view, k) => { gl.bindFramebuffer(gl.FRAMEBUFFER, this.fbos[k]); gl.clear(gl.DEPTH_BUFFER_BIT); gl.uniformMatrix4fv(P.shadow.u('uView'), false, view); gl.drawElements(gl.TRIANGLES, this.coarseMesh.n, gl.UNSIGNED_INT, 0); });
    // The wall.
    gl.disable(gl.DEPTH_TEST); gl.bindVertexArray(this.emptyVao); gl.bindFramebuffer(gl.FRAMEBUFFER, this.wallLightFbo); gl.viewport(0, 0, ...this.wallLightSize);
    gl.useProgram(P.wallLight.p); gl.uniform3fv(P.wallLight.u('uEye'), this.eye); gl.uniform2fv(P.wallLight.u('uFov'), this.fov); gl.drawArrays(gl.TRIANGLES, 0, 3);
    this.lens.open();
    gl.useProgram(P.wall.p); gl.uniform1i(P.wall.u('uWallLight'), 3); gl.uniform2fv(P.wall.u('uFov'), this.fov); gl.drawArrays(gl.TRIANGLES, 0, 3);
    // The cloth.
    const l = P.linen; gl.enable(gl.DEPTH_TEST); gl.useProgram(l.p); gl.uniformMatrix4fv(l.u('uView'), false, this.view); gl.uniform3fv(l.u('uEye'), this.eye);
    gl.uniform1i(l.u('uWeave'), 1); gl.uniform1f(l.u('uTile'), 1.5); gl.uniform2f(l.u('uSize'), (cloth.nx - 1) * cloth.spacing, (cloth.ny - 1) * cloth.spacing);
    gl.bindVertexArray(this.fineMesh.vao); gl.drawElements(gl.TRIANGLES, this.fineMesh.n, gl.UNSIGNED_INT, 0);
    // The dust brings its own blur, exact for each particle.
    const q = P.dust; this.lens.focus(lights, this.fov, EYE_DISTANCE - 1.6, WALL_DISTANCE);
    gl.useProgram(q.p); this.lens.set(q, lights, this.fov); gl.uniformMatrix4fv(q.u('uView'), false, this.view); gl.uniform3fv(q.u('uEye'), this.eye); gl.uniform1i(q.u('uScene'), 4); gl.uniform1f(q.u('uPixel'), 2 * this.fov[1] / this.canvas.height);
    gl.bindVertexArray(this.dustVao); gl.bindBuffer(gl.ARRAY_BUFFER, this.dustBuffer); gl.bufferData(gl.ARRAY_BUFFER, dust.t, gl.DYNAMIC_DRAW);
    gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA); gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, count); gl.disable(gl.BLEND);
    this.lens.develop(lights, frame);
  }
}
