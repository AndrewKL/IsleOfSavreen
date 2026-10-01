import { describe, expect, it } from 'vitest';
import { CONFIG } from '../src/config';
import { collideParticles } from '../src/fluid/boundaries3';
import { WaterSim3 } from '../src/fluid/sim3';

// Per-stage profile (`npm run profile`, skipped by `npm test`): where the time
// in one 1/60 s step of the default scene goes, with the sway sloshing the water.
const env = (globalThis as { process?: { env: Record<string, string | undefined> } }).process?.env ?? {};

describe.runIf(env.PROFILE)('step profile', () => {
  it('times each stage', () => {
    const sim = new WaterSim3(CONFIG);
    const f = sim.fluid;
    const s = CONFIG.sim;
    for (let k = 0; k < 60; k++) sim.step(s.dt);
    const t: Record<string, number> = {};
    const time = (name: string, fn: () => void) => {
      const t0 = performance.now();
      fn();
      t[name] = (t[name] ?? 0) + performance.now() - t0;
    };
    const N = 180;
    for (let k = 0; k < N; k++) {
      const dt = s.dt;
      sim.motion.advance(dt);
      sim.sway.advance(dt);
      const pull = sim.sway.pull(sim.motion.position());
      const force = sim.motion.bodyForce([pull[0], s.gravity + pull[1], pull[2]], sim.center);
      time('integrate', () => {
        f.beginStep();
        f.integrate(dt, force);
      });
      time(`push apart (${s.separationIters} passes)`, () => f.pushApart(s.separationIters));
      time('collide', () => collideParticles(f));
      time('particles → grid', () => f.particlesToGrid());
      time('density', () => f.updateDensity());
      time(`pressure (${s.pressureIters} passes)`, () => f.solvePressure(s.pressureIters, dt, s.overRelaxation, s.compensateDrift));
      time('grid → particles', () => f.gridToParticles(s.flipRatio));
      time('impacts', () => {
        sim.impacts.record(f, sim.screenRight(), sim.center);
        sim.impacts.reset();
      });
    }
    const total = Object.values(t).reduce((a, b) => a + b, 0) / N;
    console.log(`${f.numParticles} particles, ${total.toFixed(2)} ms/step`);
    for (const [k, v] of Object.entries(t).sort((a, b) => b[1] - a[1])) {
      console.log(`  ${k.padEnd(26)} ${(v / N).toFixed(2)} ms  ${((100 * v) / N / total).toFixed(0)}%`);
    }
    expect(total).toBeGreaterThan(0);
  });
});
