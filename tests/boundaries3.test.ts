import { describe, expect, it } from 'vitest';
import { collideParticles, entryFace3, INSIDE, NONE, X0, Y1, Z1 } from '../src/fluid/boundaries3';
import { closedTank, particlesInsideBoxes, still, stepFluid } from './helpers';

describe('entryFace3', () => {
  const b0 = [0, 0, 0];
  const b1 = [1, 1, 1];
  it('finds the face a path enters through', () => {
    expect(entryFace3([-1, 0.5, 0.5], [0.5, 0.5, 0.5], b0, b1)).toBe(X0);
    expect(entryFace3([0.5, 2, 0.5], [0.5, 0.5, 0.5], b0, b1)).toBe(Y1);
    expect(entryFace3([0.5, 0.5, 3], [0.5, 0.5, 0.5], b0, b1)).toBe(Z1);
  });
  it('catches a path that passes straight through', () => {
    expect(entryFace3([-1, 0.5, 0.5], [2, 0.5, 0.5], b0, b1)).toBe(X0);
  });
  it('tells inside from a miss', () => {
    expect(entryFace3([0.4, 0.5, 0.5], [0.6, 0.5, 0.5], b0, b1)).toBe(INSIDE);
    expect(entryFace3([-1, 2, 0.5], [-0.5, 2, 0.5], b0, b1)).toBe(NONE);
  });
});

describe('collisions', () => {
  it('pushes water out of a box dropped into it', () => {
    const f = closedTank();
    const h = f.h;
    f.fillBox(h, h, h, f.size - h, 0.3, f.size - h);
    f.setBoxes([{ x0: 0.2, y0: h, z0: 0.2, x1: 0.4, y1: 0.35, z1: 0.4 }]);
    stepFluid(f, 1 / 60, still(f));
    expect(particlesInsideBoxes(f)).toBe(0);
  });

  it('never lets fast water through a thin wall or out of the tank', () => {
    const f = closedTank();
    const h = f.h;
    f.setBoxes([{ x0: 0.3, y0: h, z0: h, x1: 0.35, y1: f.size - h, z1: f.size - h }]);
    f.fillBox(h, h, h, 0.25, 0.3, f.size - h);
    for (let i = 0; i < f.numParticles; i++) f.vel[3 * i] = 8;
    for (let k = 0; k < 30; k++) stepFluid(f, 1 / 60, still(f, [9.81 * 2, -9.81, 0]));
    for (let i = 0; i < f.numParticles; i++) {
      expect(f.pos[3 * i]).toBeLessThan(0.3);
      for (let a = 0; a < 3; a++) {
        expect(f.pos[3 * i + a]).toBeGreaterThan(h);
        expect(f.pos[3 * i + a]).toBeLessThan(f.size - h);
      }
    }
  });

  it('keeps water resting against the foot of a stone beside it', () => {
    // A particle on the floor, touching a stone, that gravity dipped just below
    // the floor this step. It used to be thrown out through the stone's top.
    const f = closedTank();
    const h = f.h;
    const r = f.r;
    f.setBoxes([{ x0: 0.2, y0: h, z0: 0.2, x1: 0.4, y1: 0.4, z1: 0.4 }]);
    f.addParticle(0.2 - r + 0.0005, h + r + 0.001, 0.3);
    f.beginStep();
    f.pos[1] = h + r - 0.008;
    collideParticles(f);
    expect(f.pos[0]).toBeCloseTo(0.2 - r, 4);
    expect(f.pos[1]).toBeCloseTo(h + r, 4);
  });
});
