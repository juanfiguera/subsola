import { describe, expect, it } from 'vitest';
import { cellFiles, cellFilesAsync } from './cellFiles';
import { permitGroupFeature, type PermitRecord } from '../src/sources/permits';

const permit: PermitRecord = {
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
};

const layers = () => ({
  hydrants: [{ unitid: 'H1', the_geom: { type: 'Point', coordinates: [-73.991234567, 40.73] } }],
  permitGroups: [
    permitGroupFeature(
      'gas|A',
      {
        type: 'LineString',
        coordinates: [
          [-73.9912346, 40.73],
          [-73.98, 40.74],
        ],
      },
      [permit],
    ),
  ],
});

describe('cellFilesAsync', () => {
  it('writes the same bytes as cellFiles, detail file included', async () => {
    const sync = cellFiles('-1_1', 'Credits', layers());
    const async = await cellFilesAsync('-1_1', 'Credits', layers());
    expect(sync.detail).not.toBeNull();
    expect(async.cell.equals(sync.cell)).toBe(true);
    expect(async.detail!.equals(sync.detail!)).toBe(true);
  });

  it('writes no detail file for a cell without permits, as cellFiles does', async () => {
    const { detail } = await cellFilesAsync('-1_1', 'Credits', { hydrants: layers().hydrants });
    expect(detail).toBeNull();
  });

  it('refuses two groups with one key, as cellFiles does', async () => {
    const twice = { permitGroups: [...layers().permitGroups, ...layers().permitGroups] };
    await expect(cellFilesAsync('-1_1', 'Credits', twice)).rejects.toThrow(
      'Cell -1_1 has two groups gas|A',
    );
  });
});
