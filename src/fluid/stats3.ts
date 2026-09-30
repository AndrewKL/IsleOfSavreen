import type { FlipFluid3 } from './flip3';

/**
 * Sums of per-particle impacts, binned into columns by where the particle
 * appears across the screen (left to right), so splashes pan with what you see.
 */
export class ImpactTracker {
  readonly columns: Float32Array;

  constructor(
    count: number,
    private readonly threshold: number,
  ) {
    this.columns = new Float32Array(count);
  }

  /**
   * Call after a step: adds each particle's velocity change beyond the
   * threshold to its column. `right` is the screen's right direction in the
   * cube's frame (unit length), and `center` the cube's center.
   */
  record(f: FlipFluid3, right: ArrayLike<number>, center: ArrayLike<number>): void {
    const { pos, vel, startVel } = f;
    const n = this.columns.length;
    const thr = this.threshold;
    // Half the cube's diagonal: the farthest a particle can be from the center.
    const reach = (f.size * Math.sqrt(3)) / 2;
    for (let i = 0; i < f.numParticles; i++) {
      const a = 3 * i;
      const dvx = vel[a] - startVel[a];
      const dvy = vel[a + 1] - startVel[a + 1];
      const dvz = vel[a + 2] - startVel[a + 2];
      const dv2 = dvx * dvx + dvy * dvy + dvz * dvz;
      if (dv2 <= thr * thr) continue;
      const sx = (pos[a] - center[0]) * right[0] + (pos[a + 1] - center[1]) * right[1] + (pos[a + 2] - center[2]) * right[2];
      const col = Math.min(n - 1, Math.max(0, Math.floor(((sx / reach + 1) / 2) * n)));
      this.columns[col] += Math.sqrt(dv2) - thr;
    }
  }

  reset(): void {
    this.columns.fill(0);
  }
}

/** Fastest particle speed relative to the tank, used to split steps that would move water more than a cell. */
export function maxSpeed(f: FlipFluid3): number {
  let max2 = 0;
  const { vel } = f;
  for (let i = 0; i < f.numParticles; i++) {
    const a = 3 * i;
    const s2 = vel[a] * vel[a] + vel[a + 1] * vel[a + 1] + vel[a + 2] * vel[a + 2];
    if (s2 > max2) max2 = s2;
  }
  return Math.sqrt(max2);
}

export interface SpeedSummary {
  /** Mean speed relative to the tank (m/s). */
  mean: number;
  /** Mean speed along gravity (m/s): how much the water is sloshing. */
  slosh: number;
  /** Speed-weighted mean position across the screen, −1 (left) to 1 (right). */
  pan: number;
}

/**
 * Ease each particle's display speed toward how fast it actually moved
 * (relative to the tank) during the last step (`stepDt` long). Returns the
 * mean speeds and pan for sound.
 *
 * This uses displacement rather than the stored velocity: water at rest holds
 * a small velocity against gravity (about g·dt) that the next step cancels, so
 * the stored velocity would make a still pool look like it's moving.
 */
export function updateDisplaySpeeds(
  f: FlipFluid3,
  dt: number,
  tau: number,
  stepDt: number,
  down: ArrayLike<number>,
  right: ArrayLike<number>,
  center: ArrayLike<number>,
): SpeedSummary {
  const k = 1 - Math.exp(-dt / tau);
  const { pos, prevPos, displaySpeed } = f;
  const inv = 1 / stepDt;
  const reach = (f.size * Math.sqrt(3)) / 2;
  let sum = 0;
  let sumG = 0;
  let sw = 0;
  let sx = 0;
  for (let i = 0; i < f.numParticles; i++) {
    const a = 3 * i;
    const dx = pos[a] - prevPos[a];
    const dy = pos[a + 1] - prevPos[a + 1];
    const dz = pos[a + 2] - prevPos[a + 2];
    const s = Math.sqrt(dx * dx + dy * dy + dz * dz) * inv;
    displaySpeed[i] += (s - displaySpeed[i]) * k;
    sum += s;
    sumG += Math.abs(dx * down[0] + dy * down[1] + dz * down[2]) * inv;
    const w = displaySpeed[i];
    sw += w;
    sx += w * ((pos[a] - center[0]) * right[0] + (pos[a + 1] - center[1]) * right[1] + (pos[a + 2] - center[2]) * right[2]);
  }
  const n = f.numParticles;
  if (n === 0) return { mean: 0, slosh: 0, pan: 0 };
  const pan = sw > 0 ? Math.max(-1, Math.min(1, sx / sw / reach)) : 0;
  return { mean: sum / n, slosh: sumG / n, pan };
}
