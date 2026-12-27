import { describe, expect, it } from 'vitest';
import type { Feature, Geometry } from 'geojson';
import type { PermitGroupProperties } from '../sources/permits';
import type { StreetSegment, SubdivisionStreet } from '../sources/streets';
import { placeStreet } from '../street';
import { useDepthStandards, SD_DEPTH_STANDARDS } from '../depth';
import { buildPipes, LATERAL_M, type PipeRun } from './build';
import { SD_STANDARD, SEA_PLAN_030 } from './laneRule';
import { createFrame, offsetPolyline, type Vec2 } from './local';
import {
  inferFromSubdivisions,
  scopeLaneRule,
  subdivisionOffsetsM,
  subdivisionRuleNote,
  subdivisionRuleSources,
} from './subdivisionRule';

const FOOT_M = 0.3048;
const frame = createFrame([-117.2, 32.95]);
const eastbound: Vec2[] = [
  [0, 0],
  [100, 0],
];

const carmelPointe: SubdivisionStreet = {
  map: '10807',
  recorded: '1983-12-23',
  rightOfWayFt: 46,
  utilities: ['electric'],
};

const street = (subdivision?: SubdivisionStreet): StreetSegment => ({
  label: 'CARMEL POINTE',
  permitName: 'CARMEL POINTE',
  borough: 'SAN DIEGO',
  geometry: {
    type: 'MultiLineString',
    coordinates: [eastbound.map((p) => frame.toLngLat(p) as [number, number])],
  },
  ...(subdivision ? { subdivision } : {}),
});

const run = (utility: PipeRun['utility'], offset: number): PipeRun => ({
  ref: 'permit-0',
  utility,
  path: offsetPolyline(eastbound, offset),
  depthFt: 2,
  digSpots: 0,
});

useDepthStandards(SD_DEPTH_STANDARDS);

describe('inferFromSubdivisions', () => {
  it('draws electric behind both curbs, 4 ft behind the curb of a 46 ft street', () => {
    const lines = inferFromSubdivisions(frame, [street(carmelPointe)], []);
    expect(lines.map((line) => line.utility)).toEqual(['electric', 'electric']);
    const ys = lines.map((line) => line.path[0]![1]).sort((a, b) => a - b);
    // 23 ft to the property line, 13 ft to the curb, 17 ft to the trench.
    expect(ys[0]).toBeCloseTo(-17 * FOOT_M, 1);
    expect(ys[1]).toBeCloseTo(17 * FOOT_M, 1);
    for (const line of lines)
      expect(line).toMatchObject({ assumed: true, subdivision: carmelPointe, digSpots: 0 });
  });

  it('draws nothing on streets the rule does not cover', () => {
    expect(inferFromSubdivisions(frame, [street()], [])).toEqual([]);
  });

  it('adds telecom a lane in toward the curb where the map came after 2000', () => {
    const newer = { ...carmelPointe, recorded: '2004-06-01', utilities: ['electric', 'telecom'] };
    const lines = inferFromSubdivisions(frame, [street(newer as SubdivisionStreet)], []);
    const telecom = lines.filter((line) => line.utility === 'telecom');
    expect(telecom).toHaveLength(2);
    expect(Math.abs(telecom[0]!.path[0]![1])).toBeCloseTo(17 * FOOT_M - 1.2, 1);
  });

  it('leaves a street to a permit line or one carried on from the rest of the street', () => {
    expect(inferFromSubdivisions(frame, [street(carmelPointe)], [run('electric', -6)])).toEqual([]);
    // Another utility's line doesn't count.
    expect(inferFromSubdivisions(frame, [street(carmelPointe)], [run('gas', -6)])).toHaveLength(2);
  });

  it('uses a typical 56 ft street where SanGIS records no right of way', () => {
    const unmeasured: SubdivisionStreet = {
      map: '10807',
      recorded: '1983-12-23',
      utilities: ['electric'],
    };
    expect(subdivisionOffsetsM(unmeasured, 'electric')[0]).toBeCloseTo(22 * FOOT_M);
  });
});

describe('subdivisionRuleNote', () => {
  it('says it is inferred, names the map, the rule and the standard, and that it may be wrong', () => {
    const note = subdivisionRuleNote(carmelPointe, 'electric');
    expect(note).toMatch(/^Inferred by rule, not from any permit or map of this line\./);
    expect(note).toContain('subdivision map 10807, recorded 1983-12-23');
    expect(note).toContain("SDG&E's Electric Rule 15 (sections A.3.a and H.1.a)");
    expect(note).toContain('May 5, 1970');
    expect(note).toContain('SDM-109 and SDM-111 (2021 edition)');
    expect(note).toContain("this street's 46 ft right of way");
    expect(note).toMatch(/may be elsewhere, overhead, or missing\.$/);
    expect(note).not.toMatch(/—/);
  });

  it('cites the city code for telecom', () => {
    const note = subdivisionRuleNote({ ...carmelPointe, recorded: '2004-06-01' }, 'telecom');
    expect(note).toContain('San Diego Municipal Code section 144.0240(b)(1)');
    expect(note).toContain('January 1, 2000');
    expect(subdivisionRuleSources('telecom').map((source) => source.url)).toEqual([
      'https://docs.sandiego.gov/municode/MuniCodeChapter14/Ch14Art04Division02.pdf',
      'https://www.sandiego.gov/sites/default/files/standard_drawings_2021_edition.pdf',
    ]);
  });

  it('says when an undated map was placed by its number', () => {
    const undated: SubdivisionStreet = { map: '10807', rightOfWayFt: 46, utilities: ['electric'] };
    expect(subdivisionRuleNote(undated, 'electric')).toContain(
      'recorded after May 5, 1970 by its map number',
    );
  });
});

const permitGroup = (
  utility: PipeRun['utility'],
  index: number,
): Feature<Geometry, PermitGroupProperties> => ({
  type: 'Feature',
  geometry: { type: 'LineString', coordinates: eastbound.map(frame.toLngLat) },
  properties: {
    key: `${utility}|sd|${index}`,
    utility,
    count: 1,
    firstYear: 2020,
    lastYear: 2020,
    mainCount: 0,
    permits: [],
    geometryKind: 'segment',
  },
});

describe('San Diego joint trench placement, by block', () => {
  const groups = [permitGroup('gas', 0), permitGroup('electric', 1)];
  const placedOn = (segment: StreetSegment) =>
    placeStreet(
      frame,
      {
        permitGroups: groups,
        streets: [segment],
        mains: [],
        serviceLots: [],
        spots: [],
        curbs: [],
      },
      'sd',
    ).runs.filter((line) => line.ref.startsWith('permit-'));
  const y = (runs: PipeRun[], utility: PipeRun['utility']) =>
    runs.find((line) => line.utility === utility)!.path[0]![1];

  it('puts permit lines in the joint trench on a street of a subdivision recorded since 1970', () => {
    const runs = placedOn(street(carmelPointe));
    // Eastbound, right of travel is south: the trench is 22 ft south on a typical street.
    expect(y(runs, 'electric')).toBeCloseTo(SD_STANDARD.northEastM.electric!, 5);
    expect(y(runs, 'gas')).toBeCloseTo(SD_STANDARD.northEastM.gas!, 5);
    expect(runs.some((line) => line.outsideRule)).toBe(false);
  });

  it('keeps the generic spacing, exactly as with no rule, on an older street', () => {
    const runs = placedOn(street());
    const generic = buildPipes(frame, groups).runs;
    expect(y(runs, 'electric')).toBe(y(generic, 'electric'));
    expect(y(runs, 'gas')).toBe(y(generic, 'gas'));
    expect(y(runs, 'gas')).toBeCloseTo(-LATERAL_M.gas!, 5);
    expect(y(runs, 'electric')).toBeCloseTo(-LATERAL_M.electric!, 5);
    expect(runs.every((line) => line.outsideRule)).toBe(true);
  });

  it('scopes only a rule for new construction', () => {
    const scoped = scopeLaneRule(SD_STANDARD, frame, [street(carmelPointe)])!;
    expect(scoped.appliesTo?.(eastbound)).toBe(true);
    // A cross street through the same spot isn't the subdivision's block.
    expect(
      scoped.appliesTo?.([
        [50, -50],
        [50, 50],
      ]),
    ).toBe(false);
    expect(scopeLaneRule(SEA_PLAN_030, frame, [])).toBe(SEA_PLAN_030);
  });
});

describe('subdivisionRuleNote, street built by the subdivision', () => {
  it('says when SanGIS added the street, after its 1980 first load', () => {
    const note = subdivisionRuleNote({ ...carmelPointe, streetAdded: '1985-06-01' }, 'electric');
    expect(note).toContain(
      'SanGIS added the street to its road map in 1985, after its 1980 first load, which suggests the street was built with the subdivision.',
    );
  });
});
