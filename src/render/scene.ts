import * as THREE from 'three';
import type { Box3 } from '../boxes3';
import type { Config } from '../config';
import type { Quat, Vec3 } from '../motion';
import { paintBackdrop } from '../paint';
import { Boulder } from '../boulder';
import { buildBoulderMesh } from './boulder';
import { buildCube } from './cube';
import { Ground } from './ground';
import { Sand } from './sand';
import { buildShip } from './ship';
import { Stones } from './stones';
import { TiltShift } from './tiltshift';
import { Water } from './water';

// Colors are painted, not lit, and should reach the screen exactly as the 2D
// sim's canvases draw them: no color-space conversion anywhere.
THREE.ColorManagement.enabled = false;

/** Boulders on the ground outside the tank: center x, z, then width, height, depth (m), and seed. */
const GROUND_BOULDERS: [number, number, number, number, number, number][] = [
  [-1.65, -0.4, 0.55, 0.38, 0.45, 101],
  [1.55, -0.95, 0.45, 0.55, 0.4, 202],
  [-0.95, -1.7, 0.4, 0.28, 0.32, 303],
  [1.3, 1.15, 0.32, 0.22, 0.3, 404],
];

export interface SceneFrame {
  pos: Float32Array;
  vel: Float32Array;
  colors: Uint8Array;
  seeds: Float32Array;
  count: number;
  speedScale: number;
  position: Vec3;
  orientation: Quat;
  swayPosition: Vec3;
  swayLevel: number;
  boxes: readonly Box3[];
}

export class IslandRenderer {
  readonly canvas: HTMLCanvasElement;
  readonly camera: THREE.PerspectiveCamera;
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  /** Posed like the cube: its center, turned by its orientation. */
  private readonly cube = new THREE.Group();
  /** The cube's own frame: origin at a bottom corner. */
  readonly local = new THREE.Group();
  private readonly water: Water;
  private readonly stones: Stones;
  private readonly sand: Sand;
  private readonly ground = new Ground();
  private readonly moon: THREE.Sprite;
  private readonly tiltShift: TiltShift;
  private readonly backdrop = document.createElement('canvas');
  private readonly backdropTexture: THREE.CanvasTexture;
  private readonly target: THREE.Vector3;
  private zoom = 1;
  /** Set when the view changed (resize, zoom) and the scene should be drawn again even with no new frame. */
  needsRender = true;
  private drawn = 0;

  constructor(
    container: HTMLElement,
    private readonly cfg: Config,
  ) {
    this.renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance' });
    this.renderer.outputColorSpace = THREE.LinearSRGBColorSpace;
    this.renderer.autoClear = false;
    this.canvas = this.renderer.domElement;
    container.append(this.canvas);

    const cam = cfg.camera;
    this.camera = new THREE.PerspectiveCamera(cam.fov, 1, 0.1, 50);
    const home = cfg.motion.homeHeight;
    // Aim a little below the cube's center, so the ground around it shows.
    this.target = new THREE.Vector3(0, home - 0.1, 0);

    // The painted forest backdrop sits behind everything and is fully blurred.
    this.backdropTexture = new THREE.CanvasTexture(this.backdrop);
    this.scene.background = this.backdropTexture;
    this.scene.add(this.ground.group);
    // Boulders on the island around the tank, clear of where the cube can slide.
    for (const [x, z, w, h, d, seed] of GROUND_BOULDERS) {
      this.scene.add(buildBoulderMesh(new Boulder({ x0: x - w / 2, y0: 0, z0: z - d / 2, x1: x + w / 2, y1: h, z1: z + d / 2 }, seed), { moss: 0.5 }));
    }

    const size = cfg.cube.size;
    const h = cfg.grid.cellSize;
    this.local.position.set(-size / 2, -size / 2, -size / 2);
    this.local.add(buildCube(size, h));
    this.stones = new Stones(h + cfg.water.depth);
    this.sand = new Sand(size, h);
    this.local.add(this.stones.group, this.sand.mesh);
    this.local.add(buildShip());
    this.water = new Water(cfg.particles.max, cfg.particles.radiusFactor * h);
    this.local.add(this.water.points, this.water.depthPoints);
    this.cube.add(this.local);
    this.scene.add(this.cube);

    this.moon = buildMoon();
    this.scene.add(this.moon);

    this.tiltShift = new TiltShift(this.renderer, cfg.tiltShift);
    this.resize();
    window.addEventListener('resize', () => this.resize());
  }

  private placeCamera(): void {
    const { elevation, distance } = this.cfg.camera;
    const e = (elevation * Math.PI) / 180;
    const d = distance * this.zoom;
    this.camera.position.set(0, this.target.y + d * Math.sin(e), d * Math.cos(e));
    this.camera.lookAt(this.target);
  }

  /** Scale the camera distance (wheel or pinch), within limits. */
  zoomBy(factor: number): void {
    const { zoomMin, zoomMax } = this.cfg.camera;
    this.zoom = Math.min(zoomMax, Math.max(zoomMin, this.zoom * factor));
    this.placeCamera();
    this.needsRender = true;
  }

  private resize(): void {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = window.innerWidth;
    const h = window.innerHeight;
    this.renderer.setPixelRatio(dpr);
    this.renderer.setSize(w, h);
    this.camera.aspect = w / h;
    // On narrow screens, back off so the whole cube fits across.
    this.camera.fov = this.cfg.camera.fov * Math.max(1, 1.1 / this.camera.aspect);
    this.camera.updateProjectionMatrix();
    this.placeCamera();
    this.tiltShift.setSize(Math.round(w * dpr), Math.round(h * dpr));
    this.water.setViewport(h * dpr, w / h);
    paintBackdrop(this.backdrop, w, h, 1);
    this.backdropTexture.needsUpdate = true;
    this.needsRender = true;
  }

  render(f: SceneFrame): void {
    // The very first draw compiles shaders and uploads textures, and its depth
    // buffer reaches the tilt-shift pass too late: everything comes out blurred.
    // Draw once more, so a still scene (which draws nothing further) is sharp.
    this.needsRender = ++this.drawn < 2;
    this.cube.position.set(...f.position);
    this.cube.quaternion.set(...f.orientation);
    this.water.update(f.pos, f.vel, f.colors, f.seeds, f.count, f.speedScale);
    this.stones.update(f.boxes);
    this.sand.update(f.boxes);
    this.moon.position.set(...f.swayPosition);
    (this.moon.material as THREE.SpriteMaterial).opacity = f.swayLevel;
    this.moon.visible = f.swayLevel > 0.01;
    this.ground.setShadow(f.position[0], f.position[2], f.position[1] - this.cfg.cube.size / 2, this.cfg.cube.size);

    // Focus on the cube wherever it has slid to.
    const center = new THREE.Vector3(...f.position);
    const ndc = center.clone().project(this.camera);
    const depth = center.distanceTo(this.camera.position);
    this.tiltShift.render(this.scene, this.camera, { y: ndc.y * 0.5 + 0.5, depth });
  }
}

/**
 * The swaying gravity source: a warm glow, in the tone of the light that
 * filters through the canopy in the 2D sim's backdrop. The tilt-shift blurs
 * it into a soft orb.
 */
function buildMoon(): THREE.Sprite {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const ctx = c.getContext('2d')!;
  const g = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
  g.addColorStop(0, 'rgba(247, 243, 214, 1)');
  g.addColorStop(0.25, 'rgba(239, 230, 144, 0.95)');
  g.addColorStop(0.5, 'rgba(226, 214, 128, 0.35)');
  g.addColorStop(1, 'rgba(226, 214, 128, 0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 128);
  const sprite = new THREE.Sprite(
    new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(c), transparent: true, depthWrite: false }),
  );
  sprite.scale.set(0.7, 0.7, 1);
  return sprite;
}
