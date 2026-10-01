import * as THREE from 'three';
import { CONFIG } from '../config';
import { SolidField, withThinGapsFilled } from '../fluid/sdf';
import { buildShip } from '../render/ship';
import { insideShip, shipBounds } from '../ship';
import { createStage, infoBox } from './stage';

// Dev-only page (ship.html, not part of the build): the wrecked ship on its
// own, lying as it does in the tank, for judging and tuning the model. A
// toggle overlays the shape the water actually collides with (the baked
// signed distance field's surface) and a line at the still waterline.

const info = infoBox('Ship viewer (dev only). Drag to turn, wheel to zoom.');
const { scene } = createStage({ position: [0.1, 0.55, 1.5], target: [0, 0.12, 0] });

// The ship is built in the cube's frame; move it so it sits centered on the stage floor.
const floorY = CONFIG.grid.cellSize;
const [lo, hi] = shipBounds();
const offset = new THREE.Vector3(-(lo[0] + hi[0]) / 2, -floorY, -(lo[2] + hi[2]) / 2);
const ship = buildShip();
const holder = new THREE.Group();
holder.position.copy(offset);
holder.add(ship);
scene.add(holder);

// The still waterline, as a faint plane: the bow should clear it, the stern sit in it.
const water = new THREE.Mesh(
  new THREE.PlaneGeometry(1.2, 0.6),
  new THREE.MeshBasicMaterial({ color: '#2c78b0', transparent: true, opacity: 0.25, depthWrite: false, side: THREE.DoubleSide }),
);
water.rotation.x = -Math.PI / 2;
water.position.y = CONFIG.water.depth;
scene.add(water);

// The collision shape: voxels just inside the baked field's surface, as points.
function collisionShell(): THREE.Points {
  const field = SolidField.bake(withThinGapsFilled(insideShip, floorY, 0.025), lo, hi, 0.01, 0.04);
  const pts: number[] = [];
  for (let i = 0; i < field.nx; i++)
    for (let j = 0; j < field.ny; j++)
      for (let k = 0; k < field.nz; k++) {
        const d = field.dist[(i * field.ny + j) * field.nz + k];
        if (d < 0 && d > -field.h) pts.push(field.lo[0] + i * field.h, field.lo[1] + j * field.h, field.lo[2] + k * field.h);
      }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
  return new THREE.Points(g, new THREE.PointsMaterial({ color: '#ff6a3d', size: 0.006, depthTest: false, transparent: true, opacity: 0.8 }));
}
let shell: THREE.Points | null = null;

const toggle = (label: string, start: boolean, onChange: (on: boolean) => void) => {
  const l = document.createElement('label');
  const box = document.createElement('input');
  box.type = 'checkbox';
  box.checked = start;
  box.addEventListener('change', () => onChange(box.checked));
  l.append(box, label);
  info.append(l);
  onChange(start);
};
toggle('Collision shape', false, (on) => {
  if (on && !shell) holder.add((shell = collisionShell()));
  if (shell) shell.visible = on;
});
toggle('Waterline', true, (on) => (water.visible = on));
toggle('Model', true, (on) => (ship.visible = on));
