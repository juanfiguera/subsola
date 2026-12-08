import { describe, expect, it } from 'vitest';
import type { Feature, Geometry } from 'geojson';
import { NYC } from './regions';
import { buildLotReport } from './report';
import { lotStreetWork } from './streetWork';
import { lotReportHtml } from './ui/report';
import type { WorkGroupProperties, WorkRecord } from './sources/work';

const work = (overrides: Partial<WorkRecord>): WorkRecord => ({
  permitNumber: 'Q012026335B22',
  work: 'borings',
  type: 'CORES OR BORINGS',
  permittee: 'AARCO ENVIRONMENTAL SERVICES CORP.',
  issued: '2026-12-01',
  workStart: '2026-12-01',
  workEnd: '2026-12-31',
  status: undefined,
  street: '37 STREET between 34 AVENUE and BROADWAY',
  purpose: 'subsurface soil investigation',
  locationNote: undefined,
  dataset: 'permitsCurrent',
  ...overrides,
});

// 37 Street in Astoria, north and south past the lot.
const block = (lng: number, permits: WorkRecord[]): Feature<Geometry, WorkGroupProperties> => ({
  type: 'Feature',
  geometry: {
    type: 'LineString',
    coordinates: [
      [lng, 40.7585],
      [lng, 40.7592],
    ],
  },
  properties: {
    key: `work|${lng}`,
    count: permits.length,
    firstYear: null,
    lastYear: null,
    permits,
    geometryKind: 'segment',
  },
});

const lot: [number, number] = [-73.92105, 40.7588];

const groups = [
  block(-73.9212, [
    work({}),
    // The same job on the next block: one permit per block, the same window.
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
  // Two streets over, past the lot's street.
  block(-73.9235, [work({ permitNumber: 'FAR' })]),
];

describe('lotStreetWork', () => {
  it("takes the lot's own street only: what's open today and the newest permits", () => {
    const { open, recent } = lotStreetWork(lot, groups, '2026-12-08');
    expect(open.map((record) => record.permitNumber)).toEqual(['Q012026335B22', 'Q012026335A66']);
    expect(recent.map((record) => record.permitNumber)).toEqual([
      'Q012026335B22',
      'Q012026335A66',
      'Q2019',
    ]);
  });
});

describe('lotReportHtml street work', () => {
  const report = buildLotReport({
    bbl: '4006550025',
    services: [],
    connectionPermits: new Map(),
    runs: [],
    groups: [],
    active: [],
    digSpots: [],
    fixtures: [],
  });
  const heading = {
    address: '32-31 37th St',
    neighborhood: 'Astoria, Queens',
    readOn: 'December 8, 2026',
    link: 'https://subsola.com/?q=x',
    region: NYC,
  };

  it('lists street work apart, one line per open job, people unnamed', () => {
    const html = lotReportHtml(report, heading, lotStreetWork(lot, groups, '2026-12-08'));
    expect(html).toContain('<h2>Other street work</h2>');
    expect(
      html.match(
        /Aarco Environmental Services Corp\., borings and test pits permitted until 2026-12-31/g,
      ),
    ).toHaveLength(1);
    expect(html).toContain('<td>Tree pits</td>');
    expect(html).toContain('Holder not shown (may be a person)');
    expect(html).not.toContain('JANE DOE');
  });

  it('leaves the section out where there is none', () => {
    expect(lotReportHtml(report, heading, { open: [], recent: [] })).not.toContain(
      'Other street work',
    );
    expect(lotReportHtml(report, heading)).not.toContain('Other street work');
  });
});
