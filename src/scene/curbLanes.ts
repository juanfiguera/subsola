import type { Feature, Geometry } from 'geojson';
import type { PermitGroupProperties } from '../sources/permits';
import type { StreetSegment } from '../sources/streets';
import type { RegionId } from '../regions';
import type { UtilityKind } from '../utilities';
import type { LaneRule } from './laneRule';
import { LANE_GAP_M, type PipeRun } from './build';
import { joinAtCorners, type Continuation, type Junction } from './continuations';
import {
  STRAIGHT_WITHIN_M,
  closestOnPolyline,
  linesOf,
  midpoint,
  offsetPolyline,
  pointAlong,
  sideOffset,
  straighten,
  type LocalFrame,
  type Vec2,
} from './local';
import { curbIndexOf, curbsInBox } from './curbIndex';
import { boxAround, createBoxGrid, type BoxGrid } from './boxGrid';
import {
  MAX_LANE_FROM_CENTER_M,
  MIN_PARALLEL,
  directionOf,
  laneFinder,
  type LaneFinder,
} from './lanesAcross';

/**
 * Some owners lay a utility under both curbs rather than down one lane of the street. Con Ed's
 * published network structures sit about 1.5 m inside the curb, on both sides of the street in
 * every part of the city, so New York's electric is drawn as two lanes, one inside each curb.
 * Only that general rule is used here, never the structures themselves.
 */
const ALONG_CURBS: Partial<Record<RegionId, readonly UtilityKind[]>> = { nyc: ['electric'] };

export const curbLaneUtilities = (city: RegionId): ReadonlySet<UtilityKind> =>
  new Set(ALONG_CURBS[city] ?? []);

/** How far into the roadway from the curb line the lane is drawn. */
export const INSIDE_CURB_M = 1.5;
// Moving a lane farther than this to clear another utility would put it somewhere the rule
// doesn't say, so that side is left out instead.
const MAX_SHIFT_M = 1.5;
// Where across the block the curbs are read. Near the corners a ray can slip into the cross
// street, so two of three readings must find a curb on a side for it to count.
const SAMPLE_FRACTIONS = [0.25, 0.5, 0.75];
const MIN_READINGS = 2;
// Half a roadbed is rarely past this; beyond it the ray found some other street's curb.
const CURB_SEARCH_M = 20;
// Past the curb is sidewalk, so a second curb this far beyond the first means the centerline
// runs down a median (Broadway, Park Avenue) and the first curb is the island's, not the
// street's. Closer hits are the same curb drawn twice.
const MEDIAN_ROADWAY_M = 2;

export interface CurbHalfWidths {
  /** Centerline to the curb on the right of travel, in meters. */
  right: number;
  left: number;
}

const median = (values: number[]) => {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle]! : (sorted[middle - 1]! + sorted[middle]!) / 2;
};

const curbsAround = (line: Vec2[], curbs: Vec2[][]) => {
  const xs = line.map((p) => p[0]);
  const ys = line.map((p) => p[1]);
  const [west, east] = [Math.min(...xs) - CURB_SEARCH_M, Math.max(...xs) + CURB_SEARCH_M];
  const [south, north] = [Math.min(...ys) - CURB_SEARCH_M, Math.max(...ys) + CURB_SEARCH_M];
  // By each curb's own box, since a long straight curb has no points near the block.
  return curbsInBox(curbIndexOf(curbs), west, east, south, north);
};

/** Every curb a ray meets within reach, nearest first. */
const curbHits = (origin: Vec2, direction: Vec2, curbs: Vec2[][]): number[] => {
  const hits: number[] = [];
  for (const curb of curbs) {
    for (let i = 1; i < curb.length; i++) {
      const [a, b] = [curb[i - 1]!, curb[i]!];
      const segment: Vec2 = [b[0] - a[0], b[1] - a[1]];
      const denominator = direction[0] * segment[1] - direction[1] * segment[0];
      if (!denominator) continue;
      const offset: Vec2 = [a[0] - origin[0], a[1] - origin[1]];
      const t = (offset[0] * segment[1] - offset[1] * segment[0]) / denominator;
      const u = (offset[0] * direction[1] - offset[1] * direction[0]) / denominator;
      if (t > 0.5 && t <= CURB_SEARCH_M && u >= 0 && u <= 1) hits.push(t);
    }
  }
  return hits.sort((a, b) => a - b);
};

/**
 * How far each curb sits from a block's centerline, or null when either can't be found or the
 * centerline runs down a median, where the nearest curbs are the island's.
 */
const measureHalfWidths = (centerline: Vec2[], nearby: Vec2[][]): CurbHalfWidths | null => {
  if (!nearby.length) return null;
  const right: number[] = [];
  const left: number[] = [];
  let divided = 0;
  for (const fraction of SAMPLE_FRACTIONS) {
    const origin = pointAlong(centerline, fraction);
    const [a, b] = [
      pointAlong(centerline, Math.max(0, fraction - 0.02)),
      pointAlong(centerline, Math.min(1, fraction + 0.02)),
    ];
    const length = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    // The same right as `offsetPolyline`, so positive offsets land on this curb.
    const toRight: Vec2 = [(b[1] - a[1]) / length, -(b[0] - a[0]) / length];
    const toLeft: Vec2 = [-toRight[0], -toRight[1]];
    for (const [direction, readings] of [
      [toRight, right],
      [toLeft, left],
    ] as const) {
      const hits = curbHits(origin, direction, nearby);
      if (!hits.length) continue;
      if (hits.some((hit) => hit > hits[0]! + MEDIAN_ROADWAY_M)) divided += 1;
      else readings.push(hits[0]!);
    }
  }
  // On a divided street both sides of most readings see the island's curb and then the street's.
  if (divided >= MIN_READINGS * 2) return null;
  if (right.length < MIN_READINGS || left.length < MIN_READINGS) return null;
  return { right: median(right), left: median(left) };
};

interface Reading {
  /** The curbs the answer was read from, which are all it depends on. */
  nearby: Vec2[][];
  widths: CurbHalfWidths | null;
}

interface Readings {
  byLine: Map<string, Reading>;
  /** The readings of the curbs array made before this one, the load before this. */
  previous: Map<string, Reading> | undefined;
}

// A block's line is read again by every run along it and by each placing pass, so its answer is
// kept per curbs array (fresh from each load, never changed in place) and per exact line.
const readingsByCurbs = new WeakMap<Vec2[][], Readings>();
// Each load brings a new curbs array, but away from the new cell a block sees the very same
// curbs it saw before, so the last array's answers carry over wherever those curbs match.
let latestReadings: Map<string, Reading> | undefined;

const readingsOf = (curbs: Vec2[][]): Readings => {
  const known = readingsByCurbs.get(curbs);
  if (known) return known;
  const readings: Readings = { byLine: new Map(), previous: latestReadings };
  readingsByCurbs.set(curbs, readings);
  latestReadings = readings.byLine;
  return readings;
};

const sameCurbs = (a: Vec2[][], b: Vec2[][]) =>
  a.length === b.length && a.every((curb, i) => curb === b[i]);

// String(-0) is "0"; kept apart so a kept answer only ever stands for the very same numbers.
const coordinateKey = (value: number) => (Object.is(value, -0) ? '-0' : String(value));
const lineKey = (line: Vec2[]) =>
  line.map(([x, y]) => `${coordinateKey(x)},${coordinateKey(y)}`).join(' ');

export const curbHalfWidths = (centerline: Vec2[], curbs: Vec2[][]): CurbHalfWidths | null => {
  if (centerline.length < 2) return null;
  const { byLine, previous } = readingsOf(curbs);
  const key = lineKey(centerline);
  let reading = byLine.get(key);
  if (!reading) {
    const nearby = curbsAround(centerline, curbs);
    const before = previous?.get(key);
    reading =
      before && sameCurbs(before.nearby, nearby)
        ? before
        : { nearby, widths: measureHalfWidths(centerline, nearby) };
    byLine.set(key, reading);
  }
  const { widths } = reading;
  // A copy, so a caller changing its answer can't change the next caller's.
  return widths ? { ...widths } : null;
};

/**
 * Offsets for the lanes inside each curb (positive = right of travel), each `inside` meters into
 * the roadway (1.5 m unless a rule says otherwise). A lane that would touch another utility's
 * moves the least it can toward or away from its curb, never past it; a side with no room is
 * left out.
 */
export const curbLaneOffsets = (
  widths: CurbHalfWidths,
  taken: number[],
  sides: readonly (1 | -1)[] = [1, -1],
  inside: (halfWidth: number) => number = () => INSIDE_CURB_M,
): number[] => {
  const used = [...taken];
  const placed: number[] = [];
  for (const side of sides) {
    const halfWidth = side > 0 ? widths.right : widths.left;
    const target = side * (halfWidth - inside(halfWidth));
    const fits = (at: number) =>
      side * at > 0 &&
      Math.abs(at) <= halfWidth &&
      Math.abs(at - target) <= MAX_SHIFT_M + 1e-9 &&
      used.every((other) => Math.abs(at - other) >= LANE_GAP_M - 1e-9);
    const at = [target, ...used.flatMap((other) => [other - LANE_GAP_M, other + LANE_GAP_M])]
      .filter(fits)
      .sort((a, b) => Math.abs(a - target) - Math.abs(b - target))[0];
    if (at === undefined) continue;
    used.push(at);
    placed.push(at);
  }
  return placed;
};

const alongCurbsOf = <Run extends PipeRun>(
  run: Run,
  centerline: Vec2[],
  curbs: Vec2[][],
  others: LaneFinder,
): Run[] => {
  const widths = curbHalfWidths(centerline, curbs);
  if (!widths) return [run];
  const taken = others.across(centerline);
  const lane = (offset: number): Run => ({
    ...run,
    path: offsetPolyline(centerline, offset),
    digSpots: 0,
    alongCurb: true,
  });
  // Crews' notes place the lane on their side of the street. They say nothing about the other
  // curb, which on most blocks carries electric too, so that side keeps its curb lane.
  if (run.digSpots) {
    const noted = sideOffset(centerline, midpoint(run.path));
    if (noted === null) return [run];
    return [run, ...curbLaneOffsets(widths, [...taken, noted], [noted > 0 ? -1 : 1]).map(lane)];
  }
  const offsets = curbLaneOffsets(widths, taken);
  return offsets.length ? offsets.map(lane) : [run];
};

/**
 * Each permit run of a utility laid along the curbs becomes a lane inside each curb. A block
 * whose curbs can't be found keeps its single lane.
 */
export const placeAlongCurbs = (
  frame: LocalFrame,
  groups: Feature<Geometry, PermitGroupProperties>[],
  runs: PipeRun[],
  curbs: Vec2[][],
  utilities: ReadonlySet<UtilityKind>,
): PipeRun[] => {
  if (!utilities.size || !curbs.length) return runs;
  const others = laneFinder(runs.filter((run) => !utilities.has(run.utility)));
  // `buildPipes` makes one run per line of its group, in order.
  const seen = new Map<string, number>();
  return runs.flatMap((run) => {
    if (!utilities.has(run.utility) || run.surveyed) return [run];
    const index = seen.get(run.ref) ?? 0;
    seen.set(run.ref, index + 1);
    const group = groups[Number(run.ref.slice('permit-'.length))];
    const line = group && linesOf(group.geometry)[index];
    if (!line || line.length < 2) return [run];
    const centerline = straighten(line.map(frame.toLocal), STRAIGHT_WITHIN_M);
    return alongCurbsOf(run, centerline, curbs, others);
  });
};

/**
 * Lines a measured rule placed (laneRule.ts `fromCurb`) move to their share of this block's own
 * width, on the side the rule chose, wherever the block's curbs can be read. Lines placed from
 * crews' notes, mapped lines, and blocks without readable curbs keep their place.
 */
export const placeFromCurbs = (
  frame: LocalFrame,
  groups: Feature<Geometry, PermitGroupProperties>[],
  runs: PipeRun[],
  curbs: Vec2[][],
  rule: LaneRule | undefined,
): PipeRun[] => {
  const positions = rule?.fromCurb;
  if (!positions || !curbs.length) return runs;
  const seen = new Map<string, number>();
  const placed: PipeRun[] = [];
  // Every run as it stands: the ones placed so far as placed, the rest as given.
  const lanes = laneFinder(runs);
  for (const [i, run] of runs.entries()) {
    const position = positions[run.utility];
    // `buildPipes` makes one run per line of its group, in order.
    const index = seen.get(run.ref) ?? 0;
    seen.set(run.ref, index + 1);
    // Curb lanes were placed already; one permit line can have become two of them.
    if (!position || run.surveyed || run.digSpots || run.alongCurb) {
      placed.push(run);
      continue;
    }
    const group = groups[Number(run.ref.slice('permit-'.length))];
    const line = group && linesOf(group.geometry)[index];
    const centerline =
      line && line.length > 1 ? straighten(line.map(frame.toLocal), STRAIGHT_WITHIN_M) : null;
    const widths = centerline && curbHalfWidths(centerline, curbs);
    const current = centerline && sideOffset(centerline, midpoint(run.path));
    if (!centerline || !widths || !current) {
      placed.push(run);
      continue;
    }
    // Lanes already placed on this block, including ones this pass moved.
    const taken = lanes.across(centerline, i);
    const [at] = curbLaneOffsets(
      widths,
      taken,
      [current > 0 ? 1 : -1],
      (halfWidth) => position.shareOfHalfWidth * halfWidth,
    );
    if (at === undefined) {
      placed.push(run);
      continue;
    }
    const moved = { ...run, path: offsetPolyline(centerline, at) };
    placed.push(moved);
    lanes.replace(i, moved);
  }
  return placed;
};

interface Segments {
  list: { street: string; line: Vec2[] }[];
  /** Each segment filed by its box, so a run reads only the segments around it. */
  grid: BoxGrid;
}

// Searches reach this much past the farthest lane, far more than rounding.
const SEARCH_MARGIN_M = 1;
// About a block's width, so a search for one run reads a few cells.
const GRID_CELL_M = 32;

const segmentsOf = (frame: LocalFrame, streets: StreetSegment[]): Segments => {
  const list = streets.flatMap((street) =>
    street.geometry.coordinates
      .map((line) => line.map((p) => frame.toLocal(p)))
      .filter((line) => line.length > 1)
      .map((line) => ({ street: street.permitName, line })),
  );
  const grid = createBoxGrid(GRID_CELL_M);
  list.forEach((segment, position) => grid.add(position, boxAround(segment.line)));
  return { list, grid };
};

/** The street segment a continuation was drawn along: its own street, parallel, nearest. */
const segmentUnder = (run: PipeRun, segments: Segments, street?: string): Vec2[] | null => {
  if (run.path.length < 2) return null;
  const middle = midpoint(run.path);
  const [dx, dy] = directionOf(run.path);
  let best: { line: Vec2[]; distance: number } | null = null;
  // A segment whose box is farther than MAX_LANE_FROM_CENTER_M from the middle is too far.
  const reach = MAX_LANE_FROM_CENTER_M + SEARCH_MARGIN_M;
  const near = segments.grid.candidates(
    middle[0] - reach,
    middle[1] - reach,
    middle[0] + reach,
    middle[1] + reach,
  );
  for (const position of near) {
    const segment = segments.list[position]!;
    if (street !== undefined && segment.street !== street) continue;
    const [ex, ey] = directionOf(segment.line);
    if (Math.abs(dx * ex + dy * ey) < MIN_PARALLEL) continue;
    const { distance, fraction } = closestOnPolyline(segment.line, middle);
    if (fraction <= 0 || fraction >= 1 || distance > MAX_LANE_FROM_CENTER_M) continue;
    if (!best || distance < best.distance) best = { line: segment.line, distance };
  }
  return best?.line ?? null;
};

/** Continuations of a utility laid along the curbs, carried on inside each curb as well. */
export const continueAlongCurbs = (
  frame: LocalFrame,
  continuations: Continuation[],
  runs: PipeRun[],
  streets: StreetSegment[],
  curbs: Vec2[][],
  utilities: ReadonlySet<UtilityKind>,
): Continuation[] => {
  if (!utilities.size || !curbs.length) return continuations;
  const segments = segmentsOf(frame, streets);
  const others = laneFinder(
    [...runs, ...continuations].filter((run) => !utilities.has(run.utility)),
  );
  return continuations.flatMap((run) => {
    if (!utilities.has(run.utility)) return [run];
    const segment = segmentUnder(run, segments, run.street);
    if (!segment) return [run];
    const centerline = straighten(segment, STRAIGHT_WITHIN_M);
    return alongCurbsOf(run, centerline, curbs, others);
  });
};

/**
 * Corner joins with two lanes a street. `joinAtCorners` expects one lane of a utility per
 * street, so the curb lanes are joined one side at a time: the lanes on the north or west side
 * of each street together, and the south or east ones together. Joined all at once, a lane's
 * end would be carried across the roadway to the other curb's lane.
 */
export const joinAlongCurbs = (
  frame: LocalFrame,
  runs: PipeRun[],
  streets: StreetSegment[],
  utilities: ReadonlySet<UtilityKind>,
): Junction[] => {
  if (!utilities.size) return joinAtCorners(frame, runs, streets);
  const segments = segmentsOf(frame, streets);
  const sideOf = (run: PipeRun): 1 | -1 => {
    const line = segmentUnder(run, segments);
    if (!line) return 1;
    // Each street read the same way (eastward, or northward when due north), so "left" means
    // the same side of every street meeting at a corner.
    const [dx, dy] = directionOf(line);
    const flip = dx < 0 || (dx === 0 && dy < 0) ? -1 : 1;
    const [a] = line;
    const middle = midpoint(run.path);
    const offset = (middle[0] - a![0]) * dy - (middle[1] - a![1]) * dx;
    return offset * flip >= 0 ? 1 : -1;
  };
  const along = runs.filter((run) => utilities.has(run.utility));
  const sideJunctions = (side: 1 | -1, tag: string) =>
    joinAtCorners(
      frame,
      along.filter((run) => sideOf(run) === side),
      streets,
    ).map((junction) => ({ ...junction, ref: `${junction.ref}-${tag}` }));
  return [
    ...joinAtCorners(
      frame,
      runs.filter((run) => !utilities.has(run.utility)),
      streets,
    ),
    ...sideJunctions(1, 'right'),
    ...sideJunctions(-1, 'left'),
  ];
};

/** What the cards, the lot report and the MCP answers say about a lane drawn this way. */
export const ALONG_CURB_NOTE =
  'Con Ed usually runs electric under both curbs, so it is drawn along each curb, about 1.5 m (5 ft) into the roadway. The position is good to about 2 to 3 m (7 to 10 ft), and it may be under either curb.';
