// Airborne dust: flakes, crumbs and bits of thread.
// Each one is a small rigid triangle whose three corners are dragged by the air with a lag τ that
// grows with size:  dv/dt = (u − v)/τ.  Larger ones glide slowly, and all of them tumble, because
// the air does not move at the same speed everywhere.
//
// The dust fills the air up to the lens, where it is calmer: the current u fades as c(z). Fading alone
// would pile the dust up; the flow is close to its own curl, curl u = k u, so  c u + (∇c × u)/k,
// which is curl(c u)/k, stays nearly free of divergence. Inertia still drives the grains slowly towards
// the calm; so each one has a life, fades out, and is born again anywhere: the dust stays even for ever.
import { BOX } from './fluid.js';

export const STRIDE = 12; // per particle: three corners (9), half length, half width, seed
const SIDE = 0.06;        // m, side of the triangle: large enough to feel the vortices
const SPAN = [BOX[0], BOX[1], 3 * BOX[2]]; // m, whole periods of the air
const CALM = 0.12, REACH = 2.4, K = 2 * Math.PI / 4.6; // speed left far away; m; 1/m

const PARTICLES = 3000; // for a dust setting of 1
const LIFE = 24, FADE = 3; // s, mean life of a grain, and time to appear or vanish

/** Velocity of the air carrying the dust. */
export function current(fluid, x, y, z, u) {
  fluid.sample(x, y, z, u); const s = (z / REACH) ** 3, q = 1 / (1 + s * z / REACH), c = CALM + (1 - CALM) * q, g = -(1 - CALM) * 4 * s / REACH * q * q / K, [a, b] = u;
  u[0] = c * a - g * b; u[1] = c * b + g * a; u[2] *= c;
}

export class Dust {
  /** most: the largest dust setting it can follow. */
  constructor(most) {
    const count = Dust.count(most);
    this.t = new Float32Array(STRIDE * count); this.v = new Float32Array(9 * count);
    this.life = new Float32Array(count); this.age = new Float32Array(count); this.size = new Float32Array(2 * count);
    for (let i = 0; i < count; i++) { this.birth(i); this.age[i] = Math.random() * this.life[i]; }
  }

  /** Number of particles for a dust setting. */
  static count(setting) { return Math.round(PARTICLES * setting); }

  birth(i) {
    const { t, size } = this, o = STRIDE * i, s = Math.min(0.008, 0.0022 * Math.exp(0.5 * Math.sqrt(-2 * Math.log(1 - Math.random())) * Math.cos(2 * Math.PI * Math.random())));
    for (let d = 0; d < 3; d++) { const c = (Math.random() - 0.5) * SPAN[d]; for (let k = 0; k < 3; k++) t[o + 3 * k + d] = c + (Math.random() - 0.5) * SIDE; }
    const elongation = Math.random() < 0.18 ? 3 + 4 * Math.random() : 1 + 0.9 * Math.random(); // about one in five is a bit of thread
    size[2 * i] = s * Math.sqrt(elongation); size[2 * i + 1] = s / Math.sqrt(elongation); t[o + 11] = Math.random();
    this.v.fill(0, 9 * i, 9 * i + 9); this.age[i] = 0; this.life[i] = LIFE * (0.6 + 0.8 * Math.random());
  }

  advance(dt, fluid, setting) {
    const count = Dust.count(setting), { t, v, size, age, life } = this, u = [0, 0, 0], previous = new Float32Array(9);
    for (let i = 0; i < count; i++) {
      if ((age[i] += dt) > life[i]) this.birth(i);
      const o = STRIDE * i, s = 9 * i, blend = 1 - Math.exp(-dt / (0.5 + 90 * size[2 * i])), shown = Math.sqrt(Math.min(1, age[i] / FADE, (life[i] - age[i]) / FADE));
      t[o + 9] = shown * size[2 * i]; t[o + 10] = shown * size[2 * i + 1];
      for (let k = 0; k < 9; k += 3) {
        current(fluid, t[o + k], t[o + k + 1], t[o + k + 2], u);
        for (let d = 0; d < 3; d++) { previous[k + d] = t[o + k + d]; v[s + k + d] += blend * (u[d] - v[s + k + d]); t[o + k + d] += dt * v[s + k + d]; }
      }
      for (let e = 0; e < 3; e++) {
        const a = o + 3 * e, b = o + 3 * ((e + 1) % 3), x = t[b] - t[a], y = t[b + 1] - t[a + 1], z = t[b + 2] - t[a + 2], l = Math.sqrt(x * x + y * y + z * z) + 1e-9, f = 0.5 * (l - SIDE) / l;
        t[a] += f * x; t[a + 1] += f * y; t[a + 2] += f * z; t[b] -= f * x; t[b + 1] -= f * y; t[b + 2] -= f * z;
      }
      for (let k = 0; k < 9; k++) v[s + k] = (t[o + k] - previous[k]) / dt;
      // The air is periodic: what leaves on one side comes back on the other.
      for (let d = 0; d < 3; d++) { const shift = SPAN[d] * Math.round(t[o + d] / SPAN[d]); if (shift) for (let k = 0; k < 9; k += 3) t[o + k + d] -= shift; }
    }
  }
}
