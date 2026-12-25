// The linen, the air and the dust, simulated in Rust: see linen/. Building the site compiles it into linen.wasm.
import { EYE_DISTANCE, WALL_DISTANCE } from './scenery.js';

/** Numbers per speck of dust; see Grain in linen/src/grains.rs and Flake in linen/src/flakes.rs. */
export const STRIDE = 12;
/** Where the simulation is, under the same version as this script. */
export const SIMULATION = new URL('linen.wasm' + new URL(import.meta.url).search, import.meta.url);

export class World {
  /** fine: for powerful graphics cards; seed: of all its chance; source: the response that brings the simulation. */
  static async load({ fine = false, seed = Math.random() * 2 ** 32, source = fetch(SIMULATION) } = {}) {
    const { instance } = await WebAssembly.instantiateStreaming(source); return new World(instance.exports, fine, seed);
  }
  constructor(rust, fine, seed) {
    const self = this.self = rust.create(fine, seed); this.rust = rust;
    this.dt = rust.dt(self); this.cloth = { nx: rust.columns(self), ny: rust.rows(self), spacing: rust.spacing(self) }; // s; m
  }
  numbers(start, count) { return new Float32Array(this.rust.memory.buffer, start, count); }

  /** One step of dt seconds. */
  step({ wind, stiffness, tether, dust }) { this.rust.step(this.self, wind, stiffness, tether, dust); }
  /** The hand drags the air around a point for one step. m; m/s; m */
  stir([x, y], [vx, vy], radius, strength) { this.rust.stir(this.self, x, y, vx, vy, radius, strength); }
  /** Tells the dust what the lens sees, in half tangents. */
  look([x, y]) { this.rust.look(this.self, x, y, EYE_DISTANCE, WALL_DISTANCE); }

  // These are windows on the memory of the simulation: to be used at once, or copied.
  /** The points of the cloth, padded with one more on each side; progress: 0 before the last step, 1 after it. */
  points(progress = 1) { return this.numbers(this.rust.points(this.self, progress), 4 * (this.cloth.nx + 2) * (this.cloth.ny + 2)); }
  /** The dust to draw for a setting. */
  dust(setting) { return this.numbers(this.rust.dust(this.self), STRIDE * this.rust.dust_count(this.self, setting)); }
  /** The clock of the dust, in s. */
  get time() { return this.rust.time(this.self); }
}
