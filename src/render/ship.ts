import * as THREE from 'three';
import { paintDeck, paintHouse, paintHull, rng } from '../paint';
import { deckHeight, HOUSE, houseBase, HULL, hullPoint, SHIP_ORIGIN } from '../ship';

// The wrecked ship from docs/img_1.png, built from the shape in ship.ts and
// painted with the same brush strokes as the stones: a lofted hull that
// narrows to a raked bow, a deck with a long open after deck, a deckhouse
// with a windowed wheelhouse, railings along the stern (a few posts missing)
// and a leaning mast. It lies pitched bow-up, bow out of the water. The water
// collides with exactly this shape (ship.ts's insideShip, baked into a signed
// distance field). Unlit, like everything else: the shading is in the paint.

/** Texture pixels per meter: the stones' scale, so strokes match. */
const PX_PER_M = 400;
const DPR = 2;

const L = HULL.length;
const ALONG = 48;
const AROUND = 12;

const map = (canvas: HTMLCanvasElement) => {
  const t = new THREE.CanvasTexture(canvas);
  t.anisotropy = 4;
  return t;
};

function hullSide(side: number): THREE.BufferGeometry {
  const pos: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];
  for (let i = 0; i <= ALONG; i++) {
    for (let j = 0; j <= AROUND; j++) {
      const t = i / ALONG;
      const s = j / AROUND;
      pos.push(...hullPoint(t, s, side));
      uv.push(side > 0 ? t : 1 - t, s);
    }
  }
  const row = AROUND + 1;
  for (let i = 0; i < ALONG; i++) {
    for (let j = 0; j < AROUND; j++) {
      const a = i * row + j;
      idx.push(a, a + row, a + row + 1, a, a + row + 1, a + 1);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  return g;
}

/** The flat stern, closing the hull at t = 0. */
function transom(): THREE.BufferGeometry {
  const pos: number[] = [0, deckHeight(0) / 2, 0];
  const uv: number[] = [0.03, 0.5];
  for (let j = AROUND; j >= 0; j--) {
    pos.push(...hullPoint(0, j / AROUND, -1));
    uv.push(0.02, j / AROUND);
  }
  for (let j = 1; j <= AROUND; j++) {
    pos.push(...hullPoint(0, j / AROUND, 1));
    uv.push(0.04, j / AROUND);
  }
  const idx: number[] = [];
  const n = pos.length / 3;
  for (let k = 1; k < n - 1; k++) idx.push(0, k, k + 1);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  return g;
}

/** The deck: a strip between the two deck edges, closing to a point at the bow. */
function deck(): THREE.BufferGeometry {
  const pos: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];
  for (let i = 0; i <= ALONG; i++) {
    const t = i / ALONG;
    pos.push(...hullPoint(t, 1, -1), ...hullPoint(t, 1, 1));
    uv.push(t, 0, t, 1);
    if (i < ALONG) {
      const a = 2 * i;
      idx.push(a, a + 2, a + 3, a, a + 3, a + 1);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  return g;
}

/** A deckhouse or wheelhouse: a box with painted walls, windows on the front and sides. */
function house(x0: number, x1: number, y0: number, height: number, halfWidth: number, windows: [number, number], seed: number): THREE.Mesh {
  const len = x1 - x0;
  const px = (m: number) => Math.max(8, m * PX_PER_M);
  const wall = (w: number, n: number, sd: number) => new THREE.MeshBasicMaterial({ map: map(paintHouse(px(w), px(height), DPR, sd, n)) });
  const [front, side] = windows;
  // Roofs in the same weathered white as the walls: from above, the wheelhouse should read white, as in the painting.
  const roof = new THREE.MeshBasicMaterial({ map: map(paintHouse(px(len), px(2 * halfWidth), DPR, seed + 9, 0)) });
  const under = new THREE.MeshBasicMaterial({ color: '#3f2b1f' });
  // BoxGeometry face order: +x (front, toward the bow), −x, +y, −y, +z, −z.
  const mats = [
    wall(2 * halfWidth, front, seed + 1),
    wall(2 * halfWidth, 0, seed + 2),
    roof,
    under,
    wall(len, side, seed + 3),
    wall(len, side, seed + 4),
  ];
  const m = new THREE.Mesh(new THREE.BoxGeometry(len, height, 2 * halfWidth), mats);
  m.position.set((x0 + x1) / 2, y0 + height / 2, 0);
  return m;
}

/** Railings along both sides of the after deck, rusted, with a few posts gone. */
function railings(seed: number): THREE.Group {
  const g = new THREE.Group();
  const rust = new THREE.MeshBasicMaterial({ color: '#7a4a2a' });
  const r = rng(seed);
  const post = new THREE.BoxGeometry(0.004, 0.028, 0.004);
  const tEnd = 0.55;
  for (const side of [-1, 1]) {
    for (let x = 0.01; x <= tEnd * L; x += 0.035) {
      if (r() < 0.15) continue; // lost to the sea
      const [px, py, pz] = hullPoint(x / L, 1, side);
      const m = new THREE.Mesh(post, rust);
      m.position.set(px, py + 0.014, pz * 0.96);
      m.rotation.z = (r() - 0.5) * 0.25; // bent
      g.add(m);
    }
    const [, y0, z0] = hullPoint(0, 1, side);
    const rail = new THREE.Mesh(new THREE.BoxGeometry(tEnd * L, 0.004, 0.004), rust);
    rail.position.set((tEnd * L) / 2, y0 + 0.028 + HULL.sheer * 0.05, z0 * 0.96);
    g.add(rail);
  }
  return g;
}

/** The mast on the wheelhouse roof, leaning a little, with a crossbar. */
function mast(x: number, y0: number): THREE.Group {
  const g = new THREE.Group();
  const paint = new THREE.MeshBasicMaterial({ color: '#b8c8c0' });
  const rust = new THREE.MeshBasicMaterial({ color: '#8a5a36' });
  const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.0025, 0.0035, 0.13, 6), paint);
  pole.position.y = 0.065;
  const bar = new THREE.Mesh(new THREE.BoxGeometry(0.004, 0.004, 0.06), rust);
  bar.position.y = 0.1;
  const bar2 = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.003, 0.003), rust);
  bar2.position.set(0.008, 0.11, 0);
  g.add(pole, bar, bar2);
  g.position.set(x, y0, 0);
  g.rotation.z = -0.14;
  g.rotation.x = 0.06;
  return g;
}

/** The wreck, placed in the cube's frame where ship.ts says it lies. */
export function buildShip(): THREE.Group {
  const seed = 20260930;
  const ship = new THREE.Group();
  const px = (m: number) => Math.max(8, m * PX_PER_M);
  // Keel to deck edge around the hull's side, about.
  const girth = deckHeight(0.5) + HULL.halfWidth;
  const sideMat = (sd: number) =>
    new THREE.MeshBasicMaterial({ map: map(paintHull(px(L + HULL.rake), px(girth), DPR, sd)), side: THREE.DoubleSide });
  const hullMat = sideMat(seed + 1);
  ship.add(new THREE.Mesh(hullSide(1), hullMat));
  ship.add(new THREE.Mesh(hullSide(-1), sideMat(seed + 2)));
  ship.add(new THREE.Mesh(transom(), hullMat));
  const deckMat = new THREE.MeshBasicMaterial({ map: map(paintDeck(px(L), px(2 * HULL.halfWidth), DPR, seed + 3)), side: THREE.DoubleSide });
  ship.add(new THREE.Mesh(deck(), deckMat));

  const { lower, wheel } = HOUSE;
  const houseDeck = houseBase();
  ship.add(house(lower.x0, lower.x1, houseDeck, lower.height, lower.halfWidth, [0, 2], seed + 10));
  const wheelBase = houseDeck + lower.height;
  ship.add(house(wheel.x0, wheel.x1, wheelBase, wheel.height, wheel.halfWidth, [3, 3], seed + 20));
  ship.add(mast((wheel.x0 + wheel.x1) / 2, wheelBase + wheel.height));
  ship.add(railings(seed + 30));

  // Lying where it came to rest: listed a little to one side, then pitched
  // bow-up about its stern. 'ZYX' applies the list (x) first, then the pitch
  // (z), exactly as ship.ts's toCube does for the collision shape.
  ship.rotation.set((HULL.list * Math.PI) / 180, 0, (HULL.pitch * Math.PI) / 180, 'ZYX');
  ship.position.set(SHIP_ORIGIN.x, SHIP_ORIGIN.y, SHIP_ORIGIN.z);
  return ship;
}
