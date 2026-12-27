import type { Vec2 } from './local';

/**
 * A grid over a set of curbs, so a block finds the curbs near it without measuring every curb in
 * the city each time. Each curb's box is measured once, the same way a direct search would, so a
 * search here keeps exactly the curbs a scan of every box would keep, in their original order.
 *
 * Built once per curbs array and kept while that array lives. The arrays come fresh from each
 * load (`curbsOf`) and are never changed in place, so the boxes can't go stale.
 */
export interface CurbIndex {
  curbs: Vec2[][];
  /** Each curb's west, east, south and north edges, four numbers a curb. */
  boxes: Float64Array;
  cells: Map<number, number[]>;
  /** Curbs too big (or too far out) to file in cells, checked on every search. */
  everywhere: number[];
}

// About a short block's half width, so a block's search reads a handful of cells.
const CELL_M = 64;
// Cell numbers stay inside this many cells of the frame's origin (about 2,000 km), so a pair of
// them packs into one safe integer key.
const CELL_LIMIT = 32_768;
// A curb spanning more cells than this is checked directly rather than filed in all of them.
const MAX_CELLS_A_CURB = 4_096;

const cellKey = (column: number, row: number) =>
  (column + CELL_LIMIT) * (2 * CELL_LIMIT) + (row + CELL_LIMIT);

const cellRange = (low: number, high: number): [number, number] | null => {
  const [first, last] = [Math.floor(low / CELL_M), Math.floor(high / CELL_M)];
  if (!Number.isFinite(first) || !Number.isFinite(last)) return null;
  if (first < -CELL_LIMIT || last >= CELL_LIMIT) return null;
  return [first, last];
};

const buildIndex = (curbs: Vec2[][]): CurbIndex => {
  const boxes = new Float64Array(curbs.length * 4);
  const cells = new Map<number, number[]>();
  const everywhere: number[] = [];
  curbs.forEach((curb, i) => {
    // Math.max and Math.min over the spread points, as a direct search measures them: a curb
    // with a NaN point gets a NaN box and is never near anything.
    const xs = curb.map((p) => p[0]);
    const ys = curb.map((p) => p[1]);
    const [west, east, south, north] = [
      Math.min(...xs),
      Math.max(...xs),
      Math.min(...ys),
      Math.max(...ys),
    ];
    boxes.set([west, east, south, north], i * 4);
    if ([west, east, south, north].some(Number.isNaN)) return;
    const columns = cellRange(west, east);
    const rows = cellRange(south, north);
    if (
      !columns ||
      !rows ||
      (columns[1] - columns[0] + 1) * (rows[1] - rows[0] + 1) > MAX_CELLS_A_CURB
    ) {
      everywhere.push(i);
      return;
    }
    for (let column = columns[0]; column <= columns[1]; column++) {
      for (let row = rows[0]; row <= rows[1]; row++) {
        const key = cellKey(column, row);
        const filed = cells.get(key);
        if (filed) filed.push(i);
        else cells.set(key, [i]);
      }
    }
  });
  return { curbs, boxes, cells, everywhere };
};

const indexes = new WeakMap<Vec2[][], CurbIndex>();

export const curbIndexOf = (curbs: Vec2[][]): CurbIndex => {
  const known = indexes.get(curbs);
  if (known) return known;
  const index = buildIndex(curbs);
  indexes.set(curbs, index);
  return index;
};

/** Every curb whose box reaches into the given box, in the order the curbs were given. */
export const curbsInBox = (
  index: CurbIndex,
  west: number,
  east: number,
  south: number,
  north: number,
): Vec2[][] => {
  const { boxes, curbs } = index;
  const reaches = (i: number) =>
    boxes[i * 4 + 1]! >= west &&
    boxes[i * 4]! <= east &&
    boxes[i * 4 + 3]! >= south &&
    boxes[i * 4 + 2]! <= north;
  const columns = cellRange(west, east);
  const rows = cellRange(south, north);
  // A box the grid can't hold is searched the long way, which gives the same answer.
  if (
    !columns ||
    !rows ||
    (columns[1] - columns[0] + 1) * (rows[1] - rows[0] + 1) > MAX_CELLS_A_CURB
  )
    return curbs.filter((_, i) => reaches(i));
  const found = new Set<number>();
  for (const i of index.everywhere) if (reaches(i)) found.add(i);
  for (let column = columns[0]; column <= columns[1]; column++) {
    for (let row = rows[0]; row <= rows[1]; row++) {
      for (const i of index.cells.get(cellKey(column, row)) ?? []) {
        if (!found.has(i) && reaches(i)) found.add(i);
      }
    }
  }
  return [...found].sort((a, b) => a - b).map((i) => curbs[i]!);
};
