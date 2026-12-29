import { describe, expect, it } from 'vitest';
import { boxAround, createBoxGrid, type Box } from './boxGrid';

// The same boxes every run, so a failure can be reproduced.
const seeded = (seed: number) => () => {
  seed = (seed * 1_103_515_245 + 12_345) % 2_147_483_648;
  return seed / 2_147_483_648;
};

const reaches = (box: Box, west: number, south: number, east: number, north: number) =>
  box[2] >= west && box[0] <= east && box[3] >= south && box[1] <= north;

describe('createBoxGrid', () => {
  const random = seeded(11);
  const boxes: Box[] = [
    ...Array.from({ length: 500 }, (): Box => {
      const [x, y] = [random() * 2000 - 1000, random() * 2000 - 1000];
      return [x, y, x + random() * 90, y + random() * 90];
    }),
    // A long box with no corner near the middle of the area.
    [-5000, 3, 5000, 4],
    // Boxes the grid can't file: they must come back from every search.
    [Number.NaN, 0, 10, 10],
    [0, 0, Number.POSITIVE_INFINITY, 0],
    boxAround([]),
    // A single point.
    [12, 12, 12, 12],
  ];
  const grid = createBoxGrid(32);
  boxes.forEach((box, index) => grid.add(index, box));
  const unfiled = boxes.flatMap((box, index) => (box.every(Number.isFinite) ? [] : [index]));

  it('finds every box reaching into a search, and every box it could not file, lowest first', () => {
    for (let i = 0; i < 300; i++) {
      const [x, y] = [random() * 2400 - 1200, random() * 2400 - 1200];
      const [w, h] = [random() * 200, random() * 200];
      const found = grid.candidates(x, y, x + w, y + h);
      const expected = boxes.flatMap((box, index) =>
        unfiled.includes(index) || reaches(box, x, y, x + w, y + h) ? [index] : [],
      );
      expect(found).toEqual(expected);
    }
  });

  it('counts a box on a search edge as reaching it', () => {
    expect(grid.candidates(12, 12, 12, 12)).toContain(boxes.length - 1);
  });

  it('gives everything for a search it cannot hold', () => {
    const everything = boxes.map((_, index) => index);
    expect(grid.candidates(Number.NaN, 0, 1, 1)).toEqual(everything);
    expect(grid.candidates(-1e12, -1e12, 1e12, 1e12)).toEqual(everything);
  });

  it('refuses numbers out of order, which would break the order searches give', () => {
    const fresh = createBoxGrid(10);
    fresh.add(3, [0, 0, 1, 1]);
    expect(() => fresh.add(3, [0, 0, 1, 1])).toThrow();
    expect(() => fresh.add(1, [0, 0, 1, 1])).toThrow();
  });
});

describe('boxAround', () => {
  it('spans the points, and goes NaN with any NaN point', () => {
    expect(
      boxAround([
        [3, -1],
        [-2, 5],
      ]),
    ).toEqual([-2, -1, 3, 5]);
    expect(
      boxAround([
        [3, Number.NaN],
        [1, 1],
      ]).some(Number.isNaN),
    ).toBe(true);
  });
});
