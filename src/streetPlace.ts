import { FEET_TO_METERS } from './depth';
import type { LotReport, MainOutFront } from './report';
import { CURB_VALVE_FROM_CURB_M } from './scene/services';

/**
 * Where each line in a lot report runs across its street: under the sidewalk, the street or the
 * far sidewalk, and how far from the nearer curb. Shared by the report page and the MCP answer so
 * both say the same thing about the same lot.
 */

/** Where the curb is from the lot line, measured back from the curb valve DEP's rule places. */
export const curbDistanceM = (report: LotReport): number | null => {
  const line = report.water;
  if (!line?.curbValve) return null;
  return (
    Math.hypot(line.curbValve[0] - line.b[0], line.curbValve[1] - line.b[1]) +
    CURB_VALVE_FROM_CURB_M
  );
};

/** Both curbs in feet from the lot line; the far one only when the near one is known too. */
export const curbsFt = (report: LotReport): { curbFt: number | null; farCurbFt: number | null } => {
  const curb = curbDistanceM(report);
  const curbFt = curb !== null ? curb / FEET_TO_METERS : null;
  const farCurbFt =
    curbFt !== null && report.across?.farCurbM ? report.across.farCurbM / FEET_TO_METERS : null;
  return { curbFt, farCurbFt };
};

/** A line past the middle of the street is measured from the far curb, the one nearer to it. */
const onFarSideOf = (report: LotReport, main: MainOutFront): boolean => {
  const { curbFt, farCurbFt } = curbsFt(report);
  return (
    curbFt !== null &&
    farCurbFt !== null &&
    main.distanceM / FEET_TO_METERS > (curbFt + farCurbFt) / 2
  );
};

export type StreetStrip = 'Curb line' | 'Sidewalk' | 'Far sidewalk' | 'Street';

export interface StreetPlace {
  under: StreetStrip;
  /** Whole feet from the nearer curb; 0 on the curb line. */
  fromCurbFt: number;
  /** Measured from the far curb, the one across the street. */
  farCurb: boolean;
}

/**
 * Where a line runs across the street: under which strip, and how far from the nearer curb, the
 * edge a crew can see and tape from. Null where the curb isn't known.
 */
export const placeOf = (report: LotReport, main: MainOutFront): StreetPlace | null => {
  const { curbFt, farCurbFt } = curbsFt(report);
  if (curbFt === null) return null;
  const far = onFarSideOf(report, main);
  const ft = main.distanceM / FEET_TO_METERS;
  const at = far ? farCurbFt! : curbFt;
  const off = Math.round(Math.abs(ft - at));
  // Behind a curb is its sidewalk side: toward this lot for the near curb, away for the far one.
  const behind = far ? ft > at : ft < at;
  return {
    under: off < 1 ? 'Curb line' : behind ? (far ? 'Far sidewalk' : 'Sidewalk') : 'Street',
    fromCurbFt: off,
    farCurb: far,
  };
};

/** Curb to curb in feet, where both curbs are known. */
export const roadwayFt = (report: LotReport): number | null => {
  const { curbFt, farCurbFt } = curbsFt(report);
  return curbFt !== null && farCurbFt !== null ? farCurbFt - curbFt : null;
};
