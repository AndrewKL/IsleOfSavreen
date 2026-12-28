import * as THREE from 'three';
import { Boulder } from '../boulder';
import type { Box3 } from '../boxes3';
import { buildBoulderMesh } from './boulder';

/**
 * The stones in the tank: one weathered boulder (render/boulder.ts) per
 * stone box, each a unique rock seeded from its box, rebuilt only when the
 * set of stones changes.
 */
export class Stones {
  readonly group = new THREE.Group();
  /** `waterline`: height of the still water in the cube's frame (m), below which the rocks are dark and wet. */
  constructor(private readonly waterline: number) {}

  private meshes = new Map<string, THREE.Mesh>();

  update(boxes: readonly Box3[]): void {
    const keys = new Set<string>();
    for (const b of boxes) {
      const key = [b.x0, b.y0, b.z0, b.x1, b.y1, b.z1].join(',');
      keys.add(key);
      if (!this.meshes.has(key)) {
        const m = buildBoulderMesh(Boulder.fromBox(b), { waterline: this.waterline });
        this.meshes.set(key, m);
        this.group.add(m);
      }
    }
    for (const [key, m] of this.meshes) {
      if (keys.has(key)) continue;
      this.group.remove(m);
      m.geometry.dispose();
      (m.material as THREE.Material).dispose(); // the rock tile is shared and stays
      this.meshes.delete(key);
    }
  }
}
