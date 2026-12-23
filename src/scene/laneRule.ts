import type { UtilityKind } from '../utilities';
import type { Vec2 } from './local';
import type { RegionId } from '../regions';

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
}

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

/** Cities that publish where each utility goes across the street. */
export const LANE_RULES: Partial<Record<RegionId, LaneRule>> = { sea: SEA_PLAN_030 };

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
  const [a, b] = [line[0]!, line[line.length - 1]!];
  const [dx, dy] = [b[0] - a[0], b[1] - a[1]];
  // Right of travel is (dy, -dx): its north part is -dx, its east part dy.
  const towardNorthEast = Math.abs(dx) >= Math.abs(dy) ? -Math.sign(dx) : Math.sign(dy);
  return (towardNorthEast || 1) * northEast;
};

/** What a card says about a permit line drawn at the rule's lane, if the rule covers it. */
export const ruleNote = (rule: LaneRule | undefined, utility: UtilityKind): string | null =>
  rule?.notes[utility] ?? null;
