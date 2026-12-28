// The hand: the pointer drags the air it crosses.
import { unproject } from './scenery.js';

/** Follows the pointer over the canvas. Returns a function that stirs the air of a world for one step. */
export function hand(canvas, settings) {
  let now = null,
    before = null;
  addEventListener('pointermove', (e) => {
    now = unproject(canvas, settings.zoom, e.clientX, e.clientY);
    before ??= now;
  });
  addEventListener('pointerup', (e) => {
    if (e.pointerType !== 'mouse') now = before = null;
  });
  document.documentElement.addEventListener('pointerleave', () => {
    now = before = null;
  });
  return (world) => {
    if (now && before && (now[0] !== before[0] || now[1] !== before[1])) {
      const elapsed = world.dt / settings.speed, // s, for the hand: the world may be slower
        vx = (now[0] - before[0]) / elapsed,
        vy = (now[1] - before[1]) / elapsed,
        f = Math.min(1, 9 / Math.hypot(vx, vy));
      world.stir([(now[0] + before[0]) / 2, (now[1] + before[1]) / 2], [vx * f, vy * f], 0.34, settings.mouse);
    }
    before = now;
  };
}
