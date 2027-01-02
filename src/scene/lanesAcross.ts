import type { PipeRun } from './build';
import { distance2, midpoint, sideOffset, type Vec2 } from './local';

// A lane farther than this from the centerline belongs to some other street.
export const MAX_LANE_FROM_CENTER_M = 12;
// Runs this nearly parallel to the block share it; a cross street's don't.
export const MIN_PARALLEL = 0.9;

export const directionOf = (line: Vec2[]): Vec2 => {
  const [a, b] = [line[0]!, line[line.length - 1]!];
  const length = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
  return [(b[0] - a[0]) / length, (b[1] - a[1]) / length];
};

/**
 * Along a straight two-point block a lane's offset is its distance from the centerline, so a run
 * whose middle lies outside the block's box, widened by the farthest lane and this margin, can't
 * be one of its lanes. The margin dwarfs any rounding. A bent centerline has no such bound (past
 * a bend, a far point can still sit a small offset to one side), so those check every run.
 */
const SEARCH_MARGIN_M = 1;
// Below this a block's sideways direction comes from points too close to trust the bound.
const MIN_SHORTCUT_LENGTH_M = 0.01;
const CELL_M = 32;

interface Site {
  direction: Vec2;
  middle: Vec2;
}

const siteOf = (run: PipeRun): Site | null =>
  run.path.length < 2 ? null : { direction: directionOf(run.path), middle: midpoint(run.path) };

export interface LaneFinder {
  /** Where the runs' lanes sit across this block, as offsets from its centerline, in run order. */
  across: (centerline: Vec2[], skip?: number) => number[];
  /** The same lanes, each with the position of the run it came from. */
  lanesAcross: (centerline: Vec2[], skip?: number) => { position: number; offset: number }[];
  /** Swaps the run at `position` for its moved self. */
  replace: (position: number, run: PipeRun) => void;
}

/**
 * Finds the lanes of other utilities across a block from runs filed by where they are, so each
 * block reads only the runs near it instead of every run in the area. Gives the same offsets,
 * in the same order, as checking every run.
 */
export const laneFinder = (runs: PipeRun[]): LaneFinder => {
  const sites = runs.map(siteOf);
  const cells = new Map<string, number[]>();
  const unfiled: number[] = [];
  const file = (position: number) => {
    const site = sites[position];
    if (!site) return;
    const [x, y] = site.middle;
    if (!Number.isFinite(x) || !Number.isFinite(y)) {
      unfiled.push(position);
      return;
    }
    const key = `${Math.floor(x / CELL_M)},${Math.floor(y / CELL_M)}`;
    const filed = cells.get(key);
    if (filed) filed.push(position);
    else cells.set(key, [position]);
  };
  sites.forEach((_, position) => file(position));

  const everyPosition = () => sites.map((_, position) => position);
  const positionsNear = (centerline: Vec2[]): number[] => {
    if (centerline.length !== 2) return everyPosition();
    const [a, b] = [centerline[0]!, centerline[1]!];
    if (!(distance2(a, b) >= MIN_SHORTCUT_LENGTH_M)) return everyPosition();
    const reach = MAX_LANE_FROM_CENTER_M + SEARCH_MARGIN_M;
    const [west, east] = [Math.min(a[0], b[0]) - reach, Math.max(a[0], b[0]) + reach];
    const [south, north] = [Math.min(a[1], b[1]) - reach, Math.max(a[1], b[1]) + reach];
    if (![west, east, south, north].every(Number.isFinite)) return everyPosition();
    const found = new Set<number>(unfiled);
    for (let column = Math.floor(west / CELL_M); column <= Math.floor(east / CELL_M); column++) {
      for (let row = Math.floor(south / CELL_M); row <= Math.floor(north / CELL_M); row++) {
        for (const position of cells.get(`${column},${row}`) ?? []) found.add(position);
      }
    }
    // A moved run stays filed where it was too; its current middle decides.
    return [...found]
      .filter((position) => {
        const site = sites[position];
        if (!site) return false;
        const [x, y] = site.middle;
        return !(x < west || x > east || y < south || y > north);
      })
      .sort((first, second) => first - second);
  };

  const lanesAcross = (centerline: Vec2[], skip?: number) => {
    const [dx, dy] = directionOf(centerline);
    return positionsNear(centerline).flatMap((position) => {
      const site = sites[position];
      if (position === skip || !site) return [];
      const [ex, ey] = site.direction;
      if (Math.abs(dx * ex + dy * ey) < MIN_PARALLEL) return [];
      const offset = sideOffset(centerline, site.middle);
      return offset !== null && Math.abs(offset) <= MAX_LANE_FROM_CENTER_M
        ? [{ position, offset }]
        : [];
    });
  };

  return {
    across: (centerline, skip) => lanesAcross(centerline, skip).map(({ offset }) => offset),
    lanesAcross,
    replace: (position, run) => {
      sites[position] = siteOf(run);
      file(position);
    },
  };
};
