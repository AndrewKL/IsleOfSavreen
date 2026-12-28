import { rng } from './paint';

// Weathered painted steel, computed pixel by pixel, for the wrecked ship
// (docs/img_1.png): chalky paint flaking off in crisp, irregular patches with
// stained edges, pitted rust underneath, and fine runs of rust. The colors are
// the reference painting's. Relief (the lip of a paint flake, pits, plate
// seams) is shaded into the pixels, since the scene has no lights.

type RGB = readonly [number, number, number];
const hex = (s: string): RGB => [parseInt(s.slice(1, 3), 16), parseInt(s.slice(3, 5), 16), parseInt(s.slice(5, 7), 16)];

export interface Coat {
  dark: RGB;
  mid: RGB;
  light: RGB;
}
export const COATS = {
  hull: { dark: hex('#6fa399'), mid: hex('#95c9bd'), light: hex('#c8e6dc') },
  house: { dark: hex('#b3c8c0'), mid: hex('#d5e2dc'), light: hex('#f2f5f0') },
  deck: { dark: hex('#5f8a82'), mid: hex('#7fb3a8'), light: hex('#a8d5c8') },
} satisfies Record<string, Coat>;

const RUST_PALE = hex('#e8a458');
const RUST_ORANGE = hex('#cf7a34');
const RUST_RED = hex('#a04e26');
const RUST_BROWN = hex('#5a3b26');
const RUST_BLACK = hex('#35251c');
const SCUM = hex('#6b6a3a');
const STAIN = hex('#d9a066');
const GLASS_TOP = hex('#121a1f');
const GLASS_LOW = hex('#3d5560');

export const clamp01 = (x: number) => (x < 0 ? 0 : x > 1 ? 1 : x);
export const smooth = (a: number, b: number, x: number) => {
  const t = clamp01((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};

/** Smooth 2D value noise (0 to 1) and its fractal sum, seeded. */
export function makeNoise(seed: number) {
  const r = rng(seed);
  const lattice = new Float32Array(65536);
  for (let i = 0; i < lattice.length; i++) lattice[i] = r();
  const noise = (x: number, y: number): number => {
    const xi = Math.floor(x);
    const yi = Math.floor(y);
    const fx = x - xi;
    const fy = y - yi;
    const u = fx * fx * (3 - 2 * fx);
    const v = fy * fy * (3 - 2 * fy);
    const x0 = xi & 255;
    const x1 = (xi + 1) & 255;
    const y0 = (yi & 255) << 8;
    const y1 = ((yi + 1) & 255) << 8;
    const a = lattice[y0 | x0] + (lattice[y0 | x1] - lattice[y0 | x0]) * u;
    const b = lattice[y1 | x0] + (lattice[y1 | x1] - lattice[y1 | x0]) * u;
    return a + (b - a) * v;
  };
  const fbm = (x: number, y: number, octaves: number): number => {
    let sum = 0;
    let amp = 0.5;
    let total = 0;
    for (let o = 0; o < octaves; o++) {
      sum += amp * noise(x, y);
      total += amp;
      amp *= 0.55;
      // Turn and shift each octave so the lattice doesn't show.
      const nx = 1.62 * x - 1.21 * y + 17.3;
      y = 1.21 * x + 1.62 * y + 9.1;
      x = nx;
    }
    return sum / total;
  };
  return { noise, fbm };
}

/** What a painter says about one point of the surface; everything is optional. */
export interface Spot {
  /** Extra wear: positive rusts, negative keeps the paint. About −0.3 to 0.3. */
  wear?: number;
  /** Strength of rust running down past this point, 0 to 1. */
  run?: number;
  /** Height above the old waterline (m); below it the hull is dark rust. */
  aboveWater?: number;
  /** Brightness: painted-in shadow and grime. */
  shade?: number;
  /** Surface height for the relief (1 = one coat of paint). */
  relief?: number;
  /** Dark glass, from 0 at its top to 1 at its bottom. */
  glass?: number;
}

/** Paint a `w` × `h` m sheet of weathered steel at `pxPerM`; `spot(x, y)` is asked with x to the right and y down from the top edge. */
export function paintSteel(w: number, h: number, pxPerM: number, seed: number, coat: Coat, spot: (x: number, y: number) => Spot): HTMLCanvasElement {
  const W = Math.max(4, Math.round(w * pxPerM));
  const H = Math.max(4, Math.round(h * pxPerM));
  const { noise, fbm } = makeNoise(seed);
  const rgb = new Float32Array(W * H * 3);
  const height = new Float32Array(W * H);
  let R = 0;
  let G = 0;
  let B = 0;
  const set = (c: RGB) => ([R, G, B] = c);
  const blend = (c: RGB, t: number) => {
    R += (c[0] - R) * t;
    G += (c[1] - G) * t;
    B += (c[2] - B) * t;
  };

  for (let j = 0; j < H; j++) {
    for (let i = 0; i < W; i++) {
      const x = ((i + 0.5) / W) * w;
      const y = ((j + 0.5) / H) * h;
      const s = spot(x, y);
      const k = j * W + i;
      const fine = noise(x * 520, y * 520);
      let lift = s.relief ?? 0;
      if (s.glass !== undefined) {
        set(GLASS_TOP);
        blend(GLASS_LOW, s.glass * 0.8 + 0.2 * noise(x * 60, y * 60));
      } else {
        // How far the paint has gone here: over `edge` it's bare rust.
        const wear = 0.62 * fbm(x * 30, y * 34, 5) + 0.38 * fbm(x * 95 + 31, y * 80, 4) + (s.wear ?? 0) + 0.12 * (s.run ?? 0);
        const edge = 0.585;
        const tone = fbm(x * 14 + 40, y * 26 + 7, 3);
        const grain = fbm(x * 110 + 5, y * 110, 2);
        if (wear < edge) {
          set(coat.mid);
          if (tone < 0.5) blend(coat.dark, smooth(0.5, 0.25, tone) * 0.8);
          else blend(coat.light, smooth(0.5, 0.72, tone));
          // Stained where the rust is creeping in under the paint.
          blend(STAIN, 0.6 * smooth(edge - 0.045, edge, wear));
          lift += 1;
        } else {
          const deep = smooth(edge, edge + 0.2, wear);
          set(RUST_ORANGE);
          blend(RUST_PALE, smooth(0.5, 0.75, grain) * (1 - deep) * 0.8);
          blend(RUST_RED, smooth(0.35, 0.7, deep + (tone - 0.5)));
          blend(RUST_BROWN, smooth(0.6, 1.1, deep + (0.5 - grain)));
          lift += 0.6 * grain;
        }
        // Runs of rust: thin vertical threads, wandering slightly.
        if (s.run) {
          const thread = fbm(x * 150 + 2 * noise(x * 30, y * 14), y * 5, 2);
          blend(tone > 0.5 ? RUST_ORANGE : RUST_RED, clamp01(s.run * smooth(0.42, 0.68, thread) * 0.95));
        }
        if (s.aboveWater !== undefined) {
          const a = s.aboveWater + 0.016 * (fbm(x * 30 + 90, y * 40, 4) - 0.5);
          // A band of olive scum along the old waterline, then dark rust below it.
          blend(SCUM, 0.6 * smooth(0.013, 0.001, a) * (0.4 + tone));
          const under = smooth(0.003, -0.003, a);
          if (under > 0) {
            const [r0, g0, b0] = [R, G, B];
            set(RUST_BROWN);
            blend(RUST_RED, smooth(0.5, 0.75, tone) * 0.55);
            blend(RUST_BLACK, smooth(0.55, 0.3, grain) * 0.8);
            blend(SCUM, smooth(0.52, 0.7, noise(x * 70, y * 45)) * 0.45);
            if (wear > 0.72) blend(RUST_ORANGE, 0.4);
            const [r1, g1, b1] = [R, G, B];
            set([r0 + (r1 - r0) * under, g0 + (g1 - g0) * under, b0 + (b1 - b0) * under]);
            lift = lift * (1 - under) + under * 1.2 * grain;
          }
        }
        const m = 0.94 + 0.12 * fine;
        R *= m;
        G *= m;
        B *= m;
      }
      const shade = s.shade ?? 1;
      rgb[3 * k] = R * shade;
      rgb[3 * k + 1] = G * shade;
      rgb[3 * k + 2] = B * shade;
      height[k] = lift;
    }
  }

  // Shade the relief as if lit from the upper left.
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d')!;
  const img = ctx.createImageData(W, H);
  for (let j = 0; j < H; j++) {
    for (let i = 0; i < W; i++) {
      const k = j * W + i;
      const slope = height[k] - height[Math.max(0, j - 1) * W + Math.max(0, i - 1)];
      const m = 1 + Math.max(-0.35, Math.min(0.25, 0.22 * slope));
      for (let c = 0; c < 3; c++) img.data[4 * k + c] = rgb[3 * k + c] * m;
      img.data[4 * k + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  return canvas;
}
