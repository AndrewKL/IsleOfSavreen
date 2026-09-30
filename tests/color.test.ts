import { describe, expect, it } from 'vitest';
import { buildRampLut, colorize, ramp, SpeedScale, speedPercentile } from '../src/color';

const scaleCfg = { riseTau: 0.15, fallTau: 1.5, floor: 0.2 };

describe('ramp', () => {
  it('runs from deep blue to white', () => {
    const [r0, g0, b0] = ramp(0);
    const [r1, g1, b1] = ramp(1);
    expect(b0).toBeGreaterThan(r0 + 60);
    expect(b0).toBeGreaterThan(g0);
    expect(r0 + g0 + b0).toBeLessThan(250);
    expect(Math.min(r1, g1, b1)).toBeGreaterThan(240);
  });

  it('gets lighter in every channel as speed rises', () => {
    let last = ramp(0);
    for (let i = 1; i <= 100; i++) {
      const c = ramp(i / 100);
      for (let k = 0; k < 3; k++) expect(c[k]).toBeGreaterThanOrEqual(last[k] - 1);
      last = c;
    }
  });

  it('clamps out-of-range input', () => {
    expect(ramp(-1)).toEqual(ramp(0));
    expect(ramp(2)).toEqual(ramp(1));
  });
});

describe('speed scale', () => {
  it('ignores a single outlier when finding the top speed', () => {
    const speeds = new Float32Array(1001).fill(1);
    speeds[1000] = 50;
    expect(speedPercentile(speeds, 1001, 0.98)).toBeLessThan(2);
  });

  it('finds the 98th percentile', () => {
    const speeds = Float32Array.from({ length: 1000 }, (_, i) => i / 1000);
    expect(speedPercentile(speeds, 1000, 0.98)).toBeCloseTo(0.98, 1);
  });

  it('rises fast and falls slowly', () => {
    const s = new SpeedScale(scaleCfg);
    for (let t = 0; t < 0.3; t += 1 / 60) s.update(4, 1 / 60);
    expect(s.value).toBeGreaterThan(3.3);
    for (let t = 0; t < 0.3; t += 1 / 60) s.update(1, 1 / 60);
    expect(s.value).toBeGreaterThan(3);
    for (let t = 0; t < 8; t += 1 / 60) s.update(1, 1 / 60);
    expect(s.value).toBeCloseTo(1, 1);
  });

  it('never drops below the floor, so still water stays blue', () => {
    const s = new SpeedScale(scaleCfg);
    for (let t = 0; t < 5; t += 1 / 60) s.update(0.01, 1 / 60);
    expect(s.value).toBe(0.2);
    const lut = buildRampLut();
    const out = new Uint8Array(3);
    colorize([0.01], 1, s.value, lut, out);
    // Still close to the deepest blue.
    expect(out[2]).toBeGreaterThan(out[0] + 60);
    expect(out[0] + out[1] + out[2]).toBeLessThan(250);
  });

  it('shows the same colors when every speed doubles, once the scale settles', () => {
    const lut = buildRampLut();
    const speeds = Float32Array.from({ length: 500 }, (_, i) => (i % 50) / 20);
    const doubled = speeds.map((s) => s * 2);
    const colorsFor = (sp: Float32Array) => {
      const scale = new SpeedScale(scaleCfg);
      const top = speedPercentile(sp, sp.length, 0.98);
      for (let t = 0; t < 20; t += 1 / 60) scale.update(top, 1 / 60);
      const out = new Uint8Array(sp.length * 3);
      colorize(sp, sp.length, scale.value, lut, out);
      return out;
    };
    const a = colorsFor(speeds);
    const b = colorsFor(doubled);
    let maxDiff = 0;
    for (let i = 0; i < a.length; i++) maxDiff = Math.max(maxDiff, Math.abs(a[i] - b[i]));
    expect(maxDiff).toBeLessThanOrEqual(8);
  });
});
