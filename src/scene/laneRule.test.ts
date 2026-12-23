import { describe, expect, it } from 'vitest';
import type { Feature, Geometry } from 'geojson';
import type { PermitGroupProperties } from '../sources/permits';
import type { UtilityKind } from '../utilities';
import { REGIONS } from '../regions';
import { buildPipes, lanesFromDigSpots, LATERAL_M } from './build';
import type { DigSpot } from './digSpots';
import { LANE_GAP_M, LANE_RULES, ruleLateralM, SEA_PLAN_030, spreadLanes } from './laneRule';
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
  it('leaves every city but Seattle on the generic spacing', () => {
    expect(REGIONS.filter((region) => LANE_RULES[region.id]).map((region) => region.id)).toEqual(['sea']);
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
