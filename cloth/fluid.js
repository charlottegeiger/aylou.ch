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

const NX = 32, NY = 16, NZ = 16, N = NX * NY * NZ;
export const BOX = [5.6, 3.8, 3.2];
export const CELL_VOLUME = BOX[0] * BOX[1] * BOX[2] / N;
const DIM = [NX, NY, NZ];
const TAU = 1.2; // s, how long the fan takes to restore the current
const DRIFT = [0.4, 0.4 * Math.SQRT2, 0.2 * (1 + Math.sqrt(5))]; // rad/s, drift of the pattern

const COS = [], SIN = [];
for (const n of new Set(DIM)) { COS[n] = Float64Array.from({ length: n / 2 }, (_, k) => Math.cos(2 * Math.PI * k / n)); SIN[n] = Float64Array.from({ length: n / 2 }, (_, k) => Math.sin(2 * Math.PI * k / n)); }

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
function fft3(re, im, sign) {
  for (let z = 0; z < NZ; z++) for (let y = 0; y < NY; y++) fft(re, im, (z * NY + y) * NX, 1, NX, sign);
  for (let z = 0; z < NZ; z++) for (let x = 0; x < NX; x++) fft(re, im, z * NY * NX + x, NX, NY, sign);
  for (let y = 0; y < NY; y++) for (let x = 0; x < NX; x++) fft(re, im, y * NX + x, NX * NY, NZ, sign);
}
export class Fluid {
  constructor() {
    const t = () => [0, 1, 2].map(() => new Float32Array(N));
    this.u = t(); this.tmp = t(); this.im = t();
    this.phase = [0, 0, 0]; this.s = DIM.map((n) => new Float32Array(n)); this.c = DIM.map((n) => new Float32Array(n));
  }

  /** The 8 cells around a point and their weights, in this.i and this.w. */
  i = new Int32Array(8); w = new Float32Array(8);
  locate(x, y, z) {
    const gx = (x / BOX[0] + 0.5) * NX, gy = (y / BOX[1] + 0.5) * NY, gz = (z / BOX[2] + 0.5) * NZ;
    const a = Math.floor(gx), b = Math.floor(gy), c = Math.floor(gz), fx = gx - a, fy = gy - b, fz = gz - c;
    const x0 = a & NX - 1, x1 = a + 1 & NX - 1, y0 = (b & NY - 1) * NX, y1 = (b + 1 & NY - 1) * NX, z0 = (c & NZ - 1) * NX * NY, z1 = (c + 1 & NZ - 1) * NX * NY;
    const { i, w } = this, ex = 1 - fx, ey = 1 - fy, ez = 1 - fz;
    i[0] = x0 + y0 + z0; w[0] = ex * ey * ez; i[1] = x1 + y0 + z0; w[1] = fx * ey * ez; i[2] = x0 + y1 + z0; w[2] = ex * fy * ez; i[3] = x1 + y1 + z0; w[3] = fx * fy * ez;
    i[4] = x0 + y0 + z1; w[4] = ex * ey * fz; i[5] = x1 + y0 + z1; w[5] = fx * ey * fz; i[6] = x0 + y1 + z1; w[6] = ex * fy * fz; i[7] = x1 + y1 + z1; w[7] = fx * fy * fz;
  }
  sample(x, y, z, r) {
    this.locate(x, y, z);
    for (let c = 0; c < 3; c++) { const u = this.u[c]; let s = 0; for (let k = 0; k < 8; k++) s += this.w[k] * u[this.i[k]]; r[c] = s; }
  }
  addVelocity(x, y, z, vx, vy, vz) {
    this.locate(x, y, z);
    for (let k = 0; k < 8; k++) { const i = this.i[k], w = this.w[k]; this.u[0][i] += w * vx; this.u[1][i] += w * vy; this.u[2][i] += w * vz; }
  }
  /** The hand drags the air it crosses, over a column perpendicular to the screen. */
  stir(x, y, vx, vy, radius, strength, dt) {
    const [u, v, w] = this.u, n = Math.hypot(vx, vy);
    for (let c = 0; c < NZ; c++) for (let b = 0; b < NY; b++) for (let a = 0; a < NX; a++) {
      const X = (a / NX - 0.5) * BOX[0] - x, Y = (b / NY - 0.5) * BOX[1] - y, Z = (c / NZ - 0.5) * BOX[2];
      const g = Math.exp(-(X * X + Y * Y) / (radius * radius) - Z * Z / 0.9); if (g < 0.01) continue;
      const p = (c * NY + b) * NX + a, t = 1 - Math.exp(-14 * dt * g * strength);
      u[p] += t * (vx - u[p]); v[p] += t * (vy - v[p]); w[p] += t * (-0.45 * n - w[p]);
    }
  }

  /** wind: mean speed of the current w, in m/s. */
  advance(dt, wind) {
    const { s, c: cs } = this;
    for (let d = 0; d < 3; d++) {
      this.phase[d] += dt * DRIFT[d];
      for (let i = 0; i < DIM[d]; i++) { const a = 2 * Math.PI * i / DIM[d] + this.phase[d]; s[d][i] = Math.sin(a); cs[d][i] = Math.cos(a); }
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
    for (let d = 0; d < 3; d++) { im[d].fill(0); fft3(tmp[d], im[d], -1); }
    const wavenumber = (i, d) => 2 * Math.PI * (i <= DIM[d] / 2 ? i : i - DIM[d]) / BOX[d];
    for (let c = 0, p = 0; c < NZ; c++) for (let b = 0; b < NY; b++) for (let a = 0; a < NX; a++, p++) {
      const kx = wavenumber(a, 0), ky = wavenumber(b, 1), kz = wavenumber(c, 2), k2 = kx * kx + ky * ky + kz * kz;
      if (!k2) continue;
      const f = Math.exp(-0.0025 * k2 * dt) / N;
      for (const q of [tmp, im]) {
        const s = (kx * q[0][p] + ky * q[1][p] + kz * q[2][p]) / k2;
        q[0][p] = f * (q[0][p] - s * kx); q[1][p] = f * (q[1][p] - s * ky); q[2][p] = f * (q[2][p] - s * kz);
      }
    }
    for (let d = 0; d < 3; d++) { tmp[d][0] /= N; im[d][0] = 0; fft3(tmp[d], im[d], 1); }
    [this.u, this.tmp] = [tmp, u];
  }
}
