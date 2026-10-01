import type { Box3 } from '../boxes3';
import type { SolidField } from './sdf';

// FLIP/PIC fluid on a staggered 3D MAC grid, in the cube's own frame. Cell
// (i, j, k) spans [i·h, (i+1)·h] × [j·h, (j+1)·h] × [k·h, (k+1)·h]; u[i, j, k]
// sits on its −x face, v on its −y face and w on its −z face. Grid arrays are
// indexed (i * numY + j) * numZ + k.
//
// This is the 2D sim's flip.ts with a third axis: the same stages, flat typed
// arrays and no allocation per step. The outer layer of cells is solid on all
// six sides (a sealed tank), and particles feel a general body force, set by
// how the cube is moving, instead of plain gravity.

export const FLUID = 0;
export const AIR = 1;
export const SOLID = 2;

export interface FluidOptions {
  size: number;
  cellSize: number;
  particleRadius: number;
  maxParticles: number;
}

/** How the tank is moving, in the cube's frame, for one substep. */
export interface BodyForce {
  /** Gravity minus the tank's linear acceleration (m/s²). */
  g: [number, number, number];
  /** Angular velocity (rad/s). */
  omega: [number, number, number];
  /** Angular acceleration (rad/s²). */
  alpha: [number, number, number];
  /** Center of rotation. */
  center: [number, number, number];
}

const clamp = (x: number, lo: number, hi: number) => (x < lo ? lo : x > hi ? hi : x);

/** Small deterministic hash in [0, 1), so filling the tank gives the same water every time. */
const hash01 = (n: number) => {
  const x = Math.sin(n * 12.9898) * 43758.5453;
  return x - Math.floor(x);
};

export class FlipFluid3 {
  readonly h: number;
  readonly invH: number;
  readonly numX: number;
  readonly numY: number;
  readonly numZ: number;
  readonly numCells: number;
  readonly size: number;

  readonly u: Float32Array;
  readonly v: Float32Array;
  readonly w: Float32Array;
  readonly du: Float32Array;
  readonly dv: Float32Array;
  readonly dw: Float32Array;
  readonly prevU: Float32Array;
  readonly prevV: Float32Array;
  readonly prevW: Float32Array;
  readonly p: Float32Array;
  /** 0 for solid cells, 1 otherwise. */
  readonly s: Float32Array;
  readonly cellType: Int32Array;
  readonly density: Float32Array;
  private readonly redCells: Int32Array;
  private readonly blackCells: Int32Array;
  restDensity = 0;

  readonly r: number;
  readonly maxParticles: number;
  numParticles = 0;
  readonly pos: Float32Array;
  readonly vel: Float32Array;
  /** Position and velocity at the start of the current step. */
  readonly prevPos: Float32Array;
  readonly startVel: Float32Array;
  /** Smoothed speed used for coloring. */
  readonly displaySpeed: Float32Array;
  /**
   * A fixed random number per particle, 0 to 1, that travels with it when
   * particles are reordered. The renderer uses it to vary each brush stroke.
   */
  readonly seed: Float32Array;
  private seedCounter = 0;
  /** Scratch space for reordering particles. */
  private readonly scratch3: Float32Array;
  private readonly scratch1: Float32Array;

  private readonly pInvSpacing: number;
  private readonly pNum: number;
  private readonly numCellParticles: Int32Array;
  private readonly firstCellParticle: Int32Array;
  private readonly cellParticleIds: Int32Array;

  boxes: readonly Box3[] = [];
  /** Solids of any shape (the wrecked ship, the boulders), each a signed distance field. */
  solids: readonly SolidField[] = [];

  constructor(o: FluidOptions) {
    this.h = o.cellSize;
    this.invH = 1 / o.cellSize;
    const n = Math.round(o.size / o.cellSize);
    this.numX = this.numY = this.numZ = n;
    this.numCells = n * n * n;
    this.size = n * this.h;

    const c = this.numCells;
    this.u = new Float32Array(c);
    this.v = new Float32Array(c);
    this.w = new Float32Array(c);
    this.du = new Float32Array(c);
    this.dv = new Float32Array(c);
    this.dw = new Float32Array(c);
    this.prevU = new Float32Array(c);
    this.prevV = new Float32Array(c);
    this.prevW = new Float32Array(c);
    this.p = new Float32Array(c);
    this.s = new Float32Array(c);
    this.cellType = new Int32Array(c);
    this.density = new Float32Array(c);
    this.redCells = new Int32Array(c);
    this.blackCells = new Int32Array(c);

    this.r = o.particleRadius;
    this.maxParticles = o.maxParticles;
    const m = o.maxParticles;
    this.pos = new Float32Array(3 * m);
    this.vel = new Float32Array(3 * m);
    this.prevPos = new Float32Array(3 * m);
    this.startVel = new Float32Array(3 * m);
    this.displaySpeed = new Float32Array(m);
    this.seed = new Float32Array(m);
    this.scratch3 = new Float32Array(3 * m);
    this.scratch1 = new Float32Array(m);

    this.pInvSpacing = 1 / (2.2 * this.r);
    this.pNum = Math.floor(this.size * this.pInvSpacing) + 1;
    const pCells = this.pNum ** 3;
    this.numCellParticles = new Int32Array(pCells);
    this.firstCellParticle = new Int32Array(pCells + 1);
    this.cellParticleIds = new Int32Array(m);

    this.setBoxes([]);
    this.restDensity = this.measureRestDensity();
  }

  /** Grid index of cell (i, j, k). */
  index(i: number, j: number, k: number): number {
    return (i * this.numY + j) * this.numZ + k;
  }

  addParticle(x: number, y: number, z: number, vx = 0, vy = 0, vz = 0): boolean {
    if (this.numParticles >= this.maxParticles) return false;
    const i = this.numParticles++;
    const a = 3 * i;
    this.pos[a] = this.prevPos[a] = x;
    this.pos[a + 1] = this.prevPos[a + 1] = y;
    this.pos[a + 2] = this.prevPos[a + 2] = z;
    this.vel[a] = this.startVel[a] = vx;
    this.vel[a + 1] = this.startVel[a + 1] = vy;
    this.vel[a + 2] = this.startVel[a + 2] = vz;
    this.seed[i] = hash01(++this.seedCounter + 0.123);
    this.displaySpeed[i] = Math.hypot(vx, vy, vz);
    return true;
  }

  /** Fill a box with particles at rest on a lightly jittered cubic lattice, skipping solid boxes. */
  fillBox(x0: number, y0: number, z0: number, x1: number, y1: number, z1: number): void {
    const d = 2 * this.r;
    const jitter = 0.1 * this.r;
    let n = 0;
    for (let x = x0 + this.r; x <= x1 - this.r + 1e-9; x += d) {
      for (let y = y0 + this.r; y <= y1 - this.r + 1e-9; y += d) {
        for (let z = z0 + this.r; z <= z1 - this.r + 1e-9; z += d) {
          n++;
          if (this.insideBox(x, y, z)) continue;
          const px = x + (hash01(n) - 0.5) * jitter;
          const py = y + (hash01(n + 0.31) - 0.5) * jitter;
          const pz = z + (hash01(n + 0.67) - 0.5) * jitter;
          if (!this.addParticle(px, py, pz)) return;
        }
      }
    }
  }

  private insideBox(x: number, y: number, z: number): boolean {
    const r = this.r;
    for (const field of this.solids) if (field.sample(x, y, z) < r) return true;
    for (const b of this.boxes) {
      if (x > b.x0 - r && x < b.x1 + r && y > b.y0 - r && y < b.y1 + r && z > b.z0 - r && z < b.z1 + r) return true;
    }
    return false;
  }

  /** Replace the shaped solids (signed distance fields) and rebuild the solid mask. */
  setSolids(solids: readonly SolidField[]): void {
    this.solids = solids;
    this.setBoxes(this.boxes);
  }

  /** Replace the box obstacles and rebuild the solid mask. The six walls are always solid. */
  setBoxes(boxes: readonly Box3[]): void {
    this.boxes = boxes;
    const { numX, numY, numZ, h, s } = this;
    for (let i = 0; i < numX; i++) {
      for (let j = 0; j < numY; j++) {
        for (let k = 0; k < numZ; k++) {
          const wall = i === 0 || j === 0 || k === 0 || i === numX - 1 || j === numY - 1 || k === numZ - 1;
          s[this.index(i, j, k)] = wall ? 0 : 1;
        }
      }
    }
    for (const b of boxes) {
      // Boxes are on the grid, so cell centers inside the box are exactly its cells.
      const i0 = Math.max(0, Math.ceil(b.x0 / h - 0.5));
      const i1 = Math.min(numX - 1, Math.floor(b.x1 / h - 0.5));
      const j0 = Math.max(0, Math.ceil(b.y0 / h - 0.5));
      const j1 = Math.min(numY - 1, Math.floor(b.y1 / h - 0.5));
      const k0 = Math.max(0, Math.ceil(b.z0 / h - 0.5));
      const k1 = Math.min(numZ - 1, Math.floor(b.z1 / h - 0.5));
      for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) for (let k = k0; k <= k1; k++) s[this.index(i, j, k)] = 0;
    }
    // Shaped solids: a cell is solid if its center is inside one.
    for (const field of this.solids) {
      for (let i = 1; i < numX - 1; i++) {
        for (let j = 1; j < numY - 1; j++) {
          for (let k = 1; k < numZ - 1; k++) {
            if (field.sample((i + 0.5) * h, (j + 0.5) * h, (k + 0.5) * h) < 0) s[this.index(i, j, k)] = 0;
          }
        }
      }
    }
    // Faces touching a solid cell carry the obstacle's velocity, which is zero in the cube's frame.
    const nYZ = numY * numZ;
    for (let i = 0; i < numX; i++) {
      for (let j = 0; j < numY; j++) {
        for (let k = 0; k < numZ; k++) {
          const c = this.index(i, j, k);
          if (s[c] !== 0) continue;
          this.u[c] = this.prevU[c] = this.v[c] = this.prevV[c] = this.w[c] = this.prevW[c] = 0;
          if (i + 1 < numX) this.u[c + nYZ] = this.prevU[c + nYZ] = 0;
          if (j + 1 < numY) this.v[c + numZ] = this.prevV[c + numZ] = 0;
          if (k + 1 < numZ) this.w[c + 1] = this.prevW[c + 1] = 0;
        }
      }
    }
  }

  /** Remember where each particle started this step, for collisions and impact detection. */
  beginStep(): void {
    const n = 3 * this.numParticles;
    this.prevPos.set(this.pos.subarray(0, n));
    this.startVel.set(this.vel.subarray(0, n));
  }

  /**
   * Accelerate every particle by the body force the moving tank puts on it,
   * then move it: a = g − α × r − ω × (ω × r) − 2 ω × v, with r measured from
   * the center of rotation.
   */
  integrate(dt: number, f: BodyForce): void {
    const { pos, vel } = this;
    const [gx, gy, gz] = f.g;
    const [wx, wy, wz] = f.omega;
    const [ax, ay, az] = f.alpha;
    const [cx, cy, cz] = f.center;
    const rotating = wx !== 0 || wy !== 0 || wz !== 0 || ax !== 0 || ay !== 0 || az !== 0;
    for (let i = 0; i < this.numParticles; i++) {
      const a = 3 * i;
      let fx = gx;
      let fy = gy;
      let fz = gz;
      if (rotating) {
        const rx = pos[a] - cx;
        const ry = pos[a + 1] - cy;
        const rz = pos[a + 2] - cz;
        const vx = vel[a];
        const vy = vel[a + 1];
        const vz = vel[a + 2];
        // ω × r
        const ox = wy * rz - wz * ry;
        const oy = wz * rx - wx * rz;
        const oz = wx * ry - wy * rx;
        // − α × r − ω × (ω × r) − 2 ω × v
        fx -= ay * rz - az * ry + (wy * oz - wz * oy) + 2 * (wy * vz - wz * vy);
        fy -= az * rx - ax * rz + (wz * ox - wx * oz) + 2 * (wz * vx - wx * vz);
        fz -= ax * ry - ay * rx + (wx * oy - wy * ox) + 2 * (wx * vy - wy * vx);
      }
      vel[a] += dt * fx;
      vel[a + 1] += dt * fy;
      vel[a + 2] += dt * fz;
      pos[a] += vel[a] * dt;
      pos[a + 1] += vel[a + 1] * dt;
      pos[a + 2] += vel[a + 2] * dt;
    }
  }

  /**
   * Push overlapping particles apart so the water keeps an even density.
   *
   * Particles are first sorted by spatial-hash cell, so each cell's particles
   * sit next to each other in memory and neighbours are found with no
   * indirection, and each close pair is handled once, from its lower index.
   */
  pushApart(iterations: number): void {
    const { pos, pNum, pInvSpacing, firstCellParticle } = this;
    const n = this.numParticles;
    this.sortByCell();

    const minDist = 2 * this.r;
    const minDist2 = minDist * minDist;
    const nn = pNum * pNum;
    for (let iter = 0; iter < iterations; iter++) {
      for (let i = 0; i < n; i++) {
        const a = 3 * i;
        const pxi = Math.floor(pos[a] * pInvSpacing);
        const pyi = Math.floor(pos[a + 1] * pInvSpacing);
        const pzi = Math.floor(pos[a + 2] * pInvSpacing);
        const x0 = Math.max(pxi - 1, 0);
        const y0 = Math.max(pyi - 1, 0);
        const z0 = Math.max(pzi - 1, 0);
        const x1 = Math.min(pxi + 1, pNum - 1);
        const y1 = Math.min(pyi + 1, pNum - 1);
        const z1 = Math.min(pzi + 1, pNum - 1);
        for (let xi = x0; xi <= x1; xi++) {
          for (let yi = y0; yi <= y1; yi++) {
            // Cells along z are consecutive, so their particles form one run.
            const row = xi * nn + yi * pNum;
            const end = firstCellParticle[row + z1 + 1];
            // Each pair once: only partners after i.
            for (let id = Math.max(firstCellParticle[row + z0], i + 1); id < end; id++) {
              const b = 3 * id;
              let dx = pos[b] - pos[a];
              let dy = pos[b + 1] - pos[a + 1];
              let dz = pos[b + 2] - pos[a + 2];
              const d2 = dx * dx + dy * dy + dz * dz;
              if (d2 > minDist2 || d2 === 0) continue;
              const d = Math.sqrt(d2);
              const sc = (0.5 * (minDist - d)) / d;
              dx *= sc;
              dy *= sc;
              dz *= sc;
              pos[a] -= dx;
              pos[a + 1] -= dy;
              pos[a + 2] -= dz;
              pos[b] += dx;
              pos[b + 1] += dy;
              pos[b + 2] += dz;
            }
          }
        }
      }
    }
  }

  /**
   * Counting-sort the particles by spatial-hash cell, carrying every
   * per-particle array along. Afterwards cell c holds particles
   * firstCellParticle[c] to firstCellParticle[c + 1] − 1.
   */
  private sortByCell(): void {
    const { pos, pNum, pInvSpacing, numCellParticles, firstCellParticle, cellParticleIds } = this;
    const n = this.numParticles;
    const pCells = pNum * pNum * pNum;
    const cellOf = (i: number) => {
      const xi = clamp(Math.floor(pos[3 * i] * pInvSpacing), 0, pNum - 1);
      const yi = clamp(Math.floor(pos[3 * i + 1] * pInvSpacing), 0, pNum - 1);
      const zi = clamp(Math.floor(pos[3 * i + 2] * pInvSpacing), 0, pNum - 1);
      return (xi * pNum + yi) * pNum + zi;
    };

    numCellParticles.fill(0);
    for (let i = 0; i < n; i++) numCellParticles[cellOf(i)]++;
    let first = 0;
    for (let c = 0; c < pCells; c++) {
      firstCellParticle[c] = first;
      first += numCellParticles[c];
    }
    firstCellParticle[pCells] = first;
    // cellParticleIds[i] = where particle i goes; stable within a cell.
    for (let i = 0; i < n; i++) {
      const c = cellOf(i);
      cellParticleIds[i] = firstCellParticle[c] + --numCellParticles[c];
    }

    const move3 = (a: Float32Array) => {
      const t = this.scratch3;
      for (let i = 0; i < n; i++) {
        const d = 3 * cellParticleIds[i];
        t[d] = a[3 * i];
        t[d + 1] = a[3 * i + 1];
        t[d + 2] = a[3 * i + 2];
      }
      a.set(t.subarray(0, 3 * n));
    };
    const move1 = (a: Float32Array) => {
      const t = this.scratch1;
      for (let i = 0; i < n; i++) t[cellParticleIds[i]] = a[i];
      a.set(t.subarray(0, n));
    };
    move3(this.pos);
    move3(this.vel);
    move3(this.prevPos);
    move3(this.startVel);
    move1(this.displaySpeed);
    move1(this.seed);
  }

  /** Mark each cell solid, fluid (holds a particle) or air. */
  markCells(): void {
    const { numX, numY, numZ, invH, pos, s, cellType } = this;
    for (let c = 0; c < this.numCells; c++) cellType[c] = s[c] === 0 ? SOLID : AIR;
    for (let i = 0; i < this.numParticles; i++) {
      const xi = clamp(Math.floor(pos[3 * i] * invH), 0, numX - 1);
      const yi = clamp(Math.floor(pos[3 * i + 1] * invH), 0, numY - 1);
      const zi = clamp(Math.floor(pos[3 * i + 2] * invH), 0, numZ - 1);
      const c = (xi * numY + yi) * numZ + zi;
      if (cellType[c] === AIR) cellType[c] = FLUID;
    }
  }

  /** Splat particle velocities onto the grid faces. */
  particlesToGrid(): void {
    this.prevU.set(this.u);
    this.prevV.set(this.v);
    this.prevW.set(this.w);
    this.du.fill(0);
    this.dv.fill(0);
    this.dw.fill(0);
    this.u.fill(0);
    this.v.fill(0);
    this.w.fill(0);
    this.markCells();
    this.transfer(true, 0);

    // Faces next to solid cells keep their (zero) obstacle velocity.
    const { numX, numY, numZ, cellType, u, v, w, prevU, prevV, prevW } = this;
    const nYZ = numY * numZ;
    for (let i = 0; i < numX; i++) {
      for (let j = 0; j < numY; j++) {
        for (let k = 0; k < numZ; k++) {
          const c = (i * numY + j) * numZ + k;
          const solid = cellType[c] === SOLID;
          if (solid || (i > 0 && cellType[c - nYZ] === SOLID)) u[c] = prevU[c];
          if (solid || (j > 0 && cellType[c - numZ] === SOLID)) v[c] = prevV[c];
          if (solid || (k > 0 && cellType[c - 1] === SOLID)) w[c] = prevW[c];
        }
      }
    }
  }

  /** Update particle velocities from the grid, blending FLIP (the change) and PIC (the value). */
  gridToParticles(flipRatio: number): void {
    this.transfer(false, flipRatio);
  }

  private transfer(toGrid: boolean, flipRatio: number): void {
    const { numX, numY, numZ, h, invH, pos, vel, cellType } = this;
    const h2 = 0.5 * h;
    const nYZ = numY * numZ;
    for (let comp = 0; comp < 3; comp++) {
      const dx = comp === 0 ? 0 : h2;
      const dy = comp === 1 ? 0 : h2;
      const dz = comp === 2 ? 0 : h2;
      const f = comp === 0 ? this.u : comp === 1 ? this.v : this.w;
      const prevF = comp === 0 ? this.prevU : comp === 1 ? this.prevV : this.prevW;
      const d = comp === 0 ? this.du : comp === 1 ? this.dv : this.dw;
      const offset = comp === 0 ? nYZ : comp === 1 ? numZ : 1;
      // A face is valid if either cell next to it is not air.
      const ok = (c: number) => (cellType[c] !== AIR || cellType[c - offset] !== AIR ? 1 : 0);

      for (let i = 0; i < this.numParticles; i++) {
        const a = 3 * i;
        const x = clamp(pos[a], h, (numX - 1) * h);
        const y = clamp(pos[a + 1], h, (numY - 1) * h);
        const z = clamp(pos[a + 2], h, (numZ - 1) * h);
        const x0 = Math.min(Math.floor((x - dx) * invH), numX - 2);
        const tx = (x - dx - x0 * h) * invH;
        const x1 = Math.min(x0 + 1, numX - 2);
        const y0 = Math.min(Math.floor((y - dy) * invH), numY - 2);
        const ty = (y - dy - y0 * h) * invH;
        const y1 = Math.min(y0 + 1, numY - 2);
        const z0 = Math.min(Math.floor((z - dz) * invH), numZ - 2);
        const tz = (z - dz - z0 * h) * invH;
        const z1 = Math.min(z0 + 1, numZ - 2);
        const sx = 1 - tx;
        const sy = 1 - ty;
        const sz = 1 - tz;

        // The eight surrounding samples and their trilinear weights.
        const c000 = (x0 * numY + y0) * numZ + z0;
        const c100 = (x1 * numY + y0) * numZ + z0;
        const c010 = (x0 * numY + y1) * numZ + z0;
        const c110 = (x1 * numY + y1) * numZ + z0;
        const c001 = c000 - z0 + z1;
        const c101 = c100 - z0 + z1;
        const c011 = c010 - z0 + z1;
        const c111 = c110 - z0 + z1;
        const w000 = sx * sy * sz;
        const w100 = tx * sy * sz;
        const w010 = sx * ty * sz;
        const w110 = tx * ty * sz;
        const w001 = sx * sy * tz;
        const w101 = tx * sy * tz;
        const w011 = sx * ty * tz;
        const w111 = tx * ty * tz;

        if (toGrid) {
          const pv = vel[a + comp];
          f[c000] += pv * w000;
          d[c000] += w000;
          f[c100] += pv * w100;
          d[c100] += w100;
          f[c010] += pv * w010;
          d[c010] += w010;
          f[c110] += pv * w110;
          d[c110] += w110;
          f[c001] += pv * w001;
          d[c001] += w001;
          f[c101] += pv * w101;
          d[c101] += w101;
          f[c011] += pv * w011;
          d[c011] += w011;
          f[c111] += pv * w111;
          d[c111] += w111;
        } else {
          const v000 = ok(c000) * w000;
          const v100 = ok(c100) * w100;
          const v010 = ok(c010) * w010;
          const v110 = ok(c110) * w110;
          const v001 = ok(c001) * w001;
          const v101 = ok(c101) * w101;
          const v011 = ok(c011) * w011;
          const v111 = ok(c111) * w111;
          const wsum = v000 + v100 + v010 + v110 + v001 + v101 + v011 + v111;
          if (wsum > 0) {
            const pic =
              (v000 * f[c000] +
                v100 * f[c100] +
                v010 * f[c010] +
                v110 * f[c110] +
                v001 * f[c001] +
                v101 * f[c101] +
                v011 * f[c011] +
                v111 * f[c111]) /
              wsum;
            const corr =
              (v000 * (f[c000] - prevF[c000]) +
                v100 * (f[c100] - prevF[c100]) +
                v010 * (f[c010] - prevF[c010]) +
                v110 * (f[c110] - prevF[c110]) +
                v001 * (f[c001] - prevF[c001]) +
                v101 * (f[c101] - prevF[c101]) +
                v011 * (f[c011] - prevF[c011]) +
                v111 * (f[c111] - prevF[c111])) /
              wsum;
            const flip = vel[a + comp] + corr;
            vel[a + comp] = (1 - flipRatio) * pic + flipRatio * flip;
          }
        }
      }

      if (toGrid) {
        for (let c = 0; c < f.length; c++) if (d[c] > 0) f[c] /= d[c];
      }
    }
  }

  /** Particle count per cell (trilinear, at cell centers), used to fight volume drift. */
  updateDensity(): void {
    const { numX, numY, numZ, h, invH, pos, density } = this;
    const h2 = 0.5 * h;
    density.fill(0);
    for (let i = 0; i < this.numParticles; i++) {
      const a = 3 * i;
      const x = clamp(pos[a], h, (numX - 1) * h);
      const y = clamp(pos[a + 1], h, (numY - 1) * h);
      const z = clamp(pos[a + 2], h, (numZ - 1) * h);
      const x0 = Math.floor((x - h2) * invH);
      const tx = (x - h2 - x0 * h) * invH;
      const x1 = Math.min(x0 + 1, numX - 2);
      const y0 = Math.floor((y - h2) * invH);
      const ty = (y - h2 - y0 * h) * invH;
      const y1 = Math.min(y0 + 1, numY - 2);
      const z0 = Math.floor((z - h2) * invH);
      const tz = (z - h2 - z0 * h) * invH;
      const z1 = Math.min(z0 + 1, numZ - 2);
      const sx = 1 - tx;
      const sy = 1 - ty;
      const sz = 1 - tz;
      density[(x0 * numY + y0) * numZ + z0] += sx * sy * sz;
      density[(x1 * numY + y0) * numZ + z0] += tx * sy * sz;
      density[(x0 * numY + y1) * numZ + z0] += sx * ty * sz;
      density[(x1 * numY + y1) * numZ + z0] += tx * ty * sz;
      density[(x0 * numY + y0) * numZ + z1] += sx * sy * tz;
      density[(x1 * numY + y0) * numZ + z1] += tx * sy * tz;
      density[(x0 * numY + y1) * numZ + z1] += sx * ty * tz;
      density[(x1 * numY + y1) * numZ + z1] += tx * ty * tz;
    }
  }

  /**
   * Red-black Gauss–Seidel pressure projection: make every fluid cell
   * divergence-free. Cells with i + j + k even are updated first, then odd, so
   * the result doesn't depend on loop order (and would parallelize on a GPU).
   */
  solvePressure(iterations: number, dt: number, overRelaxation: number, compensateDrift: boolean): void {
    const { numX, numY, numZ, u, v, w, s, p, cellType, density, redCells, blackCells } = this;
    const nYZ = numY * numZ;
    p.fill(0);
    this.prevU.set(u);
    this.prevV.set(v);
    this.prevW.set(w);

    // Only fluid cells are solved, so list them once instead of scanning the grid every iteration.
    let red = 0;
    let black = 0;
    for (let i = 1; i < numX - 1; i++) {
      for (let j = 1; j < numY - 1; j++) {
        for (let k = 1; k < numZ - 1; k++) {
          const c = (i * numY + j) * numZ + k;
          if (cellType[c] !== FLUID) continue;
          if (s[c - nYZ] + s[c + nYZ] + s[c - numZ] + s[c + numZ] + s[c - 1] + s[c + 1] === 0) continue;
          if ((i + j + k) % 2 === 0) redCells[red++] = c;
          else blackCells[black++] = c;
        }
      }
    }

    const cp = (1000 * this.h) / dt;
    const rest = compensateDrift ? this.restDensity : 0;
    const sweep = (cells: Int32Array, count: number) => {
      for (let q = 0; q < count; q++) {
        const c = cells[q];
        const sx0 = s[c - nYZ];
        const sx1 = s[c + nYZ];
        const sy0 = s[c - numZ];
        const sy1 = s[c + numZ];
        const sz0 = s[c - 1];
        const sz1 = s[c + 1];
        let div = u[c + nYZ] - u[c] + v[c + numZ] - v[c] + w[c + 1] - w[c];
        if (rest > 0) {
          const compression = density[c] - rest;
          if (compression > 0) div -= compression;
        }
        const pp = (-div / (sx0 + sx1 + sy0 + sy1 + sz0 + sz1)) * overRelaxation;
        p[c] += cp * pp;
        u[c] -= sx0 * pp;
        u[c + nYZ] += sx1 * pp;
        v[c] -= sy0 * pp;
        v[c + numZ] += sy1 * pp;
        w[c] -= sz0 * pp;
        w[c + 1] += sz1 * pp;
      }
    };
    for (let iter = 0; iter < iterations; iter++) {
      sweep(redCells, red);
      sweep(blackCells, black);
    }
  }

  /** Largest divergence (1/s) over fluid cells the solver works on. */
  maxDivergence(): number {
    const { numX, numY, numZ, u, v, w, cellType, s } = this;
    const nYZ = numY * numZ;
    let max = 0;
    for (let i = 1; i < numX - 1; i++) {
      for (let j = 1; j < numY - 1; j++) {
        for (let k = 1; k < numZ - 1; k++) {
          const c = (i * numY + j) * numZ + k;
          if (cellType[c] !== FLUID) continue;
          if (s[c - nYZ] + s[c + nYZ] + s[c - numZ] + s[c + numZ] + s[c - 1] + s[c + 1] === 0) continue;
          const div = Math.abs(u[c + nYZ] - u[c] + v[c + numZ] - v[c] + w[c + 1] - w[c]) * this.invH;
          if (div > max) max = div;
        }
      }
    }
    return max;
  }

  /** Average density of fluid cells for a freshly packed block of water. */
  private measureRestDensity(): number {
    const { h } = this;
    const e = Math.min(8, this.numX - 2) * h;
    this.fillBox(h, h, h, h + e, h + e, h + e);
    this.markCells();
    this.updateDensity();
    let sum = 0;
    let count = 0;
    // Interior cells only: cells on the block's surface are partly empty.
    for (let i = 2; i < 8; i++) {
      for (let j = 2; j < 8; j++) {
        for (let k = 2; k < 8; k++) {
          const c = this.index(i, j, k);
          if (this.cellType[c] === FLUID) {
            sum += this.density[c];
            count++;
          }
        }
      }
    }
    this.numParticles = 0;
    return count > 0 ? sum / count : 0;
  }
}
