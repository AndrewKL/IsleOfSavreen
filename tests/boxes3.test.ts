import { describe, expect, it } from 'vitest';
import { addUserBox, boxFromFootprint, clipBox, isValidBox, removeLastUserBox } from '../src/boxes3';

const h = 0.05;

describe('boxes', () => {
  it('gives the same box for a footprint dragged in any direction', () => {
    const a = boxFromFootprint(0.21, 0.32, 0.49, 0.61, 0.05, 0.2, h);
    const b = boxFromFootprint(0.49, 0.61, 0.21, 0.32, 0.05, 0.2, h);
    expect(a).toEqual(b);
    expect(a.x0).toBeCloseTo(0.2);
    expect(a.z1).toBeCloseTo(0.6);
    expect(a.y1).toBeCloseTo(0.25);
  });

  it('rejects boxes below the minimum size and clips to bounds', () => {
    const tiny = boxFromFootprint(0.2, 0.2, 0.25, 0.4, 0.05, 0.2, h);
    expect(isValidBox(tiny, 0.1)).toBe(false);
    const big = clipBox(boxFromFootprint(-0.5, 0.2, 0.5, 0.5, 0.05, 2, h), { x0: 0.05, y0: 0.05, z0: 0.05, x1: 0.95, y1: 0.95, z1: 0.95 });
    expect(big.x0).toBeCloseTo(0.05);
    expect(big.y1).toBeCloseTo(0.95);
    expect(isValidBox(big, 0.1)).toBe(true);
  });

  it('caps user boxes and undoes the last one', () => {
    const b = (i: number) => ({ x0: i, y0: 0, z0: 0, x1: i + 1, y1: 1, z1: 1, user: true });
    let boxes = [{ x0: 9, y0: 0, z0: 0, x1: 10, y1: 1, z1: 1 }];
    for (let i = 0; i < 4; i++) boxes = addUserBox(boxes, b(i), 3);
    expect(boxes.map((x) => x.x0)).toEqual([9, 1, 2, 3]);
    expect(removeLastUserBox(boxes).map((x) => x.x0)).toEqual([9, 1, 2]);
  });
});
