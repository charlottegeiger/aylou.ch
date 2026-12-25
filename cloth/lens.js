// The camera: a thin lens, then film.
// A point at distance d, with the lens focused at s, spreads over a small copy of the pupil, whose
// radius at the depth of the point is  R = a (d − s)/s,  a being the radius of the pupil. Its sign
// matters: the copy is upside down behind the focus. Everything here is linear light until the film.
import { FULLSCREEN } from './shaders.js';

const SAMPLES = 4, TAPS = 72;

/** Shared by everything that goes through the lens. field: position in the image, of length 1 in the corners. */
export const PUPIL = `
uniform float uPupil, uFocus; uniform vec2 uFov;
float defocus(float d){ return uPupil * (d - uFocus) / uFocus; }
/** Six blades with rounded corners: a norm between the disc (p = 2) and the hexagon (p = ∞). */
float blades(vec2 u){
  vec3 h = abs(vec3(dot(u, vec2(.970, .243)), dot(u, vec2(.275, .961)), dot(u, vec2(-.695, .719))));
  h *= h; h *= h; vec3 k = h * h * h; return pow(k.x + k.y + k.z, 1. / 12.);
}
/** The barrel of the lens hides part of the pupil towards the corners: discs become almonds. */
float barrel(vec2 u, vec2 field, float soft){ return smoothstep(1.24 + soft, 1.24 - soft, length(u + .62 * field)); }
/** Old glass leaves a brighter rim behind the focus, and a softer one in front. */
float rim(float x, float side){ return 1. + side * .55 * smoothstep(.55, .97, x) * (side > 0. ? 1. : .5); }
`;

/** The scene keeps its distance to the lens in alpha; each pixel gathers what spreads onto it. */
const DEFOCUS = `#version 300 es
precision highp float; uniform sampler2D uScene; uniform float uReach; uniform vec2 uSize; in vec2 e; out vec4 color;` + PUPIL + `
float spread(float d){ return defocus(d) / (d * uFov.y); } // radius in half heights of the image
void main(){
  vec2 uv = e * .5 + .5, ratio = vec2(uSize.x / uSize.y, 1), field = e * ratio / length(ratio); float pixel = 1.2 / uSize.y;
  vec4 c = texture(uScene, uv); float own = abs(spread(c.a)), turn = 6.2832 * fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(.06711056, .00583715))));
  float w0 = .5 * pixel / (uReach * ${TAPS}.) / ((own + pixel) * (own + pixel)); vec4 sum = vec4(c.rgb, 1) * w0;
  for (int i = 0; i < ${TAPS}; i++){
    float t = (float(i) + .5) / ${TAPS}., a = turn + 2.39996 * float(i); vec2 o = uReach * t * vec2(cos(a), sin(a));
    vec4 s = texture(uScene, uv + o / ratio * .5); float r = spread(s.a), size = abs(r);
    if (s.a > c.a + .04) size = min(size, own); // what is behind cannot spill over a sharp edge
    size += pixel; vec2 u = -o / size * (r < 0. ? -1. : 1.); float x = blades(u);
    float w = t / (size * size) * smoothstep(1.06, .94, x) * barrel(u, field, .06) * rim(x, clamp(r / pixel * .1, -1., 1.));
    sum += vec4(s.rgb, 1) * w;
  }
  color = vec4(sum.rgb / sum.a, 1);
}`;

/** Film: light scattered in the emulsion, a soft shoulder, falloff towards the corners, grain. */
const FILM = `#version 300 es
precision highp float; uniform sampler2D uImage; uniform vec2 uSize; uniform float uFilm, uSeed, uExposure; in vec2 e; out vec4 color;
/** One level of the pyramid, smoothed by a cubic B-spline. */
vec3 level(float l){
  vec2 n = vec2(textureSize(uImage, int(l))), p = (e * .5 + .5) * n - .5, i = floor(p), f = p - i, g = 1. - f;
  vec2 w0 = g * g * g / 6., w1 = (4. - 6. * f * f + 3. * f * f * f) / 6., w3 = f * f * f / 6., w2 = 1. - w0 - w1 - w3, a = w0 + w1, b = w2 + w3;
  vec2 A = (i - .5 + w1 / a) / n, B = (i + 1.5 + w3 / b) / n;
  return a.y * (a.x * textureLod(uImage, A, l).rgb + b.x * textureLod(uImage, vec2(B.x, A.y), l).rgb) + b.y * (a.x * textureLod(uImage, vec2(A.x, B.y), l).rgb + b.x * textureLod(uImage, B, l).rgb);
}
float hash(vec2 p){ vec3 q = fract(vec3(p.xyx) * .1031 + uSeed * .0137); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
float clump(vec2 p){ vec2 i = floor(p), f = fract(p); f *= f * (3. - 2. * f); return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + 1.), f.x), f.y) - .5; }
void main(){
  vec3 c = texture(uImage, e * .5 + .5).rgb;
  // Bright light bounces off the back of the film and exposes mostly its red layer again.
  float o = clamp(round(log2(uSize.y / 1500.)), -2., 2.); // the same halo at every resolution
  vec3 near = max(level(3. + o) - .5, 0.) + max(level(4. + o) - .5, 0.), far = max(level(5. + o) - .4, 0.) + max(level(6. + o) - .3, 0.);
  c += uFilm * (near * vec3(.018, .008, .004) + far * vec3(.022, .008, .003));
  vec2 q = e * vec2(uSize.x / uSize.y, 1); c *= pow(1. + .055 * uFilm * dot(q, q), -2.);
  c *= 1.25 * uExposure; c = c * (1. + c / 14.) / (1. + c); c = pow(max(c, 0.), vec3(1. / 2.2));
  // Grain shows most in the mid tones.
  float scale = uSize.y / 1000., l = dot(c, vec3(.3, .6, .1)); vec2 p = gl_FragCoord.xy / max(scale, 1.);
  float g = clump(p / 1.15) + .7 * clump(p / 2.1 + 40.); vec3 tinted = vec3(g) + .35 * vec3(clump(p / 1.3 + 90.), clump(p / 1.3 + 170.), clump(p / 1.3 + 250.));
  c += uFilm * .085 * tinted * sqrt(max(l * (1.05 - l), .004));
  color = vec4(c + (hash(gl_FragCoord.xy + 9.) - .5) / 255., 1);
}`;

export class Lens {
  /** Uses texture units 4 (scene) and 5 (image). */
  constructor(gl, program) {
    this.gl = gl; this.defocus = program(FULLSCREEN, DEFOCUS); this.film = program(FULLSCREEN, FILM);
    this.empty = gl.createVertexArray(); [this.sceneFbo, this.resolvedFbo, this.imageFbo] = [0, 0, 0].map(() => gl.createFramebuffer());
  }
  resize(w, h) {
    const { gl } = this; this.size = [w, h];
    for (const o of this.buffers ?? []) gl.deleteRenderbuffer(o); for (const o of this.textures ?? []) gl.deleteTexture(o);
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.sceneFbo);
    this.buffers = [[gl.RGBA16F, gl.COLOR_ATTACHMENT0], [gl.DEPTH_COMPONENT24, gl.DEPTH_ATTACHMENT]].map(([format, slot]) => {
      const b = gl.createRenderbuffer(); gl.bindRenderbuffer(gl.RENDERBUFFER, b); gl.renderbufferStorageMultisample(gl.RENDERBUFFER, SAMPLES, format, w, h); gl.framebufferRenderbuffer(gl.FRAMEBUFFER, slot, gl.RENDERBUFFER, b); return b;
    });
    this.textures = [[4, this.resolvedFbo, 1, gl.LINEAR], [5, this.imageFbo, 9, gl.LINEAR_MIPMAP_LINEAR]].map(([unit, fbo, levels, filter]) => {
      const t = gl.createTexture(); gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, t); gl.texStorage2D(gl.TEXTURE_2D, levels, gl.RGBA16F, w, h);
      for (const [k, v] of [['WRAP_S', gl.CLAMP_TO_EDGE], ['WRAP_T', gl.CLAMP_TO_EDGE], ['MIN_FILTER', filter]]) gl.texParameteri(gl.TEXTURE_2D, gl['TEXTURE_' + k], v);
      gl.bindFramebuffer(gl.FRAMEBUFFER, fbo); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0); return t;
    });
  }
  /** From here on, the sharp scene is drawn. */
  open() { const { gl } = this; gl.bindFramebuffer(gl.FRAMEBUFFER, this.sceneFbo); gl.viewport(0, 0, ...this.size); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT); }
  /** Uniforms of PUPIL. settings: { aperture: diameter in cm, focus: distance in m }. */
  set(program, settings, fov) { const { gl } = this; gl.uniform1f(program.u('uPupil'), settings.aperture / 200); gl.uniform1f(program.u('uFocus'), settings.focus); gl.uniform2fv(program.u('uFov'), fov); }
  /** Blurs the scene, whose distances lie between near and far. The image stays open for what brings its own blur. */
  focus(settings, fov, near, far) {
    const { gl, defocus: p } = this, [w, h] = this.size, reach = Math.max(...[near, far].map((d) => Math.abs(settings.aperture / 200 * (d - settings.focus) / settings.focus) / (d * fov[1])));
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, this.sceneFbo); gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, this.resolvedFbo); gl.blitFramebuffer(0, 0, w, h, 0, 0, w, h, gl.COLOR_BUFFER_BIT, gl.NEAREST);
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.imageFbo); gl.disable(gl.DEPTH_TEST); gl.bindVertexArray(this.empty); gl.useProgram(p.p); this.set(p, settings, fov);
    gl.uniform1i(p.u('uScene'), 4); gl.uniform2f(p.u('uSize'), w, h); gl.uniform1f(p.u('uReach'), Math.max(reach, 1 / h)); gl.drawArrays(gl.TRIANGLES, 0, 3);
  }
  /** Develops the image onto the canvas; every frame of film has its own grain. */
  develop({ film, exposure }, frame) {
    const { gl, film: p } = this; gl.activeTexture(gl.TEXTURE5); gl.generateMipmap(gl.TEXTURE_2D);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.bindVertexArray(this.empty); gl.useProgram(p.p); gl.uniform1i(p.u('uImage'), 5); gl.uniform2f(p.u('uSize'), ...this.size);
    gl.uniform1f(p.u('uFilm'), film); gl.uniform1f(p.u('uSeed'), frame % 997); gl.uniform1f(p.u('uExposure'), exposure); gl.drawArrays(gl.TRIANGLES, 0, 3);
  }
}
