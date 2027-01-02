import type { ServiceLot } from '../sources/services';
import type { PipeRun } from './build';
import { createBoxGrid } from './boxGrid';
import { curbIndexOf, curbsInBox } from './curbIndex';
import { closestOnPolyline, pointAlong, ringsOf, type LocalFrame, type Vec2 } from './local';
import { MAX_LANE_FROM_CENTER_M, MIN_PARALLEL } from './lanesAcross';
import type { NamedStreet } from './digSpots';
import { streetOfAddress } from '../frontage';
import { streetsAgree } from '../sources/streets';

export type ServiceUtility = 'water' | 'sewer';

/** A lot's own pipe, drawn straight from the main in the street to the front of the lot. */
export interface ServiceLine {
  ref: string;
  utility: ServiceUtility;
  /** On the main. */
  a: Vec2;
  /** On the lot line. */
  b: Vec2;
  depthFt: number;
  lot: ServiceLot;
  /** Water only: where DEP's rule puts the curb valve, if the line crosses a mapped curb. */
  curbValve?: Vec2;
}

// About a wide street plus its sidewalk. A lot farther than this from every drawn main faces a
// street with no permits on record for that utility, and a line to a main on the next street
// would be wrong.
const MAX_REACH_M = 20;
// San Diego maps every main, so the nearest one is the one that serves the line. Its inventory
// places each line by a point inside the lot rather than on the lot line: half of them are more
// than 24 m from a distribution main, nine in ten within 39 m.
const SD_REACH_M = 45;
// Denver Water's points sit inside the lot too, half more than 23 m from the street's centerline
// and three in four within 26 m. Its mains are placed from permits, so a street can have none
// drawn; past this, the nearest one is on the street behind the lot, about 38 m deep.
const DEN_REACH_M = 32;
// Dallas Water Utilities' points sit a little deeper: half more than 27 m from the centerline,
// three in four within 31 m (a sample of 400, 2026-11-19), with mains placed from permits too.
// WASD's in Miami sit the same: half more than 26 m, three in four within 31 m (400, 2026-12-13).
const DAL_REACH_M = 36;
// Seattle maps where each service leaves the main. The main drawn there is SPU's own, from the
// same map, so the tap sits on it; past this, that main isn't loaded or isn't a distribution main.
const TAP_SNAP_M = 10;
// Water and sewer would leave the same lot at the same spot. Real ones run separately, so the
// sewer is drawn a little way along the frontage.
const SEWER_SHIFT_M = 2;
// Searches for mains reach this much past the farthest a rule accepts, far more than rounding.
const SEARCH_MARGIN_M = 1;
// About a block's width, so a lot's search reads a few cells.
const GRID_CELL_M = 32;
// DEP requires the curb valve "in the sidewalk area ... eighteen (18) inches from the curb line".
export const CURB_VALVE_FROM_CURB_M = 18 * 0.0254;

/** How far along a→b (0 to 1) it crosses segment c→d, or null if it doesn't. */
const crossingFraction = (a: Vec2, b: Vec2, c: Vec2, d: Vec2): number | null => {
  const [rx, ry] = [b[0] - a[0], b[1] - a[1]];
  const [sx, sy] = [d[0] - c[0], d[1] - c[1]];
  const denominator = rx * sy - ry * sx;
  if (!denominator) return null;
  const t = ((c[0] - a[0]) * sy - (c[1] - a[1]) * sx) / denominator;
  const u = ((c[0] - a[0]) * ry - (c[1] - a[1]) * rx) / denominator;
  return t >= 0 && t <= 1 && u >= 0 && u <= 1 ? t : null;
};

/**
 * The curb valve sits 18 inches past the curb the line crosses last on its way to the lot, so
 * on the sidewalk in front of that lot rather than across the street.
 */
export const curbValveOn = (a: Vec2, b: Vec2, curbs: Vec2[][]): Vec2 | undefined => {
  let last: number | null = null;
  for (const curb of curbs) {
    for (let i = 1; i < curb.length; i++) {
      const t = crossingFraction(a, b, curb[i - 1]!, curb[i]!);
      if (t !== null && (last === null || t > last)) last = t;
    }
  }
  if (last === null) return undefined;
  const length = Math.hypot(b[0] - a[0], b[1] - a[1]);
  const t = Math.min(1, last + CURB_VALVE_FROM_CURB_M / length);
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
};

/** Where a lot comes closest to a main: the spot on each, and the gap between them. */
const nearestBetween = (ring: Vec2[], main: Vec2[]) => {
  let best = { vertex: ring[0]!, distance: Infinity };
  for (const vertex of ring) {
    const { distance } = closestOnPolyline(main, vertex);
    if (distance < best.distance) best = { vertex, distance };
  }
  // A vertex is only a corner of the lot; the true nearest spot is usually along an edge.
  const onMain = closestOnPolyline(main, best.vertex).point;
  const onLot = closestOnPolyline([...ring, ring[0]!], onMain).point;
  const settled = closestOnPolyline(main, onLot);
  return { onLot, onMain: settled.point, fraction: settled.fraction, distance: settled.distance };
};

type Box = [number, number, number, number];

const boxOf = (points: Vec2[]): Box => [
  Math.min(...points.map((p) => p[0])),
  Math.min(...points.map((p) => p[1])),
  Math.max(...points.map((p) => p[0])),
  Math.max(...points.map((p) => p[1])),
];

/** The shortest distance between two boxes; 0 when they overlap. */
const boxGap = (a: Box, b: Box) =>
  Math.hypot(Math.max(0, b[0] - a[2], a[0] - b[2]), Math.max(0, b[1] - a[3], a[1] - b[3]));

/** Unit vector along a polyline at a fraction of its length. */
const directionAt = (line: Vec2[], fraction: number): Vec2 => {
  const [x0, y0] = pointAlong(line, Math.max(0, fraction - 0.01));
  const [x1, y1] = pointAlong(line, Math.min(1, fraction + 0.01));
  const length = Math.hypot(x1 - x0, y1 - y0) || 1;
  return [(x1 - x0) / length, (y1 - y0) / length];
};

const isFiniteBox = (box: Box) => box.every(Number.isFinite);

// A lot and a main can't be closer than the gap between their boxes. The measured distance can
// fall short of that gap only by rounding, a trillionth of a meter at city scale.
const ROUNDING_SLACK_M = 1e-6;

/**
 * The main nearest a lot: the first in run order among those at the least distance, as sorting
 * them all by distance would pick. Mains whose box is already farther than the best found are
 * never measured.
 */
const nearestMain = (ring: Vec2[], lotBox: Box, candidates: { run: PipeRun; box: Box }[]) => {
  const measure = (main: PipeRun) => ({ main, ...nearestBetween(ring, main.path) });
  // A NaN distance would leave the order up to the sort, so anything not finite keeps it.
  if (!isFiniteBox(lotBox) || !candidates.every(({ box }) => isFiniteBox(box)))
    return candidates.map(({ run }) => measure(run)).sort((x, y) => x.distance - y.distance)[0];
  const byGap = candidates
    .map(({ run, box }, order) => ({ run, order, gap: boxGap(box, lotBox) }))
    .sort((x, y) => x.gap - y.gap);
  let best: (ReturnType<typeof measure> & { order: number }) | undefined;
  for (const { run, order, gap } of byGap) {
    if (best && gap > best.distance + ROUNDING_SLACK_M) break;
    const measured = { ...measure(run), order };
    if (
      !best ||
      measured.distance < best.distance ||
      (measured.distance === best.distance && order < best.order)
    )
      best = measured;
  }
  return best;
};

/** Whether a main runs along one of a street's centerlines where it comes nearest the lot. */
const runsAlong = (main: Vec2[], fraction: number, onMain: Vec2, street: Vec2[][]) => {
  const [dx, dy] = directionAt(main, fraction);
  return street.some((path) => {
    if (path.length < 2) return false;
    const nearest = closestOnPolyline(path, onMain);
    if (nearest.distance > MAX_LANE_FROM_CENTER_M + SEARCH_MARGIN_M) return false;
    const [sx, sy] = directionAt(path, nearest.fraction);
    return Math.abs(dx * sx + dy * sy) >= MIN_PARALLEL;
  });
};

/**
 * A lot's service runs to a main on the street its address is on. The nearest main to any point
 * of the lot can be on another street: a through-lot reaches the street behind, and a corner lot
 * touches both. So the nearest main along the addressed street comes first, within the same
 * reach, and the nearest of all only where the address names no loaded street or none of its
 * mains is in reach.
 */
export const buildServices = (
  frame: LocalFrame,
  lots: ServiceLot[],
  runs: PipeRun[],
  curbs: Vec2[][],
  streets: NamedStreet[] = [],
): ServiceLine[] => {
  // Each lot's street is looked up once per name, not once per lot and utility.
  const streetPaths = new Map<string, Vec2[][]>();
  const pathsOfStreet = (address: string) => {
    const name = streetOfAddress(address);
    if (!name) return [];
    const known = streetPaths.get(name);
    if (known) return known;
    const paths = streets
      .filter((street) => streetsAgree(name, street.permitName))
      .flatMap((street) => street.paths);
    streetPaths.set(name, paths);
    return paths;
  };
  // Each main's bounding box, so a lot only measures to mains that could be in reach. With the
  // whole area loaded as the camera moves, measuring every lot against every main is too slow.
  // And those boxes filed on a grid, so a lot reads only the mains around it.
  const mainsOf = (utility: ServiceUtility) => {
    const list = runs
      .filter((run) => run.utility === utility && run.path.length > 1)
      .map((run) => ({ run, box: boxOf(run.path) }));
    const grid = createBoxGrid(GRID_CELL_M);
    list.forEach(({ box }, position) => grid.add(position, box));
    /** The mains whose box is within `reach` of this box, in the order the runs came. */
    const within = (box: Box, reach: number) => {
      const search = reach + SEARCH_MARGIN_M;
      return grid
        .candidates(box[0] - search, box[1] - search, box[2] + search, box[3] + search)
        .map((position) => list[position]!)
        .filter((main) => boxGap(main.box, box) <= reach);
    };
    return { within };
  };
  const mains = { water: mainsOf('water'), sewer: mainsOf('sewer') };
  // A service can only cross a curb whose box overlaps its own; most curbs are blocks away.
  // The grid finds every curb whose box overlaps; the gap test is kept as the final word.
  const curbsCrossable = (a: Vec2, b: Vec2) => {
    const box = boxOf([a, b]);
    const [west, south, east, north] = box;
    return curbsInBox(curbIndexOf(curbs), west, east, south, north).filter(
      (curb) => curb.length > 1 && boxGap(boxOf(curb), box) === 0,
    );
  };
  return lots.flatMap((lot, index) => {
    const ring = ringsOf(lot.lot)[0]?.[0]?.map((p) => frame.toLocal(p));
    if (!ring || ring.length < 3) return [];
    const lotBox = boxOf(ring);
    if (lot.tap) {
      const tap = frame.toLocal(lot.tap);
      const nearest = mains.water
        .within(boxOf([tap]), TAP_SNAP_M)
        .map(({ run: main }) => ({ main, ...closestOnPolyline(main.path, tap) }))
        .sort((x, y) => x.distance - y.distance)[0];
      if (!nearest || nearest.distance > TAP_SNAP_M) return [];
      const a = nearest.point;
      return [
        {
          ref: `water-service-${index}`,
          utility: 'water',
          a,
          b: closestOnPolyline([...ring, ring[0]!], a).point,
          depthFt: nearest.main.depthFt,
          lot,
        },
      ];
    }
    // DC publishes nothing on house sewers, where NYC has connection permits by lot.
    const nyc = lot.source === 'serviceLines';
    const reach =
      lot.source === 'sdServiceLines'
        ? SD_REACH_M
        : lot.source === 'denServiceLines'
          ? DEN_REACH_M
          : lot.source === 'dalServiceLines' || lot.source === 'miaServiceLines'
            ? DAL_REACH_M
            : MAX_REACH_M;
    return (nyc ? (['water', 'sewer'] as const) : (['water'] as const)).flatMap(
      (utility): ServiceLine[] => {
        const candidates = mains[utility].within(lotBox, reach);
        const addressed = pathsOfStreet(lot.address);
        const onStreet = addressed.length
          ? candidates.filter(({ run }) => {
              const { onMain, fraction } = nearestBetween(ring, run.path);
              return runsAlong(run.path, fraction, onMain, addressed);
            })
          : [];
        const alongAddressed = onStreet.length ? nearestMain(ring, lotBox, onStreet) : undefined;
        const nearest =
          alongAddressed && alongAddressed.distance <= reach
            ? alongAddressed
            : nearestMain(ring, lotBox, candidates);
        if (!nearest || nearest.distance > reach) return [];
        const shift = utility === 'sewer' ? SEWER_SHIFT_M : 0;
        const [dx, dy] = directionAt(nearest.main.path, nearest.fraction);
        const move = ([x, y]: Vec2): Vec2 => [x + dx * shift, y + dy * shift];
        const [a, b] = [move(nearest.onMain), move(nearest.onLot)];
        return [
          {
            ref: `${utility}-service-${index}`,
            utility,
            a,
            b,
            depthFt: nearest.main.depthFt,
            lot,
            // The 18 in rule is DEP's.
            ...(utility === 'water' && nyc
              ? { curbValve: curbValveOn(a, b, curbsCrossable(a, b)) }
              : {}),
          },
        ];
      },
    );
  });
};
