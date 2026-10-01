import { Boulder } from '../boulder';
import { buildBoulderMesh } from '../render/boulder';
import { createStage, infoBox } from './stage';

// Dev-only page (boulders.html, not part of the build): a row of boulders
// with different seeds and box sizes, side-on, for judging and tuning the
// boulder model on its own.

infoBox('Boulder gallery (dev only): one seed per rock, sizes vary. Drag to turn, wheel to zoom.');
const { scene } = createStage({ position: [0, 0.75, 2.1], target: [0, 0.18, 0] });

// Sizes in meters: [width, height, depth]; spread along x.
const rocks: [number, number, number][] = [
  [0.3, 0.3, 0.3],
  [0.25, 0.5, 0.25],
  [0.5, 0.25, 0.35],
  [0.3, 0.4, 0.45],
  [0.2, 0.2, 0.2],
];
let x = -1.1;
rocks.forEach(([w, h, d], i) => {
  const box = { x0: x, y0: 0, z0: -d / 2, x1: x + w, y1: h, z1: d / 2 };
  scene.add(buildBoulderMesh(new Boulder(box, 1000 + i * 77)));
  x += w + 0.15;
});
