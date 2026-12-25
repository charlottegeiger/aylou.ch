// The whole scene for slow machines, in one canvas: the simulation, the pace and the images.
import { Pace } from './pace.js';
import { Renderer, loadWeave } from './renderer.js';
import { World } from './world.js';

/** Steps before the first image, the one that cloth/still.py photographs. */
export const WARM_UP = 240;
const SLICE = 6; // ms of them at a time, so that the page stays responsive

/** Plays the scene in a canvas. settings may change at any time. forces: functions of the world, called before each step.
 *  shown: called after each image with the pace and the work it took, in ms. needed: while it returns false, everything rests. */
export async function play(canvas, settings, forces, shown = () => {}, needed = () => true) {
  const [weave, world] = await Promise.all([loadWeave(), World.load()]), { dt } = world, renderer = new Renderer(canvas, world.cloth, weave);
  const step = () => { for (const force of forces) force(world); world.step(settings); };
  for (let i = 0; i < WARM_UP;) { for (const start = performance.now(); i < WARM_UP && performance.now() - start < SLICE; i++) step(); await new Promise(requestAnimationFrame); }

  let pending = 0, last = performance.now();
  const draw = () => {
    // The simulation takes long steps; the image shows the world on its way from one to the next.
    renderer.render(world, pending / dt, settings, Math.floor(performance.now() * 0.024)); // 24 frames of film per second
  };
  const pace = new Pace({ draw, set: (level) => renderer.set(level), finish: () => renderer.finish() });
  requestAnimationFrame(function loop(t) {
    requestAnimationFrame(loop); if (!needed()) { last = t; return; } if (!pace.due(t)) return;
    const start = performance.now(); pending = Math.min(pending + Math.max(t - last, 0) / 1000, 2 * dt); last = t; while (pending >= dt) { step(); pending -= dt; }
    draw(); shown(pace, performance.now() - start);
  });
}
