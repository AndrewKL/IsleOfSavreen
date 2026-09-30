// Speed → color, like a painted stream: deep blue for the slowest water in
// the scene, lightening through sky blues to white foam for the fastest. The
// scale follows the fastest water (see SpeedScale).

export const RAMP_STOPS: readonly (readonly [number, string])[] = [
  [0, '#16426b'],
  [0.3, '#2c78b0'],
  [0.55, '#62a9d6'],
  [0.78, '#b9dcef'],
  [1, '#f7fbfd'],
];

type Vec3 = [number, number, number];

function hexToRgb(hex: string): Vec3 {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

const toLinear = (c: number) => {
  const x = c / 255;
  return x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4;
};

const fromLinear = (x: number) => {
  const c = x <= 0.0031308 ? 12.92 * x : 1.055 * x ** (1 / 2.4) - 0.055;
  return Math.round(Math.min(1, Math.max(0, c)) * 255);
};

function rgbToOklab([r8, g8, b8]: Vec3): Vec3 {
  const r = toLinear(r8);
  const g = toLinear(g8);
  const b = toLinear(b8);
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  ];
}

function oklabToRgb([L, a, b]: Vec3): Vec3 {
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
  return [
    fromLinear(4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s),
    fromLinear(-1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s),
    fromLinear(-0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s),
  ];
}

const LAB_STOPS = RAMP_STOPS.map(([t, hex]) => [t, rgbToOklab(hexToRgb(hex))] as const);

/** Color for a normalized speed s in [0, 1], interpolated in OKLab. Returns 0–255 RGB. */
export function ramp(s: number): Vec3 {
  const t = Math.min(1, Math.max(0, s));
  for (let k = 1; k < LAB_STOPS.length; k++) {
    const [t1, c1] = LAB_STOPS[k];
    if (t <= t1) {
      const [t0, c0] = LAB_STOPS[k - 1];
      const a = (t - t0) / (t1 - t0);
      return oklabToRgb([c0[0] + (c1[0] - c0[0]) * a, c0[1] + (c1[1] - c0[1]) * a, c0[2] + (c1[2] - c0[2]) * a]);
    }
  }
  return oklabToRgb(LAB_STOPS[LAB_STOPS.length - 1][1]);
}

/** Precomputed ramp, `size` RGB triples. */
export function buildRampLut(size = 256): Uint8Array {
  const lut = new Uint8Array(size * 3);
  for (let i = 0; i < size; i++) lut.set(ramp(i / (size - 1)), i * 3);
  return lut;
}

/** CSS gradient matching the ramp, for the legend. */
export function rampCss(samples = 9): string {
  const parts: string[] = [];
  for (let i = 0; i < samples; i++) {
    const t = i / (samples - 1);
    const [r, g, b] = ramp(t);
    parts.push(`rgb(${r} ${g} ${b}) ${(t * 100).toFixed(0)}%`);
  }
  return `linear-gradient(to right, ${parts.join(', ')})`;
}

/**
 * The q-quantile of the first `count` speeds, estimated from a histogram so it
 * doesn't need a sort. Returns the upper edge of the bin the quantile falls in.
 */
export function speedPercentile(speeds: ArrayLike<number>, count: number, q: number, bins = 64): number {
  if (count === 0) return 0;
  let max = 0;
  for (let i = 0; i < count; i++) if (speeds[i] > max) max = speeds[i];
  if (max === 0) return 0;
  const hist = new Uint32Array(bins);
  const k = bins / max;
  for (let i = 0; i < count; i++) hist[Math.min(bins - 1, Math.floor(speeds[i] * k))]++;
  const target = q * count;
  let cum = 0;
  for (let b = 0; b < bins; b++) {
    cum += hist[b];
    if (cum >= target) return ((b + 1) / bins) * max;
  }
  return max;
}

export interface ScaleConfig {
  riseTau: number;
  fallTau: number;
  floor: number;
}

/** The speed shown as full red: rises quickly with the fastest water, falls slowly, never below a floor. */
export class SpeedScale {
  private smoothed = 0;

  constructor(private readonly cfg: ScaleConfig) {}

  get value(): number {
    return Math.max(this.smoothed, this.cfg.floor);
  }

  update(top: number, dt: number): number {
    const tau = top > this.smoothed ? this.cfg.riseTau : this.cfg.fallTau;
    this.smoothed += (top - this.smoothed) * (1 - Math.exp(-dt / tau));
    return this.value;
  }

  reset(): void {
    this.smoothed = 0;
  }
}

/** Write each particle's RGB into `out` from its speed relative to the scale. */
export function colorize(speeds: ArrayLike<number>, count: number, scale: number, lut: Uint8Array, out: Uint8Array): void {
  const last = lut.length / 3 - 1;
  const k = last / scale;
  for (let i = 0; i < count; i++) {
    const idx = Math.min(last, Math.floor(speeds[i] * k)) * 3;
    out[i * 3] = lut[idx];
    out[i * 3 + 1] = lut[idx + 1];
    out[i * 3 + 2] = lut[idx + 2];
  }
}
