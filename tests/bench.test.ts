import { describe, expect, it } from 'vitest';
import { CONFIG } from '../src/config';
import { WaterSim3 } from '../src/fluid/sim3';

// Phase 0 benchmark (`npm run bench`, skipped by `npm test`): the cost of one
// 1/60 s step of the default scene while the tank is tipped back and forth.
const env = (globalThis as { process?: { env: Record<string, string | undefined> } }).process?.env ?? {};

describe.runIf(env.BENCH)('WaterSim3 step cost', () => {
  for (const cellSize of [0.05, 0.04]) {
    it(`h = ${cellSize * 100} cm`, () => {
      const sim = new WaterSim3({
        ...CONFIG, grid: { cellSize }, particles: { ...CONFIG.particles, max: 80000 },
      });
      const step = (t: number) => {
        if (t % 40 === 0) sim.motion.press(t % 80 === 0 ? 'tiltLeft' : 'tiltRight');
        if (t % 40 === 5) sim.motion.releaseAll();
        sim.step(1 / 60);
      };
      for (let t = 0; t < 30; t++) step(t);
      const times: number[] = [];
      for (let t = 30; t < 150; t++) {
        const t0 = performance.now();
        step(t);
        times.push(performance.now() - t0);
      }
      times.sort((a, b) => a - b);
      const f = sim.fluid;
      console.log(
        `h = ${cellSize * 100} cm: ${f.numX}³ cells, ${f.numParticles} particles, ` +
          `step median ${times[60].toFixed(1)} ms, p90 ${times[108].toFixed(1)} ms`,
      );
      expect(f.numParticles).toBeGreaterThan(0);
    });
  }
});
