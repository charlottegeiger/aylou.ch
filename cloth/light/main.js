import { controls } from '../controls.js';
import { hand } from '../hand.js';
import { fieldOfView } from '../scenery.js';
import { LIGHT, World } from '../world.js';
import { Grains } from './grains.js';
import { Pace } from './pace.js';
import { Renderer, loadWeave } from './renderer.js';

const canvas = document.querySelector('canvas'), form = document.querySelector('form'), settings = controls(form), stats = form.appendChild(document.createElement('p')), { dt } = LIGHT;
const dust = new Grains(3); dust.resize(fieldOfView(canvas.clientWidth / canvas.clientHeight));
const world = new World(settings, LIGHT, dust), renderer = new Renderer(canvas, world.cloth, await loadWeave()), stir = hand(canvas);

// The simulation takes long steps; the image shows the cloth on its way from one to the next.
let before = world.cloth.texture().slice(), after = before.slice(); const between = before.slice();
function step() { stir(world.fluid, settings.mouse, dt); world.step(settings); [before, after] = [after, before]; after.set(world.cloth.texture()); }
for (let i = 0; i < 120; i++) step();

let pending = 0, last = performance.now(), work = 0, n = 0;
function draw() {
  const a = pending / dt; for (let i = 0; i < between.length; i++) between[i] = before[i] + a * (after[i] - before[i]);
  renderer.render(between, dust, dust.time - dt + pending, settings, Math.floor(performance.now() * 0.024)); // 24 frames of film per second
}
const pace = new Pace({ draw, set: (level) => renderer.set(level), finish: () => renderer.finish() });
requestAnimationFrame(function loop(t) {
  requestAnimationFrame(loop); if (!pace.due(t)) return;
  const start = performance.now(); pending = Math.min(pending + Math.max(t - last, 0) / 1000, 2 * dt); last = t; while (pending >= dt) { step(); pending -= dt; }
  draw(); work += (performance.now() - start - work) * 0.05;
  if (++n % 30 === 0) stats.textContent = `level ${pace.index + 1} · ${canvas.width} × ${canvas.height} · ${work.toFixed(1)} ms`;
});
