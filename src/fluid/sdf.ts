// A signed distance field: at every point, the distance to the nearest solid
// surface, negative inside the solid and positive outside. Any shape that can
// answer "is this point inside?" can be baked into one, so the water can
// collide with curved and tilted solids (the wrecked ship), not just boxes.
//
// Baking samples the shape at voxel centers, then runs an exact Euclidean
// distance transform (Felzenszwalb & Huttenlocher's separable 1D passes) from
// the inside voxels and from the outside voxels. The surface is placed half a
// voxel from each boundary voxel's center, so distances are accurate to about
// half a voxel. DOM-free.

export type Vec3 = [number, number, number];

/** Far from any solid: outside the baked region. */
const FAR = 1e9;

/**
 * A solid's inside test, plus any gap between the solid and the floor below
 * it thinner than `minGap`: an overhang, a rounded edge, or a sunken stern
 * meeting the floor at a shallow angle. Water can't fit in such a gap anyway,
 * and leaving it open traps particles between the solid (pushing down) and the
 * floor (pushing up), so they end up inside the solid.
 */
export function withThinGapsFilled(inside: (p: Vec3) => boolean, floor: number, minGap: number): (p: Vec3) => boolean {
  const q: Vec3 = [0, 0, 0];
  return (p) => {
    if (inside(p)) return true;
    const gap = floor + minGap - p[1];
    if (gap <= 0) return false;
    // Solid if the solid is directly above, within the gap.
    q[0] = p[0];
    q[2] = p[2];
    for (let dy = 0.002; dy <= gap; dy += 0.002) {
      q[1] = p[1] + dy;
      if (inside(q)) return true;
    }
    return false;
  };
}

export class SolidField {
  /** Voxel counts along x, y, z. */
  readonly nx: number;
  readonly ny: number;
  readonly nz: number;
  /** Signed distance at each voxel center (m), indexed (i * ny + j) * nz + k. */
  readonly dist: Float32Array;
  /** Corners of the baked region: outside it, everything reads as far from the solid. */
  readonly lo: Vec3;
  readonly hi: Vec3;

  private constructor(
    /** World position of voxel (0, 0, 0)'s center. */
    readonly origin: Vec3,
    /** Voxel size (m). */
    readonly h: number,
    n: Vec3,
    dist: Float32Array,
  ) {
    [this.nx, this.ny, this.nz] = n;
    this.dist = dist;
    this.lo = [origin[0], origin[1], origin[2]];
    this.hi = [origin[0] + (this.nx - 1) * h, origin[1] + (this.ny - 1) * h, origin[2] + (this.nz - 1) * h];
  }

  /**
   * Bake the solid `inside` describes, over the box [lo, hi] grown by `margin`
   * on every side, at voxel size `h`. Everything outside that region counts as
   * far from the solid, so the margin should be at least a particle radius
   * plus a voxel.
   */
  static bake(inside: (p: Vec3) => boolean, lo: Vec3, hi: Vec3, h: number, margin: number): SolidField {
    const origin: Vec3 = [lo[0] - margin + h / 2, lo[1] - margin + h / 2, lo[2] - margin + h / 2];
    const n: Vec3 = [0, 1, 2].map((k) => Math.max(2, Math.ceil((hi[k] - lo[k] + 2 * margin) / h))) as Vec3;
    const [nx, ny, nz] = n;
    const count = nx * ny * nz;
    const solid = new Uint8Array(count);
    const p: Vec3 = [0, 0, 0];
    for (let i = 0; i < nx; i++) {
      p[0] = origin[0] + i * h;
      for (let j = 0; j < ny; j++) {
        p[1] = origin[1] + j * h;
        for (let k = 0; k < nz; k++) {
          p[2] = origin[2] + k * h;
          if (inside(p)) solid[(i * ny + j) * nz + k] = 1;
        }
      }
    }
    // Squared distance (in voxels) from each voxel to the nearest voxel of the other kind.
    const toSolid = squaredDistance(solid, 1, n);
    const toEmpty = squaredDistance(solid, 0, n);
    const dist = new Float32Array(count);
    for (let c = 0; c < count; c++) {
      dist[c] = solid[c] ? -(Math.sqrt(toEmpty[c]) - 0.5) * h : (Math.sqrt(toSolid[c]) - 0.5) * h;
    }
    return new SolidField(origin, h, n, dist);
  }

  /** Signed distance at a point, trilinearly interpolated; FAR outside the baked region. */
  sample(x: number, y: number, z: number): number {
    const { h, nx, ny, nz, dist } = this;
    const fx = (x - this.origin[0]) / h;
    const fy = (y - this.origin[1]) / h;
    const fz = (z - this.origin[2]) / h;
    if (fx < 0 || fy < 0 || fz < 0 || fx > nx - 1 || fy > ny - 1 || fz > nz - 1) return FAR;
    const i = Math.min(Math.floor(fx), nx - 2);
    const j = Math.min(Math.floor(fy), ny - 2);
    const k = Math.min(Math.floor(fz), nz - 2);
    const tx = fx - i;
    const ty = fy - j;
    const tz = fz - k;
    const c = (i * ny + j) * nz + k;
    const cy = nz;
    const cx = ny * nz;
    const d00 = dist[c] + (dist[c + 1] - dist[c]) * tz;
    const d01 = dist[c + cy] + (dist[c + cy + 1] - dist[c + cy]) * tz;
    const d10 = dist[c + cx] + (dist[c + cx + 1] - dist[c + cx]) * tz;
    const d11 = dist[c + cx + cy] + (dist[c + cx + cy + 1] - dist[c + cx + cy]) * tz;
    const d0 = d00 + (d01 - d00) * ty;
    const d1 = d10 + (d11 - d10) * ty;
    return d0 + (d1 - d0) * tx;
  }

  /**
   * Unit direction of steepest increase in distance at a point: the outward
   * surface normal near the surface. Written into `out`; zero if undefined.
   */
  normal(x: number, y: number, z: number, out: Vec3): Vec3 {
    const e = 0.5 * this.h;
    const gx = this.sample(x + e, y, z) - this.sample(x - e, y, z);
    const gy = this.sample(x, y + e, z) - this.sample(x, y - e, z);
    const gz = this.sample(x, y, z + e) - this.sample(x, y, z - e);
    const len = Math.hypot(gx, gy, gz);
    // Next to the edge of the baked region one side reads FAR; treat as undefined.
    if (!(len > 0) || len > 1e3) {
      out[0] = out[1] = out[2] = 0;
    } else {
      out[0] = gx / len;
      out[1] = gy / len;
      out[2] = gz / len;
    }
    return out;
  }
}

/**
 * Squared Euclidean distance, in voxels, from every voxel to the nearest voxel
 * whose `grid` value equals `target` (0 at those voxels themselves).
 */
function squaredDistance(grid: Uint8Array, target: number, [nx, ny, nz]: Vec3): Float64Array {
  const INF = 1e20;
  const d = new Float64Array(grid.length);
  for (let c = 0; c < grid.length; c++) d[c] = grid[c] === target ? 0 : INF;
  const longest = Math.max(nx, ny, nz);
  const f = new Float64Array(longest);
  const out = new Float64Array(longest);
  const v = new Int32Array(longest);
  const zb = new Float64Array(longest + 1);
  const pass = (count: number, stride: number, starts: number[]) => {
    for (const s of starts) {
      for (let q = 0; q < count; q++) f[q] = d[s + q * stride];
      edt1d(f, count, out, v, zb);
      for (let q = 0; q < count; q++) d[s + q * stride] = out[q];
    }
  };
  const starts = (a: number[], b: number[], index: (x: number, y: number) => number) => {
    const r: number[] = [];
    for (const x of a) for (const y of b) r.push(index(x, y));
    return r;
  };
  const range = (n: number) => Array.from({ length: n }, (_, i) => i);
  pass(nz, 1, starts(range(nx), range(ny), (i, j) => (i * ny + j) * nz));
  pass(ny, nz, starts(range(nx), range(nz), (i, k) => i * ny * nz + k));
  pass(nx, ny * nz, starts(range(ny), range(nz), (j, k) => j * nz + k));
  return d;
}

/** One dimension of the distance transform: lower envelope of parabolas (Felzenszwalb & Huttenlocher 2012). */
function edt1d(f: Float64Array, n: number, out: Float64Array, v: Int32Array, z: Float64Array): void {
  let k = 0;
  v[0] = 0;
  z[0] = -Infinity;
  z[1] = Infinity;
  for (let q = 1; q < n; q++) {
    let s = (f[q] + q * q - (f[v[k]] + v[k] * v[k])) / (2 * q - 2 * v[k]);
    while (s <= z[k]) {
      k--;
      s = (f[q] + q * q - (f[v[k]] + v[k] * v[k])) / (2 * q - 2 * v[k]);
    }
    k++;
    v[k] = q;
    z[k] = s;
    z[k + 1] = Infinity;
  }
  k = 0;
  for (let q = 0; q < n; q++) {
    while (z[k + 1] < q) k++;
    out[q] = (q - v[k]) * (q - v[k]) + f[v[k]];
  }
}
