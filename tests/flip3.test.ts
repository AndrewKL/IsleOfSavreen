import { describe, expect, it } from 'vitest';
import { closedTank, meanCoord, meanSpeed, still, stepFluid } from './helpers';

describe('FlipFluid3', () => {
  it('makes fluid cells divergence-free', () => {
    const f = closedTank();
    const h = f.h;
    f.fillBox(h, h, h, 0.4, 0.3, 0.4);
    // Random velocities everywhere.
    for (let i = 0; i < f.numParticles; i++) {
      f.vel[3 * i] = Math.sin(i * 12.9898) * 2;
      f.vel[3 * i + 1] = Math.cos(i * 78.233) * 2;
      f.vel[3 * i + 2] = Math.sin(i * 39.425) * 2;
    }
    f.particlesToGrid();
    const before = f.maxDivergence();
    f.solvePressure(400, 1 / 60, 1.8, false);
    expect(before).toBeGreaterThan(10);
    expect(f.maxDivergence()).toBeLessThan(1e-2);
  });

  it('keeps a still pool still and keeps its volume', () => {
    const f = closedTank();
    const h = f.h;
    f.fillBox(h, h, h, f.size - h, 0.25, f.size - h);
    const count = f.numParticles;
    // A pool that lost volume (compressed) would sink, so track its center of mass.
    const yBefore = meanCoord(f, 1);
    const dt = 1 / 120;
    for (let k = 0; k < 120 * 3; k++) stepFluid(f, dt, still(f));
    expect(f.numParticles).toBe(count);
    expect(meanSpeed(f, dt)).toBeLessThan(0.05);
    expect(Math.abs(meanCoord(f, 1) / yBefore - 1)).toBeLessThan(0.05);
  });

  it('keeps a centered splash symmetric', () => {
    const f = closedTank();
    const c = f.size / 2;
    f.fillBox(c - 0.1, 0.2, c - 0.1, c + 0.1, 0.45, c + 0.1);
    for (let k = 0; k < 60; k++) stepFluid(f, 1 / 60, still(f));
    // Mixing up the axes (the most likely bug in the 3D port) shows up as the water drifting off center.
    expect(Math.abs(meanCoord(f, 0) - c)).toBeLessThan(0.01);
    expect(Math.abs(meanCoord(f, 2) - c)).toBeLessThan(0.01);
  });

  it('fills around boxes, not inside them', () => {
    const f = closedTank();
    const h = f.h;
    f.setBoxes([{ x0: 0.2, y0: h, z0: 0.2, x1: 0.4, y1: 0.4, z1: 0.4 }]);
    f.fillBox(h, h, h, f.size - h, 0.3, f.size - h);
    for (let i = 0; i < f.numParticles; i++) {
      const [x, y, z] = [f.pos[3 * i], f.pos[3 * i + 1], f.pos[3 * i + 2]];
      expect(x > 0.2 && x < 0.4 && y < 0.4 && z > 0.2 && z < 0.4).toBe(false);
    }
  });
});
