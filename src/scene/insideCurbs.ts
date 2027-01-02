import type { Feature, Geometry } from 'geojson';
import type { PermitGroupProperties } from '../sources/permits';
import { LANE_GAP_M, type PipeRun } from './build';
import { curbHalfWidths, type CurbHalfWidths } from './curbLanes';
import { laneFinder } from './lanesAcross';
import {
  STRAIGHT_WITHIN_M,
  closestOnPolyline,
  linesOf,
  midpoint,
  offsetPolyline,
  straighten,
  type LocalFrame,
  type Vec2,
} from './local';

/**
 * Lanes at a standard distance from the centerline assume a typical street. On a narrow one they
 * land past the curb, under the sidewalk, so wherever a block's curbs can be read those lanes
 * are pulled in between them. Lanes placed from where things really are (curb lanes, measured
 * lanes, crews' notes, mapped lines) stay where they are.
 */

// A drawn main is up to about 0.4 m across its center at 12 in, so a center this far in keeps
// the whole pipe inside the curb line.
export const CURB_MARGIN_M = 0.6;
// Bisecting the gap this finely is far below anything drawn or reported.
const GAP_PRECISION_M = 0.001;

export interface LaneAcross {
  /** Offset from the centerline, positive to the right of travel. */
  offset: number;
  /** Placed from where it really is, so it never moves. */
  fixed: boolean;
}

interface Bounds {
  lower: number[];
  upper: number[];
}

/**
 * The room each lane has, in order across the street, when consecutive lanes keep `gap` apart
 * and movable ones stay within [low, high]; null when they don't all fit. Two fixed lanes need
 * no gap: neither can move, so their spacing is not this fit's to keep.
 */
const boundsFor = (lanes: LaneAcross[], low: number, high: number, gap: number): Bounds | null => {
  const gapBefore = (i: number) => (i > 0 && lanes[i - 1]!.fixed && lanes[i]!.fixed ? 0 : gap);
  const lower: number[] = [];
  for (const [i, lane] of lanes.entries()) {
    const least = i > 0 ? lower[i - 1]! + gapBefore(i) : -Infinity;
    if (lane.fixed && lane.offset < least - 1e-9) return null;
    lower.push(lane.fixed ? lane.offset : Math.max(low, least));
  }
  const upper: number[] = new Array<number>(lanes.length);
  for (let i = lanes.length - 1; i >= 0; i--) {
    const lane = lanes[i]!;
    const most = i < lanes.length - 1 ? upper[i + 1]! - gapBefore(i + 1) : Infinity;
    if (lane.fixed && lane.offset > most + 1e-9) return null;
    upper[i] = lane.fixed ? lane.offset : Math.min(high, most);
    if (upper[i]! < lower[i]! - 1e-9) return null;
  }
  return { lower, upper };
};

/**
 * New offsets for the lanes across one block, in the order given, keeping every movable lane
 * between `low` and `high`. A block whose movable lanes already fit is left as it is. Otherwise
 * each lane keeps its place across the street unless the curb or a neighbor pushes it, lanes
 * keep their order, and fixed lanes stay put.
 */
export const fitAcross = (lanes: LaneAcross[], low: number, high: number): number[] => {
  const offsets = lanes.map((lane) => lane.offset);
  if (low > high) return offsets;
  if (lanes.every((lane) => lane.fixed || (lane.offset >= low && lane.offset <= high)))
    return offsets;
  // A fixed lane past the margin can't be kept in order with lanes that must stay inside it.
  const order = lanes
    .map((lane, index) => ({ ...lane, index }))
    .filter((lane) => !lane.fixed || (lane.offset >= low && lane.offset <= high))
    .sort((a, b) => a.offset - b.offset);
  // WHY: the lane gap only keeps drawn lines legible (laneRule.ts), while a line past the curb
  // is a wrong answer: the lot report gives its distance as if it were in the street. So on a
  // street too narrow for every lane at the full gap, the gap shrinks as far as it must, with no
  // floor, and the margin from the curb never does. With no gap at all every lane still fits.
  let gap = LANE_GAP_M;
  let bounds = boundsFor(order, low, high, gap);
  if (!bounds) {
    let [fits, fails] = [0, LANE_GAP_M];
    while (fails - fits > GAP_PRECISION_M) {
      const middle = (fits + fails) / 2;
      if (boundsFor(order, low, high, middle)) fits = middle;
      else fails = middle;
    }
    gap = fits;
    bounds = boundsFor(order, low, high, gap)!;
  }
  let previous = -Infinity;
  for (const [i, lane] of order.entries()) {
    const gapBefore = i > 0 && order[i - 1]!.fixed && lane.fixed ? 0 : gap;
    const at = lane.fixed
      ? lane.offset
      : Math.min(bounds.upper[i]!, Math.max(lane.offset, bounds.lower[i]!, previous + gapBefore));
    offsets[lane.index] = at;
    previous = at;
  }
  return offsets;
};

/** The group line a run was drawn along: the one its middle sits beside. */
const centerlineOf = (
  frame: LocalFrame,
  group: Feature<Geometry, PermitGroupProperties> | undefined,
  run: PipeRun,
): Vec2[] | null => {
  if (!group || run.path.length < 2) return null;
  const middle = midpoint(run.path);
  let best: { line: Vec2[]; distance: number } | null = null;
  for (const line of linesOf(group.geometry)) {
    if (line.length < 2) continue;
    const centerline = straighten(line.map(frame.toLocal), STRAIGHT_WITHIN_M);
    const { distance, fraction } = closestOnPolyline(centerline, middle);
    if (fraction <= 0 || fraction >= 1) continue;
    if (!best || distance < best.distance) best = { line: centerline, distance };
  }
  return best?.line ?? null;
};

const blockKey = (centerline: Vec2[]) => centerline.map(([x, y]) => `${x},${y}`).join(' ');

/**
 * Permit runs at a standard distance from the centerline, pulled in between the curbs where the
 * block's curbs can be read (`curbHalfWidths`) and its lanes don't fit. `placedToWidth` holds the
 * runs `placeFromCurbs` moved to their measured share of the block; those stay, as do curb lanes,
 * lanes placed from crews' notes and mapped lines. Without curbs, runs are returned as given.
 */
export const keepInsideCurbs = (
  frame: LocalFrame,
  groups: Feature<Geometry, PermitGroupProperties>[],
  runs: PipeRun[],
  curbs: Vec2[][],
  placedToWidth: ReadonlySet<PipeRun>,
): PipeRun[] => {
  if (!curbs.length) return runs;
  const movable = (run: PipeRun) =>
    !run.surveyed && !run.digSpots && !run.alongCurb && !placedToWidth.has(run);
  const blocks = new Map<string, { centerline: Vec2[]; widths: CurbHalfWidths }>();
  const blockOfRun = new Map<number, string>();
  for (const [position, run] of runs.entries()) {
    if (!movable(run) || !run.ref.startsWith('permit-')) continue;
    const group = groups[Number(run.ref.slice('permit-'.length))];
    const centerline = centerlineOf(frame, group, run);
    const widths = centerline && curbHalfWidths(centerline, curbs);
    if (!centerline || !widths) continue;
    const key = blockKey(centerline);
    blocks.set(key, { centerline, widths });
    blockOfRun.set(position, key);
  }
  if (!blocks.size) return runs;

  const lanes = laneFinder(runs);
  const moved = new Map<number, PipeRun>();
  for (const [key, { centerline, widths }] of blocks) {
    // Past either curb is the sidewalk or some other street: nothing there is in this roadway.
    const across = lanes
      .lanesAcross(centerline)
      .filter(
        ({ position, offset }) =>
          blockOfRun.get(position) === key || (offset >= -widths.left && offset <= widths.right),
      )
      .map(({ position, offset }) => ({
        position,
        offset,
        fixed: blockOfRun.get(position) !== key,
      }));
    const fitted = fitAcross(across, -(widths.left - CURB_MARGIN_M), widths.right - CURB_MARGIN_M);
    for (const [i, { position, offset, fixed }] of across.entries()) {
      const at = fitted[i]!;
      if (fixed || at === offset) continue;
      moved.set(position, { ...runs[position]!, path: offsetPolyline(centerline, at) });
    }
  }
  return runs.map((run, position) => moved.get(position) ?? run);
};
