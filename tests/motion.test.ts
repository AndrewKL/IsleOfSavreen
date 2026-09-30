import { describe, expect, it } from 'vitest';
import { CONFIG } from '../src/config';
import { axisAngle, CubeMotion, minJerk } from '../src/motion';

const cfg = CONFIG.motion;
const run = (m: CubeMotion, seconds: number, dt = 1 / 240) => {
  for (let t = 0; t < seconds; t += dt) m.advance(dt);
};

describe('minJerk', () => {
  it('goes from 0 to 1, starting and ending at rest', () => {
    expect(minJerk(0)).toEqual([0, 0, 0]);
    expect(minJerk(1)).toEqual([1, 0, 0]);
    expect(minJerk(0.5)[0]).toBeCloseTo(0.5);
    const [, v0, a0] = minJerk(1e-6);
    expect(v0).toBeCloseTo(0);
    expect(a0).toBeCloseTo(0, 3);
  });
});

describe('CubeMotion', () => {
  it('moves one step per tap and comes to rest', () => {
    const m = new CubeMotion(cfg);
    m.press('right');
    m.release('right');
    run(m, cfg.tapTime + 0.05);
    expect(m.position()[0]).toBeCloseTo(cfg.moveStep, 6);
    expect(m.moving).toBe(false);
  });

  it('reports the acceleration that matches its motion', () => {
    const m = new CubeMotion(cfg);
    m.press('toward');
    m.release('toward');
    const dt = 1e-3;
    run(m, 0.07, dt);
    const z0 = m.position()[2];
    m.advance(dt);
    const z1 = m.position()[2];
    const acc = m.kinematics().acc[2];
    m.advance(dt);
    const z2 = m.position()[2];
    expect(acc).toBeCloseTo((z2 - 2 * z1 + z0) / (dt * dt), 1);
    expect(acc).toBeGreaterThan(0);
  });

  it('turns one step per tap', () => {
    const m = new CubeMotion(cfg);
    m.press('tiltLeft');
    m.release('tiltLeft');
    run(m, cfg.tapTime + 0.05);
    const [axis, angle] = axisAngle(m.orientation);
    expect((angle * 180) / Math.PI).toBeCloseTo(cfg.turnStep, 4);
    expect(axis[2]).toBeCloseTo(1, 6);
  });

  it('slides and turns at the hold speed while held', () => {
    // A wide range so the slide doesn't reach the edge while it's measured.
    const m = new CubeMotion({ ...cfg, moveRange: 10 });
    m.press('right');
    m.press('spinRight');
    run(m, 1.0);
    const x0 = m.position()[0];
    const a0 = axisAngle(m.orientation)[1];
    run(m, 0.5);
    const speed = (m.position()[0] - x0) / 0.5;
    const turn = ((axisAngle(m.orientation)[1] - a0) * 180) / Math.PI / 0.5;
    expect(speed).toBeGreaterThan(cfg.holdMoveSpeed * 0.9);
    expect(speed).toBeLessThan(cfg.holdMoveSpeed * 1.1);
    expect(turn).toBeGreaterThan(cfg.holdTurnSpeed * 0.9);
    expect(turn).toBeLessThan(cfg.holdTurnSpeed * 1.1);
  });

  it('stops at the edge of its range', () => {
    const m = new CubeMotion(cfg);
    m.press('left');
    run(m, 4);
    m.release('left');
    run(m, 1);
    expect(m.position()[0]).toBeCloseTo(-cfg.moveRange, 6);
  });

  it('feels plain gravity when still, and turned gravity when tipped on its side', () => {
    const m = new CubeMotion(cfg);
    const c: [number, number, number] = [0.5, 0.5, 0.5];
    expect(m.bodyForce([0, -9.81, 0], c).g.map((x) => +x.toFixed(6))).toEqual([0, -9.81, 0]);
    // Six taps of tiltLeft: 90° about +z, so the cube's −x wall faces down.
    for (let i = 0; i < 6; i++) {
      m.press('tiltLeft');
      m.release('tiltLeft');
      run(m, cfg.tapTime + 0.02);
    }
    const g = m.bodyForce([0, -9.81, 0], c).g;
    expect(g[0]).toBeCloseTo(-9.81, 4);
    expect(g[1]).toBeCloseTo(0, 4);
  });

  it('pushes the water back while the tank speeds up', () => {
    const m = new CubeMotion(cfg);
    m.press('right');
    m.release('right');
    run(m, cfg.tapTime / 4);
    expect(m.bodyForce([0, -9.81, 0], [0.5, 0.5, 0.5]).g[0]).toBeLessThan(-1);
  });

  it('levels back to home from anywhere', () => {
    const m = new CubeMotion(cfg);
    for (const a of ['right', 'away', 'tiltLeft', 'tiltAway', 'spinRight'] as const) {
      m.press(a);
      m.release(a);
      run(m, 0.1);
    }
    m.level();
    run(m, cfg.levelTime + 0.05);
    expect(m.position()).toEqual(m.home);
    expect(m.orientation).toEqual([0, 0, 0, 1]);
  });
});
