import { describe, expect, it } from 'vitest';
import type { StreetSegment, SubdivisionStreet } from '../sources/streets';
import { useDepthStandards, SD_DEPTH_STANDARDS } from '../depth';
import type { PipeRun } from './build';
import { createFrame, offsetPolyline, type Vec2 } from './local';
import {
  inferFromSubdivisions,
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
