import * as THREE from 'three';
import type { Box3 } from '../boxes3';
import { hashNumbers, paintMossTop, paintRock, rng } from '../paint';

// Stones are slate boulders with moss on top, painted with the 2D sim's
// strokes. Each one is a box mesh with rounded top edges and a little
// seeded lumpiness, kept inside its collision box so water never looks like it
// passes through rock. Unlit: the shading is in the paint.

/** Texture pixels per meter, about the 2D sim's on-screen scale, so strokes are the same size. */
const PX_PER_M = 400;
const DPR = 2;

function texture(canvas: HTMLCanvasElement): THREE.CanvasTexture {
  const t = new THREE.CanvasTexture(canvas);
  t.anisotropy = 4;
  return t;
}

function stoneGeometry(b: Box3, seed: number): THREE.BufferGeometry {
  const w = b.x1 - b.x0;
  const hgt = b.y1 - b.y0;
  const d = b.z1 - b.z0;
  const geo = new THREE.BoxGeometry(w, hgt, d, 8, 8, 8);
  const p = geo.attributes.position as THREE.BufferAttribute;
  const ax = w / 2;
  const ay = hgt / 2;
  const az = d / 2;
  const round = Math.min(0.04, 0.35 * Math.min(ax, az, ay));
  const r = rng(seed);
  const phase = [r() * 10, r() * 10, r() * 10];
  const v = new THREE.Vector3();
  const core = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    // Round the top edges and corners: pull each vertex onto a sphere of
    // radius `round` around the nearest point of a slightly smaller core.
    if (v.y > ay - round) {
      core.set(
        THREE.MathUtils.clamp(v.x, -ax + round, ax - round),
        ay - round,
        THREE.MathUtils.clamp(v.z, -az + round, az - round),
      );
      const off = v.clone().sub(core);
      if (off.length() > round) v.copy(core.add(off.setLength(round)));
    }
    // Gentle lumps, always inward, never below the base.
    const lump = 0.5 + 0.5 * Math.sin(v.x * 23 + phase[0]) * Math.sin(v.y * 19 + phase[1]) * Math.sin(v.z * 21 + phase[2]);
    const k = 1 - 0.05 * lump;
    v.x *= k;
    v.z *= k;
    if (v.y > -ay) v.y = -ay + (v.y + ay) * (1 - 0.03 * lump);
    p.setXYZ(i, v.x, v.y, v.z);
  }
  geo.computeVertexNormals();
  return geo;
}

/** A painted stone for a box in the cube's frame, placed in that frame. */
export function buildStone(b: Box3): THREE.Mesh {
  const seed = hashNumbers(b.x0, b.y0, b.z0, b.x1, b.y1, b.z1);
  const w = b.x1 - b.x0;
  const h = b.y1 - b.y0;
  const d = b.z1 - b.z0;
  const px = (m: number) => Math.max(8, m * PX_PER_M);
  const side = (width: number, s: number) =>
    new THREE.MeshBasicMaterial({ map: texture(paintRock(px(width), px(h), DPR, s, { moss: true, radius: 0 })) });
  const top = new THREE.MeshBasicMaterial({ map: texture(paintMossTop(px(w), px(d), DPR, seed ^ 0x5bd1)) });
  const bottom = new THREE.MeshBasicMaterial({ color: '#141d21' });
  // BoxGeometry face order: +x, −x, +y, −y, +z, −z.
  const materials = [side(d, seed + 1), side(d, seed + 2), top, bottom, side(w, seed + 3), side(w, seed + 4)];
  const mesh = new THREE.Mesh(stoneGeometry(b, seed), materials);
  mesh.position.set((b.x0 + b.x1) / 2, (b.y0 + b.y1) / 2, (b.z0 + b.z1) / 2);
  return mesh;
}

/** Keeps one mesh per stone, rebuilding only stones that changed. */
export class Stones {
  readonly group = new THREE.Group();
  private meshes = new Map<string, THREE.Mesh>();

  update(boxes: readonly Box3[]): void {
    const keys = new Set<string>();
    for (const b of boxes) {
      const key = [b.x0, b.y0, b.z0, b.x1, b.y1, b.z1].join(',');
      keys.add(key);
      if (!this.meshes.has(key)) {
        const m = buildStone(b);
        this.meshes.set(key, m);
        this.group.add(m);
      }
    }
    for (const [key, m] of this.meshes) {
      if (keys.has(key)) continue;
      this.group.remove(m);
      m.geometry.dispose();
      for (const mat of m.material as THREE.MeshBasicMaterial[]) {
        mat.map?.dispose();
        mat.dispose();
      }
      this.meshes.delete(key);
    }
  }
}
