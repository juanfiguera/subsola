import { describe, expect, it } from 'vitest';
import type { Feature, Geometry } from 'geojson';
import type { PermitGroupProperties } from '../sources/permits';
import type { StreetSegment } from '../sources/streets';
import type { UtilityKind } from '../utilities';
import { placeStreet } from '../street';
import { buildPipes, LANE_GAP_M, type PipeRun } from './build';
import { CURB_MARGIN_M, fitAcross, keepInsideCurbs } from './insideCurbs';
import { createFrame, type Vec2 } from './local';
import type { SurveyedMain } from '../sources/mains';

const frame = createFrame([-73.959, 40.729]);
const lngLats = (line: Vec2[]) => line.map((p) => frame.toLngLat(p) as [number, number]);

// One block of Main Street, running east along y = 0. Right of travel is south, so the generic
// lanes sit at y = -1.5 (water), -3 (sewer), -4.5 (steam) and +3 (gas).
const block: Vec2[] = [
  [0, 0],
  [100, 0],
];

const permitOn = (utility: UtilityKind): Feature<Geometry, PermitGroupProperties> => ({
  type: 'Feature',
  geometry: { type: 'LineString', coordinates: lngLats(block) },
  properties: {
    key: `${utility}|MAIN STREET`,
    utility,
    count: 2,
    firstYear: 2020,
    lastYear: 2024,
    mainCount: 0,
    permits: [],
    geometryKind: 'segment',
  },
});

/** Curbs `halfWidth` meters either side of the block. */
const curbsAt = (halfWidth: number): Vec2[][] =>
  [halfWidth, -halfWidth].map((y) => [
    [-20, y],
    [120, y],
  ]);

const groups = (['water', 'sewer', 'steam', 'gas'] as const).map(permitOn);
const built = () => buildPipes(frame, groups).runs;

/** A run's place across Main Street, as a distance north of the centerline. */
const laneY = (run: PipeRun) => {
  const ys = [...new Set(run.path.map((p) => Math.round(p[1] * 1000) / 1000))];
  expect(ys).toHaveLength(1);
  return ys[0]!;
};

const byUtility = (runs: PipeRun[]) =>
  Object.fromEntries(runs.map((run) => [run.utility, laneY(run)]));

describe('fitAcross', () => {
  it('leaves lanes that already fit where they are', () => {
    const lanes = [1.5, 3, 4.5].map((offset) => ({ offset, fixed: false }));
    expect(fitAcross(lanes, -6, 6)).toEqual([1.5, 3, 4.5]);
  });

  it('moves a lane only as far as the curb and its neighbors make it', () => {
    const lanes = [1.5, 3, 4.5].map((offset) => ({ offset, fixed: false }));
    const [water, sewer, steam] = fitAcross(lanes, -4, 4);
    expect(steam).toBeCloseTo(4);
    expect(sewer).toBeCloseTo(4 - LANE_GAP_M);
    expect(water).toBe(1.5);
  });

  it('lets lanes sit closer than the usual gap rather than past the curb', () => {
    const lanes = [-3, 1.5, 3, 4.5].map((offset) => ({ offset, fixed: false }));
    const fitted = fitAcross(lanes, -1, 1);
    for (const offset of fitted) {
      expect(offset).toBeGreaterThanOrEqual(-1 - 1e-9);
      expect(offset).toBeLessThanOrEqual(1 + 1e-9);
    }
    // Same order across the street, evenly as far apart as the roadway allows.
    expect([...fitted].sort((a, b) => a - b)).toEqual(fitted);
    const gaps = fitted.slice(1).map((offset, i) => offset - fitted[i]!);
    for (const gap of gaps) expect(gap).toBeCloseTo(2 / 3, 2);
  });

  it('never moves a fixed lane, and keeps the others in order around it', () => {
    const lanes = [
      { offset: 1.5, fixed: false },
      { offset: 2, fixed: true },
      { offset: 3, fixed: false },
    ];
    const [before, fixed, after] = fitAcross(lanes, -3, 2.6);
    expect(fixed).toBe(2);
    expect(before!).toBeLessThan(2);
    expect(after!).toBeGreaterThan(2);
    expect(after!).toBeLessThanOrEqual(2.6 + 1e-9);
  });
});

describe('keepInsideCurbs', () => {
  it('pulls standard lanes inside the curbs of a narrow street, in order', () => {
    // A 7.6 m roadway: steam at 4.5 m would be under the sidewalk.
    const runs = keepInsideCurbs(frame, groups, built(), curbsAt(3.8), new Set());
    const at = byUtility(runs);
    const inside = 3.8 - CURB_MARGIN_M;
    for (const y of Object.values(at)) expect(Math.abs(y)).toBeLessThanOrEqual(inside + 1e-6);
    expect(at.steam!).toBeLessThan(at.sewer!);
    expect(at.sewer!).toBeLessThan(at.water!);
    expect(at.water!).toBeLessThan(0);
    expect(at.gas).toBeCloseTo(3);
  });

  it('leaves a wide street as it was', () => {
    const runs = built();
    expect(keepInsideCurbs(frame, groups, runs, curbsAt(8), new Set())).toEqual(runs);
  });

  it('leaves everything as it was where there are no curbs', () => {
    const runs = built();
    expect(keepInsideCurbs(frame, groups, runs, [], new Set())).toBe(runs);
  });

  it('never moves mapped, measured, noted or curb lanes', () => {
    const [water, sewer, steam, gas] = built();
    const surveyed = { ...steam!, surveyed: { utility: 'steam' } as unknown as SurveyedMain };
    const noted = { ...sewer!, digSpots: 3 };
    const alongCurb = { ...gas!, alongCurb: true as const };
    const measured = { ...water! };
    const runs = [measured, noted, surveyed, alongCurb];
    const fitted = keepInsideCurbs(frame, groups, runs, curbsAt(2.5), new Set([measured]));
    expect(fitted).toEqual(runs);
  });

  it('squeezes standard lanes evenly against a fixed one when the gap does not fit', () => {
    const [water, sewer, steam] = built();
    const noted = { ...water!, digSpots: 2 };
    const runs = keepInsideCurbs(frame, groups, [noted, sewer!, steam!], curbsAt(4), new Set());
    const at = byUtility(runs);
    expect(at.water).toBeCloseTo(-1.5);
    // From the margin at -3.4 m to the noted water at -1.5 m leaves 0.95 m a gap.
    expect(at.steam).toBeCloseTo(-(4 - CURB_MARGIN_M));
    expect(at.sewer! - at.steam!).toBeCloseTo(0.95, 2);
    expect(at.water! - at.sewer!).toBeCloseTo(0.95, 2);
  });
});

describe('placeStreet on a narrow street', () => {
  const street: StreetSegment = {
    label: 'MAIN STREET',
    permitName: 'MAIN STREET',
    borough: 'MANHATTAN',
    geometry: { type: 'MultiLineString', coordinates: [lngLats(block)] },
  };
  const records = (curbs: Vec2[][]) => ({
    permitGroups: groups,
    streets: [street],
    mains: [],
    serviceLots: [],
    spots: [],
    curbs,
  });

  it('draws every main between the curbs', () => {
    const runs = placeStreet(frame, records(curbsAt(3.5)), 'dc').runs.filter(
      (run) => !('meeting' in run),
    );
    for (const run of runs) expect(Math.abs(laneY(run))).toBeLessThanOrEqual(2.9 + 1e-6);
  });

  it('places them as before where the curbs are unknown', () => {
    const runs = placeStreet(frame, records([]), 'dc').runs;
    expect(byUtility(runs)).toEqual({ water: -1.5, sewer: -3, steam: -4.5, gas: 3 });
  });
});
