// The programs of the graphics card for the pond. Everything is in metres from its middle, y towards the bottom of the
// page; its radius is 1. Colours are linear until the end.

export const SIDE = 2.4; // m, of the square that holds the waves and the currents, as in pond/src/water.rs
export const FLOATING = 17; // the bowls, then the flower

const HEAD = `#version 300 es
precision highp float; precision highp int; precision highp sampler2D;
const float SIDE = ${SIDE.toFixed(2)};
uniform vec4 uFloating[${FLOATING}]; // x, y, radius (negative: the flower is closed), loudness
`;
const NOISE = `
float hash(vec2 p){ p = fract(p * vec2(.1031, .1030)); p += dot(p, p.yx + 33.33); return fract((p.x + p.y) * p.x * 7.13); }
float noise(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + 1.), f.x), f.y); }
float cloud(vec2 p){ return .5 * noise(p) + .3 * noise(2.1 * p + 7.) + .2 * noise(4.3 * p + 3.); }
`;
const LIGHT = `
uniform vec3 uSun, uSunColor, uSky; uniform float uCandles;
const vec3 FLAME = vec3(1.5, .62, .17);
vec3 shine(vec3 n, vec3 albedo, float gloss, float shadow){
  vec3 h = normalize(uSun + vec3(0, 0, 1));
  return albedo * (uSunColor * max(dot(n, uSun), 0.) * shadow + uSky * (.6 + .4 * n.z)) + uSunColor * shadow * gloss * pow(max(dot(n, h), 0.), 60.);
}
vec3 develop(vec3 c){ c = c * (1. + c * .12) / (1. + c * .55); return pow(max(c, 0.), vec3(1. / 2.2)); }
`;
const FULLSCREEN = `#version 300 es
void main(){ gl_Position = vec4(vec2(gl_VertexID << 1 & 2, gl_VertexID & 2) * 2. - 1., 0, 1); }`;
/** From metres to the image. uView: pixels per metre, then the middle of the pond and the size of the image, in pixels. */
const VIEW = `
uniform float uScale; uniform vec2 uMiddle, uSize;
vec4 place(vec2 p){ return vec4((uMiddle + p * uScale) / uSize * vec2(2, -2) + vec2(-1, 1), 0, 1); }
`;

/** One step of the waves:  ∂²h/∂t² = c² ∇²h.  The shore sends them back; a bowl that rings makes them. */
export const WAVES = [
  FULLSCREEN,
  `${HEAD}
uniform sampler2D uWaves; uniform float uTime; uniform vec3 uDrop; out vec4 next;
void main(){
  ivec2 i = ivec2(gl_FragCoord.xy); int n = textureSize(uWaves, 0).x; float cell = SIDE / float(n);
  vec2 p = gl_FragCoord.xy * cell - SIDE / 2., h = texelFetch(uWaves, i, 0).rg; float sum = 0.;
  for (int k = 0; k < 4; k++) {
    ivec2 d = ivec2(k == 0 ? 1 : k == 1 ? -1 : 0, k == 2 ? 1 : k == 3 ? -1 : 0);
    sum += length(p + vec2(d) * cell) < 1. ? texelFetch(uWaves, i + d, 0).r - h.r : 0.;
  }
  float now = h.r + .990 * (h.r - h.g) + .11 * sum, r = length(p);
  for (int k = 0; k < ${FLOATING}; k++) {
    vec4 f = uFloating[k]; float R = abs(f.z), d = length(p - f.xy) - R; if (R < .01 || d > .03) continue;
    float edge = exp(-d * d / .00018);
    now += k < ${FLOATING - 1} ? edge * min(f.w, 1.2) * .0042 * sin(34. * uTime) : 0.;
    if (d < -.012) now *= .9;
  }
  float d = length(p - uDrop.xy); now -= uDrop.z * exp(-d * d / .0011);
  next = vec4(r < 1. ? clamp(now * .9995, -.5, .5) : 0., h.r, 0, 1);
}`,
];

/** The ground, the shore and the water. */
export const GARDEN = [
  FULLSCREEN,
  `${HEAD}${NOISE}${LIGHT}
uniform sampler2D uWaves; uniform float uScale; uniform vec2 uMiddle, uSize; uniform vec4 uPebbles[4]; out vec4 color;
/** Height of the raked sand, in m: furrows that turn around the pond, and a smooth one where the pebbles slide. */
float sand(vec2 p){
  float r = length(p) + .006 * (noise(p * 3.) - .5), furrow = .0045 * cos(6.2832 * (r - 1.14) / .042);
  float path = 1. - smoothstep(.05, .075, abs(r - 1.145));
  return mix(furrow, -.006 + .004 * cos(3.1416 * clamp((r - 1.145) / .07, -1., 1.)), path) + .0009 * noise(p * 210.) + .0008 * noise(p * 97.);
}
vec3 ground(vec2 p){
  float e = max(.0022, .8 / uScale);
  vec3 n = normalize(vec3(sand(p - vec2(e, 0)) - sand(p + vec2(e, 0)), sand(p - vec2(0, e)) - sand(p + vec2(0, e)), 2. * e));
  float shadow = 1.;
  for (int k = 0; k < 4; k++) { vec2 d = p - uPebbles[k].xy + uSun.xy / uSun.z * .03; shadow *= smoothstep(.75, 1.25, length(d) / uPebbles[k].z); }
  vec3 c = mix(vec3(.60, .47, .33), vec3(.74, .61, .45), cloud(p * 5.)) * (.93 + .14 * noise(p * 260.));
  return shine(n, c, 0., .25 + .75 * shadow);
}
/** Light of the candles, over the water and the sand. */
vec3 candles(vec2 p){
  float sum = 0.;
  for (int k = 0; k < ${FLOATING - 1}; k++) { vec4 f = uFloating[k]; if (f.z < .01) continue; vec2 d = p - f.xy; sum += (.35 + min(f.w, 1.5)) * f.z * f.z / (dot(d, d) + f.z * f.z); }
  return FLAME * sum * uCandles * .55;
}
vec3 water(vec2 p){
  vec2 uv = p / SIDE + .5, e = vec2(1. / float(textureSize(uWaves, 0).x), 0);
  float h = texture(uWaves, uv).r, a = texture(uWaves, uv + e).r, b = texture(uWaves, uv - e).r, c = texture(uWaves, uv + e.yx).r, d = texture(uWaves, uv - e.yx).r;
  vec2 slope = vec2(a - b, c - d) / (2. * SIDE * e.x); vec3 n = normalize(vec3(-slope, 1));
  // The bottom, seen through the surface, and the light that the waves gather on it.
  vec2 q = p - .10 * slope; float r = length(q), deep = 1. - smoothstep(.55, 1.02, r), focus = clamp(1. - 5.5 * (a + b + c + d - 4. * h) / (SIDE * e.x), .35, 2.6);
  float shadow = 1.; vec2 off = uSun.xy / max(uSun.z, .35) * .09;
  for (int k = 0; k < ${FLOATING}; k++) { float R = abs(uFloating[k].z); if (R < .01) continue; shadow *= .25 + .75 * smoothstep(-.03, .035, length(q + off - uFloating[k].xy) - R); }
  float stones = cloud(q * 9.); vec3 bed = mix(vec3(.17, .13, .075), vec3(.36, .28, .165), stones) * (.85 + .3 * cloud(q * 31.));
  vec3 tint = mix(vec3(.72, .92, .80), vec3(.16, .42, .42), deep);
  vec3 c3 = bed * tint * (uSunColor * focus * shadow * uSun.z + uSky) + bed * tint * candles(q) * 1.6;
  // The sky on the surface, and the sun where a wave faces it.
  vec3 view = reflect(vec3(0, 0, -1), n); float glint = pow(max(dot(view, normalize(uSun + vec3(0, 0, 1.6))), 0.), 420.);
  return c3 + uSky * vec3(.10, .17, .19) * (1. + .9 * cloud(p * 2.2 + slope * 3.)) + uSky * 1.6 * dot(slope, slope) + uSunColor * (1.6 * glint + .9 * max(dot(slope, -uSun.xy), 0.)) + candles(p) * .10;
}
/** The shore: a ring of dark, worn stone. */
vec3 shore(vec2 p, float r){
  float t = (r - 1.028) / .034, turn = atan(p.y, p.x); vec2 out2 = p / r;
  vec3 n = normalize(vec3(out2 * t * 1.1, 1.15 - .5 * t * t) + .16 * vec3(noise(p * 34.) - .5, noise(p * 34. + 9.) - .5, 0));
  float joint = smoothstep(.0, .012, abs(fract(turn * 36. / 6.2832) - .5) * 6.2832 / 36.);
  return shine(n, mix(vec3(.10, .085, .07), vec3(.23, .195, .16), cloud(p * 13.)) * (.45 + .55 * joint), .22, 1.) ;
}
vec3 pebble(vec2 d, vec4 s, float k){
  float z = sqrt(max(1. - dot(d, d), 0.)); vec3 n = normalize(vec3(d * .95, z + .25));
  float vein = smoothstep(.05, .0, abs(d.x * .5 + d.y - .25 * sin(3. * d.x + k)));
  return shine(n, mix(mix(vec3(.13, .115, .105), vec3(.20, .17, .15), cloud(d * 2.5 + k * 9.)), vec3(.55, .5, .44), .55 * vein), .55, 1.) + vec3(.9, .5, .2) * s.w * .22 * z;
}
void main(){
  vec2 p = vec2(gl_FragCoord.x - uMiddle.x, uSize.y - gl_FragCoord.y - uMiddle.y) / uScale; float r = length(p), soft = 1. / uScale;
  vec3 c = r < 1.1 ? mix(water(p * min(1., .999 / r)), shore(p, r), smoothstep(-soft, soft, r - .996)) : vec3(0);
  if (r > 1.055) {
    vec3 g = ground(p) + candles(p) * vec3(.62, .5, .36) * .8;
    g *= .55 + .45 * smoothstep(1.055, 1.1, r); c = mix(c, g, smoothstep(-soft, soft, r - 1.06));
    for (int k = 0; k < 4; k++) { vec2 d = (p - uPebbles[k].xy) / uPebbles[k].z; float l = length(d); if (l < 1.05) c = mix(c, pebble(d / max(l, 1.), uPebbles[k], float(k)), smoothstep(1. + soft / uPebbles[k].z, 1. - soft / uPebbles[k].z, l)); }
  }
  c *= 1. - .30 * smoothstep(1.2, 2.6, r);
  color = vec4(develop(c) + (hash(gl_FragCoord.xy) - .5) / 255., 1);
}`,
];

/** Pollen, which shows where the water goes. Each grain only follows it. */
export const DRIFT = [
  `${HEAD}
uniform sampler2D uWater; uniform float uStep; layout(location = 0) in vec2 aAt; out vec2 vAt;
vec2 flow(vec2 p){
  vec2 x = (p / SIDE + .5) * float(textureSize(uWater, 0).x); ivec2 i = ivec2(floor(x)); vec2 f = fract(x);
  return mix(mix(texelFetch(uWater, i, 0).rg, texelFetch(uWater, i + ivec2(1, 0), 0).rg, f.x), mix(texelFetch(uWater, i + ivec2(0, 1), 0).rg, texelFetch(uWater, i + 1, 0).rg, f.x), f.y);
}
void main(){
  vec2 p = aAt + uStep * flow(aAt + .5 * uStep * flow(aAt));
  for (int k = 0; k < ${FLOATING}; k++) { vec2 d = p - uFloating[k].xy; float R = abs(uFloating[k].z) + .004, l = length(d); if (l < R) p += d * (R / max(l, 1e-4) - 1.); }
  vAt = p * min(1., .985 / max(length(p), 1e-4)); gl_Position = vec4(0, 0, 0, 1);
}`,
  `#version 300 es
void main(){}`,
];
export const POLLEN = [
  `#version 300 es
precision highp float;${VIEW}
layout(location = 0) in vec2 aAt; flat out float vSeed;
void main(){ vSeed = fract(float(gl_VertexID) * .618034); gl_Position = place(aAt); gl_PointSize = max(1.6, uScale * (.0045 + .0045 * vSeed)); }`,
  `#version 300 es
precision highp float;${LIGHT}
flat in float vSeed; out vec4 color;
void main(){ float d = length(gl_PointCoord - .5) * 2., a = (.30 + .5 * vSeed) * smoothstep(1., .35, d); color = vec4(develop(vec3(.95, .74, .30) * (uSunColor * .75 + uSky + FLAME * uCandles * .16)) * a, a); }`,
];

/** What floats, each on a square a little wider than itself. */
export const FLOATERS = [
  `${HEAD}${VIEW}
uniform float uAngles[${FLOATING}]; out vec2 vAt; flat out vec2 vTurn; flat out float vRadius, vLoud, vOpen; flat out int vWhich;
void main(){
  vec4 f = uFloating[gl_InstanceID]; vWhich = gl_InstanceID; vRadius = abs(f.z); vOpen = f.z < 0. ? 0. : 1.; vLoud = f.w; vTurn = vec2(cos(uAngles[gl_InstanceID]), sin(uAngles[gl_InstanceID]));
  vAt = (vec2(gl_VertexID & 1, gl_VertexID >> 1) * 2. - 1.) * 1.3; gl_Position = vRadius < .004 ? vec4(2, 2, 2, 1) : place(f.xy + vAt * vRadius);
}`,
  `${HEAD}${NOISE}${LIGHT}
uniform float uScale; in vec2 vAt; flat in vec2 vTurn; flat in float vRadius, vLoud, vOpen; flat in int vWhich; out vec4 color;
vec2 turned(vec2 p){ return vec2(p.x * vTurn.x + p.y * vTurn.y, p.y * vTurn.x - p.x * vTurn.y); }
/** A bowl from above: a round lip, then a deep inside that catches the light on the far side. */
vec4 bowl(){
  float r = length(vAt), soft = 1.2 / (uScale * vRadius); vec2 u = vAt / max(r, 1e-4), q = turned(vAt); float id = float(vWhich);
  float lip = smoothstep(.83, .865, r), t = (r - .925) / .085, kind = fract(id * .618034);
  vec3 glaze = kind < .34 ? vec3(.80, .71, .57) : kind < .67 ? vec3(.52, .30, .13) : vec3(.36, .42, .34), rim = mix(glaze * .75, vec3(.86, .60, .27), kind < .67 ? .75 : .45);
  float hammer = cloud(q * 7. + id * 5.), rings = .5 + .5 * sin(r * 46. + 3. * hammer);
  vec3 inside = normalize(vec3(-u * (1.25 * r) + .10 * vec2(noise(q * 9. + id) - .5, noise(q * 9. + id + 7.) - .5), .62)), edge = normalize(vec3(u * t, 1.05 - .55 * t * t));
  float sunk = smoothstep(-.25, .75, .62 - dot(u, -normalize(uSun.xy + 1e-4)) * r * .9 * (1.2 - uSun.z));
  vec3 c = shine(inside, glaze * (.52 + .30 * hammer + .10 * rings) * (1. - .38 * smoothstep(.75, .0, r)), .10, sunk);
  c = mix(c, shine(edge, rim, .9, 1.), lip);
  // It lights up while it rings; from evening on, a candle burns in it.
  float ring = 1. - exp(-1.6 * vLoud), flame = exp(-r * r * 26.), warm = exp(-r * r * 2.6);
  c += FLAME * ((.45 * ring + uCandles * (.42 + .75 * ring)) * warm * glaze + uCandles * (1.6 + 1.8 * ring) * flame + ring * lip * .35);
  return vec4(c, smoothstep(1. + soft, 1. - soft, r));
}
float petal(vec2 p, float length_, float width){ float x = p.x / length_; return x < 0. || x > 1. ? -1. : width * sqrt(x) * pow(1. - x, .62) * 1.9 - abs(p.y); }
/** The flower: three rows of petals, and the golden one that shows where it looks. */
vec4 flower(){
  vec2 q = turned(vAt); float angle = atan(q.y, q.x), r = length(q), soft = 2. / (uScale * vRadius); vec4 c = vec4(0);
  for (int row = 0; row < 3; row++) {
    float n = 9. - 2. * float(row), size = mix(.42, 1.12 - .27 * float(row), vOpen), shift = .5 * float(row & 1), k = round(angle / 6.2832 * n - shift);
    for (int s = -1; s <= 1; s++) {
      float a = (k + float(s) + shift) / n * 6.2832; vec2 p = vec2(q.x * cos(a) + q.y * sin(a), q.y * cos(a) - q.x * sin(a)); float w = .20 - .02 * float(row), d = petal(p, size, w); if (d <= -soft) continue;
      bool guide = row == 0 && abs(a) < .05; float x = clamp(p.x / size, 0., 1.); vec2 side = vec2(cos(a), sin(a)); vec2 lean = vec2(side.x * vTurn.x - side.y * vTurn.y, side.x * vTurn.y + side.y * vTurn.x);
      vec3 n3 = normalize(vec3(-lean * (.75 - .9 * x) + vec2(-lean.y, lean.x) * p.y / w * .45, .85));
      vec3 tone = guide ? vec3(1., .66, .22) : mix(vec3(.97, .84, .78), vec3(.90, .50, .47), pow(x, 2.2)); tone *= .72 + .28 * smoothstep(-.02, .07, d) - .10 * smoothstep(.012, .0, abs(p.y));
      float a4 = smoothstep(-soft, soft, d); c = mix(c, vec4(shine(n3, tone, .05, 1.) + tone * FLAME * (.10 * uCandles + .5 * vLoud * (1. - x)), 1), a4);
    }
  }
  float heart = smoothstep(.17 + soft, .17 - soft, r) * vOpen; c = mix(c, vec4(shine(vec3(q * 1.5, .9), vec3(.95, .66, .16) * (.7 + .5 * noise(q * 60.)), .1, 1.) + FLAME * .9 * vLoud, 1), heart);
  return c;
}
void main(){ vec4 c = vWhich == ${FLOATING - 1} ? flower() : bowl(); color = vec4(develop(c.rgb) * c.a, c.a); }`,
];
