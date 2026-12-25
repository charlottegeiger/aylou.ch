// Airborne dust for slow machines: each grain is one point drifting with the air, and the graphics card makes it tumble.
// Only what the lens can see exists: a grain that leaves the view comes back on the other side. Grains take turns to
// feel the air, a few times a second; in between they coast, which the graphics card computes too.
import { EYE_DISTANCE, WALL_DISTANCE } from '../scenery.js';
import { current } from '../dust.js';

export const STRIDE = 12; // per grain: position (3), time when it was there, velocity (3), seed, half length, half width, birth, death
const TURNS = 4;          // steps between two moments when a grain feels the air
const PER_VOLUME = 14.7;  // per m³, for a dust setting of 1
const NEAR = 1.4, FAR = WALL_DISTANCE; // m, from the lens
const LIFE = 24, EPOCH = 4096; // s, mean life; s, after which time starts again from zero, to stay precise

export class Grains {
  constructor(most) { this.most = most; this.fov = [0, 0]; this.t = new Float32Array(0); this.time = 0; this.turn = 0; this.u = [0, 0, 0]; }

  /** Fills a view of given half tangents with dust. */
  resize(fov) {
    if (fov[0] === this.fov[0] && fov[1] === this.fov[1]) return;
    this.fov = fov; this.volume = 0; for (let i = 0; i < 64; i++) { const d = NEAR + (FAR - NEAR) * (i + 0.5) / 64; this.volume += 4 * this.half(0, d) * this.half(1, d) * (FAR - NEAR) / 64; }
    this.t = new Float32Array(STRIDE * this.count(this.most)); for (let i = 0; i < this.t.length / STRIDE; i++) this.birth(i, Math.random());
  }
  count(setting) { return Math.round(PER_VOLUME * this.volume * setting); }
  /** Half width (axis 0) or height (axis 1) of the air kept alive at a distance from the lens: the view and a margin for the blur. */
  half(axis, d) { return this.fov[axis] * d + 0.1; }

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
