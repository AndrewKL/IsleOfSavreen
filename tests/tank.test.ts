import { describe, expect, it } from 'vitest';
import { closedTank, meanSpeed, quantileCoord, slope, still, stepFluid, surfaceProfile } from './helpers';

// Physics with known answers for a tank that moves.
describe('moving tank', () => {
  const g = 9.81;
  const dt = 1 / 120;

  it('tilts its surface to atan(a / g) when accelerating sideways', () => {
    const f = closedTank();
    const h = f.h;
    f.fillBox(h, h, h, f.size - h, 0.25, f.size - h);
    const a = 3;
    // The tank accelerates toward +x, so the water feels a push toward −x.
    const force = still(f, [-a, -g, 0]);
    for (let k = 0; k < 120 * 3; k++) stepFluid(f, dt, force);
    const profile = surfaceProfile(f, 0, 8).slice(1, -1);
    const angle = Math.atan(-slope(profile)) * (180 / Math.PI);
    expect(angle).toBeGreaterThan(Math.atan(a / g) * (180 / Math.PI) - 4);
    expect(angle).toBeLessThan(Math.atan(a / g) * (180 / Math.PI) + 4);
  });

  it('settles against the wall that is now the floor when turned 90°', () => {
    const f = closedTank();
    const h = f.h;
    f.fillBox(h, h, h, f.size - h, 0.2, f.size - h);
    const count = f.numParticles;
    const depth = 0.2 - h;
    // Turned so the cube's −x wall faces down.
    const force = still(f, [-g, 0, 0]);
    for (let k = 0; k < 120 * 3; k++) stepFluid(f, dt, force);
    expect(f.numParticles).toBe(count);
    expect(meanSpeed(f, dt)).toBeLessThan(0.1);
    // Nearly all the water lies within its original depth (plus a cell) of the new floor.
    expect(quantileCoord(f, 0, 0.95)).toBeLessThan(h + depth + h);
  });

  it('rises toward the walls when spinning steadily', () => {
    const f = closedTank();
    const h = f.h;
    f.fillBox(h, h, h, f.size - h, 0.2, f.size - h);
    const c = f.size / 2;
    const omega = 6;
    // Water already turning with the tank is at rest in its frame; only the centrifugal force acts.
    const force = { g: [0, -g, 0] as [number, number, number], omega: [0, omega, 0] as [number, number, number], alpha: [0, 0, 0] as [number, number, number], center: [c, c, c] as [number, number, number] };
    for (let k = 0; k < 120 * 3; k++) stepFluid(f, dt, force);
    // Surface height near the center and near the walls, by distance from the spin axis.
    const inner: number[] = [];
    const outer: number[] = [];
    for (let i = 0; i < f.numParticles; i++) {
      const r = Math.hypot(f.pos[3 * i] - c, f.pos[3 * i + 2] - c);
      if (r < 0.08) inner.push(f.pos[3 * i + 1]);
      else if (r > 0.18 && r < 0.22) outer.push(f.pos[3 * i + 1]);
    }
    const top = (ys: number[]) => ys.sort((a, b) => a - b)[Math.floor(0.9 * ys.length)];
    // A paraboloid: ω²(r₁² − r₀²) / 2g ≈ 0.07 m between r ≈ 0.05 and r ≈ 0.2.
    const rise = top(outer) - top(inner);
    expect(rise).toBeGreaterThan(0.035);
    expect(rise).toBeLessThan(0.12);
  });
});
