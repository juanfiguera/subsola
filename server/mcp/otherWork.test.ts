import { describe, expect, it } from 'vitest';
import type { Feature, Geometry } from 'geojson';
import {
  recentDigsAnswer,
  recentDigsOutput,
  whatsUnderAnswer,
  whatsUnderOutput,
  type RecentDigsInput,
} from './answers';
import { NYC, SF } from '../../src/regions';
import type { LotReport } from '../../src/report';
import type { GeocodedAddress } from '../../src/sources/geocode';
import type { PermitGroupProperties } from '../../src/sources/permits';
import type { WorkGroupProperties, WorkRecord } from '../../src/sources/work';
import { createFrame } from '../../src/scene/local';

const address: GeocodedAddress = {
  label: '32-31 37 STREET, Astoria',
  lngLat: [-73.921054, 40.758796],
  street: '37 STREET',
  borough: 'Queens',
  bbl: '4006550025',
};
const frame = createFrame(address.lngLat);
const blockAt = (eastM: number): Geometry => ({
  type: 'LineString',
  coordinates: [frame.toLngLat([eastM, -40]), frame.toLngLat([eastM, 40])],
});

const work = (overrides: Partial<WorkRecord>): WorkRecord => ({
  permitNumber: 'Q012026335B22',
  work: 'borings',
  type: 'CORES OR BORINGS',
  permittee: 'AARCO ENVIRONMENTAL SERVICES CORP.',
  issued: '2026-12-01',
  workStart: '2026-12-01',
  workEnd: '2026-12-31',
  status: undefined,
  street: '  37 STREET between   34 AVENUE and BROADWAY',
  purpose: 'subsurface soil investigation',
  locationNote: undefined,
  dataset: 'permitsCurrent',
  ...overrides,
});

const group = (eastM: number, permits: WorkRecord[]): Feature<Geometry, WorkGroupProperties> => ({
  type: 'Feature',
  geometry: blockAt(eastM),
  properties: {
    key: `work|${eastM}`,
    count: permits.length,
    firstYear: null,
    lastYear: null,
    permits,
    geometryKind: 'segment',
  },
});

const workGroups = [
  group(-12, [
    work({}),
    work({ permitNumber: 'Q012026335A66' }),
    work({
      permitNumber: 'Q2019',
      work: 'trees',
      type: 'TREE PITS',
      permittee: 'JANE DOE',
      issued: '2019-05-02',
      workStart: '2019-05-02',
      workEnd: '2019-06-01',
      purpose: undefined,
    }),
  ]),
  group(120, [
    work({ permitNumber: 'Q-NEXT-STREET', work: 'signals', type: 'INSTALL TRAFFIC SIGNALS' }),
  ]),
];

const report: LotReport = {
  lotLine: { point: [0, 0], from: 'address' },
  bbl: '4006550025',
  water: null,
  sewer: null,
  connectionPermits: [],
  mains: [],
  live: [],
  recent: [],
  digSpots: [],
  fixtures: [],
  sideSewer: null,
  nearbySideSewer: null,
};

const common = {
  asked: { requested: '32-31 37th St, Queens', differs: false },
  builtAt: '2026-12-09T06:00:00.000Z',
  incomplete: false,
  address,
  groups: [] as Feature<Geometry, PermitGroupProperties>[],
  workGroups,
  today: '2026-12-08',
};

describe('whats_under street work', () => {
  it("lists the street out front's other work, open jobs once, people unnamed", () => {
    const { structured, text } = whatsUnderAnswer({
      ...common,
      report,
      region: NYC,
      serviceLots: [],
    });
    expect(whatsUnderOutput.parse(structured)).toEqual(structured);
    expect(structured.otherWork!.permittedToday.map((item) => item.permitNumber)).toEqual([
      'Q012026335B22',
      'Q012026335A66',
    ]);
    expect(structured.otherWork!.recent.map((item) => item.permitNumber)).toEqual([
      'Q012026335B22',
      'Q012026335A66',
      'Q2019',
    ]);
    expect(structured.otherWork!.recent[0]).toMatchObject({
      label: 'Borings and test pits',
      permittee: 'Aarco Environmental Services Corp.',
      street: '37 STREET between 34 AVENUE and BROADWAY',
      distanceM: 12,
      permittedToday: true,
    });
    expect(
      text.match(/Aarco Environmental Services Corp\., borings and test pits until 2026-12-31/g),
    ).toHaveLength(1);
    expect(text).toContain('Holder not shown (may be a person)');
    expect(text).not.toContain('JANE DOE');
  });

  it('is null outside New York, where cities publish no such permits', () => {
    const { structured, text } = whatsUnderAnswer({
      ...common,
      report,
      region: SF,
      serviceLots: [],
    });
    expect(structured.otherWork).toBeNull();
    expect(text).not.toContain('Other street work');
  });
});

describe('recent_digs street work', () => {
  const digs = (base: Partial<RecentDigsInput> = {}) =>
    recentDigsAnswer({
      ...common,
      region: NYC,
      radiusM: 150,
      sinceYear: null,
      utility: null,
      permittedToday: false,
      limit: 25,
      ...base,
    });

  it('counts other work in the radius apart from utility digs', () => {
    const { structured, text } = digs();
    expect(recentDigsOutput.parse(structured)).toEqual(structured);
    expect(structured.total).toBe(0);
    expect(structured.otherWork).toMatchObject({ total: 4, permittedToday: 3 });
    expect(structured.otherWork!.open.map((item) => item.permitNumber)).toEqual([
      'Q012026335B22',
      'Q012026335A66',
      'Q-NEXT-STREET',
    ]);
    expect(text).toContain('Other street work permitted today within 150 m');
  });

  it('follows since_year and permitted_today, and steps aside when a utility is asked for', () => {
    expect(digs({ sinceYear: 2020 }).structured.otherWork!.total).toBe(3);
    expect(digs({ permittedToday: true }).structured.otherWork!.recent).toHaveLength(3);
    expect(digs({ radiusM: 50 }).structured.otherWork!.total).toBe(3);
    expect(digs({ utility: 'gas' }).structured.otherWork).toBeNull();
  });
});
