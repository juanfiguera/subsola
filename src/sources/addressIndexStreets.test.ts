import { afterEach, describe, expect, it, vi } from 'vitest';
import { addressManifestSchema, buildAddressFiles, createAddressIndex } from './addressIndex';
import { buildStreetList } from './streetList';

const addresses = [
  { number: '233', street: 'BROADWAY', place: 'Manhattan' },
  { number: '233', street: 'BROADWAY', place: 'Brooklyn' },
  { number: '1', street: 'BROADWAY', place: 'Manhattan' },
];
const files = buildAddressFiles(addresses);
const streets = buildStreetList(addresses);

const json = (body: unknown) => new Response(JSON.stringify(body));

const setup = (manifest: unknown, failList = false) => {
  const asked: string[] = [];
  const fetcher = (async (url: string) => {
    asked.push(url);
    if (url.endsWith('/index.json.gz')) return json(manifest);
    if (url.endsWith('/nyc/streets/all.json.gz'))
      return failList ? new Response('', { status: 503 }) : json(streets);
    if (url.endsWith('/nyc/233.json.gz')) return json(files.get('233'));
    return new Response('', { status: 404 });
  }) as typeof fetch;
  return { index: createAddressIndex('https://data.test', fetcher), asked };
};

describe('the manifest', () => {
  it("still reads tonight's manifest, which lists no street lists", () => {
    const old = { v: 1, cities: { nyc: ['233'] }, corners: {} };
    expect(addressManifestSchema.parse(old)).toEqual(old);
  });

  it('lists the cities with a street list for clients that read it', () => {
    const now = { v: 1, cities: { nyc: ['233'] }, streets: ['nyc'] };
    expect(addressManifestSchema.parse(now).streets).toEqual(['nyc']);
  });
});

describe('createAddressIndex street lists', () => {
  afterEach(() => vi.restoreAllMocks());

  it('loads a city’s street list once, however often it is warmed', async () => {
    const { index, asked } = setup({ v: 1, cities: { nyc: ['233'] }, streets: ['nyc'] });
    expect(index.streetsLoaded('nyc')).toBe(false);
    expect(index.streetList('nyc')).toBeNull();
    await Promise.all([index.warm(['nyc', 'nyc']), index.warm(['nyc'])]);
    expect(index.streetsLoaded('nyc')).toBe(true);
    expect(index.streetList('nyc')?.streets).toHaveLength(2);
    expect(asked.filter((url) => url.includes('/streets/'))).toHaveLength(1);
    expect(asked.filter((url) => url.endsWith('/index.json.gz'))).toHaveLength(1);
  });

  it('asks for no list the manifest doesn’t name, so an older manifest costs nothing', async () => {
    const { index, asked } = setup({ v: 1, cities: { nyc: ['233'] } });
    await index.warm(['nyc', 'dal']);
    expect(index.streetsLoaded('nyc')).toBe(false);
    expect(asked.some((url) => url.includes('/streets/'))).toBe(false);
  });

  it('swallows a failed list, logging only the error’s name, and tries again next time', async () => {
    const info = vi.spyOn(console, 'info').mockImplementation(() => {});
    const { index, asked } = setup({ v: 1, cities: { nyc: ['233'] }, streets: ['nyc'] }, true);
    await expect(index.warm(['nyc'])).resolves.toBeUndefined();
    expect(index.streetsLoaded('nyc')).toBe(false);
    expect(info).toHaveBeenCalledOnce();
    expect(String(info.mock.calls[0]![0])).toBe('[subsola] street list failed: Error');
    await index.warm(['nyc']);
    expect(asked.filter((url) => url.includes('/streets/'))).toHaveLength(2);
  });

  it('confirms a house number on a street from its address file, and from memory after', async () => {
    const { index } = setup({ v: 1, cities: { nyc: ['233'] }, streets: ['nyc'] });
    expect(index.addressNow('nyc', '233', 'BROADWAY', 'Brooklyn')).toBeUndefined();
    expect(await index.address('nyc', '233', 'BROADWAY', 'Brooklyn')).toEqual({
      line: '233 BROADWAY',
      place: 'Brooklyn',
    });
    expect(index.addressNow('nyc', '233', 'BROADWAY', 'Manhattan')).toEqual({
      line: '233 BROADWAY',
      place: 'Manhattan',
    });
    expect(index.addressNow('nyc', '233', 'BROADWAY', 'Queens')).toBeNull();
    expect(await index.address('nyc', '999', 'BROADWAY', 'Manhattan')).toBeNull();
  });
});
