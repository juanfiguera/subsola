import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { NYC, SF } from '../../src/regions';
import type { GeocodedAddress } from '../../src/sources/geocode';
import type { ServiceLot } from '../../src/sources/services';
import { permitGroupFeature, type PermitRecord } from '../../src/sources/permits';
import type { StreetSegment } from '../../src/sources/streets';
import type { WorkGroupProperties, WorkRecord } from '../../src/sources/work';
import type { Feature, Geometry } from 'geojson';
import { createFrame } from '../../src/scene/local';
import type { Place } from '../mcp/lookup';
import { buildBlockReport, linesAlong, MAX_LOTS, permitSummary, TOP_HOLDERS } from './block';
import { blockReportV1 } from './blockSchema';

/*
 * A small piece of Astoria: 37 Street running north and south, with lots on its east side on
 * tax block 653 and one lot across the street on another block.
 */

const STREET_LNG = -73.9186;
const LAT0 = 40.77;

const address: GeocodedAddress = {
  label: '25-87 37 STREET, Astoria',
  lngLat: [-73.9183, 40.7704],
  street: '37 STREET',
  borough: 'Queens',
  bbl: '4006530001',
};

// About 6 m wide and 30 m deep, its front on the street's east curb.
const lotShape = (index: number): ServiceLot['lot'] => {
  const south = LAT0 + index * 0.00006;
  const north = south + 0.00005;
  const west = STREET_LNG + 0.0001;
  const east = west + 0.00035;
  return {
    type: 'MultiPolygon',
    coordinates: [
      [
        [
          [west, south],
          [east, south],
          [east, north],
          [west, north],
          [west, south],
        ],
      ],
    ],
  };
};

const lot = (bbl: string, index: number, overrides: Partial<ServiceLot> = {}): ServiceLot => ({
  bbl,
  source: 'serviceLines',
  address: `25-${81 + index * 2} 37 STREET`,
  material: index % 2 ? 'non-lead' : 'unknown',
  basis: 'Records',
  cityOwned: false,
  lot: lotShape(index),
  ...overrides,
});

const street: StreetSegment = {
  label: '37 ST',
  permitName: '37 STREET',
  borough: 'QUEENS',
  geometry: {
    type: 'MultiLineString',
    coordinates: [
      [
        [STREET_LNG, LAT0 - 0.001],
        [STREET_LNG, LAT0 + 0.002],
      ],
    ],
  },
};

const permit = (overrides: Partial<PermitRecord>): PermitRecord => ({
  permitNumber: 'Q01',
  utility: 'gas',
  type: 'PLUMBING',
  permittee: 'CONSOLIDATED EDISON CO. OF NEW YORK, INC.',
  issued: '2026-10-01',
  workStart: '2026-10-01',
  workEnd: '2026-12-01',
  status: undefined,
  street: '37 STREET between 25 AVENUE and 30 AVENUE',
  purpose: 'GAS SERVICE',
  locationNote: undefined,
  mentionsMain: true,
  dataset: 'permitsCurrent',
  ...overrides,
});

const work = (overrides: Partial<WorkRecord>): WorkRecord => ({
  permitNumber: 'Q012026335B22',
  work: 'borings',
  type: 'CORES OR BORINGS',
  permittee: 'AARCO ENVIRONMENTAL SERVICES CORP.',
  issued: '2026-12-01',
  workStart: '2026-12-01',
  workEnd: '2026-12-31',
  status: 'ISSUED & PRINTED',
  street: '37 STREET between 25 AVENUE and 30 AVENUE',
  purpose: 'subsurface soil investigation',
  locationNote: undefined,
  dataset: 'permitsCurrent',
  ...overrides,
});

const workGroup = (
  key: string,
  geometry: Geometry,
  permits: WorkRecord[],
): Feature<Geometry, WorkGroupProperties> => ({
  type: 'Feature',
  geometry,
  properties: {
    key,
    count: permits.length,
    firstYear: null,
    lastYear: null,
    permits,
    geometryKind: 'segment',
  },
});

const blockLine = {
  type: 'LineString' as const,
  coordinates: [
    [STREET_LNG, LAT0 - 0.0005],
    [STREET_LNG, LAT0 + 0.0012],
  ],
};

const place = (lots: ServiceLot[], overrides: Partial<Place> = {}): Place => ({
  address,
  region: NYC,
  frame: createFrame(address.lngLat),
  builtAt: '2026-12-05T06:00:00.000Z',
  cellsMissing: 0,
  differs: false,
  records: {
    permitGroups: [
      permitGroupFeature('gas|37', blockLine, [
        permit({ permitNumber: 'Q01' }),
        permit({ permitNumber: 'Q02', issued: '2024-03-02', workStart: '2024-03-04' }),
      ]),
      permitGroupFeature('water|37', blockLine, [
        permit({
          permitNumber: 'Q03',
          utility: 'water',
          permittee: 'NYC DEP',
          purpose: 'WATER MAIN REPAIR',
          issued: '2025-06-01',
          workStart: '2025-06-02',
          workEnd: '2025-07-01',
        }),
      ]),
    ],
    workGroups: [
      workGroup('work|37', blockLine, [
        work({}),
        work({
          permitNumber: 'Q012019001A01',
          work: 'trees',
          type: 'TREE PITS',
          permittee: 'JANE DOE',
          issued: '2019-05-02',
          workStart: '2019-05-02',
          workEnd: '2019-06-01',
          purpose: undefined,
        }),
      ]),
      // A block well away from this one.
      workGroup(
        'work|far',
        {
          type: 'LineString',
          coordinates: [
            [STREET_LNG + 0.01, LAT0],
            [STREET_LNG + 0.01, LAT0 + 0.001],
          ],
        },
        [work({ permitNumber: 'Q-FAR' })],
      ),
    ],
    streets: [street],
    mains: [],
    serviceLots: lots,
    spots: [],
    curbs: [],
    connectionPermits: new Map(),
    assets: [],
    buildings: [],
  },
  ...overrides,
});

const blockLots = [
  lot('4006530001', 7),
  lot('4006530003', 6),
  lot('4006530005', 5),
  lot('4006530007', 4),
  // Across the street, on another block.
  lot('4006540010', 3, { lot: lotShape(3) }),
];

const now = new Date('2026-12-06T15:00:00Z');

describe('buildBlockReport', () => {
  it('reports every lot on the block, the lines along it and its permits, in the v1 shape', () => {
    const result = buildBlockReport({
      place: place(blockLots),
      requested: '25-87 37th St, Queens',
      lots: [],
      now,
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const report = result.report;
    expect(blockReportV1.parse(report)).toEqual(report);
    expect(report.block).toEqual({
      name: 'Queens tax block 653',
      borough: 'Queens',
      boroughCode: '4',
      taxBlock: '00653',
    });
    // The lot across the street is on block 654.
    expect(report.lots.map((entry) => entry.bbl)).toEqual([
      '4006530001',
      '4006530003',
      '4006530005',
      '4006530007',
    ]);
    expect(report.lotsOnBlock).toBe(4);
    expect(report.lots[0]!.lot).toBe('Tax block 653, lot 1');
    expect(report.lots[0]!.report.leadServiceLine.status).toBeTruthy();
    expect(report.permits.total).toBe(3);
    expect(report.permits.digs[0]!.permitNumber).toBe('Q01');
    expect(report.permits.summary).toEqual({
      total: 3,
      firstDay: '2024-03-02',
      lastDay: '2026-10-01',
      lastTwelveMonths: 1,
      permittedToday: 0,
      byUtility: [
        { utility: 'gas', count: 2 },
        { utility: 'water', count: 1 },
      ],
      topHolders: [
        { name: 'Consolidated Edison Co. Of New York, Inc.', count: 2 },
        { name: 'NYC DEP', count: 1 },
      ],
    });
    // Street work that isn't a utility: counted apart, never a line, holders that may be a person hidden.
    expect(report.otherWork).toMatchObject({
      total: 2,
      firstDay: '2019-05-02',
      lastDay: '2026-12-01',
      lastTwelveMonths: 1,
      permittedToday: 1,
      byKind: [
        { kind: 'borings', label: 'Borings and test pits', count: 1 },
        { kind: 'trees', label: 'Tree pits', count: 1 },
      ],
    });
    expect(report.otherWork.open.map((item) => item.permit)).toEqual(['Q012026335B22']);
    expect(report.otherWork.recent.map((item) => item.holder)).toEqual([
      'Aarco Environmental Services Corp.',
      'Holder not shown (may be a person)',
    ]);
    expect(report.lots[0]!.otherWorkToday).toMatchObject([
      { permit: 'Q012026335B22', kind: 'borings', workEnd: '2026-12-31', openToday: true },
    ]);
    expect(report.lines.map((line) => line.utility)).not.toContain('borings');
    expect(report.recordsAsOf).toBe('2026-12-05T06:00:00.000Z');
    expect(report.generatedAt).toBe(now.toISOString());
    expect(report.mapUrl).toContain('https://subsola.com/');
    expect(report.call811.center).toBeTruthy();

    // The hosted service tests its PDF template against this output, so a change here shows up as
    // a changed fixture to copy there. WRITE_FIXTURES=1 pnpm test rewrites it.
    const fixture = join(dirname(fileURLToPath(import.meta.url)), 'fixtures', 'block-v1.json');
    if (process.env.WRITE_FIXTURES) {
      mkdirSync(dirname(fixture), { recursive: true });
      writeFileSync(fixture, `${JSON.stringify(report, null, 2)}\n`);
    }
    expect(JSON.parse(readFileSync(fixture, 'utf8'))).toEqual(report);
  });

  it('keeps only the lots asked for, by lot number or BBL', () => {
    const result = buildBlockReport({
      place: place(blockLots),
      requested: '25-87 37th St, Queens',
      lots: ['3', '4006530007'],
      now,
    });
    expect(result.ok && result.report.lots.map((entry) => entry.bbl)).toEqual([
      '4006530003',
      '4006530007',
    ]);
  });

  it("caps the lots, keeping the address's own first", () => {
    const many = Array.from({ length: MAX_LOTS + 5 }, (_, i) =>
      lot(`40065300${String(i + 2).padStart(2, '0')}`, i),
    );
    const result = buildBlockReport({
      place: place([...many, lot('4006530001', 40)]),
      requested: 'x',
      lots: [],
      now,
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.report.lots).toHaveLength(MAX_LOTS);
    expect(result.report.lots[0]!.bbl).toBe('4006530001');
    expect(result.report.lotsOnBlock).toBe(MAX_LOTS + 6);
  });

  it('says why when there is no block to report', () => {
    expect(
      buildBlockReport({ place: place(blockLots, { region: SF }), requested: 'x', lots: [], now }),
    ).toMatchObject({ ok: false, error: 'outside_coverage' });
    expect(
      buildBlockReport({
        place: place(blockLots, { address: { ...address, bbl: undefined } }),
        requested: 'x',
        lots: [],
        now,
      }),
    ).toMatchObject({ ok: false, error: 'no_block' });
    expect(
      buildBlockReport({ place: place(blockLots), requested: 'x', lots: ['99'], now }),
    ).toMatchObject({ ok: false, error: 'no_lots' });
  });
});

describe('linesAlong', () => {
  const utility = {
    utility: 'gas' as const,
    label: 'Gas',
    distanceFromLotLineFt: 20,
    diameterIn: null,
    depth: {
      shallowestFt: 1.5,
      deepestFt: 4,
      measuredFt: null,
      basis: 'Federal minimum',
      summary: 'At least 2 ft down.',
      standard: null,
    },
    placement: 'permits' as const,
    placedBy: 'Excavation permits on this block',
    confidence: 'From permits',
    confidenceDetail: '',
    permitsOnBlock: 4,
    permitYears: '2001 to 2026',
    permittees: [],
  };

  it('lists each line once, with how many lots it runs past and its nearest distance', () => {
    const lines = linesAlong([
      { utilities: [utility] },
      { utilities: [{ ...utility, distanceFromLotLineFt: 14, permitsOnBlock: 6 }] },
      { utilities: [{ ...utility, utility: 'water', label: 'Water' }] },
    ]);
    expect(lines).toMatchObject([
      { utility: 'gas', lotsFronting: 2, nearestFt: 14, permitsOnBlock: 6 },
      { utility: 'water', lotsFronting: 1, nearestFt: 20 },
    ]);
  });

  it('counts a lot once for a kind it fronts twice, both sides of the street', () => {
    const lines = linesAlong([
      { utilities: [utility, { ...utility, distanceFromLotLineFt: 50 }] },
      { utilities: [utility] },
    ]);
    expect(lines).toMatchObject([{ utility: 'gas', lotsFronting: 2, nearestFt: 20 }]);
  });

  it('keeps the permit count and its years from the same frontage', () => {
    const lines = linesAlong([
      { utilities: [{ ...utility, permitsOnBlock: 3, permitYears: '1993 to 2002' }] },
      { utilities: [{ ...utility, permitsOnBlock: 157, permitYears: '1991 to 2026' }] },
      { utilities: [{ ...utility, permitsOnBlock: 40, permitYears: '2010 to 2020' }] },
    ]);
    expect(lines[0]).toMatchObject({ permitsOnBlock: 157, permitYears: '1991 to 2026' });
  });
});

describe('permitSummary', () => {
  const origin: [number, number] = [STREET_LNG, LAT0];
  const group = (key: string, records: PermitRecord[]) =>
    permitGroupFeature(key, blockLine, records);

  it('counts every permit in the radius once, with people grouped and spellings merged', () => {
    const open = permit({
      permitNumber: 'A1',
      issued: '2026-11-20',
      workStart: '2026-11-20',
      workEnd: '2026-12-10',
    });
    const summary = permitSummary(
      origin,
      [
        group('gas|37', [
          open,
          permit({ permitNumber: 'A2', issued: '2003-05-01', permittee: 'JOHN SMITH' }),
          permit({
            permitNumber: 'A3',
            issued: '2025-12-10',
            permittee: 'Tully Construction Co Inc',
          }),
          permit({
            permitNumber: 'A4',
            issued: '2025-11-01',
            permittee: 'Tully Construction Co. Inc.',
          }),
          permit({
            permitNumber: 'A5',
            issued: '2025-11-02',
            permittee: 'Tully Construction Co. Inc.',
          }),
          permit({ permitNumber: 'A6', type: 'MANHOLE EMBARGO', noOpening: true }),
        ]),
        // The same permit filed for a second block counts once.
        group('gas|38', [open]),
        // About 840 m east: outside the radius.
        permitGroupFeature('water|far', { type: 'Point', coordinates: [STREET_LNG + 0.01, LAT0] }, [
          permit({ permitNumber: 'F1', utility: 'water' }),
        ]),
      ],
      100,
      '2026-12-06',
    );
    expect(summary).toEqual({
      total: 5,
      firstDay: '2003-05-01',
      lastDay: '2026-11-20',
      lastTwelveMonths: 2,
      permittedToday: 1,
      byUtility: [{ utility: 'gas', count: 5 }],
      topHolders: [
        { name: 'Tully Construction Co. Inc.', count: 3 },
        { name: 'Consolidated Edison Co. Of New York, Inc.', count: 1 },
        { name: 'Holder not shown (may be a person)', count: 1 },
      ],
    });
  });

  it(`lists at most ${TOP_HOLDERS} holders`, () => {
    const records = Array.from({ length: TOP_HOLDERS + 3 }, (_, i) =>
      permit({ permitNumber: `H${i}`, permittee: `Holder ${i} LLC` }),
    );
    expect(
      permitSummary(origin, [group('gas|37', records)], 100, '2026-12-06').topHolders,
    ).toHaveLength(TOP_HOLDERS);
  });
});
