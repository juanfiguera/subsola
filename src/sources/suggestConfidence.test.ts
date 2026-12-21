import { describe, expect, it } from 'vitest';
import { NYC } from '../regions';
import { buildAddressFiles, createAddressIndex, keyFile } from './addressIndex';
import { buildStreetList } from './streetList';
import { suggestClosest, suggestInstant } from './suggest';

const addresses = [
  { number: '233', street: 'BROADWAY', place: 'Manhattan' },
  { number: '20', street: 'E BROADWAY', place: 'Manhattan' },
  { number: '150', street: 'W 4 ST', place: 'Manhattan' },
  { number: '27', street: 'UNION SQ W', place: 'Manhattan' },
];

const bucket = new Map<string, unknown>();
for (const [key, file] of buildAddressFiles(addresses))
  bucket.set(`nyc/${keyFile(key)}.json.gz`, file);
bucket.set('nyc/streets/all.json.gz', buildStreetList(addresses));
const manifest = {
  v: 1,
  cities: { nyc: [...buildAddressFiles(addresses).keys()] },
  streets: ['nyc'],
};

const loaded = async () => {
  const fetcher = (async (url: string) => {
    if (url.endsWith('/index.json.gz')) return new Response(JSON.stringify(manifest));
    const body = bucket.get(decodeURIComponent(url.replace('https://data.test/addresses/v1/', '')));
    return body ? new Response(JSON.stringify(body)) : new Response('', { status: 404 });
  }) as typeof fetch;
  const index = createAddressIndex('https://data.test', fetcher);
  await index.warm(['nyc']);
  return index;
};

describe('confident rows', () => {
  it('marks a row confident when every typed word starts a word of it', async () => {
    const index = await loaded();
    const [top] = suggestInstant('union sq w', NYC, index)!;
    expect(top).toMatchObject({ line: 'UNION SQ W', confident: true });
    expect(top!.typo).toBeUndefined();
    expect(suggestInstant('broad', NYC, index)![0]).toMatchObject({ confident: true });
  });

  it('never marks a typo confident', async () => {
    const index = await loaded();
    const [top] = suggestInstant('brodway', NYC, index)!;
    expect(top).toMatchObject({ line: 'BROADWAY', confident: false, typo: true });
  });
});

describe('suggestClosest', () => {
  it('finds a near spelling the rows themselves would not forgive', async () => {
    const index = await loaded();
    // Three letters forgive no typo in the rows, so "unn" finds nothing there.
    expect(suggestInstant('unn sq', NYC, index)).toEqual([]);
    const near = suggestClosest('unn sq', NYC, index);
    expect(near.map((row) => row.line)).toContain('UNION SQ W');
    expect(near.every((row) => !row.confident)).toBe(true);
  });

  it('is empty before the lists load, and for an empty box', async () => {
    expect(suggestClosest('broadway', NYC, null)).toEqual([]);
    expect(suggestClosest('  ', NYC, await loaded())).toEqual([]);
  });
});
