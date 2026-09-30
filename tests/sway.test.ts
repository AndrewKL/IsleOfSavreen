import { describe, expect, it } from 'vitest';
import { CONFIG } from '../src/config';
import { WaterSim3 } from '../src/fluid/sim3';
import { Sway } from '../src/sway';

const cfg = CONFIG.sway;
const home = CONFIG.motion.homeHeight;

describe('Sway', () => {
  it('swings from far left to far right and back once per period', () => {
    const s = new Sway(cfg, home);
    expect(s.position()[0]).toBeCloseTo(0);
    s.advance(cfg.period / 4);
    expect(s.position()[0]).toBeCloseTo(cfg.reach);
    s.advance(cfg.period / 2);
    expect(s.position()[0]).toBeCloseTo(-cfg.reach);
    s.advance(cfg.period / 4);
    expect(s.position()[0]).toBeCloseTo(0, 6);
  });

  it('pulls toward the source with the configured strength', () => {
    const s = new Sway(cfg, home);
    s.advance(cfg.period / 4); // far right
    const pull = s.pull([0, home, 0]);
    expect(Math.hypot(...pull)).toBeCloseTo(cfg.strength);
    expect(pull[0]).toBeGreaterThan(0.6 * cfg.strength);
  });

  it('fades in and out instead of switching abruptly', () => {
    const s = new Sway({ ...cfg, enabled: false }, home);
    expect(Math.hypot(...s.pull([0, home, 0]))).toBe(0);
    s.enabled = true;
    s.advance(cfg.fadeTau);
    const k = Math.hypot(...s.pull([0, home, 0])) / cfg.strength;
    expect(k).toBeGreaterThan(0.5);
    expect(k).toBeLessThan(0.75);
  });
});

describe('sloshing', () => {
  // How far the water's center of mass swings from side to side over 3 s.
  const swing = (enabled: boolean) => {
    const sim = new WaterSim3({ ...CONFIG, sway: { ...cfg, enabled } });
    const f = sim.fluid;
    for (let k = 0; k < 60; k++) sim.step(1 / 60); // let the pool settle
    let lo = Infinity;
    let hi = -Infinity;
    for (let k = 0; k < 180; k++) {
      sim.step(1 / 60);
      let sx = 0;
      for (let i = 0; i < f.numParticles; i++) sx += f.pos[3 * i];
      lo = Math.min(lo, sx / f.numParticles);
      hi = Math.max(hi, sx / f.numParticles);
    }
    return hi - lo;
  };

  it('sloshes the water from side to side while the source sways', () => {
    expect(swing(true)).toBeGreaterThan(0.08);
    expect(swing(false)).toBeLessThan(0.02);
  }, 30000);
});
