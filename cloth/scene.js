// The linen, the air and the dust, advanced together and seen through one lens.
import { Dust } from './dust.js';
import { Fluid } from './fluid.js';
import { Cloth } from './cloth.js';
import { Renderer } from './renderer.js';
import { weave } from './weave.js';

export const DT = 1 / 60;       // s, one step
const PARTICLES = 3000;         // for a dust setting of 1

/** Settings of the page: the value of every slider, by name. */
export const settingsOf = (page) => Object.fromEntries([...page.querySelectorAll('input')].map((c) => [c.name, +c.value]));

export class Scene {
  static async create(canvas, settings) { return new Scene(canvas, settings, await weave()); }
  constructor(canvas, settings, linen) {
    this.fluid = new Fluid(); this.cloth = new Cloth(2.6, 1.9, 0.034, { mass: 0.16, tether: settings.tether }); this.dust = new Dust(3 * PARTICLES);
    this.renderer = new Renderer(canvas, this.cloth, linen); this.renderer.resize();
  }
  step(s) { this.cloth.tether = s.tether; this.fluid.advance(DT, s.wind); this.cloth.advance(DT, this.fluid, s.stiffness); this.dust.advance(DT, this.fluid, PARTICLES * s.dust); }
  render(s, frame, exposure = 1) { this.renderer.render(this.cloth, this.dust, Math.round(PARTICLES * s.dust), { ...s, exposure }, frame); }
}
