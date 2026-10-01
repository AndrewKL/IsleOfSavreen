import * as THREE from 'three';
import { Boulder } from '../boulder';
import type { Box3 } from '../boxes3';
import { buildBoulderMesh } from './boulder';

/**
 * The stones in the tank: one painted slate boulder (render/boulder.ts) per
 * stone box, each a unique rock seeded from its box, rebuilt only when the
 * set of stones changes.
 */
export class Stones {
  readonly group = new THREE.Group();
  private meshes = new Map<string, THREE.Mesh>();

  update(boxes: readonly Box3[]): void {
    const keys = new Set<string>();
    for (const b of boxes) {
      const key = [b.x0, b.y0, b.z0, b.x1, b.y1, b.z1].join(',');
      keys.add(key);
      if (!this.meshes.has(key)) {
        const m = buildBoulderMesh(Boulder.fromBox(b));
        this.meshes.set(key, m);
        this.group.add(m);
      }
    }
    for (const [key, m] of this.meshes) {
      if (keys.has(key)) continue;
      this.group.remove(m);
      m.geometry.dispose();
      (m.material as THREE.Material).dispose(); // the painted tiles are shared and stay
      this.meshes.delete(key);
    }
  }
}
