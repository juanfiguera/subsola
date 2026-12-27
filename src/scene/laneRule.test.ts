import { describe, expect, it } from 'vitest';
import type { Feature, Geometry } from 'geojson';
import type { PermitGroupProperties } from '../sources/permits';
import type { UtilityKind } from '../utilities';
import { REGIONS } from '../regions';
import { buildPipes, lanesFromDigSpots, LATERAL_M } from './build';
import type { DigSpot } from './digSpots';
import {
  LANE_GAP_M,
  LANE_RULES,
  measuredRule,
  NYC_MEASURED,
  ruleLateralM,
  SD_STANDARD,
  SEA_PLAN_030,
  sdJointTrenchFt,
  spreadLanes,
} from './laneRule';
import {
  parseCalibration,
  type LaneCalibration,
  type UtilityLaneCalibration,
} from './laneCalibration';
import { createFrame, type Vec2 } from './local';

const frame = createFrame([-122.33, 47.65]);
const FOOT_M = 0.3048;

const eastbound: Vec2[] = [
  [0, 0],
  [100, 2],
];
const westbound: Vec2[] = [...eastbound].reverse();
const northbound: Vec2[] = [
  [0, 0],
  [3, 100],
];
const southbound: Vec2[] = [...northbound].reverse();

// Where a lane at `offset` to the right of travel lands, as a point beside the line's start.
const sideOf = (line: Vec2[], offset: number): Vec2 => {
  const [a, b] = [line[0]!, line[line.length - 1]!];
  const length = Math.hypot(b[0] - a[0], b[1] - a[1]);
  return [((b[1] - a[1]) / length) * offset, (-(b[0] - a[0]) / length) * offset];
};

const lateral = (utility: UtilityKind, line: Vec2[]) => ruleLateralM(SEA_PLAN_030, utility, line)!;

describe('Seattle Standard Plan 030 sides', () => {
  it('puts water on the north side and gas on the south of an east-west street', () => {
    for (const line of [eastbound, westbound]) {
      expect(sideOf(line, lateral('water', line))[1]).toBeCloseTo(10 * FOOT_M, 1);
      expect(sideOf(line, lateral('gas', line))[1]).toBeCloseTo(-13 * FOOT_M, 1);
    }
  });

  it('puts water on the east side and gas on the west of a north-south street', () => {
    for (const line of [northbound, southbound]) {
      expect(sideOf(line, lateral('water', line))[0]).toBeCloseTo(10 * FOOT_M, 1);
      expect(sideOf(line, lateral('gas', line))[0]).toBeCloseTo(-13 * FOOT_M, 1);
    }
  });

  it('puts the sewer on the centerline', () => {
    expect(Math.abs(lateral('sewer', eastbound))).toBe(0);
  });

  it('keeps every lane apart and inside the curb-side limit', () => {
    const lanes = Object.values(SEA_PLAN_030.northEastM);
    for (const [i, a] of lanes.entries()) {
      expect(Math.abs(a)).toBeLessThanOrEqual(12);
      for (const b of lanes.slice(i + 1))
        expect(Math.abs(a - b)).toBeGreaterThanOrEqual(LANE_GAP_M - 1e-9);
    }
    expect(SEA_PLAN_030.northEastM.water).toBeCloseTo(10 * FOOT_M);
    expect(SEA_PLAN_030.northEastM.gas).toBeCloseTo(-13 * FOOT_M);
  });

  it('moves a lane that would touch another to the nearest free spot', () => {
    expect(
      spreadLanes([
        ['gas', -4],
        ['electric', -4.5],
      ]),
    ).toEqual({ gas: -4, electric: -5.2 });
  });
});

const group = (utility: UtilityKind, line: Vec2[]): Feature<Geometry, PermitGroupProperties> => ({
  type: 'Feature',
  geometry: { type: 'LineString', coordinates: line.map(frame.toLngLat) },
  properties: {
    key: `test-${utility}`,
    utility,
    count: 3,
    firstYear: 2019,
    lastYear: 2024,
    mainCount: 0,
    permits: [],
    geometryKind: 'segment',
  },
});

const firstY = (runs: ReturnType<typeof buildPipes>['runs'], utility: UtilityKind) =>
  runs.find((run) => run.utility === utility)!.path[0]![1];

describe('placement by city', () => {
  it('leaves every city but New York, San Diego and Seattle on the generic spacing', () => {
    expect(
      REGIONS.filter((region) => LANE_RULES[region.id])
        .map((region) => region.id)
        .sort(),
    ).toEqual(['nyc', 'sd', 'sea']);
    const groups = [group('gas', eastbound), group('water', eastbound)];
    const generic = buildPipes(frame, groups).runs;
    // Eastbound, right of travel is south.
    expect(firstY(generic, 'gas')).toBeCloseTo(-LATERAL_M.gas!, 1);
    expect(firstY(generic, 'water')).toBeCloseTo(-LATERAL_M.water!, 1);
  });

  it('draws Seattle permit lines on the plan, whichever way the block runs', () => {
    for (const line of [eastbound, westbound]) {
      const runs = buildPipes(
        frame,
        [group('gas', line), group('water', line)],
        new Map(),
        SEA_PLAN_030,
      ).runs;
      expect(firstY(runs, 'gas') - line[0]![1]).toBeCloseTo(-13 * FOOT_M, 1);
      expect(firstY(runs, 'water') - line[0]![1]).toBeCloseTo(10 * FOOT_M, 1);
    }
  });

  it('lets crew dig notes win over the plan', () => {
    const spot = (position: Vec2): DigSpot => ({
      ref: `dig-${position.join(',')}`,
      permitRef: 'permit-0',
      utility: 'gas',
      position,
      note: '',
      permitNumber: '',
      issued: undefined,
    });
    const groups = [group('gas', eastbound)];
    const lanes = lanesFromDigSpots(frame, groups, [spot([30, 2.5]), spot([60, 3])], SEA_PLAN_030);
    const runs = buildPipes(frame, groups, lanes, SEA_PLAN_030).runs;
    // The plan puts gas 4 m south; the notes put it about 2 m north.
    expect(firstY(runs, 'gas')).toBeGreaterThan(1.5);
  });
});

describe('San Diego Standard Drawings SDM-109 and SDM-111', () => {
  it('puts the joint trench 4 ft behind the curb of a street with 10 ft from curb to lot line', () => {
    // A 56 ft right of way: 18 ft to the curb, 22 ft to the trench.
    expect(sdJointTrenchFt(56)).toBe(22);
    // Carmel Pointe's 46 ft.
    expect(sdJointTrenchFt(46)).toBe(17);
  });

  it('draws electric on the trench line and gas and telecom beside it, apart and in the right of way', () => {
    const lanes = SD_STANDARD.northEastM;
    expect(lanes.electric).toBeCloseTo(-22 * FOOT_M);
    // Gas moves out toward the lot line, telecom in toward the curb, one lane gap each.
    expect(lanes.gas).toBeCloseTo(-22 * FOOT_M - LANE_GAP_M);
    expect(lanes.telecom).toBeCloseTo(-22 * FOOT_M + LANE_GAP_M);
    for (const lane of [lanes.gas!, lanes.telecom!]) {
      expect(Math.abs(lane)).toBeLessThan(28 * FOOT_M);
      expect(Math.abs(lane)).toBeGreaterThan(18 * FOOT_M - 1e-9);
    }
    // The city maps its water and sewers; their permit lines keep the generic spacing.
    expect(lanes.water).toBeUndefined();
    expect(lanes.sewer).toBeUndefined();
  });

  it('cites the drawings and says older streets may differ', () => {
    for (const utility of ['gas', 'electric', 'telecom'] as const) {
      expect(SD_STANDARD.notes[utility]).toMatch(/SDM-109 and SDM-111 \(2021 edition\)/);
      expect(SD_STANDARD.notes[utility]).toMatch(/Older streets may differ/);
      expect(SD_STANDARD.notes[utility]).toMatch(/not from a record of this line/);
    }
    expect(SD_STANDARD.url).toMatch(
      /^https:\/\/www\.sandiego\.gov\/.*standard_drawings_2021_edition\.pdf$/,
    );
  });

  it('draws San Diego permit lines in the joint trench, whichever way the block runs', () => {
    for (const line of [eastbound, westbound]) {
      const runs = buildPipes(frame, [group('electric', line)], new Map(), SD_STANDARD).runs;
      expect(firstY(runs, 'electric') - line[0]![1]).toBeCloseTo(-22 * FOOT_M, 1);
    }
  });
});

const measured = (
  utility: UtilityLaneCalibration['utility'],
  extra: Partial<UtilityLaneCalibration> = {},
): UtilityLaneCalibration => ({
  utility,
  n: 1000,
  nTrain: 700,
  nTest: 300,
  years: [2010, 2026],
  medianFromCurbM: 1.5,
  p25FromCurbM: 0.6,
  p75FromCurbM: 3,
  medianHalfWidthM: 5,
  shareOfHalfWidth: 0.3,
  holdout: { errorCurrentM: 2, errorShareM: 1, errorFixedM: 1.2 },
  byFinding: {},
  byLane: {},
  sides: {},
  preferredSide: {},
  adopt: true,
  reason: '',
  ...extra,
});
const calibration = (utilities: UtilityLaneCalibration[]): LaneCalibration => ({
  city: 'test',
  method: '',
  generated: '2026-12-26',
  testFromYear: 2021,
  sources: [],
  utilities: Object.fromEntries(utilities.map((u) => [u.utility, u])),
});
const options = {
  name: 'Test',
  url: 'https://example.com',
  measuredBy: 'Inspectors',
  fallbackM: LATERAL_M,
};

describe('measured rules', () => {
  it('puts an adopted utility at its share of a typical street, on its usual side', () => {
    const rule = measuredRule(calibration([measured('telecom')]), options);
    // 5 m half width, 0.3 of it in from the curb: 3.5 m from the centerline, on telecom's usual side.
    expect(rule.northEastM.telecom).toBeCloseTo(Math.sign(LATERAL_M.telecom!) * 3.5);
    expect(rule.fromCurb?.telecom).toEqual({ shareOfHalfWidth: 0.3, typicalHalfWidthM: 5 });
    expect(rule.notes.telecom).toMatch(
      /follows measured cuts.*1,000 telecom main cuts from 2010 to 2026; half sat 2 to 10 ft/,
    );
  });

  it('keeps a utility the calibration did not adopt at its usual lane, and says the measurements agree', () => {
    const rule = measuredRule(calibration([measured('water', { adopt: false })]), options);
    expect(rule.northEastM.water).toBeUndefined();
    expect(rule.fromCurb?.water).toBeUndefined();
    expect(rule.notes.water).toMatch(/set lane.*sits about where those cuts do/);
  });

  it('says nothing for a utility with too few measured cuts', () => {
    const rule = measuredRule(calibration([measured('steam', { n: 70, adopt: false })]), options);
    expect(rule.notes.steam).toBeUndefined();
    expect(rule.measured?.steam).toBeUndefined();
  });

  it('puts a utility on the curb its records name, whichever way the block runs', () => {
    const rule = measuredRule(
      calibration([
        measured('gas', { preferredSide: { eastWestStreets: 'S', northSouthStreets: 'E' } }),
      ]),
      options,
    );
    for (const line of [eastbound, westbound])
      expect(sideOf(line, ruleLateralM(rule, 'gas', line)!)[1]).toBeLessThan(0);
    for (const line of [northbound, southbound])
      expect(sideOf(line, ruleLateralM(rule, 'gas', line)!)[0]).toBeGreaterThan(0);
    expect(rule.notes.gas).toMatch(
      /nearer the south curb of east-west streets and the east curb of north-south ones/,
    );
  });

  it('keeps measured lanes apart on a typical street', () => {
    const rule = measuredRule(
      calibration([measured('gas'), measured('telecom', { n: 900 })]),
      options,
    );
    expect(Math.abs(rule.northEastM.gas! - rule.northEastM.telecom!)).toBeGreaterThanOrEqual(
      LANE_GAP_M - 1e-9,
    );
  });

  it('rejects a malformed calibration file', () => {
    expect(() => parseCalibration({ city: 'x' })).toThrow();
  });
});

describe('New York from DOT inspections', () => {
  it('moves gas, telecom and sewer to their measured lanes and keeps electric and water', () => {
    expect(Object.keys(NYC_MEASURED.fromCurb ?? {}).sort()).toEqual(['gas', 'sewer', 'telecom']);
    expect(NYC_MEASURED.measured?.electric).toMatch(/DOT inspectors measured/);
    expect(NYC_MEASURED.notes.water).toMatch(/set lane/);
  });

  it('draws telecom nearer the curb than the generic spacing did', () => {
    const halfWidth = NYC_MEASURED.fromCurb!.telecom!.typicalHalfWidthM;
    expect(halfWidth - Math.abs(NYC_MEASURED.northEastM.telecom!)).toBeLessThan(
      halfWidth - Math.abs(LATERAL_M.telecom!),
    );
  });
});
