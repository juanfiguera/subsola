import { describe, expect, it, vi } from 'vitest';
import type { Feature, Geometry } from 'geojson';
import {
  cellDetailOf,
  detailPath,
  fetchCellDetail,
  pendingDetail,
  withDetail,
  withoutDetail,
  type CellDetail,
} from './cellDetail';
import { permitGroupFeature, type PermitGroupProperties, type PermitRecord } from './permits';

const point: Geometry = { type: 'Point', coordinates: [-73.99, 40.73] };

const permit = (overrides: Partial<PermitRecord>): PermitRecord => ({
  permitNumber: 'M01-1',
  utility: 'water',
  type: 'WATER MAIN',
  permittee: 'NYC DEP',
  issued: '2024-01-02',
  workStart: '2024-01-03',
  workEnd: '2024-02-01',
  status: 'ISSUED',
  street: 'BROADWAY',
  purpose: 'REPLACE 12 INCH MAIN',
  locationNote: undefined,
  mentionsMain: true,
  dataset: 'permitsCurrent',
  ...overrides,
});

const full = (): Feature<Geometry, PermitGroupProperties>[] => [
  permitGroupFeature('water|A', point, [
    permit({}),
    permit({ permitNumber: 'M01-2', purpose: undefined, status: 'EXPIRED' }),
  ]),
  permitGroupFeature('water|B', point, [permit({ permitNumber: 'M01-3', status: 'ISSUED' })]),
];

/** A record as a thin cell reads it, without the fields its detail file holds. */
const bare = (record: PermitRecord): PermitRecord => {
  const copy = { ...record };
  delete copy.purpose;
  delete copy.status;
  return copy;
};

/** The groups as a thin cell reads them: no purposes or statuses, waiting on `ref`. */
const thin = (
  ref = { cell: '-1_1', hash: '' },
  groups = full(),
): Feature<Geometry, PermitGroupProperties>[] =>
  groups.map((group) => ({
    ...group,
    properties: { ...group.properties, permits: group.properties.permits.map(bare), detailIn: ref },
  }));

const detail = () => cellDetailOf('-1_1', full(), [])!;

describe('cell detail files', () => {
  it('give back each permit its purpose and status, and stop the group waiting', () => {
    const file = detail();
    const filled = withDetail(thin({ cell: '-1_1', hash: file.hash }), file, 'permitGroups');
    expect(JSON.parse(JSON.stringify(filled))).toEqual(JSON.parse(JSON.stringify(full())));
    expect(pendingDetail(filled)).toEqual([]);
  });

  it('leave groups from other cells or builds alone, the same objects', () => {
    const file = detail();
    const other = thin({ cell: '-1_2', hash: file.hash });
    expect(withDetail(other, file, 'permitGroups')[0]).toBe(other[0]);
    const stale = thin({ cell: '-1_1', hash: 'older' });
    expect(withDetail(stale, file, 'permitGroups')[1]).toBe(stale[1]);
  });

  it('withhold a purpose about security work once it arrives', () => {
    const groups = [
      permitGroupFeature('telecom|C', point, [
        permit({ utility: 'telecom', purpose: 'CONDUIT FOR SECURITY CAMERAS' }),
      ]),
    ];
    const file = cellDetailOf('-1_1', groups, [])!;
    const waiting = thin({ cell: '-1_1', hash: file.hash }, groups);
    const [filled] = withDetail(waiting, file, 'permitGroups');
    expect(filled!.properties.permits[0]!.purpose).toBeUndefined();
  });

  it('is not written for a cell whose permits have neither field', () => {
    const textless = [
      permitGroupFeature('water|D', point, [permit({ purpose: undefined, status: undefined })]),
    ];
    expect(cellDetailOf('-1_1', textless, [])).toBeNull();
  });

  it('refuses entries that do not line up with the cell', () => {
    const file: CellDetail = { ...detail(), permitGroups: { 'water|A': [['x', -1]] } };
    expect(() => withDetail(thin({ cell: '-1_1', hash: file.hash }), file, 'permitGroups')).toThrow(
      'Detail for water|A lists 1 permits, its cell 2',
    );
  });

  it('lets permits stop waiting without it, as they were', () => {
    const ref = { cell: '-1_1', hash: 'h' };
    const groups = thin(ref);
    const released = withoutDetail(groups, ref);
    expect(pendingDetail(released)).toEqual([]);
    expect(released[0]!.properties.permits).toBe(groups[0]!.properties.permits);
  });

  it('names each cell a set of groups waits on once', () => {
    const ref = { cell: '-1_1', hash: 'h' };
    expect(pendingDetail([...thin(ref), ...thin(ref)])).toEqual([ref]);
  });
});

describe('fetchCellDetail', () => {
  const respond = (file: CellDetail) => new Response(JSON.stringify(file));

  it('reads the file beside the cell', async () => {
    const file = detail();
    const fetcher = vi.fn(async () => respond(file));
    const read = await fetchCellDetail(
      'https://data.test',
      { cell: '-1_1', hash: file.hash },
      undefined,
      fetcher,
    );
    expect(read).toEqual(file);
    expect(fetcher).toHaveBeenCalledWith(`https://data.test/${detailPath('-1_1')}`, {
      signal: undefined,
    });
    expect(detailPath('-1_1')).toBe('detail/-1_1.json.gz');
  });

  it('asks again past the caches when a cached copy is from another build', async () => {
    const file = detail();
    const fetcher = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(respond({ ...file, hash: 'yesterday' }))
      .mockResolvedValueOnce(respond(file));
    const ref = { cell: '-1_1', hash: file.hash };
    expect(await fetchCellDetail('https://data.test', ref, undefined, fetcher)).toEqual(file);
    expect(fetcher).toHaveBeenLastCalledWith(
      `https://data.test/detail/-1_1.json.gz?build=${file.hash}`,
      { signal: undefined },
    );
  });

  it('refuses a file that still is not the cell’s, rather than misplace its text', async () => {
    const file = detail();
    const fetcher = vi.fn(async () => respond({ ...file, hash: 'tomorrow' }));
    await expect(
      fetchCellDetail('https://data.test', { cell: '-1_1', hash: file.hash }, undefined, fetcher),
    ).rejects.toThrow('from another build');
  });
});
