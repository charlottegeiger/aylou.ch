// Films the scene frame by frame on the graphics driver, with the default settings of the page, into a silent MP4.
//   cargo run && cd cloth && npm install && node film.mjs film.mp4 [seconds]          (Linux with an NVIDIA card, and ffmpeg)
// The simulation runs in a thread of its own, a few frames ahead of the drawing.
import { execFileSync, spawn } from 'node:child_process';
import { writeSync } from 'node:fs';
import { once } from 'node:events';
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { readFile } from 'node:fs/promises';
import { DEFAULTS as settings } from './controls.js';
import { SIMULATION, World } from '../static/lin/world.js';

const FPS = 30, WARMUP = 20, FADE = 4, AHEAD = 6, [WIDTH, HEIGHT] = [3840, 2160]; // s before the first frame; s to open and close the diaphragm; frames

const load = async () => World.load({ fine: true, seed: 1, source: new Response(await readFile(SIMULATION), { headers: { 'content-type': 'application/wasm' } }) });

if (!isMainThread) {
  const { frames, room } = workerData, free = new Int32Array(room);
  const world = await load();
  for (let i = 0; i < WARMUP / world.dt; i++) world.step(settings);
  for (let n = 0; n < frames; n++) {
    for (let i = 0; i < Math.round(1 / FPS / world.dt); i++) world.step(settings);
    while (Atomics.load(free, 0) <= 0) Atomics.wait(free, 0, 0);
    Atomics.sub(free, 0, 1);
    const points = world.points().slice(), dust = world.dust(settings.dust).slice(); parentPort.postMessage({ points, dust }, [points.buffer, dust.buffer]);
  }
} else {
  const { nativeCanvas } = await import('./gles.mjs'), { Renderer } = await import('./renderer.js'), { threads } = await import('./weave.js');
  const here = (name) => new URL(name, import.meta.url).pathname, [output, seconds = 600] = process.argv.slice(2), frames = seconds * FPS;
  globalThis.devicePixelRatio = 1;
  const linen = execFileSync('ffmpeg', ['-loglevel', 'error', '-i', here('linen.webp'), '-f', 'rawvideo', '-pix_fmt', 'rgba', '-'], { maxBuffer: 1 << 28 }), n = Math.sqrt(linen.length / 8);
  const { cloth } = await load(), canvas = nativeCanvas(WIDTH, HEIGHT); canvas.width = 0; // the renderer sizes its canvas itself
  const renderer = new Renderer(canvas, cloth, threads(linen, n));
  const encoder = spawn('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'rawvideo', '-pix_fmt', 'rgba', '-s', `${WIDTH}x${HEIGHT}`, '-r', `${FPS}`, '-i', 'pipe:0', '-vf', 'vflip,scale=out_color_matrix=bt709:out_range=tv,format=yuv420p',
    '-c:v', 'h264_nvenc', '-preset', 'p5', '-tune', 'hq', '-rc', 'vbr', '-b:v', '30M', '-maxrate', '50M', '-bufsize', '60M', '-g', `${2 * FPS}`, '-spatial-aq', '1',
    '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709', '-color_range', 'tv', '-movflags', '+faststart', output], { stdio: ['pipe', 'inherit', 'inherit'] });
  const ended = once(encoder, 'close'), pipe = encoder.stdin._handle.fd, asleep = new Int32Array(new SharedArrayBuffer(4));
  const write = (pixels) => { for (let o = 0; o < pixels.length;) { try { o += writeSync(pipe, pixels, o, Math.min(pixels.length - o, 1 << 22)); } catch (e) { if (e.code !== 'EAGAIN') throw e; Atomics.wait(asleep, 0, 0, 0.3); } } };
  const room = new SharedArrayBuffer(4), free = new Int32Array(room); free[0] = AHEAD;
  const worker = new Worker(new URL(import.meta.url), { workerData: { frames, room } }), start = performance.now(); let frame = 0;
  const smooth = (x) => { x = Math.min(Math.max(x, 0), 1); return x * x * (3 - 2 * x); };
  console.log(canvas.device);
  worker.on('message', ({ points, dust }) => {
    Atomics.add(free, 0, 1); Atomics.notify(free, 0);
    const exposure = (smooth(frame / FPS / FADE) * smooth((frames - 1 - frame) / FPS / FADE)) ** 2;
    renderer.render(cloth, points, dust, { ...settings, exposure }, frame); canvas.read(write);
    if (++frame % 100 === 0) console.log(`${frame}/${frames} ${(frame / (performance.now() - start) * 1000).toFixed(1)} frames/s`);
  });
  await once(worker, 'exit'); while (frame < frames) await new Promise((r) => setTimeout(r, 5));
  canvas.finish(write); encoder.stdin.end(); const [code] = await ended; console.log(code ? `ffmpeg failed: ${code}` : 'done'); process.exit(code);
}
