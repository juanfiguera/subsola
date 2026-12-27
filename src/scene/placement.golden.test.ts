import { readFileSync, writeFileSync } from 'node:fs';
import { gunzipSync, gzipSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { placeStreet, type StreetRecords } from '../street';
import { regionAt } from '../regions';
import { useDepthStandards } from '../depth';
import { createFrame } from './local';

/**
 * Placement on real records, checked against what it gave before. The records are the citywide
 * build's for 120 m around a Union Square address (curb lanes, measured lanes, dig notes,
 * services), trimmed from its cells; the expected output came from the code before placement
 * was sped up, so a speed-up that moves any line by any amount fails here.
 *
 * A change meant to move lines will fail this too. Check the new output is what was meant (the
 * visual tests help), then rewrite the expected file with UPDATE_PLACEMENT_GOLDEN=1.
 */
const ADDRESS: [number, number] = [-73.99055, 40.7369];
const RECORDS = new URL('./testdata/nyc-union-square-records.json.gz', import.meta.url);
const PLACED = new URL('./testdata/nyc-union-square-placed.json.gz', import.meta.url);

const readGzip = (url: URL) => gunzipSync(readFileSync(url)).toString('utf8');

// JSON writes -0 as 0 and drops NaN and Infinity, so those are spelled out to compare exactly.
const exactly = (_key: string, value: unknown) =>
  typeof value === 'number' && (Object.is(value, -0) || !Number.isFinite(value))
    ? `#${Object.is(value, -0) ? '-0' : String(value)}`
    : value;

describe('placeStreet on real records', () => {
  it('places every line exactly where it did before', () => {
    const region = regionAt(ADDRESS)!;
    useDepthStandards(region.depths);
    const records = JSON.parse(readGzip(RECORDS)) as StreetRecords;
    const placed = JSON.stringify(placeStreet(createFrame(ADDRESS), records, region.id), exactly);
    if (process.env.UPDATE_PLACEMENT_GOLDEN) writeFileSync(PLACED, gzipSync(placed, { level: 9 }));
    const expected = readGzip(PLACED);
    // Parsed for a readable difference; the text compare catches the last bit of any number.
    expect(JSON.parse(placed)).toEqual(JSON.parse(expected));
    expect(placed === expected).toBe(true);
  });
});
