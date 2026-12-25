// The whole scene for slow machines, in one canvas: the simulation, the pace and the images.
import { Grains } from './grains.js';
import { Pace } from './pace.js';
import { Renderer, loadWeave } from './renderer.js';
import { LIGHT, World } from './world.js';

const { dt } = LIGHT;
/** Steps before the first image, the one that cloth/still.py photographs. */
export const WARM_UP = 240;
const SLICE = 6; // ms of them at a time, so that the page stays responsive

/** Plays the scene in a canvas. settings may change at any time. forces: functions of (air, dt) that act on the air before each step.
 *  shown: called after each image with the pace and the work it took, in ms. needed: while it returns false, everything rests. */
export async function play(canvas, settings, forces, shown = () => {}, needed = () => true) {
  const weave = await loadWeave(), dust = new Grains(3), world = new World(settings, LIGHT, dust), renderer = new Renderer(canvas, world.cloth, weave);
  // The simulation takes long steps; the image shows the cloth on its way from one to the next.
  let before = world.cloth.texture().slice(), after = before.slice(); const between = before.slice();
  const step = () => { for (const force of forces) force(world.fluid, dt); world.step(settings); [before, after] = [after, before]; after.set(world.cloth.texture()); };
  for (let i = 0; i < WARM_UP;) { for (const start = performance.now(); i < WARM_UP && performance.now() - start < SLICE; i++) step(); await new Promise(requestAnimationFrame); }

  let pending = 0, last = performance.now();
  const draw = () => {
    const a = pending / dt; for (let i = 0; i < between.length; i++) between[i] = before[i] + a * (after[i] - before[i]);
    renderer.render(between, dust, dust.time - dt + pending, settings, Math.floor(performance.now() * 0.024)); // 24 frames of film per second
  };
  const pace = new Pace({ draw, set: (level) => renderer.set(level), finish: () => renderer.finish() });
  requestAnimationFrame(function loop(t) {
    requestAnimationFrame(loop); if (!needed()) { last = t; return; } if (!pace.due(t)) return;
    const start = performance.now(); pending = Math.min(pending + Math.max(t - last, 0) / 1000, 2 * dt); last = t; while (pending >= dt) { step(); pending -= dt; }
    draw(); shown(pace, performance.now() - start);
  });
}
