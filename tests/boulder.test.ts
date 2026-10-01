import { describe, expect, it } from 'vitest';
import { Boulder, type Vec3 } from '../src/boulder';
import { CONFIG } from '../src/config';
import { WaterSim3 } from '../src/fluid/sim3';

const box = { x0: 0.1, y0: 0.05, z0: 0.2, x1: 0.4, y1: 0.45, z1: 0.45 };

/** Evenly spread unit directions (a Fibonacci sphere). */
function directions(n: number): Vec3[] {
  const out: Vec3[] = [];
  for (let i = 0; i < n; i++) {
    const y = 1 - (2 * (i + 0.5)) / n;
    const r = Math.sqrt(1 - y * y);
    const t = i * Math.PI * (3 - Math.sqrt(5));
    out.push([r * Math.cos(t), y, r * Math.sin(t)]);
  }
  return out;
}

describe('Boulder', () => {
  it('fits its box, for many seeds', () => {
    for (let seed = 1; seed <= 20; seed++) {
      const b = new Boulder(box, seed);
      for (const d of directions(400)) {
        const p = b.surface(d);
        expect(p[0]).toBeGreaterThanOrEqual(box.x0 - 1e-9);
        expect(p[0]).toBeLessThanOrEqual(box.x1 + 1e-9);
        expect(p[1]).toBeGreaterThanOrEqual(box.y0 - 1e-9);
        expect(p[1]).toBeLessThanOrEqual(box.y1 + 1e-9);
        expect(p[2]).toBeGreaterThanOrEqual(box.z0 - 1e-9);
        expect(p[2]).toBeLessThanOrEqual(box.z1 + 1e-9);
      }
    }
  });

  it('sits flat on the floor of its box', () => {
    const b = new Boulder(box, 5);
    expect(b.surface([0, -1, 0])[1]).toBeCloseTo(box.y0, 9);
    // A broad foot: directions a little way out from straight down reach the floor too.
    for (const [x, z] of [[0.12, 0], [0, 0.12], [-0.09, 0.09]]) {
      const len = Math.hypot(x, 1, z);
      expect(b.surface([x / len, -1 / len, z / len])[1]).toBeCloseTo(box.y0, 9);
    }
  });

  it('is inside just within its surface and outside just beyond it', () => {
    const b = new Boulder(box, 9);
    const [cx, cy, cz] = b.center;
    for (const d of directions(200)) {
      const p = b.surface(d);
      const at = (k: number): Vec3 => [cx + (p[0] - cx) * k, cy + (p[1] - cy) * k, cz + (p[2] - cz) * k];
      expect(b.inside(at(0.97))).toBe(true);
      expect(b.inside(at(1.03))).toBe(false);
    }
  });

  it('makes the same rock from the same seed, and a different one from another', () => {
    const d: Vec3 = [0.6, 0.48, 0.64];
    expect(new Boulder(box, 3).surface(d)).toEqual(new Boulder(box, 3).surface(d));
    expect(new Boulder(box, 3).surface(d)).not.toEqual(new Boulder(box, 4).surface(d));
  });

  it('keeps the water out of the boulders in the tank while it sloshes', () => {
    const sim = new WaterSim3(CONFIG);
    const f = sim.fluid;
    const rocks = sim.getBoxes().map((b) => Boulder.fromBox(b));
    let inside = 0;
    for (let k = 0; k < 180; k++) {
      sim.step(1 / 60);
      for (let i = 0; i < f.numParticles; i++) {
        const p: Vec3 = [f.pos[3 * i], f.pos[3 * i + 1], f.pos[3 * i + 2]];
        for (const r of rocks) if (r.inside(p)) inside++;
      }
    }
    expect(inside).toBe(0);
  }, 30000);
});
