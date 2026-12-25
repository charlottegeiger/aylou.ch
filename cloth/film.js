// Films the scene frame by frame, with the default settings of the page: slower than life, but no frame is lost.
// Driven by film.py, which gives the length and collects the H.264 stream.
import { DT, Scene, settingsOf } from './scene.js';

const query = new URLSearchParams(location.search), seconds = +query.get('seconds'), warmup = +query.get('warmup'), bitrate = 1e6 * query.get('mbps');
const FPS = 30, FADE = 4, STEPS = Math.round(1 / FPS / DT), KEY = 2 * FPS; // s to open and close the diaphragm; frames between key frames
const settings = settingsOf(new DOMParser().parseFromString(await (await fetch('index.html')).text(), 'text/html'));
const canvas = document.querySelector('canvas'), scene = await Scene.create(canvas, settings), frames = seconds * FPS;
let seed = 1; Math.random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;

let chunks = [], sent = Promise.resolve(), failure = null;
const flush = () => { const body = new Blob(chunks); chunks = []; sent = sent.then(() => fetch('/stream', { method: 'POST', body })).then((r) => { if (!r.ok) throw new Error(`stream refused: ${r.status}`); }).catch((e) => { failure = e; }); };
const encoder = new VideoEncoder({ output: (c) => { const b = new Uint8Array(c.byteLength); c.copyTo(b); chunks.push(b); if (chunks.length >= FPS) flush(); }, error: (e) => { failure = e; } });
encoder.configure({ codec: 'avc1.640033', width: canvas.width, height: canvas.height, bitrate, framerate: FPS, latencyMode: 'quality', hardwareAcceleration: 'prefer-hardware', avc: { format: 'annexb' } });

for (let i = 0; i < warmup / DT; i++) scene.step(settings);
const smooth = (x) => { x = Math.min(Math.max(x, 0), 1); return x * x * (3 - 2 * x); }, start = performance.now();
for (let n = 0; n < frames && !failure; n++) {
  for (let i = 0; i < STEPS; i++) scene.step(settings);
  scene.render(settings, n, (smooth(n / FPS / FADE) * smooth((frames - 1 - n) / FPS / FADE)) ** 2);
  const frame = new VideoFrame(canvas, { timestamp: n * 1e6 / FPS, duration: 1e6 / FPS }); encoder.encode(frame, { keyFrame: n % KEY === 0 }); frame.close();
  while (encoder.encodeQueueSize > 4) await new Promise((r) => encoder.addEventListener('dequeue', r, { once: true }));
  if (n % 8 === 0) await new Promise((r) => setTimeout(r));
  document.title = `${n + 1}/${frames} ${((n + 1) / (performance.now() - start) * 1000).toFixed(1)} frames/s`;
}
if (!failure) { await encoder.flush(); flush(); await sent; }
document.title = failure ? `failed: ${failure}` : 'done';
