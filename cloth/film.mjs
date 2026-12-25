// Films the scene frame by frame on the graphics driver, with the default settings of the page, into a silent MP4.
//   npm install && node film.mjs film.mp4 [seconds]          (Linux with an NVIDIA card, and ffmpeg)
// The simulation runs in a thread of its own, a few frames ahead of the drawing.
import { execFileSync, spawn } from 'node:child_process';
import { readFileSync, writeSync } from 'node:fs';
import { once } from 'node:events';
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { DT, World } from './world.js';

const FPS = 30, WARMUP = 20, FADE = 4, AHEAD = 6, [WIDTH, HEIGHT] = [3840, 2160]; // s before the first frame; s to open and close the diaphragm; frames

if (!isMainThread) {
  const { settings, frames, room } = workerData, free = new Int32Array(room);
  let seed = 1; Math.random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const world = new World(settings), size = 12 * World.grains(settings);
  for (let i = 0; i < WARMUP / DT; i++) world.step(settings);
  for (let n = 0; n < frames; n++) {
    for (let i = 0; i < Math.round(1 / FPS / DT); i++) world.step(settings);
    while (Atomics.load(free, 0) <= 0) Atomics.wait(free, 0, 0);
    Atomics.sub(free, 0, 1);
    const cloth = Float32Array.from(world.cloth.texture()), dust = world.dust.t.slice(0, size); parentPort.postMessage({ cloth, dust }, [cloth.buffer, dust.buffer]);
  }
} else {
  const { nativeCanvas } = await import('./gles.mjs'), { Renderer } = await import('./renderer.js'), { threads } = await import('./weave.js');
  const here = (name) => new URL(name, import.meta.url).pathname, [output, seconds = 600] = process.argv.slice(2), frames = seconds * FPS;
  const settings = Object.fromEntries([...readFileSync(here('index.html'), 'utf8').matchAll(/<input [^>]*name="(\w+)"[^>]*value="([\d.]+)"/g)].map(([, name, value]) => [name, +value]));
  globalThis.devicePixelRatio = 1;
  const linen = execFileSync('ffmpeg', ['-loglevel', 'error', '-i', here('linen.webp'), '-f', 'rawvideo', '-pix_fmt', 'rgba', '-'], { maxBuffer: 1 << 28 }), n = Math.sqrt(linen.length / 8);
  const { cloth } = new World(settings), canvas = nativeCanvas(WIDTH, HEIGHT); canvas.width = 0; // the renderer sizes its canvas itself
  const renderer = new Renderer(canvas, cloth, threads(linen, n)), count = World.grains(settings);
  const encoder = spawn('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'rawvideo', '-pix_fmt', 'rgba', '-s', `${WIDTH}x${HEIGHT}`, '-r', `${FPS}`, '-i', 'pipe:0', '-vf', 'vflip,scale=out_color_matrix=bt709:out_range=tv,format=yuv420p',
    '-c:v', 'h264_nvenc', '-preset', 'p5', '-tune', 'hq', '-rc', 'vbr', '-b:v', '30M', '-maxrate', '50M', '-bufsize', '60M', '-g', `${2 * FPS}`, '-spatial-aq', '1',
    '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709', '-color_range', 'tv', '-movflags', '+faststart', output], { stdio: ['pipe', 'inherit', 'inherit'] });
  const ended = once(encoder, 'close'), pipe = encoder.stdin._handle.fd, asleep = new Int32Array(new SharedArrayBuffer(4));
  const write = (pixels) => { for (let o = 0; o < pixels.length;) { try { o += writeSync(pipe, pixels, o, Math.min(pixels.length - o, 1 << 22)); } catch (e) { if (e.code !== 'EAGAIN') throw e; Atomics.wait(asleep, 0, 0, 0.3); } } };
  const room = new SharedArrayBuffer(4), free = new Int32Array(room); free[0] = AHEAD;
  const worker = new Worker(new URL(import.meta.url), { workerData: { settings, frames, room } }), start = performance.now(); let frame = 0;
  const smooth = (x) => { x = Math.min(Math.max(x, 0), 1); return x * x * (3 - 2 * x); };
  console.log(canvas.device);
  worker.on('message', (state) => {
    Atomics.add(free, 0, 1); Atomics.notify(free, 0);
    const exposure = (smooth(frame / FPS / FADE) * smooth((frames - 1 - frame) / FPS / FADE)) ** 2;
    renderer.render({ nx: cloth.nx, ny: cloth.ny, spacing: cloth.spacing, texture: () => state.cloth }, { t: state.dust }, count, { ...settings, exposure }, frame); canvas.read(write);
    if (++frame % 100 === 0) console.log(`${frame}/${frames} ${(frame / (performance.now() - start) * 1000).toFixed(1)} frames/s`);
  });
  await once(worker, 'exit'); while (frame < frames) await new Promise((r) => setTimeout(r, 5));
  canvas.finish(write); encoder.stdin.end(); const [code] = await ended; console.log(code ? `ffmpeg failed: ${code}` : 'done'); process.exit(code);
}
