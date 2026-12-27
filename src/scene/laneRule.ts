import type { UtilityKind } from '../utilities';
import type { Vec2 } from './local';
import type { RegionId } from '../regions';
import {
  curbPositions,
  parseCalibration,
  type CurbPosition,
  type LaneCalibration,
  type UtilityLaneCalibration,
} from './laneCalibration';
import nycCalibration from './lanes/nyc.json';

/**
 * Where a city's own standard puts each utility across the street, for lines drawn from permits
 * with no crew notes to place them. Cities without one use the generic spacing in build.ts.
 */
export interface LaneRule {
  name: string;
  url: string;
  /**
   * Meters from the centerline: positive toward the north side of a street running mostly east
   * to west, or the east side of one running mostly north to south.
   */
  northEastM: Partial<Record<UtilityKind, number>>;
  /**
   * What a card says about a permit line drawn at the rule's lane, per utility the standard
   * covers: that it follows the standard, and whether anyone checked it against mapped lines.
   */
  notes: Partial<Record<UtilityKind, string>>;
  /**
   * For a rule measured from a city's own cuts: where each utility sits as a share of half the
   * street's width in from the curb, so blocks whose curbs can be read are placed to their width
   * (see `placeFromCurbs`). `northEastM` holds the same lane on a typical street.
   */
  fromCurb?: Partial<Record<UtilityKind, CurbPosition>>;
  /** The curb a utility runs nearer, where the records clearly say; it overrides northEastM's sign. */
  sides?: Partial<Record<UtilityKind, UtilityLaneCalibration['preferredSide']>>;
  /** What the measurements say, for lines placed some other way (e.g. inside both curbs). */
  measured?: Partial<Record<UtilityKind, string>>;
  /**
   * The standard is for new construction only, so it places lines only on streets of subdivisions
   * recorded after their utilities had to go underground (see subdivisionRule.ts); every other
   * block keeps the generic spacing. `scopeLaneRule` turns this into `appliesTo` for an area.
   */
  onlySubdivisions?: true;
  /** Whether the rule places lines on the block this centerline (local meters) runs along. */
  appliesTo?: (line: Vec2[]) => boolean;
}

/**
 * Utilities sit side by side so they never hide each other. Real horizontal positions are
 * not public; this spacing only keeps them legible and is stated in the UI. A city with its own
 * placement standard uses that instead (below). Blocks where crews wrote down where
 * they dug use those notes over either (see `lanesFromDigSpots`).
 */
export const LATERAL_M: Partial<Record<UtilityKind, number>> = {
  electric: -4.5,
  gas: -3,
  telecom: -1.5,
  water: 1.5,
  sewer: 3,
  steam: 4.5,
};

// Centers this far apart keep the thickest drawn pipes (sewer beside water) from touching.
export const LANE_GAP_M = 1.2;

const FOOT_M = 0.3048;

/**
 * Each lane takes the free spot nearest where the standard puts it, in the order given, the same
 * way crew-placed lanes push default ones aside in `lanesFromDigSpots`.
 */
export const spreadLanes = (
  wanted: [UtilityKind, number][],
): Partial<Record<UtilityKind, number>> => {
  const taken: number[] = [];
  const spread: Partial<Record<UtilityKind, number>> = {};
  for (const [utility, at] of wanted) {
    const free = (spot: number) =>
      taken.every((other) => Math.abs(spot - other) >= LANE_GAP_M - 1e-9);
    const candidates = [at, ...taken.flatMap((t) => [t - LANE_GAP_M, t + LANE_GAP_M])];
    const spot = candidates.filter(free).sort((a, b) => Math.abs(a - at) - Math.abs(b - at))[0]!;
    taken.push(spot);
    spread[utility] = spot;
  }
  return spread;
};

const PLAN_030 =
  'Its place across the street follows Seattle Standard Plan 030, not a record of this line.';
const UNCHECKED = 'That spot has not been checked against real lines.';
const NUDGED =
  'Its place across the street is near where Seattle Standard Plan 030 puts ducts, moved out a few feet so it does not overlap gas. It is not a record of this line.';

/**
 * Seattle Standard Plan 030, "Desirable Locations for Utilities (Residential Street)". Gas sits
 * at its own 13 ft line, so the electric and communication ducts the plan puts at 15 ft move out
 * to stay legible, telecom toward the plan's 22 to 23 ft line for direct-buried phone and TV. The
 * plan has no steam; it keeps the generic distance, on the north/east side away from the ducts.
 */
export const SEA_PLAN_030: LaneRule = {
  name: 'Seattle Standard Plan 030',
  url: 'https://www.seattle.gov/documents/Departments/SPU/Construction-Resources/standards-guidelines/specifications-plans/2026-Standard-Plans.pdf',
  northEastM: spreadLanes([
    ['sewer', 0],
    ['water', 10 * FOOT_M],
    ['gas', -13 * FOOT_M],
    ['electric', -15 * FOOT_M],
    ['telecom', -15 * FOOT_M],
    ['steam', 4.5],
  ]),
  notes: {
    water: `${PLAN_030} Checked against SPU's mapped mains, it is within about 1 m on most blocks.`,
    sewer: `${PLAN_030} Checked against SPU's mapped sewers, it is within about 1 m on a little over half of blocks.`,
    gas: `${PLAN_030} ${UNCHECKED}`,
    electric: `${NUDGED} ${UNCHECKED}`,
    telecom: `${NUDGED} ${UNCHECKED}`,
  },
};

export const SD_STANDARD_DRAWINGS_URL =
  'https://www.sandiego.gov/sites/default/files/standard_drawings_2021_edition.pdf';

/**
 * San Diego's standard right of way: 10 ft from the curb to the property line (SDM-109's
 * "10' typical"), with the joint trench's street side 4 ft behind the curb. On a street of
 * `rightOfWayFt` that is half the width less 6 ft from the centerline.
 */
export const sdJointTrenchFt = (rightOfWayFt: number) => rightOfWayFt / 2 - 10 + 4;

// The most common recorded right of way of the city's dedicated local streets in SanGIS's
// Roads_All (13,000 of the 29,600 segments record one; by count, half are 56 ft or less, and
// 56 and 60 ft are the two most common).
export const SD_TYPICAL_RIGHT_OF_WAY_FT = 56;

const SD_JOINT_TRENCH_M = -sdJointTrenchFt(SD_TYPICAL_RIGHT_OF_WAY_FT) * FOOT_M;

/** What a card says about where San Diego's standard puts the joint trench. */
export const SD_JOINT_TRENCH_STANDARD =
  "The City of San Diego's Standard Drawings SDM-109 and SDM-111 (2021 edition) put gas, electric, street lights, phone and cable TV in one joint trench about 4 ft behind the curb in new construction (7 ft at catch basins), behind each curb. Older streets may differ.";

// Only said of lines on streets of subdivisions recorded since May 5, 1970 (`onlySubdivisions`).
const SD_DRAWN =
  "This street's lots come from a subdivision recorded after May 5, 1970, so it is drawn there behind one curb of a typical 56 ft street, not from a record of this line.";
const SD_NUDGED =
  "This street's lots come from a subdivision recorded after May 5, 1970, so it is drawn there, a few feet from electric so the lines do not hide each other, behind one curb of a typical 56 ft street, not from a record of this line.";

/**
 * City of San Diego Standard Drawings SDM-109 "Underground Typical Location (New Construction)"
 * and SDM-111 "Utility Locations in Local and Major Streets", 2021 edition. Electric sits on the
 * trench line; gas moves out toward the property line and telecom in toward the curb, since in
 * the ground they share one trench but drawn on one line they would hide each other. Water and
 * sewer are mapped by the city, so their permit lines are rarely drawn and keep the generic
 * spacing. The scene has no curb lines for San Diego, so the trench is placed from the centerline
 * of a typical street.
 */
export const SD_STANDARD: LaneRule = {
  name: 'City of San Diego Standard Drawings SDM-109 and SDM-111 (2021 edition)',
  url: SD_STANDARD_DRAWINGS_URL,
  northEastM: spreadLanes([
    ['electric', SD_JOINT_TRENCH_M],
    ['gas', SD_JOINT_TRENCH_M],
    ['telecom', SD_JOINT_TRENCH_M],
  ]),
  onlySubdivisions: true,
  notes: {
    electric: `${SD_JOINT_TRENCH_STANDARD} ${SD_DRAWN}`,
    gas: `${SD_JOINT_TRENCH_STANDARD} ${SD_NUDGED}`,
    telecom: `${SD_JOINT_TRENCH_STANDARD} ${SD_NUDGED}`,
  },
};

/** Cities that publish where each utility goes across the street. */
const FEET = (meters: number) => Math.round(meters / FOOT_M);
const COMPASS = { N: 'north', S: 'south', E: 'east', W: 'west' } as const;

/**
 * A rule from a city's measured cuts (pipeline/lanes). Utilities the calibration adopted sit at
 * their measured share of the street; the rest keep the city's usual lanes, and their cards say
 * whether the measurements agree. `fallbackM` gives each utility's usual distance and side from
 * the centerline, which also fixes the side of a measured lane whose records don't name one.
 */
export const measuredRule = (
  calibration: LaneCalibration,
  {
    name,
    url,
    measuredBy,
    fallbackM,
  }: {
    name: string;
    url: string;
    measuredBy: string;
    fallbackM: Partial<Record<UtilityKind, number>>;
  },
  minCuts = 300,
): LaneRule => {
  const positions = curbPositions(calibration);
  const northEastM = spreadLanes(
    Object.entries(positions)
      .sort(
        ([a], [b]) =>
          (calibration.utilities[b as UtilityKind]?.n ?? 0) -
          (calibration.utilities[a as UtilityKind]?.n ?? 0),
      )
      .map(([utility, position]) => [
        utility as UtilityKind,
        (Math.sign(fallbackM[utility as UtilityKind] ?? 1) || 1) *
          position!.typicalHalfWidthM *
          (1 - position!.shareOfHalfWidth),
      ]),
  );
  const notes: LaneRule['notes'] = {};
  const measured: LaneRule['measured'] = {};
  const sides: LaneRule['sides'] = {};
  for (const u of Object.values(calibration.utilities)) {
    if (!u || u.n < minCuts || !u.years) continue;
    const where = `${measuredBy} measured ${u.n.toLocaleString('en-US')} ${u.utility} main cuts from ${u.years[0]} to ${u.years[1]}; half sat ${FEET(u.p25FromCurbM)} to ${FEET(u.p75FromCurbM)} ft from the curb.`;
    measured[u.utility] = where;
    if (!u.adopt) {
      notes[u.utility] =
        `Its place across the street is a set lane, not a record of this line. ${where} The set lane sits about where those cuts do.`;
      continue;
    }
    const lean = u.preferredSide;
    if (lean.eastWestStreets || lean.northSouthStreets) sides[u.utility] = lean;
    const side =
      lean.eastWestStreets && lean.northSouthStreets
        ? ` Crews' own notes put it nearer the ${COMPASS[lean.eastWestStreets]} curb of east-west streets and the ${COMPASS[lean.northSouthStreets]} curb of north-south ones, so it's drawn there.`
        : " Which side of the street isn't recorded.";
    notes[u.utility] =
      `Its place across the street follows measured cuts, not a record of this line. ${where}${side}`;
  }
  return { name, url, northEastM, notes, fromCurb: positions, sides, measured };
};

/**
 * New York from DOT inspectors' measurements of cut distance from the curb, with crews' permit
 * notes for the side. Electric stays inside both curbs (curbLanes.ts); its cards cite the check.
 */
export const NYC_MEASURED = measuredRule(parseCalibration(nycCalibration), {
  name: 'NYC DOT street construction inspections',
  url: 'https://data.cityofnewyork.us/d/ydkf-mpxb',
  measuredBy: 'DOT inspectors',
  fallbackM: LATERAL_M,
});

export const LANE_RULES: Partial<Record<RegionId, LaneRule>> = {
  sea: SEA_PLAN_030,
  nyc: NYC_MEASURED,
  sd: SD_STANDARD,
};

/**
 * The rule's lane for a line, as an offset to the right of its direction of travel like
 * `offsetPolyline`, or undefined when the rule doesn't cover the utility.
 */
export const ruleLateralM = (
  rule: LaneRule | undefined,
  utility: UtilityKind,
  line: Vec2[],
): number | undefined => {
  const northEast = rule?.northEastM[utility];
  if (northEast === undefined || line.length < 2) return undefined;
  if (rule?.appliesTo && !rule.appliesTo(line)) return undefined;
  const [a, b] = [line[0]!, line[line.length - 1]!];
  const [dx, dy] = [b[0] - a[0], b[1] - a[1]];
  const eastWest = Math.abs(dx) >= Math.abs(dy);
  // Right of travel is (dy, -dx): its north part is -dx, its east part dy.
  const towardNorthEast = eastWest ? -Math.sign(dx) : Math.sign(dy);
  const side = rule?.sides?.[utility];
  const preferred = eastWest ? side?.eastWestStreets : side?.northSouthStreets;
  const signed = preferred
    ? (preferred === 'N' || preferred === 'E' ? 1 : -1) * Math.abs(northEast)
    : northEast;
  return (towardNorthEast || 1) * signed;
};

/** What a card says about a permit line drawn at the rule's lane, if the rule covers it. */
export const ruleNote = (rule: LaneRule | undefined, utility: UtilityKind): string | null =>
  rule?.notes[utility] ?? null;
