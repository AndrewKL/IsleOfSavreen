import { rng } from './paint';

// Seamless tiles of natural stone and sand, computed pixel by pixel from
// layered noise: color in rgb, surface height in alpha, so the renderer can
// shade the relief. DOM-free.

export interface Tile {
  size: number;
  data: Uint8Array;
}

type RGB = readonly [number, number, number];

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const step = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** Smooth noise on the unit square that wraps at its edges, with `period` bumps across, and its fractal sum. */
function wrappingNoise(seed: number) {
  const r = rng(seed);
  const lattice = Float32Array.from({ length: 65536 }, () => r());
  const noise = (u: number, v: number, period: number, layer = 0): number => {
    const x = u * period;
    const y = v * period;
    const xi = Math.floor(x);
    const yi = Math.floor(y);
    const fx = x - xi;
    const fy = y - yi;
    const wrap = (k: number) => ((k % period) + period) % period;
    const at = (i: number, j: number) => lattice[(wrap(i) * 197 + wrap(j) * 7919 + layer * 4099 + period * 31) & 65535];
    const sx = fx * fx * (3 - 2 * fx);
    const sy = fy * fy * (3 - 2 * fy);
    return lerp(lerp(at(xi, yi), at(xi + 1, yi), sx), lerp(at(xi, yi + 1), at(xi + 1, yi + 1), sx), sy);
  };
  const fbm = (u: number, v: number, period: number, octaves: number, layer = 0): number => {
    let sum = 0;
    let amp = 0.5;
    let total = 0;
    for (let o = 0; o < octaves; o++) {
      sum += amp * noise(u, v, period << o, layer + o * 7);
      total += amp;
      amp *= 0.55;
    }
    return sum / total;
  };
  return { noise, fbm };
}

function build(size: number, pixel: (u: number, v: number) => { color: RGB; height: number }): Tile {
  const data = new Uint8Array(size * size * 4);
  const byte = (x: number) => Math.min(255, Math.max(0, Math.round(x)));
  for (let j = 0; j < size; j++)
    for (let i = 0; i < size; i++) {
      const { color, height } = pixel((i + 0.5) / size, (j + 0.5) / size);
      const k = 4 * (j * size + i);
      for (let c = 0; c < 3; c++) data[k + c] = byte(color[c]);
      data[k + 3] = byte(height * 255);
    }
  return { size, data };
}

const mix = (a: RGB, b: RGB, t: number): RGB => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];

/** Weathered sea rock: brown-grey with ochre and slate staining, pits, thin cracks and a few pale spots of lichen. */
export function rockTile(size: number, seed: number): Tile {
  const { noise, fbm } = wrappingNoise(seed);
  return build(size, (u, v) => {
    // Bend the coordinates a little so nothing lines up with the noise's grid.
    const bu = u + 0.05 * (fbm(u, v, 4, 3, 50) - 0.5);
    const bv = v + 0.05 * (fbm(u, v, 4, 3, 60) - 0.5);
    const body = fbm(bu, bv, 5, 6);
    const grain = noise(u, v, 170, 3);
    // Cracks follow the middle contour of a broad noise, so they wander and join up; they come and go.
    const crack = step(0.02, 0.003, Math.abs(fbm(bu, bv, 3, 4, 20) - 0.5)) * step(0.45, 0.6, fbm(u, v, 5, 2, 30));
    const pit = step(0.7, 0.85, noise(bu, bv, 60, 9));
    let color = mix([62, 58, 54], [150, 140, 124], step(0.28, 0.72, body));
    color = mix(color, [146, 108, 56], 0.55 * step(0.52, 0.7, fbm(bu, bv, 4, 4, 70)));
    color = mix(color, [74, 92, 100], 0.55 * step(0.52, 0.68, fbm(bu, bv, 4, 4, 80)));
    const lichen = step(0.69, 0.73, fbm(bu, bv, 14, 4, 90));
    color = mix(color, [184, 178, 150], 0.7 * lichen);
    const dark = (1 - 0.6 * crack) * (1 - 0.3 * pit) * (0.88 + 0.24 * grain);
    return { color: [color[0] * dark, color[1] * dark, color[2] * dark], height: 0.12 + 0.76 * body + 0.08 * grain - 0.3 * crack - 0.1 * pit };
  });
}

/** Beach sand: pale tan grains, some dark and some bright, with flecks of shell. */
export function sandTile(size: number, seed: number): Tile {
  const { noise, fbm } = wrappingNoise(seed);
  const r = rng(seed + 1);
  return build(size, (u, v) => {
    const broad = fbm(u, v, 4, 4);
    const grain = 0.5 * noise(u, v, 200, 5) + 0.5 * r();
    let color = mix([186, 156, 112], [224, 200, 158], step(0.3, 0.7, broad));
    const speck = r();
    if (speck < 0.02) color = mix(color, [92, 74, 56], 0.7);
    else if (speck > 0.985) color = [246, 238, 220];
    const m = 0.86 + 0.26 * grain;
    return { color: [color[0] * m, color[1] * m, color[2] * m], height: 0.3 * broad + 0.6 * grain };
  });
}
