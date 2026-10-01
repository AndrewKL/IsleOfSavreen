import { describe, expect, it } from 'vitest';
import { SolidField, type Vec3 } from '../src/fluid/sdf';

describe('SolidField', () => {
  // A sphere of radius 0.1 at the center of a 0.4 m region, baked at 1 cm.
  const c: Vec3 = [0.2, 0.2, 0.2];
  const R = 0.1;
  const field = SolidField.bake((p) => Math.hypot(p[0] - c[0], p[1] - c[1], p[2] - c[2]) < R, [0.1, 0.1, 0.1], [0.3, 0.3, 0.3], 0.01, 0.05);
  const exact = (p: Vec3) => Math.hypot(p[0] - c[0], p[1] - c[1], p[2] - c[2]) - R;

  it('gives the signed distance near the surface within half a voxel', () => {
    // Near the surface is where collisions read it.
    for (const p of [
      [0.33, 0.2, 0.2],
      [0.2, 0.27, 0.23],
      [0.15, 0.16, 0.31],
      [0.28, 0.12, 0.2],
      [0.2, 0.2, 0.295],
    ] as Vec3[]) {
      expect(Math.abs(exact(p))).toBeLessThan(0.04);
      expect(Math.abs(field.sample(...p) - exact(p))).toBeLessThan(0.005);
    }
  });

  it('has the right sign deep inside and far outside', () => {
    expect(field.sample(0.2, 0.2, 0.2)).toBeLessThan(-0.08);
    expect(field.sample(0.36, 0.36, 0.36)).toBeGreaterThan(0.1);
  });

  it('points its normal outward from the surface', () => {
    const n: Vec3 = [0, 0, 0];
    field.normal(0.29, 0.2, 0.2, n);
    expect(n[0]).toBeGreaterThan(0.95);
    field.normal(0.2, 0.11, 0.2, n);
    expect(n[1]).toBeLessThan(-0.95);
  });

  it('reads as far away outside the baked region', () => {
    expect(field.sample(0.9, 0.9, 0.9)).toBeGreaterThan(1);
  });
});
