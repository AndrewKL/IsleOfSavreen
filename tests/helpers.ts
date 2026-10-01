import { CONFIG } from '../src/config';
import { collideParticles } from '../src/fluid/boundaries3';
import { FlipFluid3, type BodyForce } from '../src/fluid/flip3';

/** A small sealed tank. */
export function closedTank(size = 0.6): FlipFluid3 {
  const h = CONFIG.grid.cellSize;
  return new FlipFluid3({
    size,
    cellSize: h,
    particleRadius: CONFIG.particles.radiusFactor * h,
    maxParticles: 20000,
  });
}

/** Plain gravity in a tank that isn't moving. */
export function still(f: FlipFluid3, g: [number, number, number] = [0, CONFIG.sim.gravity, 0]): BodyForce {
  const c = f.size / 2;
  return { g, omega: [0, 0, 0], alpha: [0, 0, 0], center: [c, c, c] };
}

/** One simulation step with the given body force. */
export function stepFluid(f: FlipFluid3, dt: number, force: BodyForce): void {
  const s = CONFIG.sim;
  f.beginStep();
  f.integrate(dt, force);
  f.pushApart(s.separationIters);
  collideParticles(f);
  f.particlesToGrid();
  f.updateDensity();
  f.solvePressure(s.pressureIters, dt, s.overRelaxation, s.compensateDrift);
  f.gridToParticles(s.flipRatio);
}

/** Mean speed from how far particles actually moved during the last step. */
export function meanSpeed(f: FlipFluid3, dt: number): number {
  let sum = 0;
  for (let i = 0; i < f.numParticles; i++) {
    const a = 3 * i;
    sum += Math.hypot(f.pos[a] - f.prevPos[a], f.pos[a + 1] - f.prevPos[a + 1], f.pos[a + 2] - f.prevPos[a + 2]) / dt;
  }
  return f.numParticles ? sum / f.numParticles : 0;
}

/** Mean of one coordinate (0 = x, 1 = y, 2 = z) over all particles. */
export function meanCoord(f: FlipFluid3, axis: number): number {
  let sum = 0;
  for (let i = 0; i < f.numParticles; i++) sum += f.pos[3 * i + axis];
  return sum / f.numParticles;
}

/** The given quantile of one coordinate over all particles. */
export function quantileCoord(f: FlipFluid3, axis: number, q: number): number {
  const xs = Array.from({ length: f.numParticles }, (_, i) => f.pos[3 * i + axis]).sort((a, b) => a - b);
  return xs[Math.min(xs.length - 1, Math.floor(q * xs.length))];
}

/** Particles whose centers are strictly inside any of the fluid's boxes. */
export function particlesInsideBoxes(f: FlipFluid3): number {
  let n = 0;
  for (let i = 0; i < f.numParticles; i++) {
    const [x, y, z] = [f.pos[3 * i], f.pos[3 * i + 1], f.pos[3 * i + 2]];
    for (const b of f.boxes) if (x > b.x0 && x < b.x1 && y > b.y0 && y < b.y1 && z > b.z0 && z < b.z1) n++;
  }
  return n;
}

/**
 * Height of the water surface along a line of columns: for each column of
 * particles binned by `axis` (0 = x, 2 = z), the 90th-percentile height.
 * Returns [column center, surface height] pairs for columns holding water.
 */
export function surfaceProfile(f: FlipFluid3, axis: 0 | 2, bins: number): [number, number][] {
  const h = f.h;
  const lo = h;
  const hi = f.size - h;
  const cols: number[][] = Array.from({ length: bins }, () => []);
  for (let i = 0; i < f.numParticles; i++) {
    const t = (f.pos[3 * i + axis] - lo) / (hi - lo);
    cols[Math.min(bins - 1, Math.max(0, Math.floor(t * bins)))].push(f.pos[3 * i + 1]);
  }
  const out: [number, number][] = [];
  cols.forEach((ys, k) => {
    if (ys.length < 10) return;
    ys.sort((a, b) => a - b);
    out.push([lo + ((k + 0.5) / bins) * (hi - lo), ys[Math.floor(0.9 * ys.length)]]);
  });
  return out;
}

/** Least-squares slope of y against x. */
export function slope(points: [number, number][]): number {
  const n = points.length;
  const mx = points.reduce((s, p) => s + p[0], 0) / n;
  const my = points.reduce((s, p) => s + p[1], 0) / n;
  let num = 0;
  let den = 0;
  for (const [x, y] of points) {
    num += (x - mx) * (y - my);
    den += (x - mx) ** 2;
  }
  return num / den;
}

/** Whether two boxes overlap (touching faces don't count). */
export function overlaps3(
  a: { x0: number; y0: number; z0: number; x1: number; y1: number; z1: number },
  b: { x0: number; y0: number; z0: number; x1: number; y1: number; z1: number },
): boolean {
  return a.x0 < b.x1 && b.x0 < a.x1 && a.y0 < b.y1 && b.y0 < a.y1 && a.z0 < b.z1 && b.z0 < a.z1;
}
