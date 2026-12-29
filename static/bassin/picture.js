// Draws the pond: the waves and the pollen are computed on the graphics card, what floats comes from the simulation.
import { DRIFT, FLOATERS, FLOATING, GARDEN, POLLEN, WAVES } from './shaders.js';

const WAVE_CELLS = 256,
  WAVE_STEP = 1 / 120, // s
  GRAINS = 1500,
  PIXELS = 1.6e6; // most of them on screen, before knowing how fast the machine is
const UNIT = { waves: 0, water: 1 };

/** The light, from dawn to night: where the sun is, its colour, that of the sky, and how bright the candles are. */
const HOURS = [
  [-0.72, -0.42, 0.55, 1.5, 0.98, 0.66, 0.34, 0.32, 0.4, 0],
  [-0.34, -0.5, 0.8, 1.42, 1.28, 1.02, 0.36, 0.4, 0.44, 0],
  [0.76, -0.3, 0.46, 1.5, 0.7, 0.32, 0.25, 0.2, 0.22, 0.35],
  [0.4, -0.52, 0.75, 0.07, 0.1, 0.18, 0.026, 0.036, 0.064, 1],
];
function hour(light) {
  const x = 3 * light,
    i = Math.min(Math.floor(x), 2),
    f = x - i,
    all = HOURS[i].map((a, k) => a + f * (HOURS[i + 1][k] - a)),
    n = Math.hypot(...all.slice(0, 3));
  return { sun: all.slice(0, 3).map((a) => a / n), sunColor: all.slice(3, 6), sky: all.slice(6, 9), candles: all[9] };
}

export class Picture {
  constructor(canvas) {
    this.canvas = canvas;
    const gl = canvas.getContext('webgl2', { alpha: false, antialias: false, powerPreference: 'low-power' });
    if (!gl?.getExtension('EXT_color_buffer_float') && !gl?.getExtension('EXT_color_buffer_half_float'))
      throw new Error('WebGL2 unavailable');
    this.gl = gl;
    this.pixels = PIXELS;
    this.programs = {
      waves: this.program(WAVES),
      garden: this.program(GARDEN),
      drift: this.program(DRIFT, ['vAt']),
      pollen: this.program(POLLEN),
      floaters: this.program(FLOATERS),
    };
    this.nothing = gl.createVertexArray();
    this.waves = [0, 1].map(() => {
      const texture = this.texture(UNIT.waves, gl.LINEAR),
        target = gl.createFramebuffer();
      gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA16F, WAVE_CELLS, WAVE_CELLS);
      gl.bindFramebuffer(gl.FRAMEBUFFER, target);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);
      return { texture, target };
    });
    // The grains start like the seeds of a sunflower: evenly.
    const seeds = new Float32Array(2 * GRAINS).map((_, k) => {
      const i = k >> 1,
        turn = i * Math.PI * (3 - Math.sqrt(5));
      return 0.97 * Math.sqrt((i + 0.5) / GRAINS) * (k & 1 ? Math.sin(turn) : Math.cos(turn));
    });
    this.grains = [0, 1].map(() => {
      const buffer = gl.createBuffer(),
        array = gl.createVertexArray();
      gl.bindVertexArray(array);
      gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
      gl.bufferData(gl.ARRAY_BUFFER, seeds, gl.DYNAMIC_COPY);
      gl.enableVertexAttribArray(0);
      gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
      return { buffer, array };
    });
    gl.bindVertexArray(null);
    gl.bindBuffer(gl.ARRAY_BUFFER, null);
    this.time = this.late = this.frames = 0;
    this.drop = [0, 0, 0];
    this.floating = this.goal = new Float32Array(5 * FLOATING);
    this.bloom = this.opening = 1;
  }
  texture(unit, filter) {
    const { gl } = this,
      texture = gl.createTexture();
    gl.activeTexture(gl.TEXTURE0 + unit);
    gl.bindTexture(gl.TEXTURE_2D, texture);
    for (const side of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, side, filter);
    for (const side of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, side, gl.CLAMP_TO_EDGE);
    return texture;
  }
  /** outputs: what the vertex shader writes to a buffer, if it does. */
  program(sources, outputs) {
    const { gl } = this,
      p = gl.createProgram(),
      places = {};
    sources.forEach((source, k) => {
      const shader = gl.createShader(k ? gl.FRAGMENT_SHADER : gl.VERTEX_SHADER);
      gl.shaderSource(shader, source);
      gl.compileShader(shader);
      if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(shader));
      gl.attachShader(p, shader);
    });
    if (outputs) gl.transformFeedbackVaryings(p, outputs, gl.INTERLEAVED_ATTRIBS);
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
    return {
      use() {
        gl.useProgram(p);
      },
      /** The place of a value in the program. */
      at(name) {
        places[name] ??= gl.getUniformLocation(p, name);
        return places[name];
      },
    };
  }

  /** The velocity of the water: all of it along x, then along y. */
  set water(numbers) {
    const { gl } = this,
      count = numbers.length / 2,
      cells = Math.sqrt(count),
      pairs = numbers.map((_, k) => numbers[(k >> 1) + (k & 1) * count]);
    this.currents ??= this.texture(UNIT.water, gl.NEAREST);
    gl.activeTexture(gl.TEXTURE0 + UNIT.water);
    gl.bindTexture(gl.TEXTURE_2D, this.currents);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RG32F, cells, cells, 0, gl.RG, gl.FLOAT, pairs);
  }

  /** A drop falls: the water moves away from it. */
  splash(x, y, size = 0.005) {
    this.drop = [x, y, size];
  }

  /** What floats, five numbers each: x, y, radius, angle, loudness; the flower comes last. The picture goes there smoothly. */
  move(floating) {
    if (this.floating === this.goal) this.floating = floating.slice();
    this.goal = floating;
  }

  /** Where the flower is. */
  get flower() {
    return this.goal.slice(-5, -3);
  }

  /** The colour of the sand at the top of the image, for what surrounds it. To be read right after render(). */
  get sand() {
    const { gl, canvas } = this,
      state = [canvas.width, canvas.height, this.light.toFixed(2)].join();
    if (this.sampled?.state !== state) {
      const width = Math.min(64, canvas.width),
        height = Math.min(48, canvas.height),
        pixels = new Uint8Array(4 * width * height),
        sum = [0, 0, 0];
      gl.readPixels(
        (canvas.width - width) >> 1,
        canvas.height - height,
        width,
        height,
        gl.RGBA,
        gl.UNSIGNED_BYTE,
        pixels,
      );
      pixels.forEach((x, k) => {
        if (k % 4 < 3) sum[k % 4] += x;
      });
      this.sampled = { state, colour: `rgb(${sum.map((x) => Math.round(x / (width * height)))})` };
    }
    return this.sampled.colour;
  }

  /** view: pixels of the page per metre, and the middle of the pond; pebbles: x, y, radius and glow of each; light: from
   *  0 at dawn to 1 at night; dt: s since the last image. */
  render({ scale, middle }, pebbles, light, dt) {
    const { gl, canvas, programs, floating, goal } = this;
    this.watch(dt);
    const box = [canvas.clientWidth, canvas.clientHeight],
      ratio = Math.min(devicePixelRatio, Math.sqrt(this.pixels / Math.max(box[0] * box[1], 1))),
      size = box.map((s) => Math.max(1, Math.round(s * ratio)));
    if (canvas.width !== size[0] || canvas.height !== size[1]) [canvas.width, canvas.height] = size;
    const near = 1 - Math.exp(-dt / 0.03);
    for (let k = 0; k < floating.length; k++) floating[k] += near * (goal[k] - floating[k]);
    this.light ??= light;
    this.light += (1 - Math.exp(-dt / 0.6)) * (light - this.light);
    this.opening += near * (this.bloom - this.opening);
    const { sun, sunColor, sky, candles } = hour(this.light),
      seen = new Float32Array(4 * FLOATING),
      angles = new Float32Array(FLOATING);
    for (let i = 0; i < FLOATING; i++) {
      const [x, y, radius, angle, loudness] = floating.subarray(5 * i, 5 * i + 5);
      seen.set([x, y, radius, loudness], 4 * i);
      angles[i] = angle;
    }
    for (const program of Object.values(programs)) {
      program.use();
      gl.uniform4fv(program.at('uFloating'), seen);
      gl.uniform1fv(program.at('uAngles'), angles);
      gl.uniform1f(program.at('uBloom'), this.opening);
      gl.uniform1i(program.at('uWaves'), UNIT.waves);
      gl.uniform1i(program.at('uWater'), UNIT.water);
      gl.uniform1f(program.at('uScale'), scale * ratio);
      gl.uniform2f(program.at('uMiddle'), middle[0] * ratio, middle[1] * ratio);
      gl.uniform2f(program.at('uSize'), size[0], size[1]);
      gl.uniform4fv(program.at('uPebbles'), pebbles.flat());
      gl.uniform3fv(program.at('uSun'), sun);
      gl.uniform3fv(program.at('uSunColor'), sunColor);
      gl.uniform3fv(program.at('uSky'), sky);
      gl.uniform1f(program.at('uCandles'), candles);
    }
    gl.disable(gl.BLEND);
    this.advance(dt);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, size[0], size[1]);
    gl.bindVertexArray(this.nothing);
    programs.garden.use();
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    programs.pollen.use();
    gl.bindVertexArray(this.grains[0].array);
    gl.drawArrays(gl.POINTS, 0, GRAINS);
    programs.floaters.use();
    gl.bindVertexArray(this.nothing);
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, FLOATING);
  }

  /** The waves, by even steps, then the pollen. */
  advance(dt) {
    const { gl, programs } = this,
      from = this.time;
    this.time += Math.min(dt, 0.05);
    gl.bindVertexArray(this.nothing);
    programs.waves.use();
    gl.viewport(0, 0, WAVE_CELLS, WAVE_CELLS);
    gl.activeTexture(gl.TEXTURE0 + UNIT.waves);
    for (let k = Math.floor(from / WAVE_STEP); k < Math.floor(this.time / WAVE_STEP); k++) {
      gl.uniform1f(programs.waves.at('uTime'), (k * WAVE_STEP) % 1000);
      gl.uniform3fv(programs.waves.at('uDrop'), this.drop);
      this.drop = [0, 0, 0];
      gl.bindTexture(gl.TEXTURE_2D, this.waves[0].texture);
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.waves[1].target);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      this.waves.reverse();
    }
    gl.bindTexture(gl.TEXTURE_2D, this.waves[0].texture);
    if (!this.currents) return;
    programs.drift.use();
    gl.uniform1f(programs.drift.at('uStep'), Math.min(dt, 0.05));
    gl.bindVertexArray(this.grains[0].array);
    gl.bindBufferBase(gl.TRANSFORM_FEEDBACK_BUFFER, 0, this.grains[1].buffer);
    gl.enable(gl.RASTERIZER_DISCARD);
    gl.beginTransformFeedback(gl.POINTS);
    gl.drawArrays(gl.POINTS, 0, GRAINS);
    gl.endTransformFeedback();
    gl.disable(gl.RASTERIZER_DISCARD);
    gl.bindBufferBase(gl.TRANSFORM_FEEDBACK_BUFFER, 0, null);
    this.grains.reverse();
  }

  /** A machine that is often late gets fewer pixels. */
  watch(dt) {
    if (dt > 0.25) return; // the page was hidden
    this.frames++;
    if (dt > 0.024) this.late++;
    if (this.frames < 90) return;
    if (this.late > 30 && this.pixels > 2.5e5) this.pixels /= 1.7;
    this.frames = this.late = 0;
  }
}
