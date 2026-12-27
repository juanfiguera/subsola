import { describe, expect, it } from 'vitest';
import { gunzipSync } from 'node:zlib';
import type { Feature, Geometry } from 'geojson';
import { cellFiles, CELL_FORMAT } from './cellFiles';
import { fetchCell } from '../src/sources/cells';
import { fetchCellDetail, withDetail } from '../src/sources/cellDetail';
import {
  permitGroupFeature,
  type PermitGroupProperties,
  type PermitRecord,
} from '../src/sources/permits';
import type { WorkGroupProperties } from '../src/sources/work';
import type { GridCell } from '../src/grid';

const line: Geometry = {
  type: 'LineString',
  coordinates: [
    [-73.9912346, 40.73],
    [-73.98, 40.74],
  ],
};

const permit = (overrides: Partial<PermitRecord>): PermitRecord => ({
  permitNumber: 'M01-1',
  utility: 'gas',
  type: 'GAS SERVICE',
  permittee: 'CONSOLIDATED EDISON CO. OF NEW YORK, INC.',
  issued: '2025-06-01',
  workStart: '2025-06-02',
  workEnd: '2025-07-01',
  status: 'ISSUED',
  street: 'BROADWAY between W 42 ST and W 43 ST',
  purpose: 'NEW SERVICE',
  locationNote: "6' NSC OF W 42 ST",
  mentionsMain: false,
  dataset: 'permitsCurrent',
  ...overrides,
});

const permitGroups = (): Feature<Geometry, PermitGroupProperties>[] => [
  permitGroupFeature('gas|A', line, [
    permit({}),
    permit({ permitNumber: 'M01-2', purpose: undefined, mentionsMain: true }),
  ]),
];

const workGroups = (): Feature<Geometry, WorkGroupProperties>[] => [
  {
    type: 'Feature',
    geometry: line,
    properties: {
      key: 'work|A',
      count: 1,
      firstYear: 2025,
      lastYear: 2025,
      geometryKind: 'segment',
      permits: [
        {
          permitNumber: 'M01-9',
          type: 'TREE PIT',
          permittee: 'NYC PARKS',
          issued: '2025-05-01',
          workStart: '2025-05-02',
          workEnd: '2025-05-30',
          status: 'ISSUED',
          street: 'BROADWAY between W 42 ST and W 43 ST',
          purpose: 'PLANT TREE',
          locationNote: undefined,
          dataset: 'permitsCurrent',
          work: 'trees',
        },
      ],
    },
  },
];

const layers = () => ({
  permitGroups: permitGroups(),
  workGroups: workGroups(),
  hydrants: [{ the_geom: { type: 'Point', coordinates: [-73.991234567891, 40.73] }, unitid: 'H1' }],
});

/** A fetch that serves files by path, as the bucket would. */
const bucket = (files: Record<string, Uint8Array | string>): typeof fetch =>
  (async (input: RequestInfo | URL) => {
    const path = new URL(String(input)).pathname.slice(1);
    const body = files[path];
    if (body === undefined) return new Response('missing', { status: 404 });
    return new Response(typeof body === 'string' ? body : new Uint8Array(body));
  }) as typeof fetch;

const plain = (value: unknown) => JSON.parse(JSON.stringify(value)) as unknown;

describe('cellFiles', () => {
  it('writes a cell and a detail file that read back to the records the build placed', async () => {
    const { cell, detail } = cellFiles('-1_1', 'Credits', layers());
    expect(detail).not.toBeNull();
    const fetcher = bucket({ '-1_1.json.gz': cell, 'detail/-1_1.json.gz': detail! });
    const read = await fetchCell(
      'https://data.test',
      { key: '-1_1' } as GridCell,
      undefined,
      fetcher,
    );
    const ref = read.permitGroups[0]!.properties.detailIn!;
    const file = await fetchCellDetail('https://data.test', ref, undefined, fetcher);
    expect(plain(withDetail(read.permitGroups, file, 'permitGroups'))).toEqual(
      plain(permitGroups()),
    );
    expect(plain(withDetail(read.workGroups, file, 'workGroups'))).toEqual(plain(workGroups()));
  });

  it('reads the same everything else as the format before it', async () => {
    const { cell } = cellFiles('-1_1', 'Credits', layers());
    // As format 1 was written: everything whole, coordinates rounded the same way.
    const before = JSON.stringify(
      { v: 1, key: '-1_1', credits: 'Credits', ...layers() },
      (_key, value: unknown) =>
        typeof value === 'number' && !Number.isInteger(value)
          ? Math.round(value * 1e7) / 1e7
          : value,
    );
    const [thin, full] = await Promise.all(
      [cell, before].map((body) =>
        fetchCell(
          'https://data.test',
          { key: '-1_1' } as GridCell,
          undefined,
          bucket({ '-1_1.json.gz': body }),
        ),
      ),
    );
    expect(thin!.assets).toEqual(full!.assets);
    expect(thin!.streets).toEqual(full!.streets);
  });

  it('marks the format, rounds coordinates to a centimeter and pins the gzip header', () => {
    const { cell } = cellFiles('-1_1', 'Credits', layers());
    const json = JSON.parse(gunzipSync(cell).toString()) as {
      v: number;
      hydrants: { the_geom: { coordinates: number[] } }[];
    };
    expect(json.v).toBe(CELL_FORMAT);
    expect(json.hydrants[0]!.the_geom.coordinates[0]).toBe(-73.9912346);
    expect(cell[9]).toBe(255);
    expect(cellFiles('-1_1', 'Credits', layers()).cell.equals(cell)).toBe(true);
  });

  it('writes no detail file for a cell without permits', () => {
    const { cell, detail } = cellFiles('-1_1', 'Credits', { hydrants: layers().hydrants });
    expect(detail).toBeNull();
    expect(JSON.parse(gunzipSync(cell).toString())).not.toHaveProperty('detail');
  });

  it('refuses two groups with one key, whose text the detail file could not tell apart', () => {
    const twice = { permitGroups: [...permitGroups(), ...permitGroups()] };
    expect(() => cellFiles('-1_1', 'Credits', twice)).toThrow('Cell -1_1 has two groups gas|A');
  });
});
