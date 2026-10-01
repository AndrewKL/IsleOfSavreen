/**
 * Turns elapsed wall-clock time into a whole number of fixed simulation
 * steps. Leftover time carries over to the next call. If the simulation falls
 * far behind (a stall, or a machine too slow to keep up), the backlog is
 * capped at `maxCatchUp` steps, so the water slows down instead of freezing
 * while it tries to catch up.
 */
export class StepClock {
  private accumulator = 0;

  constructor(
    readonly step: number,
    private readonly maxCatchUp: number,
  ) {}

  /** Add `dt` seconds; returns how many steps to run now. */
  advance(dt: number): number {
    this.accumulator = Math.min(this.accumulator + dt, this.step * this.maxCatchUp);
    // A small tolerance so rounding doesn't lose a step at exact multiples.
    const n = Math.floor(this.accumulator / this.step + 1e-9);
    this.accumulator = Math.max(0, this.accumulator - n * this.step);
    return n;
  }

  /** Seconds until the next step is due. */
  untilNext(): number {
    return Math.max(0, this.step - this.accumulator);
  }

  reset(): void {
    this.accumulator = 0;
  }
}
