import { describe, expect, it } from 'vitest';
import { StepClock } from '../src/clock';

describe('StepClock', () => {
  const step = 1 / 60;

  it('runs one step per step of wall-clock time, carrying the remainder', () => {
    const c = new StepClock(step, 4);
    let steps = 0;
    // 1 s of ticks at an uneven 7 ms: the water should still run 60 steps.
    for (let t = 0; t < 1000; t += 7) steps += c.advance(0.007);
    expect(steps).toBeGreaterThanOrEqual(59);
    expect(steps).toBeLessThanOrEqual(60);
  });

  it('keeps real time however rarely it is called', () => {
    // Called only 5 times a second (a slow renderer used to mean slow water).
    const c = new StepClock(step, 20);
    let steps = 0;
    for (let k = 0; k < 10; k++) steps += c.advance(0.2);
    expect(steps).toBe(120);
  });

  it('caps the backlog after a stall', () => {
    const c = new StepClock(step, 4);
    expect(c.advance(2)).toBe(4);
    expect(c.advance(0)).toBe(0);
  });

  it('says how long until the next step is due', () => {
    const c = new StepClock(step, 4);
    c.advance(step * 0.25);
    expect(c.untilNext()).toBeCloseTo(step * 0.75);
  });
});
