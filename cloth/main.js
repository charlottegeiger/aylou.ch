import { DEFAULTS, controls } from './controls.js';
import { Dust } from './dust.js';
import { hand } from '../static/lin/hand.js';
import { Renderer } from './renderer.js';
import { weave } from './weave.js';
import { FINE, World } from '../static/lin/world.js';

const canvas = document.querySelector('canvas'), form = document.querySelector('form'), settings = controls(form, DEFAULTS), stats = form.appendChild(document.createElement('p'));
const world = new World(settings, FINE, new Dust(3)), renderer = new Renderer(canvas, world.cloth, await weave()), stir = hand(canvas, settings), { dt } = FINE;
const step = () => { stir(world.fluid, dt); world.step(settings); };
for (let i = 0; i < 240; i++) step();

let t0 = performance.now(), pending = 0, cost = 0, interval = 16, n = 0;
function loop(t) {
  const d = t - t0; t0 = t; interval += (d - interval) * 0.05; pending = Math.min(pending + d / 1000, 2 * dt);
  const start = performance.now();
  while (pending >= dt * 0.98) { step(); pending -= dt; }
  renderer.render(world.cloth, world.dust, Dust.count(settings.dust), { ...settings, exposure: 1 }, Math.floor(t * 0.024)); // 24 frames of film per second
  cost += (performance.now() - start - cost) * 0.05;
  if (++n % 20 === 0) stats.textContent = `${Math.round(1000 / interval)} fps · ${cost.toFixed(1)} ms`;
  requestAnimationFrame(loop);
}
requestAnimationFrame(loop);
