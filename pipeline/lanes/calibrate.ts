import type { UtilityKind } from '../../src/utilities';
import type { Compass } from '../../src/sources/locationNotes';
import type { LaneCalibration, UtilityLaneCalibration } from '../../src/scene/laneCalibration';

/**
 * Where crews actually cut, from a city's own records of cuts whose distance from the curb was
 * measured. Each city supplies these through an adapter (pipeline/lanes/<city>.ts); everything
 * below is the same for every city.
 */
export interface CutObservation {
  utility: UtilityKind;
  /** Into the roadway from the nearer curb, in meters. The side of the street isn't known. */
  fromCurbM: number;
  /** Half the block's curb-to-curb width, in meters. */
  halfWidthM: number;
  year: number;
  /** What the record found, kept to check that the sample doesn't lean one way: "sunken cut". */
  finding: string;
  /** Which part of the roadway: "driving", "parking". */
  lane: string;
  /** The nearer curb, when the record says (a crew's note names its curb). */
  side?: Compass;
}

/** Where the app draws a utility today, as meters from the nearer curb, or null if it doesn't. */
export type CurrentPlacement = (utility: UtilityKind, halfWidthM: number) => number | null;

export interface CalibrateOptions {
  current: CurrentPlacement;
  /** Fit on earlier years, test on this year and later, so a rule isn't graded on its own data. */
  testFromYear: number;
  /** A utility needs this many fitting and test cuts before its rule can change. */
  minTrain?: number;
  minTest?: number;
  /** And the fitted rule must beat today's placement by at least this share of its error. */
  minGain?: number;
  /** Subgroups smaller than this aren't reported in the bias checks. */
  minGroup?: number;
  /**
   * Which cuts the rule is fit and graded on. Other sources are still reported by finding, as an
   * independent check, but a source that measures differently shouldn't move the rule.
   */
  fitOn?: (cut: CutObservation) => boolean;
  /** A side is preferred only when this share of records on one axis name the same curb. */
  minSideShare?: number;
  minSideRecords?: number;
}

const round = (value: number, places = 2) => Number(value.toFixed(places));

export const quantile = (values: number[], q: number): number => {
  if (!values.length) return Number.NaN;
  const sorted = [...values].sort((a, b) => a - b);
  const at = (sorted.length - 1) * q;
  const low = Math.floor(at);
  const high = Math.ceil(at);
  return sorted[low]! + (sorted[high]! - sorted[low]!) * (at - low);
};
const median = (values: number[]) => quantile(values, 0.5);

/** Median distance from the nearer curb within each subgroup, for checking sample bias. */
const byGroup = (
  cuts: CutObservation[],
  key: (cut: CutObservation) => string,
  minGroup: number,
) => {
  const groups = new Map<string, number[]>();
  for (const cut of cuts) {
    const list = groups.get(key(cut)) ?? [];
    list.push(cut.fromCurbM);
    groups.set(key(cut), list);
  }
  return Object.fromEntries(
    [...groups]
      .filter(([, values]) => values.length >= minGroup)
      .sort((a, b) => b[1].length - a[1].length)
      .map(([name, values]) => [
        name,
        { n: values.length, medianFromCurbM: round(median(values)) },
      ]),
  );
};

/**
 * One utility's rule: the share of half the street's width, measured in from the curb, where its
 * cuts usually sit. A share scales with the street, which fits better than a fixed distance
 * because crews dig farther from the curb on wider streets.
 */
const calibrateUtility = (
  utility: UtilityKind,
  cuts: CutObservation[],
  {
    current,
    testFromYear,
    minTrain = 300,
    minTest = 100,
    minGain = 0.1,
    minGroup = 30,
    fitOn = () => true,
    minSideShare = 0.6,
    minSideRecords = 300,
  }: CalibrateOptions,
): UtilityLaneCalibration => {
  const fit = cuts.filter(fitOn);
  const train = fit.filter((cut) => cut.year < testFromYear);
  const test = fit.filter((cut) => cut.year >= testFromYear);
  const share = median(train.map((cut) => cut.fromCurbM / cut.halfWidthM));
  const fixed = median(train.map((cut) => cut.fromCurbM));
  const error = (place: (cut: CutObservation) => number | null) => {
    const misses = test.flatMap((cut) => {
      const at = place(cut);
      return at === null ? [] : [Math.abs(cut.fromCurbM - at)];
    });
    return misses.length ? round(median(misses)) : null;
  };
  const errorCurrentM = error((cut) => current(utility, cut.halfWidthM));
  const errorShareM = train.length ? error((cut) => share * cut.halfWidthM) : null;
  const errorFixedM = train.length ? error(() => fixed) : null;

  let adopt = false;
  let reason: string;
  if (train.length < minTrain || test.length < minTest)
    reason = `Too few measured cuts (${train.length} to fit, ${test.length} to test; needs ${minTrain} and ${minTest}).`;
  else if (errorShareM === null) reason = 'No test cuts to grade the rule on.';
  else if (errorCurrentM === null) {
    adopt = true;
    reason = 'The app has no placement for this utility yet.';
  } else if (errorShareM < errorCurrentM && errorShareM <= errorCurrentM * (1 - minGain)) {
    adopt = true;
    reason = `Misses test cuts by ${errorShareM} m against ${errorCurrentM} m today.`;
  } else
    reason = `Today's placement already does about as well (${errorCurrentM} m against ${errorShareM} m).`;

  const all = fit.map((cut) => cut.fromCurbM);
  const sides = cuts.reduce<Partial<Record<Compass, number>>>((tally, cut) => {
    if (cut.side) tally[cut.side] = (tally[cut.side] ?? 0) + 1;
    return tally;
  }, {});
  // Streets running east-west have north and south curbs; the others east and west.
  const lean = <A extends Compass, B extends Compass>(a: A, b: B): A | B | undefined => {
    const [na, nb] = [sides[a] ?? 0, sides[b] ?? 0];
    if (na + nb < minSideRecords) return undefined;
    if (na / (na + nb) >= minSideShare) return a;
    if (nb / (na + nb) >= minSideShare) return b;
    return undefined;
  };
  const preferredSide = { eastWestStreets: lean('N', 'S'), northSouthStreets: lean('E', 'W') };
  return {
    utility,
    n: fit.length,
    nTrain: train.length,
    nTest: test.length,
    years: fit.length
      ? [Math.min(...fit.map((c) => c.year)), Math.max(...fit.map((c) => c.year))]
      : null,
    medianFromCurbM: round(median(all)),
    p25FromCurbM: round(quantile(all, 0.25)),
    p75FromCurbM: round(quantile(all, 0.75)),
    medianHalfWidthM: round(median(fit.map((cut) => cut.halfWidthM))),
    shareOfHalfWidth: round(share, 3),
    holdout: { errorCurrentM, errorShareM, errorFixedM },
    byFinding: byGroup(cuts, (cut) => cut.finding, minGroup),
    byLane: byGroup(fit, (cut) => cut.lane, minGroup),
    sides,
    preferredSide,
    adopt,
    reason,
  };
};

export const calibrate = (
  city: string,
  cuts: CutObservation[],
  options: CalibrateOptions & { sources: LaneCalibration['sources']; generated: string },
): LaneCalibration => {
  const utilities = [...new Set(cuts.map((cut) => cut.utility))].sort();
  return {
    city,
    method:
      'Median share of half the curb-to-curb width, measured from the nearer curb; fit on earlier years, graded on later ones.',
    generated: options.generated,
    testFromYear: options.testFromYear,
    sources: options.sources,
    utilities: Object.fromEntries(
      utilities.map((utility) => [
        utility,
        calibrateUtility(
          utility,
          cuts.filter((cut) => cut.utility === utility),
          options,
        ),
      ]),
    ),
  };
};
