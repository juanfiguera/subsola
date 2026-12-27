import { describe, expect, it } from 'vitest';
import type { Feature, Geometry } from 'geojson';
import {
  readThinPermitLayers,
  textTablesSchema,
  thinPermitGroupsSchema,
  thinPermitLayers,
  thinWorkGroupsSchema,
} from './cellPermits';
import { permitGroupFeature, type PermitGroupProperties, type PermitRecord } from './permits';
import type { WorkGroupProperties, WorkRecord } from './work';

const line: Geometry = {
  type: 'LineString',
  coordinates: [
    [-73.99, 40.73],
    [-73.98, 40.74],
  ],
};

const permit = (overrides: Partial<PermitRecord>): PermitRecord => ({
  permitNumber: 'M01-2024001-A01',
  utility: 'gas',
  type: 'PLUMBING - SERVICE',
  permittee: 'CONSOLIDATED EDISON CO. OF NEW YORK, INC.',
  issued: '2024-03-01',
  workStart: '2024-03-04',
  workEnd: '2024-04-02',
  status: 'ISSUED',
  street: 'BROADWAY between W 42 ST and W 43 ST',
  purpose: 'REPLACE GAS SERVICE',
  locationNote: "4' WEC OF BROADWAY & 10' NSC OF W 42 ST",
  mentionsMain: false,
  dataset: 'permitsCurrent',
  ...overrides,
});

const workRecord = (overrides: Partial<WorkRecord>): WorkRecord => ({
  permitNumber: 'M01-2024009-B02',
  type: 'TREE PIT',
  permittee: 'NYC PARKS',
  issued: '2024-05-01',
  workStart: '2024-05-02',
  workEnd: '2024-05-30',
  status: 'ISSUED',
  street: 'BROADWAY between W 42 ST and W 43 ST',
  purpose: 'NEW TREE',
  locationNote: undefined,
  dataset: 'permitsCurrent',
  work: 'trees',
  ...overrides,
});

const permitGroups = (): Feature<Geometry, PermitGroupProperties>[] => [
  permitGroupFeature('gas|MANHATTAN|BROADWAY|W 42 ST|W 43 ST', line, [
    permit({}),
    permit({
      permitNumber: 'M01-2019002-A01',
      issued: undefined,
      workStart: '2019-02-30',
      workEnd: undefined,
      locationNote: undefined,
      purpose: undefined,
      status: undefined,
      mentionsMain: true,
      renews: 'renewal',
      dataset: 'permitsHistoric',
    }),
    permit({
      permitNumber: 'M01-2020003-A01',
      renews: 'extension',
      type: 'MAJOR INSTALL',
      // Before day 0, so a negative day number.
      issued: '1969-12-31',
    }),
  ]),
  // A block with nothing but a manhole permit keeps it, flagged.
  permitGroupFeature('electric|MANHATTAN|BROADWAY|W 42 ST|W 43 ST', line, [
    permit({ utility: 'electric', type: 'OPEN MANHOLE EMBARGO', noOpening: true }),
  ]),
];

const workGroups = (): Feature<Geometry, WorkGroupProperties>[] => [
  {
    type: 'Feature',
    geometry: line,
    properties: {
      key: 'work|MANHATTAN|BROADWAY|W 42 ST|W 43 ST',
      count: 2,
      firstYear: 2023,
      lastYear: 2024,
      permits: [
        workRecord({}),
        workRecord({ permitNumber: 'X', work: 'borings', issued: '2023-01-09' }),
      ],
      geometryKind: 'segment',
    },
  },
];

/** Through JSON, as a cell travels, and read back as the app reads it. */
const roundTrip = (
  permits = permitGroups(),
  work = workGroups(),
): ReturnType<typeof readThinPermitLayers> => {
  const stored = JSON.parse(JSON.stringify(thinPermitLayers(permits, work))) as Record<
    string,
    unknown
  >;
  return readThinPermitLayers(
    'test',
    textTablesSchema.parse(stored.text),
    thinPermitGroupsSchema.parse(stored.permitGroups),
    thinWorkGroupsSchema.parse(stored.workGroups),
    undefined,
  );
};

// What a thin cell carries of a record: all of it but the purpose and status.
const withoutDetail = <T extends { purpose?: string; status?: string }>(record: T) => {
  const copy = { ...record };
  delete copy.purpose;
  delete copy.status;
  return JSON.parse(JSON.stringify(copy)) as object;
};

describe('thin permit rows', () => {
  it('read back every field placement and the overview use, exactly', () => {
    const read = roundTrip();
    const plain = (record: object) => JSON.parse(JSON.stringify(record)) as object;
    expect(read.permitGroups.map((group) => group.properties.permits.map(plain))).toEqual(
      permitGroups().map((group) => group.properties.permits.map(withoutDetail)),
    );
    expect(read.permitGroups[1]!.properties.permits[0]!.noOpening).toBe(true);
    expect(
      read.workGroups[0]!.properties.permits.map((r) => JSON.parse(JSON.stringify(r))),
    ).toEqual(workGroups()[0]!.properties.permits.map(withoutDetail));
  });

  it('keep each group as it was apart from its permits', () => {
    const read = roundTrip();
    const outline = (properties: PermitGroupProperties) => ({ ...properties, permits: [] });
    expect(outline(read.permitGroups[0]!.properties)).toEqual(
      outline(permitGroups()[0]!.properties),
    );
    expect(read.permitGroups[0]!.geometry).toEqual(line);
  });

  it('keep a date that does not exist as written, rather than move it to another day', () => {
    const permits = roundTrip().permitGroups[0]!.properties.permits;
    const byNumber = (number: string) => permits.find((record) => record.permitNumber === number);
    expect(byNumber('M01-2019002-A01')?.workStart).toBe('2019-02-30');
    expect(byNumber('M01-2020003-A01')?.issued).toBe('1969-12-31');
  });

  it('leave purposes and statuses for the detail file', () => {
    const text = JSON.stringify(thinPermitLayers(permitGroups(), workGroups()));
    expect(text).not.toContain('REPLACE GAS SERVICE');
    expect(text).not.toContain('ISSUED');
  });

  it('store each holder, type and street once however many permits name it', () => {
    const { text } = thinPermitLayers(permitGroups(), workGroups());
    expect(text.permittee).toEqual(['CONSOLIDATED EDISON CO. OF NEW YORK, INC.', 'NYC PARKS']);
    expect(text.street).toEqual(['BROADWAY between W 42 ST and W 43 ST']);
  });

  it('come out the same bytes for the same records in any order, so upload skips the cell', () => {
    const groups = permitGroups();
    const shuffled = groups.map((group) => ({
      ...group,
      properties: { ...group.properties, permits: [...group.properties.permits] },
    }));
    const tables = (layers: ReturnType<typeof thinPermitLayers>) => JSON.stringify(layers.text);
    // Same records, met in another order: the tables still list them the same way.
    const reversedWork = workGroups().map((group) => ({
      ...group,
      properties: { ...group.properties, permits: [...group.properties.permits].reverse() },
    }));
    expect(tables(thinPermitLayers(shuffled, reversedWork))).toBe(
      tables(thinPermitLayers(groups, workGroups())),
    );
  });

  it('refuse a permit filed under another utility than its group', () => {
    const groups = permitGroups();
    groups[0]!.properties.permits[0] = permit({ utility: 'water' });
    expect(() => thinPermitLayers(groups, [])).toThrow(/is water in the gas group/);
  });

  it('name the cell when a row points past its tables', () => {
    const stored = JSON.parse(JSON.stringify(thinPermitLayers(permitGroups(), []))) as {
      text: unknown;
      permitGroups: { properties: { rows: unknown[][] } }[];
    };
    stored.permitGroups[0]!.properties.rows[0]![3] = 99;
    expect(() =>
      readThinPermitLayers(
        '-14_16',
        textTablesSchema.parse(stored.text),
        thinPermitGroupsSchema.parse(stored.permitGroups),
        [],
        undefined,
      ),
    ).toThrow('Cell -14_16: bad permittee 99');
  });

  it('mark every group with where its detail is, when the cell has a detail file', () => {
    const stored = JSON.parse(JSON.stringify(thinPermitLayers(permitGroups(), workGroups())));
    const ref = { cell: '-14_16', hash: 'abc' };
    const read = readThinPermitLayers(
      '-14_16',
      textTablesSchema.parse(stored.text),
      thinPermitGroupsSchema.parse(stored.permitGroups),
      thinWorkGroupsSchema.parse(stored.workGroups),
      ref,
    );
    expect(read.permitGroups[0]!.properties.detailIn).toEqual(ref);
    expect(read.workGroups[0]!.properties.detailIn).toEqual(ref);
  });
});
