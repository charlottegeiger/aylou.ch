// The hand: the pointer drags the air it crosses.
import { unproject } from './scenery.js';

/** Follows the pointer over the canvas. Returns a function that stirs the air for a step of dt seconds. */
export function hand(canvas, settings) {
  let now = null, before = null;
  addEventListener('pointermove', (e) => { now = unproject(canvas, settings.zoom, e.clientX, e.clientY); before ??= now; });
  addEventListener('pointerup', (e) => { if (e.pointerType !== 'mouse') now = before = null; });
  document.documentElement.addEventListener('pointerleave', () => { now = before = null; });
  return (fluid, dt) => {
    if (now && before && (now[0] !== before[0] || now[1] !== before[1])) {
      const vx = (now[0] - before[0]) / dt, vy = (now[1] - before[1]) / dt, f = Math.min(1, 9 / Math.hypot(vx, vy));
      fluid.stir((now[0] + before[0]) / 2, (now[1] + before[1]) / 2, vx * f, vy * f, 0.34, settings.mouse, dt);
    }
    before = now;
  };
}
