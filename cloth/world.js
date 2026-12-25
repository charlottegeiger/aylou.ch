// The linen, the air and the dust, advanced together.
import { Dust } from './dust.js';
import { Fluid } from './fluid.js';
import { Cloth } from './cloth.js';

export const DT = 1 / 60;       // s, one step
const PARTICLES = 3000;         // for a dust setting of 1

export class World {
  constructor(settings) { this.fluid = new Fluid(); this.cloth = new Cloth(2.6, 1.9, 0.034, { mass: 0.16, tether: settings.tether }); this.dust = new Dust(3 * PARTICLES); }
  step(s) { this.cloth.tether = s.tether; this.fluid.advance(DT, s.wind); this.cloth.advance(DT, this.fluid, s.stiffness); this.dust.advance(DT, this.fluid, World.grains(s)); }
  /** Number of grains in the air. */
  static grains(s) { return Math.round(PARTICLES * s.dust); }
}
