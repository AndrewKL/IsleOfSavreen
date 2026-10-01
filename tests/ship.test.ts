import { describe, expect, it } from 'vitest';
import { CONFIG } from '../src/config';
import { overlaps3 } from './helpers';
import { WaterSim3 } from '../src/fluid/sim3';
import { HULL, hullPoint, insideShip, shipBounds, toCube, toShip } from '../src/ship';

describe('wrecked ship', () => {
  const h = CONFIG.grid.cellSize;
  const floor = h;
  const waterline = floor + CONFIG.water.depth;

  it('fits inside the tank, on the floor', () => {
    const [lo, hi] = shipBounds();
    for (let k = 0; k < 3; k++) {
      expect(lo[k]).toBeGreaterThanOrEqual(h);
      expect(hi[k]).toBeLessThanOrEqual(CONFIG.cube.size - h);
    }
    expect(lo[1]).toBeCloseTo(floor, 2);
  });

  it('lies bow-up: bow clear of the still water, stern below it', () => {
    // The foot of the stem, the lowest point of the bow.
    expect(toCube(hullPoint(1, 0, 0))[1]).toBeGreaterThan(waterline);
    // The stern's deck edge is awash.
    expect(toCube(hullPoint(0, 1, 1))[1]).toBeLessThan(waterline);
  });

  it('has stones that fit the tank, stand on its floor and do not overlap', () => {
    const stones = CONFIG.stones.defaults;
    for (const b of stones) {
      expect(b.y0).toBeCloseTo(floor);
      for (const [lo, hi] of [[b.x0, b.x1], [b.z0, b.z1]]) {
        expect(lo).toBeGreaterThanOrEqual(h);
        expect(hi).toBeLessThanOrEqual(CONFIG.cube.size - h);
      }
    }
    for (let i = 0; i < stones.length; i++) for (let j = i + 1; j < stones.length; j++) expect(overlaps3(stones[i], stones[j])).toBe(false);
  });

  it('keeps clear of the stones', () => {
    for (const b of CONFIG.stones.defaults) {
      for (let i = 0; i <= 6; i++)
        for (let j = 0; j <= 6; j++)
          for (let k = 0; k <= 6; k++) {
            const p: [number, number, number] = [b.x0 + ((b.x1 - b.x0) * i) / 6, b.y0 + ((b.y1 - b.y0) * j) / 6, b.z0 + ((b.z1 - b.z0) * k) / 6];
            expect(insideShip(p)).toBe(false);
          }
    }
  });

  it('collides with the same shape it draws', () => {
    for (const t of [0.1, 0.4, 0.7, 0.9]) {
      for (const s of [0.4, 0.8]) {
        const [x, y, z] = hullPoint(t, s, 1);
        // A little inside the drawn hull is inside; a little outside is not.
        expect(insideShip(toCube([x, y, z * 0.85]))).toBe(true);
        expect(insideShip(toCube([x, y, z * 1.15 + 0.005]))).toBe(false);
      }
    }
    // toShip undoes toCube.
    const p = toShip(toCube([0.3, 0.05, -0.04]));
    expect(p[0]).toBeCloseTo(0.3);
    expect(p[1]).toBeCloseTo(0.05);
    expect(p[2]).toBeCloseTo(-0.04);
    expect(HULL.pitch).toBeGreaterThan(0);
  });

  it('keeps the water out of the hull and houses while it sloshes', () => {
    const sim = new WaterSim3(CONFIG);
    const f = sim.fluid;
    let inside = 0;
    for (let k = 0; k < 180; k++) {
      sim.step(1 / 60);
      for (let i = 0; i < f.numParticles; i++) if (insideShip([f.pos[3 * i], f.pos[3 * i + 1], f.pos[3 * i + 2]])) inside++;
    }
    expect(inside).toBe(0);
  }, 30000);
});
