import { Boulder } from '../boulder';
import type { Box3 } from '../boxes3';
import type { Config } from '../config';
import { CubeMotion, type Vec3 } from '../motion';
import { insideShip, shipBounds } from '../ship';
import { Sway } from '../sway';
import { collideParticles } from './boundaries3';
import { FlipFluid3, type BodyForce } from './flip3';
import { SolidField, withThinGapsFilled } from './sdf';
import { ImpactTracker, maxSpeed } from './stats3';

/** Voxel size of the solids' signed distance fields, and the margin baked around each (m). */
const FIELD_VOXEL = 0.01;
const FIELD_MARGIN = 0.04;
/** Gaps under a solid thinner than this (m), about two particle radii, are filled: water can't fit there. */
const MIN_GAP = 0.025;

/** The whole tank: water, stones and the cube's motion. Free of DOM and audio. */
export class WaterSim3 {
  readonly fluid: FlipFluid3;
  readonly motion: CubeMotion;
  readonly sway: Sway;
  readonly impacts: ImpactTracker;
  /** The cube's center in its own frame. */
  readonly center: Vec3;
  private boxes: Box3[] = [];
  /** The wrecked ship's signed distance field, baked once. */
  private readonly shipField: SolidField;
  /** Each stone's boulder, baked into a signed distance field, by box; kept so a reset doesn't re-bake. */
  private readonly boulderFields = new Map<string, SolidField>();
  private fastest = 0;
  /** Length of the most recent substep (s). */
  lastStepDt: number;
  /** The force the water felt in the most recent substep. */
  private lastForce: BodyForce | null = null;

  constructor(private readonly cfg: Config) {
    const h = cfg.grid.cellSize;
    this.fluid = new FlipFluid3({
      size: cfg.cube.size,
      cellSize: h,
      particleRadius: cfg.particles.radiusFactor * h,
      maxParticles: cfg.particles.max,
    });
    const c = this.fluid.size / 2;
    this.center = [c, c, c];
    this.motion = new CubeMotion(cfg.motion);
    this.sway = new Sway(cfg.sway, cfg.motion.homeHeight);
    // The wrecked ship, baked once into a signed distance field at 1 cm.
    const [lo, hi] = shipBounds();
    this.shipField = SolidField.bake(withThinGapsFilled(insideShip, h, MIN_GAP), lo, hi, FIELD_VOXEL, FIELD_MARGIN);
    this.impacts = new ImpactTracker(cfg.stats.columns, cfg.stats.impactThreshold);
    this.lastStepDt = cfg.sim.dt;
    this.reset();
  }

  /** Refill the water, restore the default stones, and bring the cube home, level and still. */
  reset(): void {
    const f = this.fluid;
    f.numParticles = 0;
    this.fastest = 0;
    this.motion.reset();
    this.sway.reset();
    this.lastForce = null;
    this.impacts.reset();
    this.setBoxes(this.cfg.stones.defaults.map((b) => ({ ...b })));
    for (const a of [f.u, f.v, f.w, f.prevU, f.prevV, f.prevW]) a.fill(0);
    const h = f.h;
    f.fillBox(h, h, h, f.size - h, h + this.cfg.water.depth, f.size - h);
  }

  getBoxes(): readonly Box3[] {
    return this.boxes;
  }

  /**
   * Replace the stones, pushing any water inside a new one out of it. Each
   * stone box holds a boulder (src/boulder.ts) of that size, and the water
   * collides with the boulder's real shape, through its signed distance field.
   */
  setBoxes(boxes: Box3[]): void {
    this.boxes = boxes;
    const fields = boxes.map((b) => {
      const key = [b.x0, b.y0, b.z0, b.x1, b.y1, b.z1].join(',');
      let field = this.boulderFields.get(key);
      if (!field) {
        const boulder = Boulder.fromBox(b);
        const [lo, hi] = boulder.bounds();
        field = SolidField.bake(withThinGapsFilled((p) => boulder.inside(p), this.fluid.h, MIN_GAP), lo, hi, FIELD_VOXEL, FIELD_MARGIN);
        this.boulderFields.set(key, field);
      }
      return field;
    });
    const f = this.fluid;
    f.setSolids([this.shipField, ...fields]);
    // With no motion this step, anything inside a solid is pushed out of it.
    f.beginStep();
    collideParticles(f);
  }

  /** Advance the water by dt, splitting it if the fastest water would cross more than `cflCells` cells. */
  step(dt: number): void {
    const s = this.cfg.sim;
    const n = Math.min(s.maxCflSubsteps, Math.max(1, Math.ceil((this.fastest * dt) / (s.cflCells * this.fluid.h))));
    for (let k = 0; k < n; k++) this.substep(dt / n);
  }

  /** Move the cube without moving the water (paused or idle): the water rides along, frozen. */
  moveOnly(dt: number): void {
    this.motion.advance(dt);
  }

  private substep(dt: number): void {
    const s = this.cfg.sim;
    const f = this.fluid;
    this.lastStepDt = dt;
    // The water feels the tank's motion and the swaying source's pull at the middle of the substep.
    this.motion.advance(dt / 2);
    this.sway.advance(dt / 2);
    const pull = this.sway.pull(this.motion.position());
    const force = this.motion.bodyForce([pull[0], s.gravity + pull[1], pull[2]], this.center);
    this.motion.advance(dt / 2);
    this.sway.advance(dt / 2);
    this.lastForce = force;

    f.beginStep();
    f.integrate(dt, force);
    f.pushApart(s.separationIters);
    collideParticles(f);
    f.particlesToGrid();
    f.updateDensity();
    f.solvePressure(s.pressureIters, dt, s.overRelaxation, s.compensateDrift);
    f.gridToParticles(s.flipRatio);
    this.impacts.record(f, this.screenRight(), this.center);
    this.fastest = maxSpeed(f);
  }

  /** The screen's right direction (world +x, the camera is fixed) in the cube's frame. */
  screenRight(): Vec3 {
    return this.motion.toCube([1, 0, 0]);
  }

  /** The direction the water is being pulled (gravity plus the sway), in the cube's frame. */
  down(): Vec3 {
    const g = this.lastForce?.g;
    const len = g ? Math.hypot(...g) : 0;
    if (!g || len < 1e-9) return this.motion.toCube([0, -1, 0]);
    return [g[0] / len, g[1] / len, g[2] / len];
  }
}
