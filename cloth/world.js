// The linen, the air and the dust, advanced together.
import { Cloth } from './cloth.js';
import { Fluid } from './fluid.js';

/** How finely the world is computed. dt: s, one step; every: steps of the cloth for one of the air. See cloth.js for the rest. */
export const FINE = { dt: 1 / 60, grid: [32, 16, 16], every: 1, spacing: 0.034, substeps: 9, bend: 3, thickness: 0.0313, lookout: 1 };
export const LIGHT = { dt: 1 / 30, grid: [16, 8, 8], every: 3, spacing: 0.1, substeps: 3, bend: 2, thickness: 0.06, lookout: 3 };

export class World {
  constructor(settings, detail, dust) {
    this.detail = detail; this.dust = dust; this.steps = 0;
    this.fluid = new Fluid(detail.grid); this.cloth = new Cloth(2.6, 1.9, detail.spacing, { mass: 0.16, tether: settings.tether, ...detail });
  }
  step(s) {
    const { detail: { dt, every }, fluid, cloth, dust } = this; cloth.tether = s.tether;
    if (this.steps++ % every === 0) fluid.advance(every * dt, s.wind);
    cloth.advance(dt, fluid, s.stiffness); dust.advance(dt, fluid, s.dust);
  }
}
