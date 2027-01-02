import type { Vec2 } from './scene/local';
import { curbIndexOf, curbsInBox } from './scene/curbIndex';
import { MIN_PARALLEL } from './scene/lanesAcross';
import { streetsAgree } from './sources/streets';
import { streetName } from './ui/dom';
import type { NamedStreetPaths } from './frontage';
import type { StreetAcross } from './report';

/**
 * The cut across the street in front of a lot: a ray from the lot line straight out across its
 * street. The report's section drawing is this cut, with the lot on the left and the street on
 * the right, so what it shows (which mains, how far the far curb is, which way the reader faces)
 * is all read along this one ray. Coordinates are the scene's: meters, x east, y north.
 */

export type CompassWord =
  'north' | 'northeast' | 'east' | 'southeast' | 'south' | 'southwest' | 'west' | 'northwest';

const COMPASS: readonly CompassWord[] = [
  'north',
  'northeast',
  'east',
  'southeast',
  'south',
  'southwest',
  'west',
  'northwest',
];

// Closer than this, a direction between two points is mostly rounding.
const MIN_DIRECTION_M = 0.5;
// A run whose nearest point is this far along the street from the cut still faces the lot: the
// block's run can end a few meters short of it at a corner or where a block is split.
const ALONG_SLACK_M = 3;
// The cut starts at the lot line; a line a little behind it is still the one out front.
const BEHIND_SLACK_M = 0.5;
// A street's centerline is looked for this far out: Denver's, Dallas's and Miami's lot lines can
// sit on the building, 20 to 27 m back from the centerline (report.ts DEN_FRONT_REACH_M).
const CENTERLINE_REACH_M = 45;
// The far curb of even a wide avenue is inside this; past it the ray has reached another street.
export const FAR_CURB_MAX_M = 40;
// Half a roadbed is rarely wider (curbLanes.ts CURB_SEARCH_M).
const HALF_ROADWAY_MAX_M = 20;
// Narrower than a lane between the curbs, the two hits are one curb or an island's edges.
const MIN_ROADWAY_M = 3;
// Two hits this close are one curb drawn twice.
const SAME_CURB_M = 0.5;
// A line crossed at a shallower angle than about 60 degrees runs along the cut, not across it.
const MAX_ALONG_COSINE = 0.5;

const unit = (vector: Vec2): Vec2 | null => {
  const length = Math.hypot(vector[0], vector[1]);
  return length >= MIN_DIRECTION_M ? [vector[0] / length, vector[1] / length] : null;
};

const toward = (from: Vec2, to: Vec2): Vec2 | null => unit([to[0] - from[0], to[1] - from[1]]);

/**
 * Which way is out from the lot across its street: along its service line from the lot line to
 * the main where one placed the lot line, else toward the nearest main out front. Null when
 * neither is far enough from the lot line to give a direction.
 */
export const outwardOf = (
  lotLine: Vec2,
  service: { a: Vec2; b: Vec2 } | null,
  nearestMain: Vec2 | null,
): Vec2 | null =>
  (service && toward(service.b, service.a)) ?? (nearestMain && toward(lotLine, nearestMain));

/**
 * The way a reader of the section faces. The drawing has the lot on the left and the street on
 * the right, so the reader looks along the street with the lot on their left: the outward
 * direction turned a quarter counter-clockwise. A lot on the west side of a north-south street
 * (outward east) is seen facing north. On a turned street grid, such as Manhattan's, the word is
 * read from the grid's own north (`localNorthDeg`, localGrid.ts), as the people who live there do.
 */
export const lookingOf = (outward: Vec2, localNorthDeg = 0): CompassWord => {
  const facing: Vec2 = [-outward[1], outward[0]];
  // Clockwise from north, as a compass reads.
  const bearing = (Math.atan2(facing[0], facing[1]) * 180) / Math.PI - localNorthDeg;
  return COMPASS[((Math.round(bearing / 45) % 8) + 8) % 8]!;
};

/** The direction of a polyline's segment nearest `point`, or null for a line with no length. */
const directionNear = (path: Vec2[], point: Vec2): Vec2 | null => {
  let best: { distance: number; direction: Vec2 } | null = null;
  for (let i = 1; i < path.length; i++) {
    const [a, b] = [path[i - 1]!, path[i]!];
    const length = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (!length) continue;
    const t = Math.min(
      1,
      Math.max(
        0,
        ((point[0] - a[0]) * (b[0] - a[0]) + (point[1] - a[1]) * (b[1] - a[1])) / length ** 2,
      ),
    );
    const distance = Math.hypot(
      a[0] + (b[0] - a[0]) * t - point[0],
      a[1] + (b[1] - a[1]) * t - point[1],
    );
    if (!best || distance < best.distance)
      best = { distance, direction: [(b[0] - a[0]) / length, (b[1] - a[1]) / length] };
  }
  return best?.direction ?? null;
};

/**
 * Whether the cut crosses a line whose nearest point to the lot line is `closest`: the line runs
 * along the street (parallel to the frontage), its nearest point is out in front rather than to
 * the side, and it isn't behind the lot line.
 */
export const crossesCut = (lotLine: Vec2, outward: Vec2, path: Vec2[], closest: Vec2): boolean => {
  const direction = directionNear(path, closest);
  if (!direction) return false;
  const along: Vec2 = [-outward[1], outward[0]];
  if (Math.abs(direction[0] * along[0] + direction[1] * along[1]) < MIN_PARALLEL) return false;
  const offset: Vec2 = [closest[0] - lotLine[0], closest[1] - lotLine[1]];
  const out = offset[0] * outward[0] + offset[1] * outward[1];
  const aside = offset[0] * along[0] + offset[1] * along[1];
  return out >= -BEHIND_SLACK_M && Math.abs(aside) <= ALONG_SLACK_M;
};

export interface Crossing {
  /** Out along the ray to where it crosses the line. */
  alongM: number;
  /**
   * Straight across to the line there, square to it: the distance the mains are measured by, which
   * is shorter than `alongM` where the ray crosses the street at a slant.
   */
  acrossM: number;
  /** Which of the lines it crossed, by its place in the list given. */
  line: number;
}

/** Where the ray crosses each line within `reachM`, nearest first. */
export const rayCrossings = (
  origin: Vec2,
  direction: Vec2,
  lines: Vec2[][],
  reachM: number,
): Crossing[] => {
  const hits: Crossing[] = [];
  for (const [index, line] of lines.entries()) {
    for (let i = 1; i < line.length; i++) {
      const [a, b] = [line[i - 1]!, line[i]!];
      const segment: Vec2 = [b[0] - a[0], b[1] - a[1]];
      const length = Math.hypot(segment[0], segment[1]);
      if (!length) continue;
      if (
        Math.abs((segment[0] * direction[0] + segment[1] * direction[1]) / length) >
        MAX_ALONG_COSINE
      )
        continue;
      const denominator = direction[0] * segment[1] - direction[1] * segment[0];
      const offset: Vec2 = [a[0] - origin[0], a[1] - origin[1]];
      const t = (offset[0] * segment[1] - offset[1] * segment[0]) / denominator;
      const u = (offset[0] * direction[1] - offset[1] * direction[0]) / denominator;
      if (t > 0 && t <= reachM && u >= 0 && u <= 1)
        hits.push({ alongM: t, acrossM: (t * Math.abs(denominator)) / length, line: index });
    }
  }
  return hits.sort((first, second) => first.alongM - second.alongM);
};

/**
 * The street the cut crosses, with how far out its centerline is: the address's own street if
 * the cut crosses it, else the nearest one it crosses. Null when it crosses none.
 */
export const frontingStreet = (
  lotLine: Vec2,
  outward: Vec2,
  streets: NamedStreetPaths[],
  addressStreet: string | null,
): { label: string; centerlineM: number } | null => {
  const crossed = streets.flatMap((street) => {
    const [first] = rayCrossings(lotLine, outward, street.paths, CENTERLINE_REACH_M);
    return first === undefined ? [] : [{ label: street.label, centerlineM: first.alongM }];
  });
  const byDistance = crossed.sort((a, b) => a.centerlineM - b.centerlineM);
  return (
    (addressStreet
      ? byDistance.find((street) => streetsAgree(addressStreet, street.label))
      : undefined) ??
    byDistance[0] ??
    null
  );
};

/**
 * From the lot line to the curb across the street, square to the curb as the mains are measured.
 * The cut crosses the near
 * curb, any island's curbs, then the far curb, and nothing else before the next street, which is
 * a block deep away; so the far curb is the last curb crossed within `FAR_CURB_MAX_M`. Null
 * unless that leaves a roadway between the near and far curbs with the centerline, where known,
 * inside it.
 */
export const farCurbOf = (
  lotLine: Vec2,
  outward: Vec2,
  curbs: Vec2[][],
  centerlineM: number | null,
): number | null => {
  if (!curbs.length) return null;
  const end: Vec2 = [
    lotLine[0] + outward[0] * FAR_CURB_MAX_M,
    lotLine[1] + outward[1] * FAR_CURB_MAX_M,
  ];
  const nearby = curbsInBox(
    curbIndexOf(curbs),
    Math.min(lotLine[0], end[0]),
    Math.max(lotLine[0], end[0]),
    Math.min(lotLine[1], end[1]),
    Math.max(lotLine[1], end[1]),
  );
  const hits = rayCrossings(lotLine, outward, nearby, FAR_CURB_MAX_M).filter(
    (hit, i, all) => i === 0 || hit.alongM - all[i - 1]!.alongM > SAME_CURB_M,
  );
  const limit = centerlineM === null ? FAR_CURB_MAX_M : centerlineM + HALF_ROADWAY_MAX_M;
  const within = hits.filter((hit) => hit.alongM <= limit);
  const near = within[0];
  const far = within[within.length - 1];
  if (!near || !far || far.alongM - near.alongM < MIN_ROADWAY_M) return null;
  if (centerlineM !== null && !(near.alongM < centerlineM && centerlineM < far.alongM)) return null;
  // A curb the cut crosses twice was passed right through: an island or a plaza's edge in the
  // roadway, with the street's own far curb out of reach beyond it. The far side's curb bounds
  // the block across, which the cut enters and doesn't leave within reach.
  if (within.some((hit) => hit !== far && hit.line === far.line)) return null;
  return far.acrossM;
};

export interface StreetAcrossInput {
  lotLine: Vec2;
  /** From the lot line out across its street; see `outwardOf`. */
  outward: Vec2 | null;
  /** Centerlines by the city's name for them, in the frame's meters. */
  streets: NamedStreetPaths[];
  /** Curb lines in the frame's meters; empty where the city maps none. */
  curbs: Vec2[][];
  /** "37 ST", from the address line, to prefer the street it's numbered on. */
  addressStreet: string | null;
  /** The street a frontage lot line was placed from (frontage.ts), used when the cut finds none. */
  frontageStreet?: string;
  /** How far the local grid's north is turned from true north (localGrid.ts); 0 by default. */
  localNorthDeg?: number;
}

/** The street out front as the section drawing names and measures it; each part null if unknown. */
export const streetAcross = ({
  lotLine,
  outward,
  streets,
  curbs,
  addressStreet,
  frontageStreet,
  localNorthDeg = 0,
}: StreetAcrossInput): StreetAcross => {
  const fronting = outward ? frontingStreet(lotLine, outward, streets, addressStreet) : null;
  const label = fronting?.label ?? frontageStreet ?? null;
  return {
    // Some city labels pad their words: "E   16 ST".
    street: label ? streetName(label.replace(/\s+/g, ' ').trim()) : null,
    looking: outward ? lookingOf(outward, localNorthDeg) : null,
    farCurbM: outward ? farCurbOf(lotLine, outward, curbs, fronting?.centerlineM ?? null) : null,
  };
};
