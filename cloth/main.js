import { Renderer } from './renderer.js';
import { weave } from './weave.js';
import { DT, World } from './world.js';

/** The value of every slider, by name. */
const read = () => Object.fromEntries([...document.querySelectorAll('input')].map((c) => [c.name, +c.value]));
let settings = read(); document.querySelector('form').addEventListener('input', () => { settings = read(); });
const world = new World(settings), renderer = new Renderer(document.querySelector('canvas'), world.cloth, await weave()); renderer.resize();

let pointer = null, previous = null;
addEventListener('pointermove', (e) => { pointer = renderer.unproject(e.clientX, e.clientY); previous ??= pointer; });
document.documentElement.addEventListener('pointerleave', () => { pointer = previous = null; });

function step() {
  if (pointer && previous && (pointer[0] !== previous[0] || pointer[1] !== previous[1])) {
    const vx = (pointer[0] - previous[0]) / DT, vy = (pointer[1] - previous[1]) / DT, n = Math.hypot(vx, vy), f = Math.min(1, 9 / n);
    world.fluid.stir((pointer[0] + previous[0]) / 2, (pointer[1] + previous[1]) / 2, vx * f, vy * f, 0.34, settings.mouse, DT);
  }
  previous = pointer; world.step(settings);
}
for (let i = 0; i < 240; i++) step();

const stats = document.querySelector('#stats'); let t0 = performance.now(), pending = 0, cost = 0, interval = 16, n = 0;
function loop(t) {
  const d = t - t0; t0 = t; interval += (d - interval) * 0.05; pending = Math.min(pending + d / 1000, 2 * DT);
  const start = performance.now();
  while (pending >= DT * 0.98) { step(); pending -= DT; }
  renderer.render(world.cloth, world.dust, World.grains(settings), { ...settings, exposure: 1 }, Math.floor(t * 0.024)); // 24 frames of film per second
  cost += (performance.now() - start - cost) * 0.05;
  if (++n % 20 === 0) stats.textContent = `${Math.round(1000 / interval)} fps · ${cost.toFixed(1)} ms`;
  requestAnimationFrame(loop);
}
requestAnimationFrame(loop);
