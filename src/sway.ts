import type { Config } from './config';
import type { Vec3 } from './motion';

type SwayConfig = Config['sway'];

/**
 * A gravity source that swings sinusoidally from far left to far right and
 * back, on a line in the sky behind the cube. The water feels a pull of
 * constant strength toward it, on top of ordinary gravity, so the water leans
 * toward the source as it passes and sloshes from side to side.
 *
 * Pure: numbers in, numbers out. Time advances only while the water runs.
 */
export class Sway {
  time = 0;
  enabled: boolean;
  /** 0 to 1: how much of the pull is on. Eases toward `enabled` so toggling never jolts the water. */
  level: number;

  constructor(
    private readonly cfg: SwayConfig,
    private readonly homeHeight: number,
  ) {
    this.enabled = cfg.enabled;
    this.level = cfg.enabled ? 1 : 0;
  }

  reset(): void {
    this.time = 0;
    this.level = this.enabled ? 1 : 0;
  }

  advance(dt: number): void {
    this.time += dt;
    const target = this.enabled ? 1 : 0;
    this.level += (target - this.level) * (1 - Math.exp(-dt / this.cfg.fadeTau));
  }

  /** Where the source is now, in world space. It starts in the middle, heading right. */
  position(): Vec3 {
    const { reach, height, back, period } = this.cfg;
    return [reach * Math.sin((2 * Math.PI * this.time) / period), this.homeHeight + height, -back];
  }

  /** Pull on water at `at` (world space), toward the source (m/s²). */
  pull(at: Vec3): Vec3 {
    const p = this.position();
    const d: Vec3 = [p[0] - at[0], p[1] - at[1], p[2] - at[2]];
    const len = Math.hypot(...d);
    if (len < 1e-9) return [0, 0, 0];
    const k = (this.cfg.strength * this.level) / len;
    return [d[0] * k, d[1] * k, d[2] * k];
  }
}
