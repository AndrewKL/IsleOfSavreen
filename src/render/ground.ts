import * as THREE from 'three';
import { paintGround } from '../paint';

/** The painted patch of island under the cube, and the soft shadow the cube casts on it. */
export class Ground {
  readonly group = new THREE.Group();
  private readonly shadow: THREE.Mesh;

  constructor() {
    const ground = new THREE.Mesh(
      new THREE.PlaneGeometry(9, 9),
      new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(paintGround(2048, 4242)) }),
    );
    ground.rotation.x = -Math.PI / 2;
    this.group.add(ground);

    const c = document.createElement('canvas');
    c.width = c.height = 128;
    const ctx = c.getContext('2d')!;
    const g = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
    g.addColorStop(0, 'rgba(5, 9, 10, 0.75)');
    g.addColorStop(0.6, 'rgba(5, 9, 10, 0.35)');
    g.addColorStop(1, 'rgba(5, 9, 10, 0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 128, 128);
    this.shadow = new THREE.Mesh(
      new THREE.PlaneGeometry(1, 1),
      new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(c), transparent: true, depthWrite: false }),
    );
    this.shadow.rotation.x = -Math.PI / 2;
    this.shadow.position.y = 0.002;
    this.group.add(this.shadow);
  }

  /** Put the shadow under the cube: wider and fainter the higher it floats. */
  setShadow(x: number, z: number, height: number, size: number): void {
    this.shadow.position.x = x;
    this.shadow.position.z = z;
    const s = size * (1.3 + 0.4 * height);
    this.shadow.scale.set(s, s, 1);
    (this.shadow.material as THREE.MeshBasicMaterial).opacity = Math.min(1, 1.2 / (0.6 + height));
  }
}
