/**
 * A grid over numbered boxes, so a search near one spot reads the few boxes filed around it
 * instead of every box in the area. Placement rules measure each lot, corner or block against
 * everything loaded; with dozens of cells loaded those scans grew with the square of the area.
 *
 * A search gives candidates, never an answer: every box that reaches into the search box, plus
 * every box the grid can't file (a NaN or infinite edge, or too big), in the order the boxes
 * were numbered. The caller still runs its own exact test on each, in that order, so it keeps
 * the same items, in the same order, as a scan of all of them would. Search boxes must be
 * widened past the farthest distance any rule accepts.
 */
export interface BoxGrid {
  /** Files box `[west, south, east, north]` as number `index`; numbers must rise. */
  add: (index: number, box: Box) => void;
  /** Every filed number whose box could reach into this one, lowest first. */
  candidates: (west: number, south: number, east: number, north: number) => number[];
}

/** West, south, east and north edges, in local meters. */
export type Box = [number, number, number, number];

// Cell numbers stay inside this many cells of the frame's origin, so a pair of them packs into
// one safe integer key.
const CELL_LIMIT = 32_768;
// A box or search spanning more cells than this is cheaper to treat as reaching everywhere.
const MAX_CELLS = 4_096;

const cellKey = (column: number, row: number) =>
  (column + CELL_LIMIT) * (2 * CELL_LIMIT) + (row + CELL_LIMIT);

/** The smallest box around a set of points, measured as `Math.min` over them all. */
export const boxAround = (points: readonly (readonly [number, number])[]): Box => {
  let [west, south, east, north] = [Infinity, Infinity, -Infinity, -Infinity];
  for (const [x, y] of points) {
    // Math.min and Math.max, not comparisons, so a NaN point makes a NaN box and isn't filed.
    west = Math.min(west, x);
    south = Math.min(south, y);
    east = Math.max(east, x);
    north = Math.max(north, y);
  }
  return [west, south, east, north];
};

export const createBoxGrid = (cellM: number): BoxGrid => {
  const cells = new Map<number, number[]>();
  const boxes: Box[] = [];
  const filed: number[] = [];
  const everywhere: number[] = [];
  let count = 0;
  // Which search last saw each number, so one filed in many cells is counted once.
  let seen = new Int32Array(64);
  let search = 0;

  const cellRange = (low: number, high: number): [number, number] | null => {
    if (!Number.isFinite(low) || !Number.isFinite(high) || low > high) return null;
    const [first, last] = [Math.floor(low / cellM), Math.floor(high / cellM)];
    if (first < -CELL_LIMIT || last >= CELL_LIMIT) return null;
    return [first, last];
  };
  const rangeOf = (west: number, south: number, east: number, north: number) => {
    const columns = cellRange(west, east);
    const rows = cellRange(south, north);
    if (!columns || !rows) return null;
    if ((columns[1] - columns[0] + 1) * (rows[1] - rows[0] + 1) > MAX_CELLS) return null;
    return { columns, rows };
  };

  return {
    add: (index, box) => {
      if (count && index <= filed[count - 1]!) throw new Error('box numbers must rise');
      filed.push(index);
      boxes[index] = box;
      count += 1;
      if (index >= seen.length) {
        const grown = new Int32Array(Math.max(index + 1, seen.length * 2));
        grown.set(seen);
        seen = grown;
      }
      const range = rangeOf(...box);
      if (!range) {
        everywhere.push(index);
        return;
      }
      for (let column = range.columns[0]; column <= range.columns[1]; column++) {
        for (let row = range.rows[0]; row <= range.rows[1]; row++) {
          const key = cellKey(column, row);
          const list = cells.get(key);
          if (list) list.push(index);
          else cells.set(key, [index]);
        }
      }
    },
    candidates: (west, south, east, north) => {
      const range = rangeOf(west, south, east, north);
      // A search the grid can't hold reads everything, which gives the same answer.
      if (!range) return [...filed];
      search += 1;
      const found: number[] = [];
      for (const index of everywhere) {
        seen[index] = search;
        found.push(index);
      }
      for (let column = range.columns[0]; column <= range.columns[1]; column++) {
        for (let row = range.rows[0]; row <= range.rows[1]; row++) {
          for (const index of cells.get(cellKey(column, row)) ?? []) {
            if (seen[index] === search) continue;
            seen[index] = search;
            const box = boxes[index]!;
            if (box[2] >= west && box[0] <= east && box[3] >= south && box[1] <= north)
              found.push(index);
          }
        }
      }
      return found.sort((a, b) => a - b);
    },
  };
};
