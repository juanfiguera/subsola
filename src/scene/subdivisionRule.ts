import type { StreetSegment, SubdivisionStreet } from '../sources/streets';
import type { UtilityKind } from '../utilities';
import { depthStandards, drawnDepthFt } from '../depth';
import type { Continuation } from './continuations';
import type { PipeRun } from './build';
import {
  LANE_GAP_M,
  SD_STANDARD_DRAWINGS_URL,
  SD_TYPICAL_RIGHT_OF_WAY_FT,
  sdJointTrenchFt,
  type LaneRule,
} from './laneRule';
import {
  STRAIGHT_WITHIN_M,
  closestOnPolyline,
  midpoint,
  offsetPolyline,
  straighten,
  type LocalFrame,
  type Vec2,
} from './local';

/**
 * Lines drawn by rule on San Diego streets no permit names, where the records say they must be
 * there. SDG&E's Electric Rule 15, a tariff the CPUC approves, requires underground lines in new
 * residential subdivisions and allows overhead ones only where the lots existed before May 5,
 * 1970; the San Diego Municipal Code has required every privately owned utility in a new
 * subdivision underground since January 1, 2000. SanGIS's lots date each street's subdivision
 * (pipeline/sd/subdivisions.ts). The city's Standard Drawings put the joint trench 4 ft behind
 * each curb, so a line is drawn there on both sides of the street, marked inferred.
 *
 * Gas isn't drawn: no rule found requires gas service in a subdivision, only that it go in the
 * joint trench where there is one.
 */

const FOOT_M = 0.3048;

export const SDGE_RULE_15 = {
  name: 'SDG&E Electric Rule 15, Distribution Line Extensions, sections A.3.a and H.1.a',
  url: 'https://www.sdge.com/sites/default/files/elec_elec-rules_erule15.pdf',
};
export const SDMC_144_0240 = {
  name: 'San Diego Municipal Code section 144.0240(b)(1)',
  url: 'https://docs.sandiego.gov/municode/MuniCodeChapter14/Ch14Art04Division02.pdf',
};
export const SD_JOINT_TRENCH_DRAWINGS = {
  name: 'City of San Diego Standard Drawings SDM-109 and SDM-111 (2021 edition)',
  url: SD_STANDARD_DRAWINGS_URL,
};

/** The rule's documents a card links to, in the order its text cites them. */
export const subdivisionRuleSources = (utility: UtilityKind) =>
  utility === 'telecom'
    ? [SDMC_144_0240, SD_JOINT_TRENCH_DRAWINGS]
    : [SDGE_RULE_15, SD_JOINT_TRENCH_DRAWINGS];

// The rule's utilities on a street; telecom only where the street's map came after the city code.
const RULED: readonly UtilityKind[] = ['electric', 'telecom'];
// A line of the utility already drawn this close to a street's middle, and running with it, is
// that street's own: the rule leaves the street to it.
const SAME_STREET_M = 12;
const MIN_PARALLEL = 0.9;

const directionOf = (line: Vec2[]): Vec2 => {
  const [a, b] = [line[0]!, line[line.length - 1]!];
  const length = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
  return [(b[0] - a[0]) / length, (b[1] - a[1]) / length];
};

const drawnAlready = (line: Vec2[], runs: PipeRun[]) => {
  const middle = midpoint(line);
  const [dx, dy] = directionOf(line);
  return runs.some((run) => {
    if (run.path.length < 2) return false;
    const [ex, ey] = directionOf(run.path);
    if (Math.abs(dx * ex + dy * ey) < MIN_PARALLEL) return false;
    const { distance, fraction } = closestOnPolyline(run.path, middle);
    return distance <= SAME_STREET_M && fraction > 0 && fraction < 1;
  });
};

// A permit's block and a street segment are the same block when the block's middle is this close
// to the segment and they run this nearly parallel; both come from SanGIS's road segments.
const SAME_BLOCK_M = 8;

/** Whether a centerline (local meters) runs along a street of a newer subdivision. */
export const onSubdivisionStreet = (frame: LocalFrame, streets: StreetSegment[]) => {
  const ruled = streets.flatMap((street) =>
    street.subdivision
      ? street.geometry.coordinates
          .map((line) => line.map((p) => frame.toLocal(p)))
          .filter((line) => line.length > 1)
      : [],
  );
  return (line: Vec2[]): boolean => {
    if (line.length < 2 || !ruled.length) return false;
    const middle = midpoint(line);
    const [dx, dy] = directionOf(line);
    return ruled.some((segment) => {
      const [ex, ey] = directionOf(segment);
      return (
        Math.abs(dx * ex + dy * ey) >= MIN_PARALLEL &&
        closestOnPolyline(segment, middle).distance <= SAME_BLOCK_M
      );
    });
  };
};

/**
 * A city's lane rule for the records around one place: a rule for new construction only
 * (`onlySubdivisions`) applies on the newer subdivisions' streets among them and nowhere else.
 */
export const scopeLaneRule = (
  rule: LaneRule | undefined,
  frame: LocalFrame,
  streets: StreetSegment[],
): LaneRule | undefined =>
  rule?.onlySubdivisions ? { ...rule, appliesTo: onSubdivisionStreet(frame, streets) } : rule;

/**
 * Where the rule draws a utility, as offsets from the street's centerline: on its joint trench
 * behind each curb, electric on the trench line and telecom a lane in toward the curb, as on
 * permit lines (laneRule.ts `SD_STANDARD`).
 */
export const subdivisionOffsetsM = (street: SubdivisionStreet, utility: UtilityKind): number[] => {
  const trench = sdJointTrenchFt(street.rightOfWayFt ?? SD_TYPICAL_RIGHT_OF_WAY_FT) * FOOT_M;
  const fromCenter = utility === 'telecom' ? trench - LANE_GAP_M : trench;
  return [fromCenter, -fromCenter];
};

/**
 * The rule's lines on each street of a subdivision recorded after its utilities had to go
 * underground, for each utility the rules then required and nothing else draws there: not a
 * permit's line, nor one carried on from the rest of the street.
 */
export const inferFromSubdivisions = (
  frame: LocalFrame,
  streets: StreetSegment[],
  runs: PipeRun[],
): Continuation[] => {
  const lines: Continuation[] = [];
  for (const street of streets) {
    const subdivision = street.subdivision;
    if (!subdivision) continue;
    for (const coordinates of street.geometry.coordinates) {
      const centerline = straighten(
        coordinates.map((p) => frame.toLocal(p)),
        STRAIGHT_WITHIN_M,
      );
      if (centerline.length < 2) continue;
      for (const utility of RULED) {
        const standard = depthStandards()[utility];
        if (!standard || !subdivision.utilities.includes(utility as 'electric' | 'telecom'))
          continue;
        const own = runs.filter((run) => run.utility === utility);
        if (drawnAlready(centerline, own)) continue;
        for (const offset of subdivisionOffsetsM(subdivision, utility))
          lines.push({
            ref: `rule-${utility}-${lines.length}`,
            utility,
            path: offsetPolyline(centerline, offset),
            depthFt: drawnDepthFt(standard),
            digSpots: 0,
            assumed: true,
            street: street.permitName,
            subdivision,
          });
      }
    }
  }
  return lines;
};

const recordedText = (street: SubdivisionStreet, utility: UtilityKind) =>
  street.recorded
    ? `recorded ${street.recorded}`
    : `recorded after ${utility === 'telecom' ? 'January 1, 2000' : 'May 5, 1970'} by its map number (SanGIS gives no date for it)`;

/**
 * What a card, the lot report and the MCP answers say about a line the rule drew: that no record
 * places it, which rule and documents put it there, and that it may be wrong.
 */
export const subdivisionRuleNote = (street: SubdivisionStreet, utility: UtilityKind) => {
  const why =
    utility === 'telecom'
      ? `the ${SDMC_144_0240.name} has required every privately owned utility serving a new subdivision to go underground since January 1, 2000`
      : `SDG&E's Electric Rule 15 (sections A.3.a and H.1.a), a tariff the CPUC approves, requires underground lines in new residential subdivisions, allowing overhead ones only where the lots existed before May 5, 1970`;
  const width = street.rightOfWayFt
    ? `this street's ${street.rightOfWayFt} ft right of way`
    : `a typical ${SD_TYPICAL_RIGHT_OF_WAY_FT} ft right of way (SanGIS records none for this street)`;
  return `Inferred by rule, not from any permit or map of this line. This street's lots come from subdivision map ${street.map}, ${recordedText(street, utility)}${street.streetAdded ? `, and SanGIS added the street to its road map in ${street.streetAdded.slice(0, 4)}, after its 1980 first load, which suggests the street was built with the subdivision` : ''}. ${why[0]!.toUpperCase()}${why.slice(1)}. ${SD_JOINT_TRENCH_DRAWINGS.name} put gas, electric, phone and cable TV in one joint trench about 4 ft behind each curb in new construction (7 ft at catch basins), so it is drawn there on both sides of ${width}. Older streets, later changes and waived requirements may differ: the line may be elsewhere, overhead, or missing.`;
};

/** A short form, for the lot report's table. */
export const SUBDIVISION_RULE_SHORT =
  "Inferred from the subdivision's date and the city's standard";
