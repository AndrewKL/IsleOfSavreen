// Painterly strokes for the scenery: slate boulders with moss on top, and a
// dark, mossy backdrop with warm light at the top, after an impasto painting
// of a woodland waterfall.

/** Small seeded PRNG (mulberry32) so each rock is painted the same every time. */
export function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function hashNumbers(...xs: number[]): number {
  let h = 2166136261;
  for (const x of xs) {
    h ^= Math.round(x * 1000);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

const SLATE = ['#27343b', '#2f3f47', '#3a4d56', '#465d67', '#22303a', '#324a4f', '#2b4448', '#51686f', '#1d282e'];
const SLATE_LIGHT = ['#5d7780', '#6a8189', '#4f6b72'];
const MOSS = ['#c3c236', '#a9b52d', '#d8d45a', '#8ea331', '#e3da6e', '#6f8b2b', '#b8c848'];
const MOSS_LIGHT = ['#efe690', '#f2e9a4'];
const DARK = ['#141d21', '#1a252a'];

const pick = <T>(r: () => number, xs: readonly T[]) => xs[Math.floor(r() * xs.length)];

function stroke(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  len: number,
  angle: number,
  width: number,
  color: string,
  alpha: number,
): void {
  const dx = (Math.cos(angle) * len) / 2;
  const dy = (Math.sin(angle) * len) / 2;
  ctx.globalAlpha = alpha;
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.beginPath();
  ctx.moveTo(x - dx, y - dy);
  // A slight bend so strokes don't look ruled.
  ctx.quadraticCurveTo(x + dy * 0.15, y - dx * 0.15, x + dx, y + dy);
  ctx.stroke();
}

function roundedRect(ctx: CanvasRenderingContext2D, w: number, h: number, r: number): void {
  const rr = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(rr, 0);
  ctx.lineTo(w - rr, 0);
  ctx.quadraticCurveTo(w, 0, w, rr);
  ctx.lineTo(w, h - rr * 0.3);
  ctx.lineTo(w, h);
  ctx.lineTo(0, h);
  ctx.lineTo(0, rr);
  ctx.quadraticCurveTo(0, 0, rr, 0);
  ctx.closePath();
}

export interface RockStyle {
  /** Paint moss over the top. */
  moss: boolean;
  /** Corner rounding (px) at the top, so boxes read as boulders. */
  radius: number;
}

/**
 * Paint a slate rock into a new canvas `w` × `h` CSS pixels (at `dpr`).
 * The same seed always gives the same rock.
 */
export function paintRock(w: number, h: number, dpr: number, seed: number, style: RockStyle): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.ceil(w * dpr));
  canvas.height = Math.max(1, Math.ceil(h * dpr));
  const ctx = canvas.getContext('2d')!;
  ctx.scale(dpr, dpr);
  const r = rng(seed);

  roundedRect(ctx, w, h, style.radius);
  ctx.save();
  ctx.clip();

  // Dark base, lighter toward the top where the light falls.
  const base = ctx.createLinearGradient(0, 0, 0, h);
  base.addColorStop(0, '#3e525b');
  base.addColorStop(1, '#1b252a');
  ctx.fillStyle = base;
  ctx.fillRect(0, 0, w, h);

  ctx.lineCap = 'round';
  const area = w * h;
  // Body: short, mostly diagonal slate strokes of varied tone.
  const body = Math.min(900, Math.max(12, area / 45));
  for (let i = 0; i < body; i++) {
    const x = r() * w;
    const y = r() * h;
    const angle = -0.6 + r() * 1.2 + (r() < 0.3 ? Math.PI / 2 : 0);
    stroke(ctx, x, y, 5 + r() * 14, angle, 2.5 + r() * 4.5, pick(r, SLATE), 0.55 + r() * 0.35);
  }
  // Glints of light on the upper faces.
  for (let i = 0; i < body * 0.12; i++) {
    const y = Math.pow(r(), 2) * h * 0.6;
    stroke(ctx, r() * w, y, 4 + r() * 8, -0.3 + r() * 0.6, 1.5 + r() * 2.5, pick(r, SLATE_LIGHT), 0.5);
  }
  // Shadow where the rock meets the water and floor.
  for (let i = 0; i < body * 0.2; i++) {
    const y = h - Math.pow(r(), 2) * h * 0.35;
    stroke(ctx, r() * w, y, 6 + r() * 12, -0.2 + r() * 0.4, 3 + r() * 4, pick(r, DARK), 0.6);
  }

  if (style.moss) {
    // A band of moss over the top that drips a little way down the sides.
    const band = Math.min(Math.max(h * 0.3, 7), 34);
    const n = Math.min(500, Math.max(10, (w * band) / 14));
    for (let i = 0; i < n; i++) {
      const x = r() * w;
      const y = Math.abs(gauss(r)) * band * 0.55;
      stroke(ctx, x, y, 5 + r() * 12, -0.5 + r() * 1.0, 2.5 + r() * 4, pick(r, MOSS), 0.7 + r() * 0.3);
    }
    for (let i = 0; i < n * 0.25; i++) {
      // Moss creeping down the upper sides.
      const left = r() < 0.5;
      const x = left ? r() * w * 0.12 : w - r() * w * 0.12;
      const y = r() * Math.min(h * 0.6, band * 2.2);
      stroke(ctx, x, y, 4 + r() * 8, Math.PI / 2 + (r() - 0.5) * 0.8, 2 + r() * 3, pick(r, MOSS), 0.6);
    }
    for (let i = 0; i < n * 0.15; i++) {
      stroke(ctx, r() * w, r() * band * 0.25, 3 + r() * 7, -0.3 + r() * 0.6, 1.5 + r() * 2, pick(r, MOSS_LIGHT), 0.8);
    }
  }
  ctx.restore();
  return canvas;
}

/** Paint the backdrop: a dark, mossy wood with warm light filtering in from the top. */
export function paintBackdrop(canvas: HTMLCanvasElement, w: number, h: number, dpr: number): void {
  canvas.width = Math.round(w * dpr);
  canvas.height = Math.round(h * dpr);
  const ctx = canvas.getContext('2d')!;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  const r = rng(12345);

  const g = ctx.createLinearGradient(0, 0, 0, h);
  g.addColorStop(0, '#26352c');
  g.addColorStop(0.45, '#15211f');
  g.addColorStop(1, '#0c1414');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);

  // Warm light through the canopy.
  const glow = ctx.createRadialGradient(w * 0.35, -h * 0.05, 0, w * 0.35, -h * 0.05, Math.max(w, h) * 0.6);
  glow.addColorStop(0, 'rgba(226, 214, 128, 0.32)');
  glow.addColorStop(0.5, 'rgba(160, 170, 90, 0.10)');
  glow.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, w, h);

  ctx.lineCap = 'round';
  // Dark boulders looming in the background, each a cluster of slate strokes.
  const boulders = Math.round((w * h) / 90000) + 4;
  for (let k = 0; k < boulders; k++) {
    const cx = r() * w;
    const cy = h * (0.25 + r() * 0.8);
    const rx = 80 + r() * 220;
    const ry = rx * (0.5 + r() * 0.4);
    for (let i = 0; i < rx * 1.2; i++) {
      const t = r() * Math.PI * 2;
      const d = Math.sqrt(r());
      const x = cx + Math.cos(t) * rx * d;
      const y = cy + Math.sin(t) * ry * d;
      const top = y < cy - ry * 0.4 * d;
      const color = top && r() < 0.35 ? pick(r, ['#4a5a2e', '#5b6a33', '#3d4d2c']) : pick(r, ['#1a2629', '#212f33', '#162024', '#27363a']);
      stroke(ctx, x, y, 10 + r() * 24, -0.7 + r() * 1.4, 5 + r() * 8, color, 0.35 + r() * 0.3);
    }
  }
  // Foliage texture, lighter toward the top where the light comes through.
  const colors = ['#1f3029', '#263a30', '#1a2a2b', '#2e4235', '#203236'];
  const n = Math.min(1600, (w * h) / 900);
  for (let i = 0; i < n; i++) {
    const y = Math.pow(r(), 1.6) * h;
    const lit = r() < 0.12 * (1 - y / h) ** 2;
    const color = lit ? pick(r, ['#6c7a3a', '#8a9048', '#5a6a36']) : pick(r, colors);
    stroke(ctx, r() * w, y, 10 + r() * 26, -0.9 + r() * 1.8, 4 + r() * 7, color, 0.2 + r() * 0.25);
  }
  ctx.globalAlpha = 1;
}

/** Roughly normal random number (mean 0, sd 1). */
function gauss(r: () => number): number {
  return (r() + r() + r() + r() - 2) * 1.7;
}

/**
 * Paint the patch of island under the cube: slate ground with clumps of moss,
 * darkening toward the edges so it fades into the backdrop.
 */
export function paintGround(size: number, seed: number): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const r = rng(seed);
  ctx.fillStyle = '#1b252a';
  ctx.fillRect(0, 0, size, size);
  ctx.lineCap = 'round';
  const n = (size * size) / 60;
  for (let i = 0; i < n; i++) {
    stroke(ctx, r() * size, r() * size, 8 + r() * 20, r() * Math.PI, 4 + r() * 7, pick(r, SLATE), 0.4 + r() * 0.4);
  }
  // Sparse, dim clumps of moss: the ground sets the mood; the stones in the tank carry the bright moss.
  const clumps = Math.round(size / 90);
  for (let k = 0; k < clumps; k++) {
    const cx = r() * size;
    const cy = r() * size;
    const rad = 20 + r() * 50;
    for (let i = 0; i < rad * 2; i++) {
      const t = r() * Math.PI * 2;
      const d = Math.sqrt(r()) * rad;
      const color = r() < 0.8 ? pick(r, ['#4a5a2e', '#5b6a33', '#3d4d2c']) : pick(r, MOSS);
      stroke(ctx, cx + Math.cos(t) * d, cy + Math.sin(t) * d, 6 + r() * 12, r() * Math.PI, 3 + r() * 5, color, 0.35 + r() * 0.3);
    }
  }
  ctx.globalAlpha = 1;
  // Fade to the backdrop's darkest tone at the edges.
  const fade = ctx.createRadialGradient(size / 2, size / 2, size * 0.2, size / 2, size / 2, size * 0.5);
  fade.addColorStop(0, 'rgba(12, 20, 20, 0)');
  fade.addColorStop(1, 'rgba(12, 20, 20, 1)');
  ctx.fillStyle = fade;
  ctx.fillRect(0, 0, size, size);
  return canvas;
}

// The wrecked ship (docs/img_1.png): pale teal paint flaking off to orange
// rust, dark rust below the old waterline, streaks running down from the rail
// and the portholes, and a weathered white wheelhouse.
const TEAL = ['#a8d5c8', '#8cc3b6', '#b9e0d4', '#7fb3a8', '#c8e6dc', '#95c9bd'];
const RUST = ['#d9893a', '#c46a2c', '#e8a458', '#b8582a', '#cf7a34'];
const RUST_DARK = ['#5a3b26', '#6b4128', '#3f2b1f', '#7a4a2a', '#4d3322'];
const HOUSE_WHITE = ['#e6ede8', '#d5e2dc', '#f2f5f0', '#c9dad3', '#dfe9e2'];

function newCanvas(w: number, h: number, dpr: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.ceil(w * dpr));
  canvas.height = Math.max(1, Math.ceil(h * dpr));
  const ctx = canvas.getContext('2d')!;
  ctx.scale(dpr, dpr);
  ctx.lineCap = 'round';
  return [canvas, ctx];
}

/** A rust patch: a cluster of orange strokes, with a darker core. */
function rustPatch(ctx: CanvasRenderingContext2D, r: () => number, cx: number, cy: number, rad: number): void {
  for (let i = 0; i < rad * 1.6; i++) {
    const t = r() * Math.PI * 2;
    const d = Math.sqrt(r()) * rad;
    const color = d < rad * 0.35 && r() < 0.5 ? pick(r, RUST_DARK) : pick(r, RUST);
    stroke(ctx, cx + Math.cos(t) * d, cy + Math.sin(t) * d * 0.7, 4 + r() * 9, r() * Math.PI, 2.5 + r() * 4, color, 0.55 + r() * 0.4);
  }
}

/** A rust streak running down from (x, y). */
function drip(ctx: CanvasRenderingContext2D, r: () => number, x: number, y: number, len: number): void {
  for (let k = 0; k < 3; k++) {
    stroke(ctx, x + (r() - 0.5) * 3, y + len / 2, len * (0.6 + r() * 0.4), Math.PI / 2 + (r() - 0.5) * 0.12, 1.5 + r() * 2.5, pick(r, RUST), 0.35 + r() * 0.3);
  }
}

/**
 * One side of the hull, `w` (stern → bow, left to right) × `h` (deck edge at
 * the top, keel at the bottom) CSS pixels at `dpr`.
 */
export function paintHull(w: number, h: number, dpr: number, seed: number): HTMLCanvasElement {
  const [canvas, ctx] = newCanvas(w, h, dpr);
  const r = rng(seed);
  ctx.fillStyle = '#8cc3b6';
  ctx.fillRect(0, 0, w, h);
  // Teal paint, in long strokes along the hull.
  for (let i = 0; i < (w * h) / 30; i++) {
    stroke(ctx, r() * w, r() * h, 8 + r() * 16, (r() - 0.5) * 0.4, 3 + r() * 5, pick(r, TEAL), 0.6 + r() * 0.35);
  }
  // Dark rust below the old waterline, ragged where it meets the paint.
  const water = h * 0.62;
  for (let i = 0; i < (w * (h - water)) / 14; i++) {
    const y = water + Math.pow(r(), 0.7) * (h - water) - (r() < 0.2 ? r() * h * 0.12 : 0);
    stroke(ctx, r() * w, y, 6 + r() * 14, (r() - 0.5) * 0.5, 3 + r() * 5, r() < 0.75 ? pick(r, RUST_DARK) : pick(r, RUST), 0.6 + r() * 0.35);
  }
  // Orange rust breaking through the paint, most of it low and toward the ends.
  const patches = Math.round(w / 28);
  for (let k = 0; k < patches; k++) {
    const x = r() * w;
    const y = h * (0.15 + 0.6 * Math.pow(r(), 0.8));
    rustPatch(ctx, r, x, y, 8 + r() * 22);
  }
  // A rusted rail along the deck edge.
  for (let x = 0; x < w; x += 4) stroke(ctx, x + r() * 4, 2 + r() * 4, 8 + r() * 8, (r() - 0.5) * 0.2, 3 + r() * 3, pick(r, RUST), 0.8);
  // Streaks running down from the rail.
  for (let k = 0; k < w / 14; k++) drip(ctx, r, r() * w, 4, h * (0.1 + r() * 0.35));
  // Portholes along the middle of the hull, each weeping rust.
  const holes = 5;
  for (let k = 0; k < holes; k++) {
    const x = w * (0.2 + (0.55 * k) / (holes - 1)) + (r() - 0.5) * 6;
    const y = h * 0.3;
    const rad = Math.max(3, h * 0.055);
    drip(ctx, r, x, y + rad, h * (0.15 + r() * 0.2));
    ctx.globalAlpha = 1;
    ctx.fillStyle = pick(r, RUST);
    ctx.beginPath();
    ctx.arc(x, y, rad * 1.35, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#2a2622';
    ctx.beginPath();
    ctx.arc(x, y, rad, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;
  return canvas;
}

/** The deck: old teal paint worn through to rust in patches, like the hull. */
export function paintDeck(w: number, h: number, dpr: number, seed: number): HTMLCanvasElement {
  const [canvas, ctx] = newCanvas(w, h, dpr);
  const r = rng(seed);
  ctx.fillStyle = '#8cc3b6';
  ctx.fillRect(0, 0, w, h);
  for (let i = 0; i < (w * h) / 20; i++) {
    const color = r() < 0.6 ? pick(r, TEAL) : r() < 0.75 ? pick(r, RUST) : pick(r, RUST_DARK);
    stroke(ctx, r() * w, r() * h, 6 + r() * 12, (r() - 0.5) * 0.3, 3 + r() * 4, color, 0.6 + r() * 0.35);
  }
  for (let k = 0; k < Math.max(1, Math.round(w / 50)); k++) rustPatch(ctx, r, r() * w, r() * h, 6 + r() * 10);
  ctx.globalAlpha = 1;
  return canvas;
}

/**
 * A wall of the deckhouse or wheelhouse: weathered white with rust running
 * down from the roof, and a row of dark windows when `windows` > 0.
 */
export function paintHouse(w: number, h: number, dpr: number, seed: number, windows: number): HTMLCanvasElement {
  const [canvas, ctx] = newCanvas(w, h, dpr);
  const r = rng(seed);
  ctx.fillStyle = '#dfe9e2';
  ctx.fillRect(0, 0, w, h);
  for (let i = 0; i < (w * h) / 22; i++) {
    stroke(ctx, r() * w, r() * h, 5 + r() * 10, (r() - 0.5) * 0.4, 2.5 + r() * 4, pick(r, HOUSE_WHITE), 0.6 + r() * 0.35);
  }
  // Grime and rust low down, and patches here and there.
  for (let i = 0; i < w / 3; i++) stroke(ctx, r() * w, h - r() * h * 0.25, 5 + r() * 8, (r() - 0.5) * 0.4, 2 + r() * 3, pick(r, RUST), 0.35 + r() * 0.3);
  for (let k = 0; k < Math.max(1, Math.round(w / 60)); k++) rustPatch(ctx, r, r() * w, h * (0.3 + r() * 0.6), 5 + r() * 8);
  if (windows > 0) {
    const gap = w / (windows * 3 + 1);
    const ww = gap * 2;
    for (let k = 0; k < windows; k++) {
      const x = gap + k * (ww + gap);
      ctx.globalAlpha = 1;
      ctx.fillStyle = '#26323a';
      ctx.fillRect(x, h * 0.18, ww, h * 0.42);
      // A glint of sky on the glass.
      ctx.fillStyle = 'rgba(185, 220, 239, 0.35)';
      ctx.fillRect(x + ww * 0.1, h * 0.22, ww * 0.25, h * 0.12);
      drip(ctx, r, x + ww * (0.2 + r() * 0.6), h * 0.6, h * 0.3);
    }
  }
  for (let k = 0; k < w / 16; k++) drip(ctx, r, r() * w, 2, h * (0.15 + r() * 0.35));
  ctx.globalAlpha = 1;
  return canvas;
}

/**
 * Draw a stroke on a tile so it wraps around the edges: a stroke crossing the
 * right edge carries on at the left, and so on, so the tile repeats with no
 * seams.
 */
function wrappedStroke(ctx: CanvasRenderingContext2D, size: number, x: number, y: number, len: number, angle: number, width: number, color: string, alpha: number): void {
  const reach = len / 2 + width;
  for (const ox of [-size, 0, size]) {
    if (x + ox < -reach || x + ox > size + reach) continue;
    for (const oy of [-size, 0, size]) {
      if (y + oy < -reach || y + oy > size + reach) continue;
      stroke(ctx, x + ox, y + oy, len, angle, width, color, alpha);
    }
  }
}

/**
 * A seamless tile of slate, `size` pixels square: the 2D rocks' strokes over a
 * mid slate, with a few light glints and dark cracks. For the boulders.
 */
export function paintSlateTile(size: number, seed: number): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const r = rng(seed);
  ctx.fillStyle = '#2f3f47';
  ctx.fillRect(0, 0, size, size);
  ctx.lineCap = 'round';
  const n = (size * size) / 45;
  for (let i = 0; i < n; i++) {
    const angle = -0.6 + r() * 1.2 + (r() < 0.3 ? Math.PI / 2 : 0);
    wrappedStroke(ctx, size, r() * size, r() * size, 5 + r() * 14, angle, 2.5 + r() * 4.5, pick(r, SLATE), 0.55 + r() * 0.35);
  }
  for (let i = 0; i < n * 0.1; i++) {
    wrappedStroke(ctx, size, r() * size, r() * size, 4 + r() * 8, -0.3 + r() * 0.6, 1.5 + r() * 2.5, pick(r, SLATE_LIGHT), 0.5);
  }
  for (let i = 0; i < n * 0.08; i++) {
    wrappedStroke(ctx, size, r() * size, r() * size, 6 + r() * 12, -0.2 + r() * 0.4, 2 + r() * 3, pick(r, DARK), 0.6);
  }
  // Warm weathering, as on sea rocks: patches of ochre and olive over the slate.
  const OCHRE = ['#7a6638', '#8a7140', '#5e5232', '#6b5a35', '#4d4a2c'];
  for (let k = 0; k < Math.round(size / 40); k++) {
    const cx = r() * size;
    const cy = r() * size;
    const rad = 15 + r() * 40;
    for (let i = 0; i < rad * 1.5; i++) {
      const t = r() * Math.PI * 2;
      const d = Math.sqrt(r()) * rad;
      wrappedStroke(ctx, size, cx + Math.cos(t) * d, cy + Math.sin(t) * d, 6 + r() * 12, -0.6 + r() * 1.2, 3 + r() * 4, pick(r, OCHRE), 0.35 + r() * 0.35);
    }
  }
  // Dark cracks, mostly running up and down.
  for (let i = 0; i < size / 12; i++) {
    wrappedStroke(ctx, size, r() * size, r() * size, 14 + r() * 30, Math.PI / 2 + (r() - 0.5) * 0.7, 1.2 + r() * 1.8, pick(r, DARK), 0.75);
  }
  ctx.globalAlpha = 1;
  return canvas;
}

/**
 * A seamless tile of moss, `size` pixels square, on a transparent background:
 * clumps of the 2D moss strokes with shaded hollows and pale highlights. Its
 * alpha is patchy, so the moss's edge on a boulder is ragged rather than a
 * clean line.
 */
export function paintMossTile(size: number, seed: number): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const r = rng(seed);
  ctx.lineCap = 'round';
  const shade = ['#4a5a2e', '#5b6a33', '#6f8b2b'];
  const clumps = Math.round((size * size) / 2500);
  for (let k = 0; k < clumps; k++) {
    const cx = r() * size;
    const cy = r() * size;
    const rad = 14 + r() * 34;
    for (let i = 0; i < rad * 3; i++) {
      const t = r() * Math.PI * 2;
      const d = Math.sqrt(r()) * rad;
      const color = r() < 0.3 ? pick(r, shade) : pick(r, MOSS);
      wrappedStroke(ctx, size, cx + Math.cos(t) * d, cy + Math.sin(t) * d, 5 + r() * 12, r() * Math.PI, 2.5 + r() * 4, color, 0.7 + r() * 0.3);
    }
  }
  for (let i = 0; i < (size * size) / 400; i++) {
    wrappedStroke(ctx, size, r() * size, r() * size, 3 + r() * 7, r() * Math.PI, 1.5 + r() * 2, pick(r, MOSS_LIGHT), 0.7);
  }
  ctx.globalAlpha = 1;
  return canvas;
}
