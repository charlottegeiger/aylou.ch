// The cloth: a grid of masses joined by nearly inextensible threads (XPBD, Macklin 2016).
// It floats without weight. A tether holds its centre of mass and nothing else: the cloth is free
// to fold, flip and tangle, and nothing reminds it of its flat shape.

const AIR = 1.2;           // kg/m³
const SHEAR = 1.73e-3, BENDING = 22.2; // compliances, for threads 1 m apart and for bends 1 m long

export class Cloth {
  /** mass in kg/m²; tether in 1/s², its angular frequency squared; bend: length of the bending links, in threads;
   *  lookout: steps between two searches for the points about to touch. */
  constructor(width, height, spacing, { mass, tether, substeps, bend, thickness, lookout }) {
    this.mass = mass; this.tether = tether; this.substeps = substeps; this.bend = bend; this.lookout = lookout; this.steps = 0;
    const nx = this.nx = Math.round(width / spacing) + 1, ny = this.ny = Math.round(height / spacing) + 1, n = this.n = nx * ny;
    this.spacing = spacing; this.thickness = thickness;
    this.p = new Float32Array(3 * n); this.q = new Float32Array(3 * n); this.v = new Float32Array(3 * n);
    this.air = new Float32Array(3 * n); this.normal = new Float32Array(3 * n); this.impulse = new Float32Array(3 * n);
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
      const k = 3 * (j * nx + i), x = (i - (nx - 1) / 2) * spacing, y = ((ny - 1) / 2 - j) * spacing;
      this.p[k] = 0.86 * x; this.p[k + 1] = 0.84 * y;
      this.p[k + 2] = 0.10 * Math.sin(2.3 * x + 1.9 * y + 0.4) + 0.07 * Math.sin(3.9 * y - 1.7 * x) + 0.004 * Math.random();
    }
    // Links: threads, bias, then bending (points further apart, very soft).
    const a = [], b = [], r = [], s = [];
    const link = (i, j, di, dj, softness) => {
      if (i + di < 0 || i + di >= nx || j + dj >= ny) return;
      a.push(3 * (j * nx + i)); b.push(3 * ((j + dj) * nx + i + di)); r.push(Math.hypot(di, dj) * spacing); s.push(softness);
    };
    for (const [di, dj, g] of [[1, 0, 0], [0, 1, 0], [1, 1, 1], [-1, 1, 1], [bend, 0, 2], [0, bend, 2]])
      for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) link(i, j, di, dj, g);
    this.a = Int32Array.from(a); this.b = Int32Array.from(b); this.r = Float32Array.from(r); this.g = Uint8Array.from(s);
    this.pairs = new Int32Array(400000); this.pairCount = 0;
    this.cells = 2 ** Math.ceil(Math.log2(2 * n)); // of the hash table that finds neighbours
    this.cellStart = new Int32Array(this.cells + 1); this.order = new Int32Array(n); this.cellOf = new Int32Array(n);
  }

  updateNormals() {
    const { nx, ny, p, normal } = this;
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
      const k = j * nx + i, g = 3 * (i ? k - 1 : k), d = 3 * (i < nx - 1 ? k + 1 : k), h = 3 * (j ? k - nx : k), b = 3 * (j < ny - 1 ? k + nx : k);
      const ax = p[d] - p[g], ay = p[d + 1] - p[g + 1], az = p[d + 2] - p[g + 2], bx = p[h] - p[b], by = p[h + 1] - p[b + 1], bz = p[h + 2] - p[b + 2];
      const x = ay * bz - az * by, y = az * bx - ax * bz, z = ax * by - ay * bx, l = 1 / (Math.sqrt(x * x + y * y + z * z) + 1e-12);
      normal[3 * k] = x * l; normal[3 * k + 1] = y * l; normal[3 * k + 2] = z * l;
    }
  }

  /** Points close in space but far apart on the cloth: they must not pass through each other. */
  findPairs() {
    const { n, nx, p, cellStart, order, cellOf, thickness } = this, radius = 2 * thickness, c = 1 / radius, radiusSq = radius * radius, M = this.cells - 1;
    const h = (x, y, z) => (Math.imul(x, 73856093) ^ Math.imul(y, 19349663) ^ Math.imul(z, 83492791)) & M;
    cellStart.fill(0);
    for (let k = 0; k < n; k++) cellStart[cellOf[k] = h(Math.floor(p[3 * k] * c), Math.floor(p[3 * k + 1] * c), Math.floor(p[3 * k + 2] * c))]++;
    for (let i = 0, s = 0; i <= M + 1; i++) { s += cellStart[i]; cellStart[i] = s; }
    for (let k = 0; k < n; k++) order[--cellStart[cellOf[k]]] = k;
    let m = 0; const pairs = this.pairs;
    for (let k = 0; k < n; k++) {
      const x = p[3 * k], y = p[3 * k + 1], z = p[3 * k + 2], cx = Math.floor(x * c), cy = Math.floor(y * c), cz = Math.floor(z * c), i = k % nx, j = (k / nx) | 0;
      // Half of the neighbouring cells is enough: each pair is seen from one of its two cells.
      for (let e = 13; e < 27; e++) {
        const t = h(cx + e % 3 - 1, cy + ((e / 3) | 0) % 3 - 1, cz + ((e / 9) | 0) - 1);
        for (let e2 = cellStart[t]; e2 < cellStart[t + 1]; e2++) {
          const l = order[e2]; if (e === 13 && l <= k) continue;
          const ex = p[3 * l] - x, ey = p[3 * l + 1] - y, ez = p[3 * l + 2] - z;
          if (ex * ex + ey * ey + ez * ez > radiusSq) continue;
          if (Math.abs(l % nx - i) <= 2 && Math.abs(((l / nx) | 0) - j) <= 2) continue;
          if (m < pairs.length) { pairs[m++] = 3 * k; pairs[m++] = 3 * l; }
        }
      }
    }
    this.pairCount = m;
  }

  advance(dt, fluid, stiffness) {
    const { n, p, q, v, air, normal, impulse, a, b, r, g, thickness, substeps, spacing } = this, h = dt / substeps, w = [0, 0, 0];
    for (let k = 0; k < 3 * n; k += 3) { fluid.sample(p[k], p[k + 1], p[k + 2], w); air[k] = w[0]; air[k + 1] = w[1]; air[k + 2] = w[2]; }
    this.updateNormals(); if (this.steps++ % this.lookout === 0) this.findPairs(); impulse.fill(0);
    // For the same cloth at any spacing, a sheared link of length l stores an energy in l² and a bent one in l⁶.
    const share = Float64Array.of(0, SHEAR * spacing ** 2, BENDING * (this.bend * spacing) ** 6 / stiffness).map((c) => 1 / (2 + c / (h * h))), tangentDrag = 1 - Math.exp(-0.35 * h), max = 0.35 * thickness / h, rate = 1 / h, exposure = AIR / this.mass * h;
    for (let s = 0; s < substeps; s++) {
      let cx = 0, cy = 0, cz = 0; for (let k = 0; k < 3 * n; k += 3) { cx += p[k]; cy += p[k + 1]; cz += p[k + 2]; }
      const pull = -h * this.tether / n; cx *= pull; cy *= pull; cz *= pull;
      for (let k = 0; k < 3 * n; k += 3) {
        // Air pushes mostly face-on: pressure proportional to the normal relative wind.
        const x = air[k] - v[k], y = air[k + 1] - v[k + 1], z = air[k + 2] - v[k + 2], nx = normal[k], ny = normal[k + 1], nz = normal[k + 2];
        const vn = x * nx + y * ny + z * nz, normalDrag = 1 - Math.exp(-exposure * (0.25 + Math.abs(vn))), e = (normalDrag - tangentDrag) * vn;
        const ax = e * nx + tangentDrag * x, ay = e * ny + tangentDrag * y, az = e * nz + tangentDrag * z;
        impulse[k] += ax; impulse[k + 1] += ay; impulse[k + 2] += az;
        v[k] += ax + cx; v[k + 1] += ay + cy; v[k + 2] += az + cz;
        const l2 = v[k] * v[k] + v[k + 1] * v[k + 1] + v[k + 2] * v[k + 2]; if (l2 > max * max) { const f = max / Math.sqrt(l2); v[k] *= f; v[k + 1] *= f; v[k + 2] *= f; }
        q[k] = p[k]; q[k + 1] = p[k + 1]; q[k + 2] = p[k + 2]; p[k] += h * v[k]; p[k + 1] += h * v[k + 1]; p[k + 2] += h * v[k + 2];
      }
      // Alternating the sweep direction keeps the cloth from drifting to one side.
      const m = a.length, backwards = s & 1;
      for (let e = 0; e < m; e++) {
        const c = backwards ? m - 1 - e : e, i = a[c], j = b[c], x = p[j] - p[i], y = p[j + 1] - p[i + 1], z = p[j + 2] - p[i + 2];
        const d = Math.sqrt(x * x + y * y + z * z) + 1e-12, f = (d - r[c]) / d * share[g[c]];
        p[i] += f * x; p[i + 1] += f * y; p[i + 2] += f * z; p[j] -= f * x; p[j + 1] -= f * y; p[j + 2] -= f * z;
      }
      for (let e = 0; e < this.pairCount; e += 2) {
        const i = this.pairs[e], j = this.pairs[e + 1], x = p[j] - p[i], y = p[j + 1] - p[i + 1], z = p[j + 2] - p[i + 2], d2 = x * x + y * y + z * z;
        if (d2 >= thickness * thickness || d2 < 1e-12) continue;
        const d = Math.sqrt(d2), f = 0.5 * (d - thickness) / d;
        p[i] += f * x; p[i + 1] += f * y; p[i + 2] += f * z; p[j] -= f * x; p[j + 1] -= f * y; p[j + 2] -= f * z;
        // Friction: the two layers drag each other along.
        for (let c = 0; c < 3; c++) { const u = 0.25 * ((p[j + c] - q[j + c]) - (p[i + c] - q[i + c])); q[i + c] -= u * 0.5; q[j + c] += u * 0.5; }
      }
      for (let k = 0; k < 3 * n; k++) v[k] = (p[k] - q[k]) * rate;
    }
    // Action and reaction: the momentum the cloth took from the air is lost by the air.
    const reaction = -this.mass * this.spacing ** 2 / (AIR * fluid.cellVolume);
    for (let k = 0; k < 3 * n; k += 3) fluid.addVelocity(p[k], p[k + 1], p[k + 2], reaction * impulse[k], reaction * impulse[k + 1], reaction * impulse[k + 2]);
  }

  /** Positions padded with one extrapolated point, so that the smoothed surface reaches the border. */
  texture() {
    const { nx, ny, p } = this, L = nx + 2, H = ny + 2, t = this.t ??= new Float32Array(L * H * 4);
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) for (let c = 0; c < 3; c++) t[4 * ((j + 1) * L + i + 1) + c] = p[3 * (j * nx + i) + c];
    for (let j = 1; j <= ny; j++) for (let c = 0; c < 3; c++) { const o = 4 * j * L + c; t[o] = 2 * t[o + 4] - t[o + 8]; t[o + 4 * (L - 1)] = 2 * t[o + 4 * (L - 2)] - t[o + 4 * (L - 3)]; }
    for (let i = 0; i < L; i++) for (let c = 0; c < 3; c++) { const o = 4 * i + c, l = 4 * L; t[o] = 2 * t[o + l] - t[o + 2 * l]; t[o + l * (H - 1)] = 2 * t[o + l * (H - 2)] - t[o + l * (H - 3)]; }
    return t;
  }
}
