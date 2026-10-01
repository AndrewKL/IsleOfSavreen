// The wrecked ship from docs/img_1.png, resting on the tank floor, bow toward
// +x, pitched bow-up with its bow out of the water and its stern sunk. Its
// shape is shared here by the renderer (render/ship.ts builds the painted
// model from it) and the simulation (insideShip is baked into a signed
// distance field the water collides with), so the two always match. DOM-free.

export type Vec3 = [number, number, number];

/** Where the ship's stern rests, at the keel on the centerline, in the cube's frame: the point it's pitched about. */
export const SHIP_ORIGIN = { x: 0.1, y: 0.05, z: 0.55 } as const;

export const HULL = {
  /** Keel length, stern to where the bow's stem meets the keel (m). */
  length: 0.66,
  /** Half the beam: the hull is 19 cm wide. */
  halfWidth: 0.095,
  /** Keel to deck edge at the stern; the deck sheers up toward the bow by `sheer`. */
  depth: 0.13,
  sheer: 0.03,
  /** How far the top of the stem leans forward of its foot (a raked bow). */
  rake: 0.035,
  /** Length of the bow, where the sides curve in to a point (m). */
  bowLength: 0.21,
  /** Length over which the keel curves up into the bow's forefoot (m). */
  forefoot: 0.13,
  /** A slight list to one side (degrees), as a wreck would lie. */
  list: 4,
  /** Bow-up pitch (degrees), about the stern: lifts the bow clear of the water. */
  pitch: 15,
} as const;

const L = HULL.length;
const taperStart = 1 - HULL.bowLength / L;
const forefootStart = 1 - HULL.forefoot / L;

/** Deck height above the keel line at position t (0 = stern, 1 = bow). */
export const deckHeight = (t: number) => HULL.depth + HULL.sheer * t * t;

/** Half-width of the hull at t: full through the middle, curving in to a point at the bow. */
export const halfWidthAt = (t: number) =>
  t <= taperStart ? HULL.halfWidth : HULL.halfWidth * Math.cos((((t - taperStart) / (1 - taperStart)) * Math.PI) / 2);

/** Height of the keel above the keel line at t: straight, curving up into the bow's forefoot. */
export const keelAt = (t: number) => 0.025 * Math.max(0, (t - forefootStart) / (1 - forefootStart)) ** 2;

/** A point on the hull, in the ship's own frame, at t (stern → bow) and s (keel → deck edge), on the side `side` (±1). */
export function hullPoint(t: number, s: number, side: number): Vec3 {
  const theta = (s * Math.PI) / 2;
  const keel = keelAt(t);
  // Flat bottom, round bilge, near-vertical topsides.
  const lat = halfWidthAt(t) * Math.min(1, 1.25 * Math.sin(theta));
  const y = keel + (deckHeight(t) - keel) * (1 - Math.cos(theta));
  // The stem leans forward toward the top.
  const x = t * L + HULL.rake * (y / deckHeight(t)) * t ** 3;
  return [x, y, side * lat];
}

/**
 * The deckhouse (lower) and wheelhouse (upper) on deck, just aft of midships,
 * in the ship's frame. The long after deck behind them is open.
 */
export const HOUSE = {
  lower: { x0: 0.18, x1: 0.38, height: 0.05, halfWidth: 0.05 },
  wheel: { x0: 0.2, x1: 0.34, height: 0.055, halfWidth: 0.045 },
} as const;

/** Where the deckhouse stands: the deck height at its middle. */
export const houseBase = () => deckHeight((HOUSE.lower.x0 + HOUSE.lower.x1) / 2 / L);

const rad = (deg: number) => (deg * Math.PI) / 180;

/**
 * A point in the ship's frame → the cube's frame: listed about its length
 * (x), then pitched bow-up about its width (z), then placed at SHIP_ORIGIN.
 * The renderer applies the same rotation (Euler order 'ZYX').
 */
export function toCube([x, y, z]: Vec3): Vec3 {
  const cl = Math.cos(rad(HULL.list));
  const sl = Math.sin(rad(HULL.list));
  // List: rotate about x.
  const y1 = y * cl - z * sl;
  const z1 = y * sl + z * cl;
  const cp = Math.cos(rad(HULL.pitch));
  const sp = Math.sin(rad(HULL.pitch));
  // Pitch: rotate about z, raising +x (the bow).
  return [SHIP_ORIGIN.x + x * cp - y1 * sp, SHIP_ORIGIN.y + x * sp + y1 * cp, SHIP_ORIGIN.z + z1];
}

/** The inverse of toCube: a point in the cube's frame → the ship's own frame. */
export function toShip([X, Y, Z]: Vec3): Vec3 {
  const x0 = X - SHIP_ORIGIN.x;
  const y0 = Y - SHIP_ORIGIN.y;
  const z0 = Z - SHIP_ORIGIN.z;
  const cp = Math.cos(rad(HULL.pitch));
  const sp = Math.sin(rad(HULL.pitch));
  const x = x0 * cp + y0 * sp;
  const y1 = -x0 * sp + y0 * cp;
  const cl = Math.cos(rad(HULL.list));
  const sl = Math.sin(rad(HULL.list));
  return [x, y1 * cl + z0 * sl, -y1 * sl + z0 * cl];
}

/** Whether a point in the ship's own frame is inside the hull (below the deck). */
function insideHull([x, y, z]: Vec3): boolean {
  if (y < 0) return false;
  // Invert x = t·L + rake·(y / deck)·t³ for t: the stem leans forward near the top.
  let t = x / L;
  for (let it = 0; it < 3; it++) t = (x - HULL.rake * (y / deckHeight(t)) * Math.max(0, t) ** 3) / L;
  if (t < 0 || t > 1) return false;
  const keel = keelAt(t);
  const deck = deckHeight(t);
  if (y < keel || y > deck) return false;
  // Invert y = keel + (deck − keel)(1 − cos θ) for θ, then the half-width at that height.
  const theta = Math.acos(Math.min(1, Math.max(-1, 1 - (y - keel) / (deck - keel))));
  return Math.abs(z) <= halfWidthAt(t) * Math.min(1, 1.25 * Math.sin(theta));
}

/** Whether a point in the ship's own frame is inside the deckhouse or wheelhouse. */
function insideHouses([x, y, z]: Vec3): boolean {
  let base = houseBase();
  for (const hs of [HOUSE.lower, HOUSE.wheel]) {
    if (x >= hs.x0 && x <= hs.x1 && y >= base && y <= base + hs.height && Math.abs(z) <= hs.halfWidth) return true;
    base += hs.height;
  }
  return false;
}

/**
 * Whether a point in the cube's frame is inside the ship: its hull or its
 * houses. The mast and railings are thinner than a particle and don't block
 * the water.
 */
export function insideShip(p: Vec3): boolean {
  const q = toShip(p);
  return insideHull(q) || insideHouses(q);
}

/** Gaps under the hull thinner than this are filled in the collision shape (m): about two particle radii. */
const MIN_GAP = 0.025;

/**
 * The shape the water collides with: the ship, plus the thin wedge under its
 * sunken stern where the pitched hull meets the floor. That gap is thinner
 * than a particle, so water can't be there anyway, and leaving it open traps
 * particles between the hull (pushing down) and the floor (pushing up).
 * `floor` is the height of the tank floor in the cube's frame.
 */
export function shipSolid(p: Vec3, floor: number): boolean {
  if (insideShip(p)) return true;
  const gap = floor + MIN_GAP - p[1];
  if (gap <= 0) return false;
  // Solid if the hull is directly above, within the thin gap.
  for (let dy = 0.002; dy <= gap; dy += 0.002) if (insideShip([p[0], p[1] + dy, p[2]])) return true;
  return false;
}

/** Corners of a box, in the cube's frame, that contains the whole ship. */
export function shipBounds(): [Vec3, Vec3] {
  const lo: Vec3 = [Infinity, Infinity, Infinity];
  const hi: Vec3 = [-Infinity, -Infinity, -Infinity];
  const add = (p: Vec3) => {
    for (let k = 0; k < 3; k++) {
      lo[k] = Math.min(lo[k], p[k]);
      hi[k] = Math.max(hi[k], p[k]);
    }
  };
  for (let i = 0; i <= 40; i++) for (let j = 0; j <= 12; j++) for (const side of [-1, 1]) add(toCube(hullPoint(i / 40, j / 12, side)));
  let base = houseBase();
  for (const hs of [HOUSE.lower, HOUSE.wheel]) {
    for (const x of [hs.x0, hs.x1]) for (const y of [base, base + hs.height]) for (const z of [-hs.halfWidth, hs.halfWidth]) add(toCube([x, y, z]));
    base += hs.height;
  }
  return [lo, hi];
}
