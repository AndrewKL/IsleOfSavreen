export interface Box3 {
  x0: number;
  y0: number;
  z0: number;
  x1: number;
  y1: number;
  z1: number;
  /** Drawn by the user (as opposed to a default stone). */
  user?: boolean;
}

export const snap = (x: number, h: number) => Math.round(x / h) * h;

/**
 * A box from a footprint dragged between two points on a horizontal plane at
 * height `base`, extruded up by `height`, snapped to the grid. Any drag
 * direction gives the same box.
 */
export function boxFromFootprint(
  ax: number,
  az: number,
  bx: number,
  bz: number,
  base: number,
  height: number,
  h: number,
): Box3 {
  const y0 = snap(base, h);
  return {
    x0: snap(Math.min(ax, bx), h),
    z0: snap(Math.min(az, bz), h),
    x1: snap(Math.max(ax, bx), h),
    z1: snap(Math.max(az, bz), h),
    y0,
    y1: y0 + Math.max(0, snap(height, h)),
    user: true,
  };
}

export function clipBox(box: Box3, bounds: Box3): Box3 {
  return {
    ...box,
    x0: Math.max(box.x0, bounds.x0),
    y0: Math.max(box.y0, bounds.y0),
    z0: Math.max(box.z0, bounds.z0),
    x1: Math.min(box.x1, bounds.x1),
    y1: Math.min(box.y1, bounds.y1),
    z1: Math.min(box.z1, bounds.z1),
  };
}

/** Big enough on every side, allowing for float error. */
export function isValidBox(box: Box3, minSize: number): boolean {
  const eps = 1e-6;
  return box.x1 - box.x0 >= minSize - eps && box.y1 - box.y0 >= minSize - eps && box.z1 - box.z0 >= minSize - eps;
}

/** Append a user box, dropping the oldest user box once there are more than `maxUser`. */
export function addUserBox(boxes: readonly Box3[], box: Box3, maxUser: number): Box3[] {
  const next = [...boxes, box];
  if (next.filter((b) => b.user).length > maxUser) next.splice(next.findIndex((b) => b.user), 1);
  return next;
}

/** Remove the most recently drawn user box, if any. */
export function removeLastUserBox(boxes: readonly Box3[]): Box3[] {
  const next = [...boxes];
  for (let i = next.length - 1; i >= 0; i--) {
    if (next[i].user) {
      next.splice(i, 1);
      break;
    }
  }
  return next;
}
