// Keeps the scene a small guest on any machine: three levels of image, for one and the same simulation.
export const LEVELS = [
  { fps: 30, pixels: 2.0e5, facets: 2, shadow: 320, backdrop: 54, steps: 8 },
  { fps: 60, pixels: 5.0e5, facets: 3, shadow: 480, backdrop: 72, steps: 12 },
  { fps: 60, pixels: 1.4e6, facets: 4, shadow: 640, backdrop: 108, steps: 16 },
];
const SHARE = 0.2; // most of the machine's time that the image may take
const WATCH = 90; // images between two looks at their regularity
const LATE = 0.15; // share of late images that asks for a lower level

export class Pace {
  /** draw(): one image; set(level): changes level; finish(): waits for the image. Settles on the highest level that fits. */
  constructor({ draw, set, finish }) {
    this.set = set;
    this.shown = -Infinity;
    this.images = this.late = 0;
    // The best of a few images: the first ones also compile, fill the memory and wake the machine up.
    const cost = () => {
      let best = Infinity;
      for (let i = 0; i < 6; i++) {
        const t = performance.now();
        draw();
        finish();
        best = Math.min(best, performance.now() - t);
      }
      return best;
    };
    for (let i = 0; i < LEVELS.length; i++) {
      set(LEVELS[i]);
      const c = cost();
      if (i && (c * LEVELS[i].fps) / 1000 > SHARE) {
        set(LEVELS[i - 1]);
        break;
      }
      this.index = i;
      this.cost = c;
    }
  }
  get level() {
    return LEVELS[this.index];
  }

  /** Is it time for an image? t: now, in ms, at each refresh of the screen. */
  due(t) {
    const wait = 1000 / this.level.fps,
      d = t - this.shown;
    if (d < wait - 4) return false;
    this.shown = t;
    if (d < 500) {
      this.images++;
      if (d > 1.6 * wait) this.late++;
    } // a longer pause is a hidden page
    if (this.images === WATCH) {
      if (this.late > LATE * WATCH && this.index) this.set(LEVELS[--this.index]);
      this.images = this.late = 0;
    }
    return true;
  }
}
