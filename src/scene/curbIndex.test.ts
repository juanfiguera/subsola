import { describe, expect, it } from 'vitest';
import { curbIndexOf, curbsInBox } from './curbIndex';
import type { Vec2 } from './local';

// The same few hundred curbs every run, so a failure can be reproduced.
const seeded = (seed: number) => () => {
  seed = (seed * 1_103_515_245 + 12_345) % 2_147_483_648;
  return seed / 2_147_483_648;
};

/** What the grid stands in for: every curb's own box against the search box. */
const byEveryBox = (curbs: Vec2[][], west: number, east: number, south: number, north: number) =>
  curbs.filter((curb) => {
    const xs = curb.map((p) => p[0]);
    const ys = curb.map((p) => p[1]);
    return (
      Math.max(...xs) >= west &&
      Math.min(...xs) <= east &&
      Math.max(...ys) >= south &&
      Math.min(...ys) <= north
    );
  });

describe('curbsInBox', () => {
  const random = seeded(7);
  const curbs: Vec2[][] = [
    ...Array.from({ length: 400 }, () => {
      const [x, y] = [random() * 2000 - 1000, random() * 2000 - 1000];
      return Array.from({ length: 2 + Math.floor(random() * 4) }, (): Vec2 => [
        x + random() * 80 - 40,
        y + random() * 80 - 40,
      ]);
    }),
    // A long straight curb with no points near the middle of the area.
    [
      [-5000, 3],
      [5000, 3],
    ],
    [],
    [[12, 12]],
    [
      [Number.NaN, 0],
      [10, 10],
    ],
    [
      [0, 0],
      [Number.POSITIVE_INFINITY, 0],
    ],
  ];

  it('keeps exactly the curbs a check of every box keeps, in their order', () => {
    const index = curbIndexOf(curbs);
    for (let i = 0; i < 300; i++) {
      const [x, y] = [random() * 2400 - 1200, random() * 2400 - 1200];
      const [w, h] = [random() * 300, random() * 300];
      expect(curbsInBox(index, x, x + w, y, y + h)).toEqual(byEveryBox(curbs, x, x + w, y, y + h));
    }
    // A box the grid can't hold.
    expect(curbsInBox(index, -1e9, 1e9, -1e9, 1e9)).toEqual(
      byEveryBox(curbs, -1e9, 1e9, -1e9, 1e9),
    );
  });

  it('builds each curbs array once', () => {
    expect(curbIndexOf(curbs)).toBe(curbIndexOf(curbs));
    expect(curbIndexOf([...curbs])).not.toBe(curbIndexOf(curbs));
  });
});
