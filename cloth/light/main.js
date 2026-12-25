// The scene of the site, with sliders to tune it.
import { hand } from '../../static/lin/hand.js';
import { play } from '../../static/lin/scene.js';
import { SETTINGS } from '../../static/lin/settings.js';
import { controls } from '../controls.js';

const canvas = document.querySelector('canvas'), form = document.querySelector('form'), settings = controls(form, SETTINGS), stats = form.appendChild(document.createElement('p'));
let work = 0, n = 0;
await play(canvas, settings, [hand(canvas, settings)], (pace, ms) => {
  work += (ms - work) * 0.05; if (++n % 30 === 0) stats.textContent = `level ${pace.index + 1} · ${canvas.width} × ${canvas.height} · ${work.toFixed(1)} ms`;
});
