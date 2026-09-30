import type { Config } from './config';
import type { BodyForce } from './fluid/flip3';

// How the cube moves when the arrows are pressed. Pure: numbers in, numbers out.
//
// Every tap adds a minimum-jerk segment: a slide or a turn that starts and
// ends with zero velocity and acceleration, so the forces on the water ramp
// smoothly. Segments overlap and add up, so a held arrow (a new small segment
// every holdInterval) gives a steady slide or turn. Their accelerations are
// known in closed form, so the water feels the exact motion.
//
// The camera is fixed, looking toward −z from the +z side, so screen-relative
// directions are fixed world axes: right is +x, away is −z, up is +y.

export type Vec3 = [number, number, number];
/** Unit quaternion [x, y, z, w]. */
export type Quat = [number, number, number, number];

export type Arrow =
  | 'left'
  | 'right'
  | 'away'
  | 'toward'
  | 'tiltLeft'
  | 'tiltRight'
  | 'tiltAway'
  | 'tiltToward'
  | 'spinLeft'
  | 'spinRight';

export const ARROWS: readonly Arrow[] = [
  'left',
  'right',
  'away',
  'toward',
  'tiltLeft',
  'tiltRight',
  'tiltAway',
  'tiltToward',
  'spinLeft',
  'spinRight',
];

type MotionConfig = Config['motion'];

interface Segment {
  kind: 'move' | 'turn';
  start: number;
  duration: number;
  /** Displacement (m) for a move; axis × angle (rad) for a turn. */
  vec: Vec3;
}

/** Minimum-jerk profile: position, and its first and second derivatives, for τ in [0, 1]. */
export function minJerk(tau: number): [number, number, number] {
  if (tau <= 0) return [0, 0, 0];
  if (tau >= 1) return [1, 0, 0];
  const t2 = tau * tau;
  const t3 = t2 * tau;
  return [
    t3 * (10 - 15 * tau + 6 * t2),
    30 * t2 * (1 - 2 * tau + t2),
    60 * tau * (1 - 3 * tau + 2 * t2),
  ];
}

const DEG = Math.PI / 180;

/** Screen-relative direction of an arrow: [kind, unit vector]. Turns use the right-hand rule. */
function arrowDirection(arrow: Arrow): ['move' | 'turn', Vec3] {
  switch (arrow) {
    case 'left':
      return ['move', [-1, 0, 0]];
    case 'right':
      return ['move', [1, 0, 0]];
    case 'away':
      return ['move', [0, 0, -1]];
    case 'toward':
      return ['move', [0, 0, 1]];
    // Positive about +z takes the top (+y) toward −x: the cube leans left.
    case 'tiltLeft':
      return ['turn', [0, 0, 1]];
    case 'tiltRight':
      return ['turn', [0, 0, -1]];
    // Positive about +x takes the top toward +z, the camera.
    case 'tiltAway':
      return ['turn', [-1, 0, 0]];
    case 'tiltToward':
      return ['turn', [1, 0, 0]];
    // Positive about +y takes the front (+z) toward +x: the front face moves right.
    case 'spinLeft':
      return ['turn', [0, -1, 0]];
    case 'spinRight':
      return ['turn', [0, 1, 0]];
  }
}

export class CubeMotion {
  time = 0;
  /** Cube center in world space, at rest (completed moves). */
  private base: Vec3;
  /** Current orientation (cube frame → world). */
  orientation: Quat = [0, 0, 0, 1];
  private segments: Segment[] = [];
  private held = new Map<Arrow, number>();
  private levelling = false;
  readonly home: Vec3;

  constructor(private readonly cfg: MotionConfig) {
    this.home = [0, cfg.homeHeight, 0];
    this.base = [...this.home];
  }

  /** Back to home, level and still. */
  reset(): void {
    this.base = [...this.home];
    this.orientation = [0, 0, 0, 1];
    this.segments = [];
    this.held.clear();
    this.levelling = false;
  }

  /** Arrow pressed: one step now, then repeats while held. */
  press(arrow: Arrow): void {
    if (this.held.has(arrow)) return;
    this.levelling = false;
    const { moveStep, turnStep, tapTime, holdDelay } = this.cfg;
    this.addStep(arrow, moveStep, turnStep * DEG, tapTime);
    this.held.set(arrow, this.time + holdDelay);
  }

  release(arrow: Arrow): void {
    this.held.delete(arrow);
  }

  releaseAll(): void {
    this.held.clear();
  }

  /** Ease back to home and upright, from wherever the cube is now. */
  level(): void {
    this.held.clear();
    const now = this.position();
    this.base = now;
    // Anything still under way is dropped; the cube heads home from where it is.
    this.segments = [];
    const d: Vec3 = [this.home[0] - now[0], this.home[1] - now[1], this.home[2] - now[2]];
    const T = this.cfg.levelTime;
    if (Math.hypot(...d) > 1e-9) this.segments.push({ kind: 'move', start: this.time, duration: T, vec: d });
    // The turn that undoes the current orientation, about a fixed world axis.
    const [axis, angle] = axisAngle(conjugate(this.orientation));
    if (angle > 1e-9) this.segments.push({ kind: 'turn', start: this.time, duration: T, vec: scale(axis, angle) });
    this.levelling = true;
  }

  private addStep(arrow: Arrow, move: number, turn: number, duration: number): void {
    const [kind, dir] = arrowDirection(arrow);
    if (kind === 'move') {
      // Shorten a move that would carry the cube past its range, so it stops at the edge.
      const target = this.target();
      const range = this.cfg.moveRange;
      const clampAxis = (k: 0 | 2) => {
        const want = target[k] + dir[k] * move;
        const lim = this.home[k] + Math.max(-range, Math.min(range, want - this.home[k]));
        return lim - target[k];
      };
      const vec: Vec3 = [clampAxis(0), 0, clampAxis(2)];
      if (Math.abs(vec[0]) + Math.abs(vec[2]) < 1e-9) return;
      this.segments.push({ kind, start: this.time, duration, vec });
    } else {
      this.segments.push({ kind, start: this.time, duration, vec: scale(dir, turn) });
    }
  }

  /** Where the cube will come to rest once every running move finishes. */
  private target(): Vec3 {
    const t: Vec3 = [...this.base];
    for (const s of this.segments) if (s.kind === 'move') for (let k = 0; k < 3; k++) t[k] += s.vec[k];
    return t;
  }

  /** Cube center in world space now. */
  position(): Vec3 {
    const p: Vec3 = [...this.base];
    for (const s of this.segments) {
      if (s.kind !== 'move') continue;
      const [x] = minJerk((this.time - s.start) / s.duration);
      for (let k = 0; k < 3; k++) p[k] += s.vec[k] * x;
    }
    return p;
  }

  /** World linear acceleration, angular velocity and angular acceleration now. */
  kinematics(): { acc: Vec3; omega: Vec3; alpha: Vec3 } {
    const acc: Vec3 = [0, 0, 0];
    const omega: Vec3 = [0, 0, 0];
    const alpha: Vec3 = [0, 0, 0];
    for (const s of this.segments) {
      const [, v, a] = minJerk((this.time - s.start) / s.duration);
      const T = s.duration;
      for (let k = 0; k < 3; k++) {
        if (s.kind === 'move') acc[k] += (s.vec[k] * a) / (T * T);
        else {
          omega[k] += (s.vec[k] * v) / T;
          alpha[k] += (s.vec[k] * a) / (T * T);
        }
      }
    }
    return { acc, omega, alpha };
  }

  /** Advance time, turning the cube by exactly what each turn covers in that time. */
  advance(dt: number): void {
    const t0 = this.time;
    const t1 = t0 + dt;
    // Held arrows add a small step every holdInterval.
    const { holdInterval, holdMoveSpeed, holdTurnSpeed, tapTime } = this.cfg;
    for (const [arrow, next] of this.held) {
      let n = next;
      while (n <= t1) {
        this.time = n;
        this.addStep(arrow, holdMoveSpeed * holdInterval, holdTurnSpeed * holdInterval * DEG, tapTime);
        n += holdInterval;
      }
      this.held.set(arrow, n);
    }
    this.time = t0;

    for (const s of this.segments) {
      if (s.kind !== 'turn') continue;
      const [x0] = minJerk((t0 - s.start) / s.duration);
      const [x1] = minJerk((t1 - s.start) / s.duration);
      if (x1 === x0) continue;
      this.orientation = normalize(multiply(fromRotationVector(scale(s.vec, x1 - x0)), this.orientation));
    }
    this.time = t1;

    // Fold finished moves into the base and drop finished segments.
    const running: Segment[] = [];
    for (const s of this.segments) {
      if (t1 - s.start < s.duration) running.push(s);
      else if (s.kind === 'move') for (let k = 0; k < 3; k++) this.base[k] += s.vec[k];
    }
    this.segments = running;
    if (this.levelling && running.length === 0) {
      // Land exactly on home, free of any rounding left from integrating the turn.
      this.base = [...this.home];
      this.orientation = [0, 0, 0, 1];
      this.levelling = false;
    }
  }

  /** True while any move or turn is under way or an arrow is held. */
  get moving(): boolean {
    return this.segments.length > 0 || this.held.size > 0;
  }

  /**
   * The force the tank's motion puts on the water, in the cube's frame.
   * `gravity` is the pull on the water in world space (plain gravity, plus the
   * swaying source's pull); `center` is the cube's center in its own frame.
   */
  bodyForce(gravity: Vec3, center: Vec3): BodyForce {
    const { acc, omega, alpha } = this.kinematics();
    const q = this.orientation;
    return {
      g: rotateInverse(q, [gravity[0] - acc[0], gravity[1] - acc[1], gravity[2] - acc[2]]),
      omega: rotateInverse(q, omega),
      alpha: rotateInverse(q, alpha),
      center,
    };
  }

  /** A world direction expressed in the cube's frame. */
  toCube(v: Vec3): Vec3 {
    return rotateInverse(this.orientation, v);
  }
}

// Quaternion helpers, [x, y, z, w].

export function multiply(a: Quat, b: Quat): Quat {
  return [
    a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1],
    a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0],
    a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3],
    a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2],
  ];
}

export function conjugate(q: Quat): Quat {
  return [-q[0], -q[1], -q[2], q[3]];
}

function normalize(q: Quat): Quat {
  const n = Math.hypot(...q);
  return [q[0] / n, q[1] / n, q[2] / n, q[3] / n];
}

function scale(v: Vec3, s: number): Vec3 {
  return [v[0] * s, v[1] * s, v[2] * s];
}

/** Rotation by |v| radians about v. */
export function fromRotationVector(v: Vec3): Quat {
  const angle = Math.hypot(...v);
  if (angle < 1e-12) return [0, 0, 0, 1];
  const s = Math.sin(angle / 2) / angle;
  return [v[0] * s, v[1] * s, v[2] * s, Math.cos(angle / 2)];
}

/** Unit axis and angle (0 to π) of a rotation. */
export function axisAngle(q: Quat): [Vec3, number] {
  const w = q[3] < 0 ? -1 : 1; // the short way round
  const x = q[0] * w;
  const y = q[1] * w;
  const z = q[2] * w;
  const s = Math.hypot(x, y, z);
  if (s < 1e-12) return [[1, 0, 0], 0];
  return [[x / s, y / s, z / s], 2 * Math.atan2(s, Math.abs(q[3]))];
}

/** Rotate v by q. */
export function rotate(q: Quat, v: Vec3): Vec3 {
  const [qx, qy, qz, qw] = q;
  // t = 2 q × v; v' = v + w t + q × t
  const tx = 2 * (qy * v[2] - qz * v[1]);
  const ty = 2 * (qz * v[0] - qx * v[2]);
  const tz = 2 * (qx * v[1] - qy * v[0]);
  return [v[0] + qw * tx + (qy * tz - qz * ty), v[1] + qw * ty + (qz * tx - qx * tz), v[2] + qw * tz + (qx * ty - qy * tx)];
}

/** Rotate v by the inverse of q: a world vector in the cube's frame. */
export function rotateInverse(q: Quat, v: Vec3): Vec3 {
  return rotate(conjugate(q), v);
}
