// One pass straight to the screen, in display colours: everything a pixel needs is known at the corners of the mesh,
// or was drawn beforehand in two small images, the haze and the backdrop.
import {
  BEAM_RADIUS,
  BOUNCE_LEVEL,
  BOUNCE_SLOPE,
  DUST_SPILL,
  EYE_DISTANCE,
  frameOf,
  HAZE_COLOR,
  SUN,
  SUN_COLOR,
  vec,
  WALL_DISTANCE,
} from './scenery.js';

const SHADOW_WIDTH = 2.2,
  SHADOW_DEPTH = 8; // m, the box the shadow map covers: across, the beam, as there is no shadow outside; along, any cloth
const [RIGHT, UP] = frameOf(SUN),
  EYE = [0, 0, EYE_DISTANCE];

const HEAD = `#version 300 es
precision highp float; precision highp int; precision highp sampler2D; precision highp sampler2DShadow;
uniform sampler2DShadow uShadow; uniform float uBeam, uAmbient, uHaze, uFilm; uniform vec2 uFov;
const vec3 EYE = ${vec(EYE)}, SUN = ${vec(SUN)}, RIGHT = ${vec(RIGHT)}, UP = ${vec(UP)}, SUN_COLOR = ${vec(SUN_COLOR)}, HAZE = ${vec(HAZE_COLOR)};
/** Position in the beam, then depth along it. */
vec3 along(vec3 P){ return vec3(dot(P, RIGHT), dot(P, UP), -dot(P, SUN)); }
vec3 mapped(vec3 q){ return q / ${vec([SHADOW_WIDTH, SHADOW_WIDTH, SHADOW_DEPTH])} + .5; }
/** The beam: its cross-section has the slightly irregular shape of the opening. With c + is = e^ia, no angle is needed. */
float beam(vec2 q){
  float r = length(q) + 1e-5, c = q.x / r, s = q.y / r;
  return smoothstep(1.06, .90, r / (${BEAM_RADIUS} * (1. + .10 * (${Math.cos(1).toFixed(5)} * 2. * s * c + ${Math.sin(1).toFixed(5)} * (c * c - s * s)) + .06 * s * (3. - 4. * s * s))));
}
/** Where a ray from the eye enters and leaves the beam, at most at the given distance. */
vec2 crossing(vec3 d, float far){
  vec2 o = along(EYE).xy, v = along(d).xy; float A = dot(v, v), B = dot(o, v), D = sqrt(max(B * B - A * (dot(o, o) - ${(1.3 * BEAM_RADIUS ** 2).toFixed(4)}), 0.));
  return clamp(vec2(-B - D, -B + D) / A, 0., far);
}
float vignette(vec2 e){ float x = 1. + .055 * uFilm * dot(e, e * vec2(uFov.x * uFov.x / (uFov.y * uFov.y), 1)); return 1.25 / (x * x); }
/** Haze between the lens and the cloth: what the beam scatters up to four depths, and in between by interpolation. */
const vec4 DEPTHS = vec4(5.7, 6.2, 6.8, 7.3), GAPS = vec4(.5, .5, .6, .5); const float THICKEST = 4.; // m
/** Film: a soft shoulder, then the curve of the screen. */
vec3 develop(vec3 c){ return pow(c * (1. + c / 14.) / (1. + c), vec3(1. / 2.2)); }`;

const SURFACE = `
uniform sampler2D uPoints; uniform ivec2 uGrid; uniform int uFacets; // per side of a simulated cell
void bases(float f, out vec4 w, out vec4 d, out vec4 c){
  float g = 1. - f;
  w = vec4(g*g*g, 3.*f*f*f - 6.*f*f + 4., -3.*f*f*f + 3.*f*f + 3.*f + 1., f*f*f) / 6.;
  d = vec4(-g*g, 3.*f*f - 4.*f, -3.*f*f + 2.*f + 1., f*f) / 2.;
  c = vec4(g, 3.*f - 2., 1. - 3.*f, f);
}
/** The smooth surface through the simulated points: position, tangents U and V, bend = its Laplacian, g = place in the grid. */
void surface(out vec3 P, out vec3 U, out vec3 V, out vec3 bend, out vec2 g){
  ivec2 last = (uGrid - 1) * uFacets; ivec2 id = ivec2(gl_VertexID % (last.x + 1), gl_VertexID / (last.x + 1));
  g = vec2(id) / float(uFacets); ivec2 b = min(ivec2(g), uGrid - 2); vec2 f = g - vec2(b);
  vec4 wx, dx, cx, wy, dy, cy; bases(f.x, wx, dx, cx); bases(f.y, wy, dy, cy); P = U = V = bend = vec3(0);
  for (int j = 0; j < 4; j++) {
    vec3 p = vec3(0), u = vec3(0), c = vec3(0);
    for (int i = 0; i < 4; i++) { vec3 q = texelFetch(uPoints, b + ivec2(i, j), 0).xyz; p += wx[i] * q; u += dx[i] * q; c += cx[i] * q; }
    P += wy[j] * p; U += wy[j] * u; V += dy[j] * p; bend += wy[j] * c + cy[j] * p;
  }
}`;

export const SHADOW = [
  HEAD +
    SURFACE +
    `
void main(){ vec3 P, U, V, bend; vec2 g; surface(P, U, V, bend, g); gl_Position = vec4(mapped(along(P)) * 2. - 1., 1); }`,
  `#version 300 es
precision mediump float; void main(){}`,
];

const FULLSCREEN = `#version 300 es
out vec2 e; void main(){ e = vec2(gl_VertexID & 1, gl_VertexID >> 1) * 4. - 1.; gl_Position = vec4(e, 1, 1); }`;

/** Off-screen: length of lit haze on each ray, up to each depth. In a square of 4 × 4 pixels, all take different samples. */
export const HAZE = [
  FULLSCREEN,
  HEAD +
    `
in vec2 e; out vec4 color;
void main(){
  ivec2 i = ivec2(gl_FragCoord.xy) & 3, x = i ^ (i.yy * ivec2(1, 0)); // Bayer's order: bits of x ^ y and of y, interleaved and reversed
  float shift = (float((x.x & 1) * 8 + (i.y & 1) * 4 + (x.x >> 1) * 2 + (i.y >> 1)) + .5) / 16.;
  vec3 d = vec3(e * uFov, -1); vec2 t = crossing(d, 12.); float part = (t.y - t.x) / float(STEPS); vec4 lit = vec4(0);
  for (int k = 0; k < STEPS; k++) { float at = t.x + (float(k) + shift) * part; vec3 q = along(EYE + d * at); lit += beam(q.xy) * texture(uShadow, mapped(q)) * vec4(lessThan(vec3(at), DEPTHS.xyz), 1); }
  color = lit * part * length(d) / THICKEST;
}`,
];

/** Off-screen: the same haze, each pixel averaged with its neighbours so that every sample counts as much; and the developed image of the wall behind it. */
export const BACKDROP = [
  FULLSCREEN,
  HEAD +
    `
uniform sampler2D uRawHaze; in vec2 e; layout(location = 0) out vec4 haze; layout(location = 1) out vec4 color;
void main(){
  vec2 uv = e * .5 + .5, s = (4. / 3.) / vec2(textureSize(uRawHaze, 0)); haze = vec4(0); // weights ½ 1 1 1 ½ along each axis
  for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) haze += texture(uRawHaze, uv + s * vec2(i, j)) * (i == 0 ? .25 : .375) * (j == 0 ? .25 : .375);
  // The clay brightens downwards, where the beam hits the sand out of frame.
  vec2 p = e * uFov * ${WALL_DISTANCE.toFixed(1)} - vec2(1.0, -2.6);
  vec3 c = mix(vec3(.042, .013, .007), vec3(.34, .115, .043), exp(-dot(p, p) / 9.)) * uAmbient * .93 + HAZE * haze.a * THICKEST * uHaze * uBeam;
  color = vec4(develop(c * vignette(e)), 1);
}`,
];

const GRAIN = `
uniform sampler2D uGrain; uniform vec2 uGrainShift;
/** Grain shows most in the mid tones. */
vec3 grained(vec3 c){ float l = dot(c, vec3(.3, .6, .1)); return c + (texelFetch(uGrain, ivec2(gl_FragCoord.xy + uGrainShift) & 255, 0).rgb - .5) * uFilm * .17 * sqrt(max(l * (1.05 - l), .004)); }`;

export const WALL = [
  FULLSCREEN,
  HEAD +
    GRAIN +
    `
uniform sampler2D uBackdrop; in vec2 e; out vec4 color; void main(){ color = vec4(grained(texture(uBackdrop, e * .5 + .5).rgb), 1); }`,
];

const DEFOCUS = `
uniform float uPupil, uFocus;
/** Radius of the blur at distance d, in metres at that distance; its sign says on which side of the focus. */
float defocus(float d){ return uPupil * (d - uFocus) / uFocus; }`;

export const LINEN = [
  HEAD +
    SURFACE +
    DEFOCUS +
    `
uniform mat4 uView; uniform vec2 uSize; uniform float uSpacing, uHeight;
centroid out vec3 vN; out vec3 vV, vQ; out vec2 vUV, vE; out vec4 vLight; // vN: never beyond the edge of a facet; vQ: place in the beam; vE: in the image; vLight: sunbeam, depth, exposure, hollow
out float vBlur;
void main(){
  vec3 P, U, V, bend; vec2 g; surface(P, U, V, bend, g); gl_Position = uView * vec4(P, 1); float d = EYE.z - P.z;
  vN = normalize(cross(V, U)); vV = EYE - P; vUV = g * uSpacing; vQ = along(P); vE = P.xy / (d * uFov); vLight = vec4(beam(vQ.xy) * uBeam, d, vignette(vE), dot(bend, vN) / uSpacing);
  vBlur = abs(defocus(d)) / (d * uFov.y) * uHeight * .5; // in pixels
}`,
  HEAD +
    GRAIN +
    `
uniform sampler2D uWeave, uSlices; uniform vec2 uSize; uniform float uTile; centroid in vec3 vN; in vec3 vV, vQ; in vec2 vUV, vE; in vec4 vLight; in float vBlur; out vec4 color;
/** Share of the sun that reaches a place in the beam: a smooth average over 5 × 5 pixels of the shadow map. */
float sunlit(vec3 q){
  float n = float(textureSize(uShadow, 0).x); vec3 s = mapped(q); vec2 p = s.xy * n + .5, i = floor(p), f = p - i, base = (i - .5) / n;
  vec3 wx = vec3(4. - 3. * f.x, 7, 1. + 3. * f.x), wy = vec3(4. - 3. * f.y, 7, 1. + 3. * f.y);
  vec3 x = (vec3(3. - 2. * f.x, 3. + f.x, f.x) / wx + vec3(-2, 0, 2)) / n, y = (vec3(3. - 2. * f.y, 3. + f.y, f.y) / wy + vec3(-2, 0, 2)) / n; float v = 0.;
  for (int k = 0; k < 3; k++) v += wy[k] * dot(wx, vec3(texture(uShadow, vec3(base + vec2(x.x, y[k]), s.z)), texture(uShadow, vec3(base + vec2(x.y, y[k]), s.z)), texture(uShadow, vec3(base + vec2(x.z, y[k]), s.z))));
  return v / 144.;
}
void main(){
  // The side in view is that of the facet: near a fold, the smooth normal may already have turned away.
  float side = gl_FrontFacing ? 1. : -1.; vec3 N = normalize(vN) * side, V = normalize(vV); float facing = max(dot(N, V), 0.);
  // Out of focus the lens averages the weave, as a smaller copy of the image does.
  float thread = texture(uWeave, vUV / uTile, log2(1. + .8 * vBlur)).r / .57;
  vec2 edge = min(vUV, uSize - vUV), pixels = max(vec2(length(vec2(dFdx(vUV.x), dFdy(vUV.x))), length(vec2(dFdx(vUV.y), dFdy(vUV.y)))), 1e-6);
  float b = min(edge.x, edge.y), wide = .0025 + (edge.x < edge.y ? pixels.x : pixels.y) * (.5 + vBlur), hem = smoothstep(.0285 + wide, .0285 - wide, b), seam = .0025 / wide * smoothstep(wide, 0., abs(b - .029));
  vec3 linen = vec3(.262, .180, .118) * pow(vec3(max(thread, 0.)), vec3(1.45, 1.55, 1.75)) * (1. - .10 * hem - .28 * seam), through = vec3(.30, .165, .075) * .355 * (1. - .5 * hem);
  float fuzz = 1. - facing; fuzz *= fuzz * fuzz; float g = dot(N, SUN);
  // Seen from the sun, the average must not reach the cloth it lights: it is taken off the surface, by its own radius.
  float v = sunlit(vQ + along(N) * (g < 0. ? -1. : 1.) * (2.5 * ${SHADOW_WIDTH.toFixed(2)} / float(textureSize(uShadow, 0).x) + .004));
  vec3 sun = SUN_COLOR * vLight.x;
  vec3 c = linen * sun * (v * (max(g, 0.) + .22 * fuzz * smoothstep(0., .3, g)) + 1.1 * linen * (1. - v) * max(g, 0.)) + through * sun * v * max(-g, 0.);
  // Bounced light: summed over all directions, a brightness that varies as a slope gives exactly a slope in N.y.
  vec3 level = ${vec(BOUNCE_LEVEL.map((x, i) => x + BOUNCE_SLOPE[i] / 2))} * uAmbient, slope = ${vec(BOUNCE_SLOPE.map((x) => x / 3))} * uAmbient * N.y; float open = clamp(.72 - .35 * vLight.w * side, .25, 1.);
  c += linen * (level - slope) * (open + 1.1 * linen * (1. - open) + .1 * fuzz) + through * (level + slope) * clamp(.72 + .35 * vLight.w * side, .25, 1.);
  vec4 slices = texture(uSlices, vE * .5 + .5) * THICKEST; float haze = dot(slices - vec4(0, slices.xyz), clamp((vLight.y - DEPTHS + GAPS) / GAPS, 0., 1.));
  // Out of focus, the borders of the cloth fade over the width of the blur.
  vec2 cover = smoothstep(0., 1., edge / (pixels * (1. + 2. * vBlur)));
  color = vec4(grained(develop((c + HAZE * haze * uHaze * uBeam) * vLight.z)), cover.x * cover.y);
}`,
];

export const DUST = [
  HEAD +
    DEFOCUS +
    `
layout(location = 0) in vec4 aPlace; layout(location = 1) in vec4 aMotion; layout(location = 2) in vec4 aShape;
uniform mat4 uView; uniform float uTime, uHeight; uniform sampler2D uBackdrop; out vec2 vQ; flat out vec4 vSpot, vForm; flat out vec3 vInverse, vColor;
vec3 turn(vec3 v, vec3 axis, float a){ float c = cos(a), s = sin(a); return v * c + cross(axis, v) * s + axis * dot(axis, v) * (1. - c); }
void main(){
  vec3 M = aPlace.xyz + aMotion.xyz * (uTime - aPlace.w); float seed = aMotion.w, d = EYE.z - M.z, R = defocus(d), pixel = d * 2. * uFov.y / uHeight, thin = .0004;
  // It tumbles about an axis of its own.
  float h = 2. * fract(seed * 91.7) - 1., a = 6.2832 * fract(seed * 37.3); vec3 axis = vec3(sqrt(1. - h * h) * vec2(cos(a), sin(a)), h); a = 6.2832 * seed + (.4 + .6 * fract(seed * 17.9)) * uTime;
  vec3 e = turn(vec3(1, 0, 0), axis, a), f = turn(vec3(0, 1, 0), axis, a), n = cross(e, f);
  float shown = sqrt(clamp(min(uTime - aShape.z, aShape.w - uTime) / 3., 0., 1.)); vec2 p = e.xy * aShape.x * shown, q = f.xy * aShape.y * shown;
  // A flat ellipse spread by the lens: the covariances of the ellipse and of the pupil add up.
  vec3 S = vec3(p.x * p.x + q.x * q.x, p.x * p.y + q.x * q.y, p.y * p.y + q.y * q.y) + vec3(thin * thin, 0, thin * thin);
  float area = sqrt(S.x * S.z - S.y * S.y), side = sqrt(area) + abs(R) + .6 * pixel, dim = area / (side * side);
  S.xz += .36 * pixel * pixel + R * R; vInverse = vec3(S.z, -S.y, S.x) / (S.x * S.z - S.y * S.y); vSpot = vec4(R, pixel, R < 0. ? -1. : 1., 0); a = 6.2832 * seed; vForm = vec4(cos(a), sin(a), cos(2.7 * a), sin(2.7 * a));
  // It flashes when its face mirrors the sun into the lens. In front of the beam, some light spills towards the camera.
  vec3 V = normalize(EYE - M), m = along(M); float face = abs(dot(n, SUN)), mirror = abs(dot(n, normalize(SUN + V))); mirror *= mirror; mirror *= mirror; mirror *= mirror;
  float sun = (beam(m.xy) * textureLod(uShadow, mapped(m), 0.) + ${DUST_SPILL} * smoothstep(1.2, 2.4, M.z)) * uBeam;
  vec3 light = min(vec3(.80, .74, .62) * (SUN_COLOR * sun * (.10 + .30 * face + 90. * mirror * mirror * mirror) + vec3(.30, .12, .06) * uAmbient) * dim, 12.);
  // What it adds to the developed image, so that  shown + colour (1 − shown)  is the film exposed to both.
  vec4 at = uView * vec4(M, 1); vec2 centre = at.xy / at.w; vec3 behind = textureLod(uBackdrop, centre * .5 + .5, 0.).rgb, y = pow(behind, vec3(2.2)); y /= 1. - .93 * y;
  vColor = max(develop(y + light * vignette(centre)) - behind, 0.) / (1. - behind);
  vQ = (vec2(gl_VertexID & 1, gl_VertexID >> 1) * 2. - 1.) * (1.2 * sqrt(max(S.x, S.z)) + pixel); if (max(vColor.r, vColor.g) < .004 || d < .6) vQ = vec2(0);
  gl_Position = uView * vec4(M + vec3(vQ, 0), 1);
}`,
  `#version 300 es
precision highp float; in vec2 vQ; flat in vec4 vSpot, vForm; flat in vec3 vInverse, vColor; out vec4 color;
void main(){
  float R = vSpot.x, r = length(vQ) + 1e-6; vec2 w = vQ / r;
  float size = inversesqrt(vInverse.x * w.x * w.x + 2. * vInverse.y * w.x * w.y + vInverse.z * w.y * w.y), blurred = R * R / (size * size);
  // An irregular outline; out of focus, six blades with rounded corners.
  vec2 t = vec2(w.x * w.x - w.y * w.y, 2. * w.x * w.y); float s3 = w.y * (3. - 4. * w.y * w.y), c3 = w.x * (4. * w.x * w.x - 3.);
  float outline = 1. + .20 * dot(t.yx, vForm.xy) + .16 * dot(vec2(s3, c3), vForm.zw);
  vec3 k = abs(vec3(dot(w, vec2(.970, .243)), dot(w, vec2(.275, .961)), dot(w, vec2(-.695, .719)))); k *= k; k *= k; k *= k * k; float blades = pow(k.x + k.y + k.z, 1. / 12.);
  float whole = size * mix(outline, (.9 + .1 * outline) / blades, blurred), x = r / whole, soft = min(sqrt(max(1. - blurred, 0.)) * blurred + 1.2 * vSpot.y / whole, .5);
  float rim = 1. + vSpot.z * .55 * smoothstep(.55, .97, x) * (vSpot.z > 0. ? 1. : .5);
  color = vec4(vColor * smoothstep(1. + soft, 1. - soft, x) * mix(1., rim, smoothstep(.4, .9, blurred)), 1);
}`,
];
