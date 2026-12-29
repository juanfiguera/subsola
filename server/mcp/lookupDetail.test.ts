import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Geometry, Position } from 'geojson';
import { placeAt } from './lookup';
import { cellFiles } from '../../pipeline/cellFiles';
import { gridCellOf } from '../../src/grid';
import { createFrame } from '../../src/scene/local';
import { SEA } from '../../src/regions';
import { permitGroupFeature, type PermitRecord } from '../../src/sources/permits';

const CELLS = 'https://cells.test';
// 1420 5th Ave, Seattle.
const ADDRESS: Position = [-122.3352, 47.6106];
const cell = gridCellOf(ADDRESS);

const record = (overrides: Partial<PermitRecord>): PermitRecord => ({
  permitNumber: 'SUUTIL0001',
  utility: 'gas',
  type: 'Utility Infrastructure',
  permittee: 'Puget Sound Energy',
  issued: '2026-10-01',
  workStart: '2026-10-15',
  workEnd: '2026-12-15',
  status: 'Issued',
  street: '5TH AVE between UNION ST and PIKE ST',
  purpose: 'Replace gas service to 1420',
  locationNote: undefined,
  mentionsMain: false,
  dataset: 'seaPermits',
  ...overrides,
});

// The cells are asked for under the build's name (edgeCache.ts).
const KEYED = `?built=${encodeURIComponent('2026-12-26T00:00:00Z')}`;

const blockBeside = (): Geometry => {
  const frame = createFrame(ADDRESS);
  return { type: 'LineString', coordinates: [frame.toLngLat([8, -60]), frame.toLngLat([8, 60])] };
};

const files = cellFiles(cell.key, 'Credits', {
  permitGroups: [permitGroupFeature('gas|5th', blockBeside(), [record({})])],
});

/** The bucket, serving the cell and, unless `withoutDetail`, its detail file. */
const stubBucket = ({ withoutDetail = false } = {}) => {
  const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
    const url = String(input);
    if (url === `${CELLS}/${cell.key}.json.gz${KEYED}`)
      return new Response(new Uint8Array(files.cell));
    if (url.startsWith(`${CELLS}/detail/${cell.key}.json.gz`) && !withoutDetail)
      return new Response(new Uint8Array(files.detail!));
    return new Response('not found', { status: 404 });
  });
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
};

const lookup = () =>
  placeAt(
    {
      label: '1420 5th Ave',
      lngLat: [ADDRESS[0]!, ADDRESS[1]!],
      street: undefined,
      borough: '',
      bbl: undefined,
    },
    SEA,
    {
      cellsUrl: CELLS,
      cellIndex: async () => ({
        v: 1,
        builtAt: '2026-12-26T00:00:00Z',
        osm: false,
        cells: { [cell.key]: 1 },
      }),
    },
    { reachM: 120 },
  );

afterEach(() => vi.unstubAllGlobals());

describe('placeAt on thin cells', () => {
  it('reads the detail file for the permits it kept, so answers can quote them', async () => {
    const fetchMock = stubBucket();
    const found = await lookup();
    expect(found.ok).toBe(true);
    if (!found.ok) return;
    const [permit] = found.place.records.permitGroups[0]!.properties.permits;
    expect(permit).toMatchObject({ purpose: 'Replace gas service to 1420', status: 'Issued' });
    expect(found.place.records.permitGroups[0]!.properties.detailIn).toBeUndefined();
    expect(fetchMock).toHaveBeenCalledWith(
      `${CELLS}/detail/${cell.key}.json.gz${KEYED}`,
      expect.anything(),
    );
  });

  it('still answers from the cell when its detail file is missing, without the purposes', async () => {
    const errors = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    stubBucket({ withoutDetail: true });
    const found = await lookup();
    expect(found.ok).toBe(true);
    if (!found.ok) return;
    expect(found.place.cellsMissing).toBe(0);
    const group = found.place.records.permitGroups[0]!;
    expect(group.properties.permits[0]!.purpose).toBeUndefined();
    expect(group.properties.detailIn).toBeUndefined();
    expect(errors).toHaveBeenCalledWith(
      expect.stringContaining(`detail for cell ${cell.key} failed`),
      expect.any(String),
    );
  });

  it('skips the detail file when asked to, for the share picture', async () => {
    const fetchMock = stubBucket();
    await placeAt(
      {
        label: '1420 5th Ave',
        lngLat: [ADDRESS[0]!, ADDRESS[1]!],
        street: undefined,
        borough: '',
        bbl: undefined,
      },
      SEA,
      {
        cellsUrl: CELLS,
        cellIndex: async () => ({
          v: 1,
          builtAt: '2026-12-26T00:00:00Z',
          osm: false,
          cells: { [cell.key]: 1 },
        }),
      },
      { reachM: 120, detail: false },
    );
    expect(fetchMock.mock.calls.map(([url]) => String(url))).toEqual([
      `${CELLS}/${cell.key}.json.gz${KEYED}`,
    ]);
  });
});
