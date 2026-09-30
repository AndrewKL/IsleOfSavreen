import { describe, expect, it } from 'vitest';
import { rushParams, SplashLimiter, waveParams } from '../src/audio';
import { CONFIG } from '../src/config';

const cfg = CONFIG.audio;

describe('rushParams', () => {
  it('gets louder and brighter as the water speeds up', () => {
    const calm = rushParams(0, 5000, cfg);
    const fast = rushParams(3, 5000, cfg);
    expect(calm.gain).toBeCloseTo(cfg.rushGainMin);
    expect(fast.gain).toBeCloseTo(cfg.rushGainMax);
    expect(calm.center).toBeCloseTo(cfg.rushCenterMin);
    expect(fast.center).toBeCloseTo(cfg.rushCenterMax);
  });

  it('is silent with no water', () => {
    expect(rushParams(2, 0, cfg).gain).toBe(0);
  });
});

describe('SplashLimiter', () => {
  it('fires only above the threshold', () => {
    const s = new SplashLimiter(4, cfg);
    const events = s.fire([0, cfg.splashThreshold * 2, cfg.splashThreshold / 2, 0], 0);
    expect(events.map((e) => e.column)).toEqual([1]);
  });

  it('limits each column and the overall rate', () => {
    const s = new SplashLimiter(8, cfg);
    const all = new Array(8).fill(100);
    expect(s.fire(all, 0)).toHaveLength(8);
    expect(s.fire(all, 0.01)).toHaveLength(0); // too soon for every column
    let total = 16;
    for (let t = 0.1; t < 0.99; t += 0.1) total += s.fire(all, t).length;
    // At most splashMaxPerSecond in any one second.
    expect(total - 8).toBeLessThanOrEqual(cfg.splashMaxPerSecond);
  });
});

describe('waveParams', () => {
  it('swells louder and brighter as the water sloshes more', () => {
    const calm = waveParams(0, 5000, cfg);
    const heaving = waveParams(2, 5000, cfg);
    expect(calm.gain).toBeCloseTo(cfg.waveGainMin);
    expect(heaving.gain).toBeCloseTo(cfg.waveGainMax);
    expect(calm.cutoff).toBeCloseTo(cfg.waveCutoffMin);
    expect(heaving.cutoff).toBeCloseTo(cfg.waveCutoffMax);
    expect(waveParams(0.6, 5000, cfg).gain).toBeGreaterThan(calm.gain);
  });

  it('is silent with no water', () => {
    expect(waveParams(1, 0, cfg).gain).toBe(0);
  });
});
