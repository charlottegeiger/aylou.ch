// Airborne dust for slow machines: each grain is one point drifting with the air, and the graphics card makes it tumble.
// Only what the lens can see exists: a grain that leaves the view comes back on the other side. Grains take turns to
// feel the air, a few times a second; in between they coast, which the graphics card computes too.
//
// The dust fills the air up to the lens, where it is calmer: the current u fades as c(z). Fading alone
// would pile the dust up; the flow is close to its own curl, curl u = k u, so  c u + (∇c × u)/k,
// which is curl(c u)/k, stays nearly free of divergence. Inertia still drives the grains slowly towards
// the calm; so each one has a life, fades out, and is born again anywhere: the dust stays even for ever.
import { EYE_DISTANCE, WALL_DISTANCE } from './scenery.js';

export const STRIDE = 12; // per grain: position (3), time when it was there, velocity (3), seed, half length, half width, birth, death
const TURNS = 4;          // steps between two moments when a grain feels the air
const PER_VOLUME = 14.7;  // per m³, for a dust setting of 1
const NEAR = 1.4, FAR = WALL_DISTANCE; // m, from the lens
const LIFE = 24, EPOCH = 4096; // s, mean life; s, after which time starts again from zero, to stay precise

const CALM = 0.12, REACH = 2.4, K = 2 * Math.PI / 4.6; // speed left far away; m; 1/m

/** Velocity of the air carrying the dust. */
export function current(fluid, x, y, z, u) {
  fluid.sample(x, y, z, u); const s = (z / REACH) ** 3, q = 1 / (1 + s * z / REACH), c = CALM + (1 - CALM) * q, g = -(1 - CALM) * 4 * s / REACH * q * q / K, [a, b] = u;
  u[0] = c * a - g * b; u[1] = c * b + g * a; u[2] *= c;
}

/** Half width of the air kept alive at a distance from the lens, for a half tangent: the view and a margin for the blur. */
const reach = (tangent, d) => tangent * d + 0.1;
/** Of all that air, in m³. */
const volume = ([x, y]) => { let v = 0; for (let i = 0; i < 64; i++) { const d = NEAR + (FAR - NEAR) * (i + 0.5) / 64; v += 4 * reach(x, d) * reach(y, d) * (FAR - NEAR) / 64; } return v; };

export class Grains {
  constructor(most) { this.most = most; this.fov = [0, 0]; this.t = new Float32Array(0); this.time = 0; this.turn = 0; this.u = [0, 0, 0]; }

  /** Fills a view of given half tangents with dust. What was already in it stays, and new grains fill only what comes into view. */
  resize(fov) {
    const before = this.fov, old = this.t; if (fov[0] === before[0] && fov[1] === before[1]) return;
    const inside = (t, o, view) => [0, 1].every((a) => Math.abs(t[o + a]) < reach(view[a], EYE_DISTANCE - t[o + 2]));
    const kept = old.length ? volume(fov.map((f, a) => Math.min(f, before[a]))) / volume(fov) : 1; let from = 0;
    this.fov = fov; this.volume = volume(fov); const t = this.t = new Float32Array(STRIDE * this.count(this.most));
    for (let i = 0; i < t.length / STRIDE; i++) {
      if (Math.random() >= kept) { do this.birth(i, Math.random()); while (inside(t, STRIDE * i, before)); continue; }
      while (from < old.length && !inside(old, from, fov)) from += STRIDE;
      if (from < old.length) { t.set(old.subarray(from, from + STRIDE), STRIDE * i); from += STRIDE; } else this.birth(i, Math.random());
    }
  }
  count(setting) { return Math.round(PER_VOLUME * this.volume * setting); }
  /** Along axis 0, the width, or 1, the height. */
  half(axis, d) { return reach(this.fov[axis], d); }

  /** age: the part of its life already gone. */
  birth(i, age = 0) {
    const { t, time } = this, o = STRIDE * i; let d;
    do d = NEAR + (FAR - NEAR) * Math.random(); while (Math.random() * this.half(0, FAR) * this.half(1, FAR) > this.half(0, d) * this.half(1, d)); // evenly in the volume
    const size = Math.min(0.008, 0.0022 * Math.exp(0.5 * Math.sqrt(-2 * Math.log(1 - Math.random())) * Math.cos(2 * Math.PI * Math.random())));
    const elongation = Math.random() < 0.18 ? 3 + 4 * Math.random() : 1 + 0.9 * Math.random(), life = LIFE * (0.6 + 0.8 * Math.random());
    t[o] = (2 * Math.random() - 1) * this.half(0, d); t[o + 1] = (2 * Math.random() - 1) * this.half(1, d); t[o + 2] = EYE_DISTANCE - d; t[o + 3] = time;
    t[o + 4] = t[o + 5] = t[o + 6] = 0; t[o + 7] = Math.random(); t[o + 8] = size * Math.sqrt(elongation); t[o + 9] = size / Math.sqrt(elongation);
    t[o + 10] = time - age * life; t[o + 11] = t[o + 10] + life;
  }

  advance(dt, fluid, setting) {
    const { t, u } = this, count = this.count(setting); this.time += dt;
    if (this.time > EPOCH) { this.time -= EPOCH; for (let o = 0; o < t.length; o += STRIDE) { t[o + 3] -= EPOCH; t[o + 10] -= EPOCH; t[o + 11] -= EPOCH; } }
    const { time } = this; this.turn = (this.turn + 1) % TURNS;
    for (let i = this.turn; i < count; i += TURNS) {
      const o = STRIDE * i, h = time - t[o + 3]; if (time > t[o + 11]) { this.birth(i); continue; }
      for (let d = 0; d < 3; d++) t[o + d] += h * t[o + 4 + d]; t[o + 3] = time;
      const d = EYE_DISTANCE - t[o + 2]; if (d < NEAR || d > FAR) { this.birth(i); continue; }
      for (let a = 0; a < 2; a++) { const side = this.half(a, d); if (Math.abs(t[o + a]) > side) t[o + a] -= Math.sign(t[o + a]) * 2 * side; }
      current(fluid, t[o], t[o + 1], t[o + 2], u); const blend = 1 - Math.exp(-h / (0.5 + 90 * t[o + 8]));
      for (let a = 0; a < 3; a++) t[o + 4 + a] += blend * (u[a] - t[o + 4 + a]);
    }
  }
}
