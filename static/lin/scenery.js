// What is in front of the lens, for every renderer: the sunbeam, the light bounced off the clay, the wall, the camera.
export const EYE_DISTANCE = 6.2,
  WALL_DISTANCE = 8.3; // m, from the lens to the middle of the air and to the back wall
export const BEAM_RADIUS = 0.85; // m
export const SUN_COLOR = [9.5, 7.2, 4.5],
  HAZE_COLOR = [0.25, 0.128, 0.048];
/** Bounced light from a direction of height y: LEVEL + SLOPE (1 − y)/2. Sunlit sand sends back orange light; the vault, a dim clay glow. */
export const BOUNCE_LEVEL = [0.62, 0.25, 0.125],
  BOUNCE_SLOPE = [1.25, 0.62, 0.26];
export const DUST_SPILL = 0.35; // share of sunlight in front of the beam

export const unit = (v) => {
  const n = Math.hypot(...v);
  return v.map((x) => x / n);
};
/** Direct frame (right, up) around a direction. */
export function frameOf([x, y, z]) {
  const d = unit(Math.abs(y) < 0.95 ? [z, 0, -x] : [0, -z, y]);
  return [d, [y * d[2] - z * d[1], z * d[0] - x * d[2], x * d[1] - y * d[0]]];
}
/** Where the sun comes from. */
export const SUN = unit([-0.46, 0.86, 0.16]);

/** Tangents of the half field of view, horizontal then vertical. zoom: as on a camera, how many times longer the lens is. */
export const fieldOfView = (aspect, zoom) => {
  const f = Math.max(0.205, 0.165 / aspect) / zoom;
  return [f * aspect, f];
};
/** From the world to the image, for a lens at EYE_DISTANCE looking along −z. */
export function projection([fx, fy]) {
  const near = 0.5,
    far = 12,
    a = -(far + near) / (far - near);
  return new Float32Array([
    1 / fx,
    0,
    0,
    0,
    0,
    1 / fy,
    0,
    0,
    0,
    0,
    a,
    -1,
    0,
    0,
    -a * EYE_DISTANCE - (2 * far * near) / (far - near),
    EYE_DISTANCE,
  ]);
}
/** Point of the plane z = 0 seen at a point of the page. */
export function unproject(canvas, zoom, x, y) {
  const b = canvas.getBoundingClientRect(),
    [fx, fy] = fieldOfView(b.width / b.height, zoom);
  return [
    (((x - b.left) / b.width) * 2 - 1) * fx * EYE_DISTANCE,
    (1 - ((y - b.top) / b.height) * 2) * fy * EYE_DISTANCE,
  ];
}
/** A list of numbers in GLSL. */
export const vec = (v) => `vec${v.length}(${v.map((x) => x.toFixed(5)).join()})`;
