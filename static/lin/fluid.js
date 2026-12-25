// The air: incompressible Navier-Stokes in a periodic box.
//
//   ∂t u + (u·∇)u = −∇p + ν ∇²u + (w − u)/τ,   ∇·u = 0
//
// Semi-Lagrangian advection, then a Fourier step where the pressure is exact:
// each mode keeps only its part orthogonal to k (Stam, 1999).
// A fan pulls the air towards a current w, the Arnold-Beltrami-Childress flow: three families of
// crossed vortices with no preferred direction. The pattern drifts slowly along the three axes
// at incommensurable speeds, so it never repeats.
// Nothing is random: the disorder comes from the equations.

export const BOX = [5.6, 3.8, 3.2]; // m
const VISCOSITY = 0.0025; // m²/s, of the eddies too small for the grid
const TAU = 1.2; // s, how long the fan takes to restore the current
const DRIFT = [0.4, 0.4 * Math.SQRT2, 0.2 * (1 + Math.sqrt(5))]; // rad/s, drift of the pattern

const COS = [], SIN = [];
for (const n of [4, 8, 16, 32, 64]) { COS[n] = Float64Array.from({ length: n / 2 }, (_, k) => Math.cos(2 * Math.PI * k / n)); SIN[n] = Float64Array.from({ length: n / 2 }, (_, k) => Math.sin(2 * Math.PI * k / n)); }

/** In-place complex FFT of length n along a line of given stride. */
function fft(re, im, start, stride, n, sign) {
  const cos = COS[n], sin = SIN[n];
  for (let i = 1, j = 0; i < n; i++) {
    let b = n >> 1; for (; j & b; b >>= 1) j ^= b; j ^= b;
    if (i < j) { const p = start + i * stride, q = start + j * stride; let t = re[p]; re[p] = re[q]; re[q] = t; t = im[p]; im[p] = im[q]; im[q] = t; }
  }
  for (let l = 2; l <= n; l <<= 1) {
    const h = l >> 1;
    for (let k = 0; k < h; k++) {
      const c = cos[k * n / l], s = sign * sin[k * n / l];
      for (let i = k; i < n; i += l) {
        const p = start + i * stride, q = p + h * stride, x = re[q] * c - im[q] * s, y = re[q] * s + im[q] * c;
        re[q] = re[p] - x; im[q] = im[p] - y; re[p] += x; im[p] += y;
      }
    }
  }
}
function fft3(re, im, [NX, NY, NZ], sign) {
  for (let z = 0; z < NZ; z++) for (let y = 0; y < NY; y++) fft(re, im, (z * NY + y) * NX, 1, NX, sign);
  for (let z = 0; z < NZ; z++) for (let x = 0; x < NX; x++) fft(re, im, z * NY * NX + x, NX, NY, sign);
  for (let y = 0; y < NY; y++) for (let x = 0; x < NX; x++) fft(re, im, y * NX + x, NX * NY, NZ, sign);
}
export class Fluid {
  /** grid: number of cells along each axis, powers of two up to 64. */
  constructor(grid) {
    const N = grid[0] * grid[1] * grid[2], t = () => [0, 1, 2].map(() => new Float32Array(N));
    this.grid = grid; [this.nx, this.ny, this.nz] = grid; this.modes = new Float32Array(4 * N); this.cellVolume = BOX[0] * BOX[1] * BOX[2] / N;
    this.u = t(); this.tmp = t(); this.im = t();
    this.phase = [0, 0, 0]; this.s = grid.map((n) => new Float32Array(n)); this.c = grid.map((n) => new Float32Array(n));
  }

  /** The 8 cells around a point and their weights, in this.i and this.w. */
  i = new Int32Array(8); w = new Float32Array(8);
  locate(x, y, z) {
    const { nx: NX, ny: NY, nz: NZ } = this;
    const gx = (x / BOX[0] + 0.5) * NX, gy = (y / BOX[1] + 0.5) * NY, gz = (z / BOX[2] + 0.5) * NZ;
    const a = Math.floor(gx), b = Math.floor(gy), c = Math.floor(gz), fx = gx - a, fy = gy - b, fz = gz - c;
    const x0 = a & NX - 1, x1 = a + 1 & NX - 1, y0 = (b & NY - 1) * NX, y1 = (b + 1 & NY - 1) * NX, z0 = (c & NZ - 1) * NX * NY, z1 = (c + 1 & NZ - 1) * NX * NY;
    const { i, w } = this, ex = 1 - fx, ey = 1 - fy, ez = 1 - fz;
    i[0] = x0 + y0 + z0; w[0] = ex * ey * ez; i[1] = x1 + y0 + z0; w[1] = fx * ey * ez; i[2] = x0 + y1 + z0; w[2] = ex * fy * ez; i[3] = x1 + y1 + z0; w[3] = fx * fy * ez;
    i[4] = x0 + y0 + z1; w[4] = ex * ey * fz; i[5] = x1 + y0 + z1; w[5] = fx * ey * fz; i[6] = x0 + y1 + z1; w[6] = ex * fy * fz; i[7] = x1 + y1 + z1; w[7] = fx * fy * fz;
  }
  sample(x, y, z, r) {
    this.locate(x, y, z);
    const { i, w } = this, [u, v, q] = this.u; let x0 = 0, y0 = 0, z0 = 0;
    for (let k = 0; k < 8; k++) { const j = i[k], a = w[k]; x0 += a * u[j]; y0 += a * v[j]; z0 += a * q[j]; }
    r[0] = x0; r[1] = y0; r[2] = z0;
  }
  addVelocity(x, y, z, vx, vy, vz) {
    this.locate(x, y, z);
    for (let k = 0; k < 8; k++) { const i = this.i[k], w = this.w[k]; this.u[0][i] += w * vx; this.u[1][i] += w * vy; this.u[2][i] += w * vz; }
  }
  /** The hand drags the air it crosses, over a column perpendicular to the screen. */
  stir(x, y, vx, vy, radius, strength, dt) {
    const [NX, NY, NZ] = this.grid, [u, v, w] = this.u, n = Math.hypot(vx, vy);
    for (let c = 0; c < NZ; c++) for (let b = 0; b < NY; b++) for (let a = 0; a < NX; a++) {
      const X = (a / NX - 0.5) * BOX[0] - x, Y = (b / NY - 0.5) * BOX[1] - y, Z = (c / NZ - 0.5) * BOX[2];
      const g = Math.exp(-(X * X + Y * Y) / (radius * radius) - Z * Z / 0.9); if (g < 0.01) continue;
      const p = (c * NY + b) * NX + a, t = 1 - Math.exp(-14 * dt * g * strength);
      u[p] += t * (vx - u[p]); v[p] += t * (vy - v[p]); w[p] += t * (-0.45 * n - w[p]);
    }
  }

  /** For each mode, its unit wave vector and what viscosity leaves of it after a time dt. */
  prepare(dt) {
    const { grid: [NX, NY, NZ], modes } = this, wavenumber = (i, n, d) => 2 * Math.PI * (i <= n / 2 ? i : i - n) / BOX[d]; this.dt = dt;
    for (let c = 0, p = 0; c < NZ; c++) for (let b = 0; b < NY; b++) for (let a = 0; a < NX; a++, p += 4) {
      const x = wavenumber(a, NX, 0), y = wavenumber(b, NY, 1), z = wavenumber(c, NZ, 2), k = Math.sqrt(x * x + y * y + z * z) || 1;
      modes[p] = x / k; modes[p + 1] = y / k; modes[p + 2] = z / k; modes[p + 3] = Math.exp(-VISCOSITY * (x * x + y * y + z * z) * dt) / (NX * NY * NZ);
    }
  }

  /** wind: mean speed of the current w, in m/s. */
  advance(dt, wind) {
    const { s, c: cs, grid } = this, [NX, NY, NZ] = grid, N = NX * NY * NZ;
    for (let d = 0; d < 3; d++) {
      this.phase[d] += dt * DRIFT[d];
      for (let i = 0; i < grid[d]; i++) { const a = 2 * Math.PI * i / grid[d] + this.phase[d]; s[d][i] = Math.sin(a); cs[d][i] = Math.cos(a); }
    }
    // 1. Advection: each cell takes the velocity of the air arriving there.
    const { u, tmp, im } = this, r = [0, 0, 0], blend = 1 - Math.exp(-dt / TAU), strength = wind / Math.sqrt(3);
    for (let c = 0, p = 0; c < NZ; c++) for (let b = 0; b < NY; b++) for (let a = 0; a < NX; a++, p++) {
      const x = (a / NX - 0.5) * BOX[0], y = (b / NY - 0.5) * BOX[1], z = (c / NZ - 0.5) * BOX[2];
      this.sample(x - dt * u[0][p], y - dt * u[1][p], z - dt * u[2][p], r);
      tmp[0][p] = r[0] + blend * (strength * (s[2][c] + cs[1][b]) - r[0]);
      tmp[1][p] = r[1] + blend * (strength * (s[0][a] + cs[2][c]) - r[1]);
      tmp[2][p] = r[2] + blend * (strength * (s[1][b] + cs[0][a]) - r[2]);
    }
    // 2. In Fourier space: viscosity, then projection onto divergence-free fields.
    for (let d = 0; d < 3; d++) { im[d].fill(0); fft3(tmp[d], im[d], grid, -1); }
    if (dt !== this.dt) this.prepare(dt);
    const { modes } = this;
    for (const [x, y, z] of [tmp, im]) for (let p = 0, m = 0; p < N; p++, m += 4) {
      const a = modes[m], b = modes[m + 1], c = modes[m + 2], f = modes[m + 3], s = a * x[p] + b * y[p] + c * z[p];
      x[p] = f * (x[p] - s * a); y[p] = f * (y[p] - s * b); z[p] = f * (z[p] - s * c);
    }
    for (let d = 0; d < 3; d++) fft3(tmp[d], im[d], grid, 1);
    [this.u, this.tmp] = [tmp, u];
  }
}
