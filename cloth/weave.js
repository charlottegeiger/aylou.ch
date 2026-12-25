// Reads linen.webp (see weave.py) and derives what the lighting needs:
// red is the tint, green and blue the slope of the threads, alpha the light passing between them.
export async function weave(name = 'linen.webp') {
  const image = await createImageBitmap(await (await fetch(new URL(name, import.meta.url))).blob());
  const n = image.height, canvas = new OffscreenCanvas(2 * n, n).getContext('2d');
  canvas.drawImage(image, 0, 0);
  return threads(canvas.getImageData(0, 0, 2 * n, n).data, n);
}

/** o: the RGBA pixels of linen.webp; n: its height. */
export function threads(o, n) {
  const t = new Uint8Array(4 * n * n);
  const tint = (x, y) => o[4 * (y * 2 * n + x)], height = (x, y) => o[4 * ((y & n - 1) * 2 * n + n + (x & n - 1))];
  for (let y = 0, p = 0; y < n; y++) for (let x = 0; x < n; x++, p += 4) {
    t[p] = tint(x, y);
    t[p + 1] = 127.5 + 0.5 * (height(x + 1, y) - height(x - 1, y));
    t[p + 2] = 127.5 + 0.5 * (height(x, y + 1) - height(x, y - 1));
    t[p + 3] = Math.max(0, 255 - 2.4 * height(x, y));
  }
  return { n, t };
}
