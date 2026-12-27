import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { placeStreet, type StreetRecords } from '../street';
import { regionAt } from '../regions';
import { useDepthStandards } from '../depth';
import { createFrame } from './local';
import {
  readThinPermitLayers,
  textTablesSchema,
  thinPermitGroupsSchema,
  thinPermitLayers,
  thinWorkGroupsSchema,
} from '../sources/cellPermits';

/**
 * The golden placement (placement.golden.test.ts), from the same records after a trip through the
 * thin cell format: permits as rows, without their purposes and statuses. Placement must not
 * read anything the thin cells leave out, so every line lands exactly where it did.
 */
const ADDRESS: [number, number] = [-73.99055, 40.7369];
const RECORDS = new URL('./testdata/nyc-union-square-records.json.gz', import.meta.url);
const PLACED = new URL('./testdata/nyc-union-square-placed.json.gz', import.meta.url);

const readGzip = (url: URL) => gunzipSync(readFileSync(url)).toString('utf8');

// As the golden test writes its numbers.
const exactly = (_key: string, value: unknown) =>
  typeof value === 'number' && (Object.is(value, -0) || !Number.isFinite(value))
    ? `#${Object.is(value, -0) ? '-0' : String(value)}`
    : value;

describe('placeStreet on thin records', () => {
  it('places every line exactly where the full records did', () => {
    const region = regionAt(ADDRESS)!;
    useDepthStandards(region.depths);
    const records = JSON.parse(readGzip(RECORDS)) as StreetRecords;
    const stored = JSON.parse(JSON.stringify(thinPermitLayers(records.permitGroups, []))) as {
      text: unknown;
      permitGroups: unknown;
    };
    const thin = readThinPermitLayers(
      'test',
      textTablesSchema.parse(stored.text),
      thinPermitGroupsSchema.parse(stored.permitGroups),
      thinWorkGroupsSchema.parse([]),
      { cell: 'test', hash: 'h' },
    );
    expect(thin.permitGroups.flatMap((group) => group.properties.permits)).not.toContainEqual(
      expect.objectContaining({ purpose: expect.any(String) }),
    );
    const placed = JSON.stringify(
      placeStreet(createFrame(ADDRESS), { ...records, permitGroups: thin.permitGroups }, region.id),
      exactly,
    );
    expect(placed === readGzip(PLACED)).toBe(true);
  });
});
