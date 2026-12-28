import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { CONFIG } from '../config';
import { rng } from '../paint';
import { deckHeight, halfWidthAt, HOUSE, houseBase, HULL, hullPoint, SHIP_ORIGIN, type Vec3 } from '../ship';
import { clamp01, type Coat, COATS, paintSteel, smooth } from '../weather';

// The wrecked ship from docs/img_1.png, built from the shape in ship.ts: a
// lofted hull with a flared, raked bow, a bulwark around the foredeck, rub
// rails, a deckhouse and wheelhouse with overhanging roofs, railings, a
// leaning mast and a few deck fittings, in weathered painted steel
// (weather.ts). The water collides with the hull and houses (ship.ts's
// insideShip); the drawn houses stay inside those boxes, and everything else
// is thinner than a particle.
//
// No scene lights: like the boulders, the ship has a soft painted light fixed
// to it, and the shadows the houses cast on the deck are painted in.

/** Texture pixels per meter: about what the closest zoom shows on a high-density screen. */
const PX_PER_M = 1200;
const L = HULL.length;
const ALONG = 64;
const AROUND = 16;
/** Keel to deck edge around the hull's side, about (m). */
const GIRTH = 0.19;
const DECK_LENGTH = L + HULL.rake;
/** The old waterline, as a height above the keel (m). */
const OLD_WATERLINE = 0.066;
/** Portholes: position along the hull, and up its side (as hullPoint's t and s). */
const PORTHOLES = [0.17, 0.33, 0.49, 0.64, 0.78].map((t) => ({ t, s: 0.76 }));
const PORTHOLE_RADIUS = 0.0075;
/** Spacing of the hull's frames, which show through its plating (m). */
const FRAME = 0.034;

/** The bulwark: the hull's side carried up above the deck around the bow. */
const BULWARK_START = 0.52;
const bulwarkHeight = (t: number) => 0.02 * smooth(BULWARK_START, BULWARK_START + 0.03, t) + 0.014 * smooth(BULWARK_START, 1, t);
function bulwarkPoint(t: number, up: number, side: number, inset = 0): Vec3 {
  const [x, y, z] = hullPoint(t, 1, side);
  const h = bulwarkHeight(t) * up;
  const out = 0.2 * h * Math.min(1, halfWidthAt(t) / 0.03);
  return [x + 0.25 * h * t ** 3 - inset * smooth(0.9, 1, t), y + h, side * Math.max(0, Math.abs(z) + out - inset)];
}

const POSE = new THREE.Quaternion().setFromEuler(
  // The list (x) first, then the pitch (z), exactly as ship.ts's toCube does for the collision shape.
  new THREE.Euler((HULL.list * Math.PI) / 180, 0, (HULL.pitch * Math.PI) / 180, 'ZYX'),
);
const toShipFrame = POSE.clone().invert();
/** The boulders' painted light (upper front-left of the cube) and the cube's up, in the ship's frame. */
const LIGHT = new THREE.Vector3(-0.4, 0.8, 0.45).normalize().applyQuaternion(toShipFrame);
const UP = new THREE.Vector3(0, 1, 0).applyQuaternion(toShipFrame);

const VERT = /* glsl */ `
uniform vec3 u_up;
out vec2 v_uv;
out vec3 v_normal;
out float v_height;
void main() {
  v_uv = uv;
  v_normal = normal;
  v_height = dot(position, u_up);
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;

const FRAG = /* glsl */ `
layout(location = 0) out highp vec4 fragColor;
in vec2 v_uv;
in vec3 v_normal;
in float v_height;
uniform sampler2D t_map;
uniform vec3 u_light;
uniform vec3 u_up;
uniform float u_waterline;
void main() {
  vec3 n = normalize(v_normal) * (gl_FrontFacing ? 1.0 : -1.0);
  vec3 c = texture(t_map, v_uv).rgb;
  // Soft painted light, and darker underneath, where only the ground's light reaches.
  c *= mix(0.42, 1.06, smoothstep(-0.7, 1.0, dot(n, u_light)));
  c *= mix(0.6, 1.0, smoothstep(-0.9, 0.1, dot(n, u_up)));
  // Dark and wet where the tank's water reaches.
  c *= mix(0.68, 1.0, smoothstep(-0.004, 0.016, v_height - u_waterline));
  fragColor = vec4(c, 1.0);
}`;

function steel(canvas: HTMLCanvasElement): THREE.ShaderMaterial {
  const map = new THREE.CanvasTexture(canvas);
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.anisotropy = 8;
  return new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    vertexShader: VERT,
    fragmentShader: FRAG,
    side: THREE.DoubleSide,
    uniforms: {
      t_map: { value: map },
      u_light: { value: LIGHT },
      u_up: { value: UP },
      u_waterline: { value: CONFIG.grid.cellSize + CONFIG.water.depth - SHIP_ORIGIN.y },
    },
  });
}

/** A surface from a grid of points, `at(u, v)` with u and v from 0 to 1. */
function sheet(nu: number, nv: number, at: (u: number, v: number) => Vec3, uvAt = (u: number, v: number): [number, number] => [u, v]): THREE.BufferGeometry {
  const pos: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];
  for (let i = 0; i <= nu; i++) {
    for (let j = 0; j <= nv; j++) {
      pos.push(...at(i / nu, j / nv));
      uv.push(...uvAt(i / nu, j / nv));
      if (i < nu && j < nv) {
        const a = i * (nv + 1) + j;
        const b = a + nv + 1;
        idx.push(a, b, b + 1, a, b + 1, a + 1);
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

const range = (n: number, at: (k: number) => Vec3) => Array.from({ length: n + 1 }, (_, i) => at(i / n));

/** A round bar through the points. */
function bar(points: Vec3[], radius: number, sides = 6): THREE.BufferGeometry {
  const curve = new THREE.CatmullRomCurve3(points.map((p) => new THREE.Vector3(...p)));
  return new THREE.TubeGeometry(curve, points.length < 3 ? 1 : points.length * 2, radius, sides);
}

function box(center: Vec3, size: Vec3): THREE.BufferGeometry {
  return new THREE.BoxGeometry(...size).translate(...center);
}

function drum(center: Vec3, radius: number, height: number, across = false): THREE.BufferGeometry {
  const g = new THREE.CylinderGeometry(radius, radius, height, 12);
  if (across) g.rotateX(Math.PI / 2);
  return g.translate(...center);
}

/** Size of the steel tile that covers small parts (m). */
const PART_TILE = 0.25;

/** Many small parts as one mesh, textured by position so the rust keeps one scale across them. */
function parts(geos: THREE.BufferGeometry[], material: THREE.Material): THREE.Mesh {
  const flat = geos.map((g) => (g.index ? g.toNonIndexed() : g));
  const g = mergeGeometries(flat)!;
  const pos = g.attributes.position;
  const uv = g.attributes.uv;
  const n = g.attributes.normal;
  for (let i = 0; i < pos.count; i++) {
    // Projected along whichever axis the surface mostly faces, so nothing stretches.
    const [x, y, z] = [pos.getX(i), pos.getY(i), pos.getZ(i) + 0.12];
    const [ax, ay, az] = [Math.abs(n.getX(i)), Math.abs(n.getY(i)), Math.abs(n.getZ(i))];
    if (ay > ax && ay > az) uv.setXY(i, x / PART_TILE, z / PART_TILE);
    else if (ax > az) uv.setXY(i, z / PART_TILE, y / PART_TILE);
    else uv.setXY(i, x / PART_TILE, y / PART_TILE);
  }
  return new THREE.Mesh(g, material);
}

/** How dark a hull frame's line is at x: the plating between frames is dished in a little. */
const frameLine = (x: number) => Math.exp(-(((x / FRAME - Math.round(x / FRAME)) * FRAME) ** 2) / 0.0015 ** 2);

function hullPaint(seed: number): HTMLCanvasElement {
  return paintSteel(DECK_LENGTH, GIRTH, PX_PER_M, seed, COATS.hull, (x, y) => {
    const t = x / DECK_LENGTH;
    const s = 1 - y / GIRTH;
    const up = deckHeight(t) * (1 - Math.cos((s * Math.PI) / 2));
    const frame = frameLine(x + 0.12 * y);
    // Rust starts at the rail, the frames and the ends, and runs down.
    let run = 0.75 * Math.exp(-y / 0.035) + 0.3 * frame * Math.exp(-y / 0.08);
    let wear = 0.1 * Math.exp(-y / 0.012) + 0.05 * frame + 0.07 * smooth(0.45, 0, t) + 0.08 * smooth(0.93, 1, t);
    wear += 0.12 * smooth(OLD_WATERLINE + 0.035, OLD_WATERLINE, up);
    let shade = 1 - 0.1 * frame - 0.22 * Math.exp(-y / 0.005);
    // Plate seams: a horizontal strake and a few vertical butts.
    const seam = Math.min(Math.abs(y - 0.062), Math.abs(((x + 0.03) % 0.17) - 0.085));
    if (seam < 0.0008) shade *= 0.8;
    for (const p of PORTHOLES) {
      const dx = x - p.t * DECK_LENGTH;
      const dy = y - (1 - p.s) * GIRTH;
      const d = Math.hypot(dx, dy);
      wear += 0.16 * smooth(2.1 * PORTHOLE_RADIUS, PORTHOLE_RADIUS, d);
      if (dy > 0) run += 0.9 * Math.exp(-((dx / (PORTHOLE_RADIUS * 0.7)) ** 2)) * Math.exp(-dy / 0.03);
    }
    return { wear, run: clamp01(run), aboveWater: up - OLD_WATERLINE, shade, relief: -0.5 * frame };
  });
}

function hull(seed: number): THREE.Object3D[] {
  const out: THREE.Object3D[] = [];
  const bulwark = steel(
    paintSteel(DECK_LENGTH * (1 - BULWARK_START), 0.04, PX_PER_M, seed + 5, COATS.hull, (x, y) => {
      const frame = frameLine(x);
      return { wear: 0.02 + 0.1 * Math.exp(-y / 0.006) + 0.05 * frame, run: 0.7 * Math.exp(-y / 0.02), shade: 1 - 0.1 * frame };
    }),
  );
  const material = [steel(hullPaint(seed + 1)), steel(hullPaint(seed + 2))];
  const span = (u: number) => BULWARK_START + (1 - BULWARK_START) * u;
  for (const side of [1, -1]) {
    out.push(new THREE.Mesh(sheet(ALONG, AROUND, (t, s) => hullPoint(t, s, side)), material[side > 0 ? 0 : 1]));
    // Outside and inside of the bulwark, a few millimeters apart.
    for (const inset of [0, 0.003]) out.push(new THREE.Mesh(sheet(40, 2, (u, v) => bulwarkPoint(span(u), v, side, inset)), bulwark));
  }
  // The flat stern: the same section on both sides, closed across.
  const stern = sheet(
    12,
    AROUND,
    (u, s) => {
      const [x, y, z] = hullPoint(0, s, 1);
      return [x, y, z * (2 * u - 1)];
    },
    (u, s) => [0.02 + 0.25 * u, s],
  );
  out.push(new THREE.Mesh(stern, material[0]));
  return out;
}

/** How much of the painted light the houses block at a point on deck or on the lower roof, 0 to 1. */
function houseShadow(x: number, y: number, z: number): number {
  const base = houseBase();
  const boxes = [
    { ...HOUSE.lower, y0: base, y1: base + HOUSE.lower.height },
    { ...HOUSE.wheel, y0: base + HOUSE.lower.height, y1: base + HOUSE.lower.height + HOUSE.wheel.height },
  ];
  let blocked = 0;
  const SAMPLES = 6;
  for (let k = 0; k < SAMPLES; k++) {
    // A light of some width, so the shadow's edge softens with distance.
    const spread = (k / (SAMPLES - 1) - 0.5) * 0.3;
    const dir = [LIGHT.x + spread, LIGHT.y, LIGHT.z - spread * 0.6];
    const hit = boxes.some((b) => {
      let near = 0;
      let far = Infinity;
      const slabs = [[x, b.x0, b.x1], [y, b.y0, b.y1], [z, -b.halfWidth, b.halfWidth]];
      for (let a = 0; a < 3; a++) {
        const [o, lo, hi] = slabs[a];
        const p = (lo - o) / dir[a];
        const q = (hi - o) / dir[a];
        near = Math.max(near, Math.min(p, q));
        far = Math.min(far, Math.max(p, q));
      }
      return near < far;
    });
    if (hit) blocked++;
  }
  return blocked / SAMPLES;
}

/** Distance outside a rectangle on the deck (0 inside). */
const outside = (x: number, z: number, x0: number, x1: number, halfWidth: number) =>
  Math.hypot(Math.max(x0 - x, 0, x - x1), Math.max(Math.abs(z) - halfWidth, 0));

/** Raised hatches on the after deck and foredeck. */
const HATCHES = [
  { x0: 0.055, x1: 0.13, halfWidth: 0.036, height: 0.011 },
  { x0: 0.425, x1: 0.48, halfWidth: 0.027, height: 0.01 },
];

function deck(seed: number): THREE.Mesh {
  const width = 2 * HULL.halfWidth;
  const paint = paintSteel(DECK_LENGTH, width, PX_PER_M, seed, COATS.deck, (x, y) => {
    const z = HULL.halfWidth - y;
    const t = Math.min(1, x / DECK_LENGTH);
    const edge = halfWidthAt(t) - Math.abs(z);
    const wall = outside(x, z, HOUSE.lower.x0, HOUSE.lower.x1, HOUSE.lower.halfWidth);
    let shade = (1 - 0.42 * houseShadow(x, deckHeight(t) + 0.001, z)) * (1 - 0.35 * Math.exp(-wall / 0.007));
    for (const h of HATCHES) shade *= 1 - 0.4 * Math.exp(-outside(x, z, h.x0, h.x1, h.halfWidth) / 0.004);
    if (t > BULWARK_START) shade *= 1 - 0.4 * Math.exp(-Math.max(0, edge) / 0.008);
    // Plates laid across the deck.
    const seam = Math.min(Math.abs((x % 0.075) - 0.0375), Math.abs(Math.abs(z) - 0.03));
    if (seam < 0.0007) shade *= 0.78;
    return { shade, wear: 0.03 + 0.09 * Math.exp(-Math.max(0, edge) / 0.01) + 0.06 * Math.exp(-wall / 0.01) };
  });
  const g = sheet(
    ALONG,
    2,
    (t, v) => {
      const [x, y, z] = hullPoint(t, 1, 1);
      return [x, y, z * (2 * v - 1)];
    },
    (t, v) => {
      const [x, , z] = hullPoint(t, 1, 1);
      return [x / DECK_LENGTH, 0.5 + (z * (2 * v - 1)) / width];
    },
  );
  return new THREE.Mesh(g, steel(paint));
}

/** An opening in a house wall: center and half-size along the wall and down from its top (m). */
interface Opening {
  s: number;
  y: number;
  hs: number;
  hy: number;
  door?: boolean;
}

/**
 * A house: walls around a footprint with rounded front corners, inside the
 * box the water collides with, under a roof that overhangs a little.
 */
function house(b: { x0: number; x1: number; height: number; halfWidth: number }, y0: number, sideWindows: number, frontWindows: number, seed: number): THREE.Object3D[] {
  const front = 0.016;
  const aft = 0.005;
  const { x0, x1, height, halfWidth: hw } = b;
  // Once around the walls from the middle of the aft wall, by way of +z.
  const outline: [number, number][] = [[x0, 0]];
  const corner = (cx: number, cz: number, r: number, from: number) => {
    for (let k = 0; k <= 6; k++) {
      const a = from - (k / 6) * (Math.PI / 2);
      outline.push([cx + r * Math.cos(a), cz + r * Math.sin(a)]);
    }
  };
  corner(x0 + aft, hw - aft, aft, Math.PI);
  corner(x1 - front, hw - front, front, Math.PI / 2);
  corner(x1 - front, -hw + front, front, 0);
  corner(x0 + aft, -hw + aft, aft, -Math.PI / 2);
  outline.push([x0, 0]);
  const at = [0];
  for (let k = 1; k < outline.length; k++) at.push(at[k - 1] + Math.hypot(outline[k][0] - outline[k - 1][0], outline[k][1] - outline[k - 1][1]));
  const around = at[at.length - 1];

  // Openings, placed from where each wall starts and ends along the outline.
  const openings: Opening[] = [{ s: at[1] * 0.5, y: height * 0.56, hs: 0.0085, hy: height * 0.36, door: true }];
  const row = (from: number, to: number, n: number, margin: number) => {
    const pitch = (to - from - 2 * margin) / Math.max(1, n);
    for (let k = 0; k < n; k++) openings.push({ s: from + margin + pitch * (k + 0.5), y: height * 0.4, hs: Math.min(0.016, pitch / 2 - 0.0035), hy: height * 0.21 });
  };
  row(at[7], at[8], sideWindows, 0.004);
  row(at[14], at[15], frontWindows, -0.002);
  row(at[21], at[22], sideWindows, 0.004);

  const paint = paintSteel(around, height, PX_PER_M, seed, COATS.house, (s, y) => {
    let run = 0.5 * Math.exp(-y / 0.012);
    let wear = -0.05 + 0.1 * Math.exp(-y / 0.004) + 0.15 * Math.exp(-(height - y) / 0.007);
    // Shadow under the roof's edge, grime at the foot.
    let shade = 0.88 * (1 - 0.4 * Math.exp(-y / 0.004)) * (1 - 0.25 * Math.exp(-(height - y) / 0.005));
    let relief = 0;
    for (const o of openings) {
      const r = 0.003;
      const qx = Math.abs(s - o.s) - o.hs + r;
      const qy = Math.abs(y - o.y) - o.hy + r;
      const d = Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - r;
      if (d < 0 && !o.door) {
        // Set back in its frame: shadowed along the top and left.
        const top = y - (o.y - o.hy);
        const left = s - (o.s - o.hs);
        return { glass: top / (2 * o.hy), shade: 0.55 + 0.45 * smooth(0, 0.004, Math.min(top, left)) };
      }
      if (d < 0) {
        shade *= 0.72;
        wear += 0.07;
      } else if (d < 0.0018) {
        wear += 0.14;
        shade *= 0.8;
        relief = 1.5;
      }
      const below = y - (o.y + o.hy);
      if (below > 0 && !o.door) run += 0.55 * smooth(o.hs, o.hs * 0.6, Math.abs(s - o.s)) * Math.exp(-below / 0.012);
    }
    return { wear, run: clamp01(run), shade, relief };
  });

  const pos: number[] = [];
  const uv: number[] = [];
  const normal: number[] = [];
  const idx: number[] = [];
  outline.forEach(([x, z], k) => {
    const [ax, az] = outline[Math.max(0, k - 1)];
    const [bx, bz] = outline[Math.min(outline.length - 1, k + 1)];
    // Corners are finely divided, so their points' outward normals can point from the corner's center.
    let [nx, nz] = [-(bz - az), bx - ax];
    const inCorner = k > 0 && k < outline.length - 1;
    if (inCorner) {
      const c = Math.floor((k - 1) / 7);
      const r = c === 1 || c === 2 ? front : aft;
      nx = x - (c === 1 || c === 2 ? x1 - r : x0 + r);
      nz = z - (c < 2 ? hw - r : -hw + r);
    } else [nx, nz] = [-1, 0];
    const len = Math.hypot(nx, nz);
    for (const v of [0, 1]) {
      pos.push(x, y0 + v * height, z);
      uv.push(at[k] / around, v);
      normal.push(nx / len, 0, nz / len);
    }
    if (k < outline.length - 1) idx.push(2 * k, 2 * k + 2, 2 * k + 3, 2 * k, 2 * k + 3, 2 * k + 1);
  });
  const walls = new THREE.BufferGeometry();
  walls.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  walls.setAttribute('normal', new THREE.Float32BufferAttribute(normal, 3));
  walls.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  walls.setIndex(idx);

  // The roof: the outline pushed out a little, with a softened edge.
  const over = 0.005;
  const cx = (x0 + x1) / 2;
  const grow = [1 + (2 * over) / (x1 - x0), 1 + over / hw];
  const shape = new THREE.Shape(outline.slice(1, -1).map(([x, z]) => new THREE.Vector2(cx + (x - cx) * grow[0], z * grow[1])));
  const roof = new THREE.ExtrudeGeometry(shape, { depth: 0.002, bevelThickness: 0.0012, bevelSize: 0.0012, bevelSegments: 2 });
  roof.rotateX(-Math.PI / 2).translate(0, y0 + height, 0);
  const [rx, rz] = [x0 - 0.01, hw + 0.01];
  const [rw, rh] = [x1 - x0 + 0.02, 2 * rz];
  const rp = roof.attributes.position;
  const ruv = roof.attributes.uv;
  for (let i = 0; i < rp.count; i++) ruv.setXY(i, (rp.getX(i) - rx) / rw, 0.5 + rp.getZ(i) / rh);
  const roofPaint = paintSteel(rw, rh, PX_PER_M, seed + 1, COATS.house, (x, y) => {
    const X = x + rx;
    const Z = rz - y;
    const rim = Math.min(X - x0 + over, x1 + over - X, hw + over - Math.abs(Z));
    return { wear: 0.02 + 0.1 * Math.exp(-Math.max(0, rim) / 0.005), shade: 0.86 - 0.36 * houseShadow(X, y0 + height + 0.004, Z) };
  });
  return [new THREE.Mesh(walls, steel(paint)), new THREE.Mesh(roof, steel(roofPaint))];
}

/** Rusted bars and fittings: rub rails, stem, portholes, railings, hatch edges, windlass, bollards. */
function fittings(seed: number): THREE.BufferGeometry[] {
  const r = rng(seed);
  const g: THREE.BufferGeometry[] = [];
  const span = (u: number) => BULWARK_START + (1 - BULWARK_START) * u;
  // The stem and keel bar, up over the bulwark.
  g.push(bar([...range(6, (u) => hullPoint(0.4 + 0.6 * u, 0, 1)), ...range(8, (u) => hullPoint(1, 0.1 + 0.9 * u, 1)), bulwarkPoint(1, 1, 1)], 0.0028));
  g.push(bar([hullPoint(0, 1, -1), hullPoint(0, 1, 1)], 0.0035));
  for (const side of [-1, 1]) {
    g.push(bar(range(32, (t) => hullPoint(t, 1, side)), 0.0035)); // rub rail
    g.push(bar(range(24, (u) => bulwarkPoint(span(u), 1, side, 0.0015)), 0.0024)); // bulwark cap
    for (const { t, s } of PORTHOLES) {
      const p = new THREE.Vector3(...hullPoint(t, s, side));
      const along = new THREE.Vector3(...hullPoint(t + 0.01, s, side)).sub(p);
      const up = new THREE.Vector3(...hullPoint(t, s + 0.01, side)).sub(p);
      const n = along.cross(up).normalize();
      if (n.z * side < 0) n.negate();
      g.push(new THREE.TorusGeometry(PORTHOLE_RADIUS, 0.0014, 6, 20).applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), n)).translate(p.x, p.y, p.z));
    }
    // Railings along the after deck, a few posts bent or gone, following the deck's edge.
    const end = BULWARK_START - 0.01;
    const lean = (t: number, h: number): Vec3 => {
      const [x, y, z] = hullPoint(t, 1, side);
      return [x + 0.004, y + h, z * 0.96 + side * 0.004 * Math.sin(t * 19 + side) * (h / 0.03)];
    };
    for (let k = 0; k <= 10; k++) {
      if (r() < 0.15 && k > 0 && k < 10) continue; // lost to the sea
      const foot = lean((k / 10) * end, 0);
      const head = lean((k / 10) * end, 0.03);
      head[0] += (r() - 0.5) * 0.004;
      g.push(bar([foot, head], 0.0014, 5));
    }
    g.push(bar(range(14, (u) => lean(u * end, 0.03)), 0.0015, 5));
    // The middle rail has broken off short on one side.
    g.push(bar(range(12, (u) => lean(u * end * (side > 0 ? 0.62 : 1), 0.016)), 0.0011, 5));
    for (const t of [0.05, 0.66]) {
      const [x, y, z] = hullPoint(t, 1, side);
      for (const dx of [0, 0.012]) g.push(drum([x + 0.012 + dx, y + 0.006, z * 0.84], 0.0028, 0.012));
    }
  }
  // Across the stern, with a gap where a ladder was.
  const [sx, sy, sz] = hullPoint(0, 1, 1);
  for (const side of [-1, 1]) {
    for (const h of [0.016, 0.03]) g.push(bar([[sx + 0.004, sy + h, side * sz * 0.96], [sx + 0.004, sy + h, side * sz * 0.25]], 0.0014, 5));
    g.push(bar([[sx + 0.004, sy, side * sz * 0.25], [sx + 0.004, sy + 0.03, side * sz * 0.25]], 0.0014, 5));
  }
  // The windlass on the foredeck.
  const wx = 0.54;
  const wy = deckHeight(wx / L);
  g.push(drum([wx, wy + 0.011, 0], 0.007, 0.034, true));
  for (const z of [-0.02, 0.02]) g.push(drum([wx, wy + 0.011, z], 0.0095, 0.004, true), box([wx, wy + 0.005, z * 0.6], [0.012, 0.01, 0.004]));
  return g;
}

function mast(x: number, y0: number): { pale: THREE.BufferGeometry[]; rust: THREE.BufferGeometry[] } {
  const lean = new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(0.06, 0, -0.14)).setPosition(x, y0, 0);
  const pole = new THREE.CylinderGeometry(0.0016, 0.0034, 0.13, 8).translate(0, 0.065, 0);
  const rust = [
    bar([[0, 0.1, -0.03], [0, 0.1, 0.03]], 0.0017),
    bar([[-0.002, 0.112, 0], [0.018, 0.112, 0]], 0.0014),
    drum([0, 0.004, 0], 0.006, 0.008),
    // Stays down to the wheelhouse roof.
    ...[-1, 1].map((side) => bar([[0, 0.098, 0], [-0.045, 0.003, side * 0.036]], 0.0006, 4)),
  ];
  for (const g of [pole, ...rust]) g.applyMatrix4(lean);
  return { pale: [pole], rust };
}

/** The wreck, placed in the cube's frame where ship.ts says it lies. */
export function buildShip(): THREE.Group {
  const seed = 20260930;
  const ship = new THREE.Group();
  const { lower, wheel } = HOUSE;
  const base = houseBase();
  const wheelBase = base + lower.height;
  ship.add(...hull(seed), deck(seed + 3));
  ship.add(...house(lower, base, 3, 2, seed + 10));
  ship.add(...house(wheel, wheelBase, 3, 3, seed + 20));

  const tile = (sd: number, coat: Coat, wear: number) => steel(paintSteel(PART_TILE, PART_TILE, PX_PER_M / 2, seed + sd, coat, () => ({ wear })));
  const { pale: pole, rust: rigging } = mast((wheel.x0 + wheel.x1) / 2, wheelBase + wheel.height);
  ship.add(parts([...fittings(seed + 30), ...rigging], tile(40, COATS.hull, 0.2)));
  const hatches = HATCHES.map((h) => {
    const x = (h.x0 + h.x1) / 2;
    return box([x, deckHeight(x / L) + h.height / 2, 0], [h.x1 - h.x0, h.height, 2 * h.halfWidth]);
  });
  ship.add(parts(hatches, tile(42, COATS.deck, 0.03)), parts(pole, tile(41, COATS.house, 0.02)));

  // Dark behind the portholes.
  const dark = steel(paintSteel(0.02, 0.02, PX_PER_M, 1, COATS.hull, () => ({ glass: 0.1 })));
  const holes: THREE.BufferGeometry[] = [];
  for (const side of [-1, 1])
    for (const { t, s } of PORTHOLES) {
      const [x, y, z] = hullPoint(t, s, side);
      holes.push(new THREE.SphereGeometry(PORTHOLE_RADIUS, 16, 8).scale(1, 1, 0.12).rotateY(Math.atan2(halfWidthAt(t) - halfWidthAt(t + 0.01), 0.01 * L) * side).translate(x, y, z));
    }
  ship.add(parts(holes, dark));

  ship.quaternion.copy(POSE);
  ship.position.set(SHIP_ORIGIN.x, SHIP_ORIGIN.y, SHIP_ORIGIN.z);
  return ship;
}
