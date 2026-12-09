import { describe, expect, it } from 'vitest';
import type { Feature, Geometry } from 'geojson';
import {
  recentDigsAnswer,
  recentDigsOutput,
  whatsUnderAnswer,
  whatsUnderOutput,
  type RecentDigsInput,
} from './answers';
import { lotOtherWork, nearbyOtherWork } from './otherWork';
import { toolList } from './tools';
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
  it("tells the street out front's other work in the text, open jobs once, people unnamed", () => {
    const { structured, text } = whatsUnderAnswer({
      ...common,
      report,
      region: NYC,
      serviceLots: [],
    });
    // Text only: a client holding the 1.6 schema rejects a new structured field.
    expect(structured).not.toHaveProperty('otherWork');
    expect(whatsUnderOutput.parse(structured)).toEqual(structured);
    expect(
      text.match(/Aarco Environmental Services Corp\., borings and test pits until 2026-12-31/g),
    ).toHaveLength(1);
    expect(text).toContain('Holder not shown (may be a person)');
    expect(text).not.toContain('JANE DOE');
  });

  it("finds the lot's own street: open today and the newest", () => {
    const work = lotOtherWork(address.lngLat, workGroups, '2026-12-08')!;
    expect(work.permittedToday.map((item) => item.permitNumber)).toEqual([
      'Q012026335B22',
      'Q012026335A66',
    ]);
    expect(work.recent.map((item) => item.permitNumber)).toEqual([
      'Q012026335B22',
      'Q012026335A66',
      'Q2019',
    ]);
    expect(work.recent[0]).toMatchObject({
      label: 'Borings and test pits',
      permittee: 'Aarco Environmental Services Corp.',
      street: '37 STREET between 34 AVENUE and BROADWAY',
      distanceM: 12,
      permittedToday: true,
    });
  });

  it('says nothing outside New York, where cities publish no such permits', () => {
    const { text } = whatsUnderAnswer({ ...common, report, region: SF, serviceLots: [] });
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
  const nearby = (overrides: Partial<Parameters<typeof nearbyOtherWork>[2]> = {}) =>
    nearbyOtherWork(address.lngLat, workGroups, {
      radiusM: 150,
      sinceYear: null,
      permittedToday: false,
      today: '2026-12-08',
      ...overrides,
    })!;

  it('tells other work in the radius in the text, apart from utility digs', () => {
    const { structured, text } = digs();
    expect(structured).not.toHaveProperty('otherWork');
    expect(recentDigsOutput.parse(structured)).toEqual(structured);
    expect(structured.total).toBe(0);
    expect(text).toContain('Other street work permitted today within 150 m');
    expect(text).toContain('Recent other street work permits');
  });

  it('counts it after since_year and permitted_today', () => {
    expect(nearby()).toMatchObject({ total: 4, permittedToday: 3 });
    expect(nearby().open.map((item) => item.permitNumber)).toEqual([
      'Q012026335B22',
      'Q012026335A66',
      'Q-NEXT-STREET',
    ]);
    expect(nearby({ sinceYear: 2020 }).total).toBe(3);
    expect(nearby({ permittedToday: true }).recent).toHaveLength(3);
    expect(nearby({ radiusM: 50 }).total).toBe(3);
  });

  it('steps aside when a utility is asked for', () => {
    expect(digs({ utility: 'gas' }).text).not.toContain('Other street work');
  });
});

describe('output schemas', () => {
  it('stay open, so a field added later never breaks a client holding an older copy', () => {
    for (const tool of toolList())
      expect(tool.outputSchema.additionalProperties, tool.name).not.toBe(false);
  });
});
