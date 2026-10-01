import type { FlipFluid3 } from './flip3';
import type { SolidField, Vec3 } from './sdf';

// Faces of a box, by the side a particle enters through.
export const NONE = -1;
export const X0 = 0;
export const X1 = 1;
export const Y0 = 2;
export const Y1 = 3;
export const Z0 = 4;
export const Z1 = 5;
export const INSIDE = 6;

/**
 * Which face of the box [b0, b1] the segment p → q enters through. INSIDE if
 * it starts and ends inside, NONE if it doesn't end up in or pass through it.
 * The 2D `entryFace` with a z slab.
 */
export function entryFace3(p: ArrayLike<number>, q: ArrayLike<number>, b0: ArrayLike<number>, b1: ArrayLike<number>): number {
  let tEnter = -Infinity;
  let tExit = Infinity;
  let face = INSIDE;
  for (let axis = 0; axis < 3; axis++) {
    const d = q[axis] - p[axis];
    if (d === 0) {
      if (p[axis] <= b0[axis] || p[axis] >= b1[axis]) return NONE;
      continue;
    }
    const ta = (b0[axis] - p[axis]) / d;
    const tb = (b1[axis] - p[axis]) / d;
    const en = Math.min(ta, tb);
    tExit = Math.min(tExit, Math.max(ta, tb));
    if (en > tEnter) {
      tEnter = en;
      face = 2 * axis + (d > 0 ? 0 : 1);
    }
  }
  if (tEnter >= tExit || tExit <= 0 || tEnter > 1) return NONE;
  if (tEnter < 0) return tExit > 1 ? INSIDE : NONE;
  return face;
}

const p = new Float64Array(3);
const q = new Float64Array(3);
const b0 = new Float64Array(3);
const b1 = new Float64Array(3);

/**
 * Keep particles inside the tank and out of the stones. A particle that
 * entered a stone this step is put back on the face it came through, so fast
 * water can't tunnel through thin stones. One that was already inside (a
 * stone was just drawn on top of it) is pushed out through the nearest face
 * that leads to open space.
 */
export function collideParticles(f: FlipFluid3): void {
  const { r, h, pos, vel, prevPos } = f;
  const lo = h + r;
  const hi = (f.numX - 1) * h - r;
  // A face leads to open space if the point just outside it is inside the tank.
  const inside = (x: number) => x >= lo - 1e-9 && x <= hi + 1e-9;
  const open = (x: number, y: number, z: number) => inside(x) && inside(y) && inside(z);

  for (let i = 0; i < f.numParticles; i++) {
    const a = 3 * i;
    for (let k = 0; k < 3; k++) {
      p[k] = prevPos[a + k];
      q[k] = pos[a + k];
    }
    // Walls first, so a particle resting on the floor against a stone isn't
    // judged by where gravity dipped it below the floor this step.
    clampToTank(q, vel, a, lo, hi);

    for (const b of f.boxes) {
      b0[0] = b.x0 - r;
      b0[1] = b.y0 - r;
      b0[2] = b.z0 - r;
      b1[0] = b.x1 + r;
      b1[1] = b.y1 + r;
      b1[2] = b.z1 + r;
      let face = entryFace3(p, q, b0, b1);
      if (face === NONE) continue;
      if (face === INSIDE) face = nearestOpenFace(q, b0, b1, open);
      const axis = face >> 1;
      if (face & 1) {
        q[axis] = b1[axis];
        if (vel[a + axis] < 0) vel[a + axis] = 0;
      } else {
        q[axis] = b0[axis];
        if (vel[a + axis] > 0) vel[a + axis] = 0;
      }
    }

    for (const field of f.solids) collideWithField(field, r, p, q, vel, a);
    clampToTank(q, vel, a, lo, hi);
    for (let k = 0; k < 3; k++) pos[a + k] = q[k];
  }
}

const n: Vec3 = [0, 0, 0];

/**
 * Keep a particle out of a shaped solid. If its path this step crossed into
 * the solid (a fast particle can't skip through a thin part, like the bow),
 * it's moved back to the last point on the path that was clear. Then, if it's
 * closer to the surface than its radius, it's pushed straight out along the
 * surface normal (repeatedly, in tight spots) and loses any velocity heading
 * into the surface.
 */
function collideWithField(field: SolidField, r: number, p: Float64Array, q: Float64Array, vel: Float32Array, a: number): void {
  // Most particles are nowhere near a given solid: skip it unless the path this step touches its baked region.
  const { lo, hi } = field;
  for (let k = 0; k < 3; k++) if (Math.max(p[k], q[k]) < lo[k] || Math.min(p[k], q[k]) > hi[k]) return;
  const dx = q[0] - p[0];
  const dy = q[1] - p[1];
  const dz = q[2] - p[2];
  // Check the path at a few points when the particle moved more than a radius.
  const steps = Math.min(8, Math.floor(Math.hypot(dx, dy, dz) / r));
  for (let k = 1; k <= steps; k++) {
    const u = k / (steps + 1);
    if (field.sample(p[0] + dx * u, p[1] + dy * u, p[2] + dz * u) < 0) {
      const back = (k - 1) / (steps + 1);
      q[0] = p[0] + dx * back;
      q[1] = p[1] + dy * back;
      q[2] = p[2] + dz * back;
      break;
    }
  }
  // Push out along the normal. In tight spots (a ledge, a cleft) one push can
  // land against another part of the surface, so repeat a few times.
  for (let iter = 0; iter < 3; iter++) {
    const d = field.sample(q[0], q[1], q[2]);
    if (d >= r) return;
    field.normal(q[0], q[1], q[2], n);
    if (n[0] === 0 && n[1] === 0 && n[2] === 0) return;
    const push = r - d;
    q[0] += n[0] * push;
    q[1] += n[1] * push;
    q[2] += n[2] * push;
    const vn = vel[a] * n[0] + vel[a + 1] * n[1] + vel[a + 2] * n[2];
    if (vn < 0) {
      vel[a] -= vn * n[0];
      vel[a + 1] -= vn * n[1];
      vel[a + 2] -= vn * n[2];
    }
  }
}

function clampToTank(q: Float64Array, vel: Float32Array, a: number, lo: number, hi: number): void {
  for (let k = 0; k < 3; k++) {
    if (q[k] < lo) {
      q[k] = lo;
      if (vel[a + k] < 0) vel[a + k] = 0;
    } else if (q[k] > hi) {
      q[k] = hi;
      if (vel[a + k] > 0) vel[a + k] = 0;
    }
  }
}

function nearestOpenFace(
  x: Float64Array,
  b0: Float64Array,
  b1: Float64Array,
  open: (x: number, y: number, z: number) => boolean,
): number {
  let best = Y1;
  let bestD = Infinity;
  for (let face = 0; face < 6; face++) {
    const axis = face >> 1;
    const edge = face & 1 ? b1[axis] : b0[axis];
    const d = Math.abs(x[axis] - edge);
    if (d >= bestD) continue;
    const px = axis === 0 ? edge : x[0];
    const py = axis === 1 ? edge : x[1];
    const pz = axis === 2 ? edge : x[2];
    if (!open(px, py, pz)) continue;
    best = face;
    bestD = d;
  }
  return best;
}
