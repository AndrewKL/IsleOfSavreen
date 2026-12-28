import type { Box3 } from './boxes3';

// A reusable slate boulder, after weathered sea rocks: give it the box it
// should fill and a seed, and it makes an irregular rock inside that box: a
// rounded-boxy core, broad lumps and craggy noise, worn chipped facets with
// rounded edges, one or two vertical clefts, tilted layers, a lean to one
// side, and a flat base resting on the box's floor. The same seed always
// makes the same rock.
//
// The shape is a radius for every direction from the box's center, in a
// sheared copy of the box's normalized space (the shear is the lean), so the
// renderer's mesh (render/boulder.ts) and the simulation's inside test come
// from one function and always agree. DOM-free.

export type Vec3 = [number, number, number];

/** Small seeded PRNG (mulberry32). */
function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** A seed from a box's coordinates, so a stone at the same place is always the same rock. */
export function seedFromBox(b: { x0: number; y0: number; z0: number; x1: number; y1: number; z1: number }): number {
  let h = 2166136261;
  for (const x of [b.x0, b.y0, b.z0, b.x1, b.y1, b.z1]) {
    h ^= Math.round(x * 1000);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function randomUnit(r: () => number): Vec3 {
  const z = 2 * r() - 1;
  const t = 2 * Math.PI * r();
  const s = Math.sqrt(1 - z * z);
  return [s * Math.cos(t), z, s * Math.sin(t)];
}

/** Smooth 3D value noise, 0 to 1. */
function noise3(x: number, y: number, z: number, seed: number): number {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const zi = Math.floor(z);
  const s = (t: number) => t * t * (3 - 2 * t);
  const [u, v, w] = [s(x - xi), s(y - yi), s(z - zi)];
  let sum = 0;
  for (let k = 0; k < 8; k++) {
    const i = k & 1;
    const j = (k >> 1) & 1;
    const l = k >> 2;
    let h = Math.imul(xi + i, 374761393) ^ Math.imul(yi + j, 668265263) ^ Math.imul(zi + l, 1440662683) ^ seed;
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    sum += (((h ^ (h >>> 16)) >>> 0) / 4294967296) * (i ? u : 1 - u) * (j ? v : 1 - v) * (l ? w : 1 - w);
  }
  return sum;
}

/** The smaller of a and b, rounding the corner where they cross over about `k`; never more than either. */
const softMin = (a: number, b: number, k: number) => {
  const h = Math.max(0, k - Math.abs(a - b)) / k;
  return Math.min(a, b) - (h * h * k) / 4;
};

const smoothstep = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

export interface BoulderOptions {
  /** How boxy the core is: 2 is an ellipsoid, higher fills the box's corners more. */
  boxiness?: number;
  /** How deep the lumps go, as a fraction of the radius. */
  lumpiness?: number;
  /** Number of flat chipped facets. */
  chips?: number;
  /** Number of vertical clefts down the sides. */
  clefts?: number;
  /** How far the top leans over the base, as a fraction of the box's half-width (0 upright). Default: seeded, 0.15 to 0.45. */
  lean?: number;
}

export class Boulder {
  /** Center of the box the rock fills. */
  readonly center: Vec3;
  /** Half the box's size along x, y, z. */
  readonly half: Vec3;
  readonly seed: number;
  private readonly boxiness: number;
  private readonly lumpiness: number;
  private readonly lumps: { axis: Vec3; freq: number; phase: number; weight: number }[] = [];
  private readonly cuts: { normal: Vec3; offset: number }[] = [];
  private readonly clefts: { normal: Vec3; width: number; depth: number }[] = [];
  /** Tilted layering: worn ledges that step around the rock. */
  private readonly strata: { axis: Vec3; freq: number; phase: number; depth: number };
  /** Lean of the top over the base along x and z, in normalized units. */
  private readonly lean: [number, number];

  /** A rock filling the box (its floor is the box's bottom face). */
  constructor(box: { x0: number; y0: number; z0: number; x1: number; y1: number; z1: number }, seed = seedFromBox(box), options: BoulderOptions = {}) {
    this.center = [(box.x0 + box.x1) / 2, (box.y0 + box.y1) / 2, (box.z0 + box.z1) / 2];
    this.half = [(box.x1 - box.x0) / 2, (box.y1 - box.y0) / 2, (box.z1 - box.z0) / 2];
    this.seed = seed;
    this.boxiness = options.boxiness ?? 2.6;
    this.lumpiness = options.lumpiness ?? 0.26;
    const r = rng(seed);
    // Lumps: waves over the sphere of directions, each along a random axis.
    // Broad swells first, then finer, weaker ones for a rough, craggy surface.
    let total = 0;
    for (let k = 0; k < 10; k++) {
      const fine = k >= 5;
      const weight = (0.5 + r()) * (fine ? 0.45 : 1);
      this.lumps.push({ axis: randomUnit(r), freq: fine ? 4 + 4 * r() : 1.6 + 2.2 * r(), phase: 2 * Math.PI * r(), weight });
      total += weight;
    }
    for (const l of this.lumps) l.weight /= total;
    // A lean: the top shifted over the base in a seeded direction.
    const leanAmount = options.lean ?? 0.25 + 0.35 * r();
    const leanAngle = 2 * Math.PI * r();
    this.lean = [leanAmount * Math.cos(leanAngle), leanAmount * Math.sin(leanAngle)];
    // Vertical clefts: narrow grooves down the sides, like the cracks in weathered sea rock.
    const clefts = options.clefts ?? 1 + Math.floor(2 * r());
    for (let k = 0; k < clefts; k++) {
      const a = 2 * Math.PI * r();
      const tilt = 0.25 * (r() - 0.5);
      const len = Math.hypot(1, tilt);
      this.clefts.push({ normal: [Math.cos(a) / len, tilt / len, Math.sin(a) / len], width: 0.05 + 0.04 * r(), depth: 0.22 + 0.14 * r() });
    }
    // Layers: shallow steps up the rock, as in bedded stone tipped over a little.
    const dip = 0.5 * r();
    const dipAngle = 2 * Math.PI * r();
    const dipLen = Math.hypot(1, dip);
    this.strata = { axis: [(dip * Math.cos(dipAngle)) / dipLen, 1 / dipLen, (dip * Math.sin(dipAngle)) / dipLen], freq: 1.6 + 1.6 * r(), phase: 2 * Math.PI * r(), depth: 0.04 + 0.04 * r() };
    // Chipped facets all over the top and sides, down to the lower flanks but never the flat base. Worn: radius() rounds their edges.
    const chips = options.chips ?? 10;
    for (let k = 0; k < chips; k++) {
      let n = randomUnit(r);
      if (n[1] < -0.55) n = [n[0], -n[1], n[2]];
      this.cuts.push({ normal: n, offset: 0.62 + 0.3 * r() });
    }
  }

  /** From an existing stone box, with the seed taken from its coordinates. */
  static fromBox(b: Box3): Boulder {
    return new Boulder(b);
  }

  /**
   * Radius of the rock along unit direction d, in the rock's sheared space
   * (the box's normalized space, −1 to 1 on every axis, with the lean taken
   * out). Never more than reaches the box's faces, so the rock always fits.
   */
  radius(d: Vec3): number {
    // Rounded-boxy core: the superellipsoid |x|^e + |y|^e + |z|^e = 1, boxier
    // in the lower half so the rock spreads into a broad foot on the ground.
    const e = this.boxiness + (4.5 - this.boxiness) * smoothstep(0, -0.6, d[1]);
    const norm = (Math.abs(d[0]) ** e + Math.abs(d[1]) ** e + Math.abs(d[2]) ** e) ** (1 / e);
    let n = 0;
    for (const l of this.lumps) n += l.weight * Math.sin(l.freq * (d[0] * l.axis[0] + d[1] * l.axis[1] + d[2] * l.axis[2]) * Math.PI + l.phase);
    // Lumps only ever dent the core, so the rock stays inside its box; they fade out right at the base, so it sits flat.
    const dent = this.lumpiness * (0.5 + 0.5 * n) * (1 - smoothstep(-0.75, -0.95, d[1]));
    // The lower half reaches a little past the floor, so the floor cut below
    // leaves a genuinely flat, broad footprint rather than a single touching point.
    let rho = ((1 - dent) / norm) * (1 + 0.15 * smoothstep(0, -0.6, d[1]));
    // Facets, with worn edges. They fade out toward the bottom, so the foot stays flat on the floor.
    const fade = smoothstep(-0.6, -0.88, d[1]);
    for (const c of this.cuts) {
      const along = d[0] * c.normal[0] + d[1] * c.normal[1] + d[2] * c.normal[2];
      if (along > 1e-6) rho = softMin(rho, (c.offset + fade) / along, 0.14);
    }
    // Crags: rounded bulges with grooves between them, broad to fine.
    const above = smoothstep(-0.92, -0.7, d[1]);
    // Sampled in the rock's real proportions, so a tall rock's top isn't pinched into spikes.
    const [hx, hy, hz] = this.half;
    const mean = Math.cbrt(hx * hy * hz);
    const [qx, qy, qz] = [(d[0] * hx) / mean, (d[1] * hy) / mean, (d[2] * hz) / mean];
    let bite = 0;
    for (const [freq, depth] of [[1.9, 0.13], [4.3, 0.06], [9.5, 0.022]]) {
      const v = noise3(qx * freq + 11, qy * freq + 23, qz * freq + 37, this.seed + freq * 10);
      bite += depth * (1 - Math.abs(2 * v - 1)) ** 2;
    }
    // On top, a dent runs the rock's whole height, so ease off on tall ones.
    const onTop = 1 - (1 - Math.min(1, (0.5 * mean) / hy)) * smoothstep(0.35, 0.9, d[1]);
    rho *= 1 - bite * above * onTop;
    // Layers: each swells outward, then steps back in quickly at its top.
    const st = this.strata;
    const phase = (st.freq * (d[0] * st.axis[0] + d[1] * st.axis[1] + d[2] * st.axis[2] + 1) + st.phase / (2 * Math.PI)) % 1;
    const ledge = smoothstep(0, 0.8, phase) * (1 - smoothstep(0.8, 1, phase));
    rho *= 1 - st.depth * ledge * above * onTop;
    // Clefts: a smooth groove wherever the direction lies close to a cleft's plane, above the base.
    if (d[1] > -0.6) {
      for (const c of this.clefts) {
        const a = Math.abs(d[0] * c.normal[0] + d[1] * c.normal[1] + d[2] * c.normal[2]);
        if (a < c.width) rho *= 1 - c.depth * onTop * (1 - a / c.width) ** 2 * smoothstep(-0.6, -0.2, d[1]);
      }
    }
    // Flat base on the box's floor.
    if (d[1] < -1e-6) rho = Math.min(rho, 1 / -d[1]);
    // Never past the box's sides or top.
    for (let k = 0; k < 3; k++) if (Math.abs(d[k]) > 1e-6) rho = Math.min(rho, 1 / Math.abs(d[k]));
    return rho;
  }

  /**
   * Sheared space → the box's normalized space: the lean shifts each height
   * sideways (the base one way, the top the other), shrinking the rock just
   * enough that it still fits the box. The base stays flat on the floor.
   */
  private unshear(s: Vec3): Vec3 {
    const [lx, lz] = this.lean;
    const y = s[1];
    return [s[0] * (1 - Math.abs(lx) / 2) + (lx * y) / 2, y, s[2] * (1 - Math.abs(lz) / 2) + (lz * y) / 2];
  }

  /** The box's normalized space → sheared space. */
  private shear(q: Vec3): Vec3 {
    const [lx, lz] = this.lean;
    const y = q[1];
    return [(q[0] - (lx * y) / 2) / (1 - Math.abs(lx) / 2), y, (q[2] - (lz * y) / 2) / (1 - Math.abs(lz) / 2)];
  }

  /** The point on the rock's surface along unit direction d (sheared space), in the box's frame. */
  surface(d: Vec3): Vec3 {
    const rho = this.radius(d);
    const q = this.unshear([rho * d[0], rho * d[1], rho * d[2]]);
    return [this.center[0] + this.half[0] * q[0], this.center[1] + this.half[1] * q[1], this.center[2] + this.half[2] * q[2]];
  }

  /** Whether a point (in the box's frame) is inside the rock. */
  inside(p: Vec3): boolean {
    const q = this.shear([(p[0] - this.center[0]) / this.half[0], (p[1] - this.center[1]) / this.half[1], (p[2] - this.center[2]) / this.half[2]]);
    const len = Math.hypot(q[0], q[1], q[2]);
    if (len < 1e-9) return true;
    if (len > Math.sqrt(3)) return false;
    return len <= this.radius([q[0] / len, q[1] / len, q[2] / len]);
  }

  /** The box the rock fills: corners [lo, hi]. */
  bounds(): [Vec3, Vec3] {
    const [cx, cy, cz] = this.center;
    const [hx, hy, hz] = this.half;
    return [
      [cx - hx, cy - hy, cz - hz],
      [cx + hx, cy + hy, cz + hz],
    ];
  }
}
