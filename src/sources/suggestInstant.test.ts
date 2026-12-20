import { afterEach, describe, expect, it, vi } from 'vitest';
import { DAL, DC, NYC, SF } from '../regions';
import { buildAddressFiles, createAddressIndex, keyFile, type AddressIndex } from './addressIndex';
import { buildStreetList } from './streetList';
import { suggestAddresses, suggestInstant, type CitySuggestion } from './suggest';

const nycAddresses = [
  { number: '1', street: 'BROADWAY', place: 'Manhattan' },
  { number: '233', street: 'BROADWAY', place: 'Manhattan' },
  { number: '2000', street: 'BROADWAY', place: 'Manhattan' },
  { number: '233', street: 'BROADWAY', place: 'Brooklyn' },
  { number: '20', street: 'E BROADWAY', place: 'Manhattan' },
  { number: '150', street: 'W 4 ST', place: 'Manhattan' },
];
const dalAddresses = [{ number: '1500', street: 'MARILLA ST', place: 'Dallas' }];

const bucket = new Map<string, unknown>();
for (const [city, rows] of [
  ['nyc', nycAddresses],
  ['dal', dalAddresses],
] as const) {
  for (const [key, file] of buildAddressFiles([...rows]))
    bucket.set(`${city}/${keyFile(key)}.json.gz`, file);
  bucket.set(`${city}/streets/all.json.gz`, buildStreetList([...rows]));
}
const manifest = {
  v: 1,
  cities: {
    nyc: [...buildAddressFiles(nycAddresses).keys()],
    dal: [...buildAddressFiles(dalAddresses).keys()],
  },
  streets: ['nyc', 'dal'],
};

const setup = () => {
  const asked: string[] = [];
  const fetcher = (async (url: string) => {
    asked.push(url);
    if (url.endsWith('/index.json.gz')) return new Response(JSON.stringify(manifest));
    const body = bucket.get(decodeURIComponent(url.replace('https://data.test/addresses/v1/', '')));
    return body ? new Response(JSON.stringify(body)) : new Response('', { status: 404 });
  }) as typeof fetch;
  return { index: createAddressIndex('https://data.test', fetcher), asked };
};

const view = (rows: CitySuggestion[] | null) =>
  rows?.map((row) => `${row.kind}:${row.line}|${row.place}|${row.query}|${row.region.id}`) ?? null;

describe('suggestInstant', () => {
  afterEach(() => vi.restoreAllMocks());

  it('answers null until the street list of the city in view is in memory', async () => {
    const { index } = setup();
    expect(suggestInstant('broadway', NYC, index)).toBeNull();
    await index.warm(['nyc']);
    expect(suggestInstant('broadway', NYC, index)).not.toBeNull();
    // Dallas's list isn't loaded yet.
    expect(suggestInstant('marilla', DAL, index)).toBeNull();
    expect(suggestInstant('broadway', null, index)).not.toBeNull();
  });

  it('answers null with no index, or one without street lists', () => {
    const old: AddressIndex = { lookup: vi.fn(async () => []), corners: vi.fn(async () => null) };
    expect(suggestInstant('broadway', NYC, old)).toBeNull();
    expect(suggestInstant('broadway', NYC, null)).toBeNull();
  });

  it('leaves corners to the async path, and answers blank text with nothing', async () => {
    const { index } = setup();
    await index.warm(['nyc']);
    expect(suggestInstant('broadway & w 4', NYC, index)).toBeNull();
    expect(suggestInstant('  ', NYC, index)).toEqual([]);
  });

  it('offers a street that loads at one of its own house numbers', async () => {
    const { index, asked } = setup();
    await index.warm(['nyc']);
    const before = asked.length;
    expect(view(suggestInstant('broadw', NYC, index, 3))).toEqual([
      'street:BROADWAY|Manhattan|233 BROADWAY, Manhattan|nyc',
      'street:BROADWAY|Brooklyn|233 BROADWAY, Brooklyn|nyc',
      'street:E BROADWAY|Manhattan|20 E BROADWAY, Manhattan|nyc',
    ]);
    expect(asked.length).toBe(before);
  });

  it('offers a known place by its name, loading at its address', async () => {
    const { index } = setup();
    await index.warm(['nyc']);
    expect(view(suggestInstant('times sq', NYC, index, 1))).toEqual([
      'place:Times Square|Manhattan|1560 BROADWAY, Manhattan|nyc',
    ]);
  });

  it('turns a street into the address once its address file has been read', async () => {
    const { index } = setup();
    await index.warm(['nyc']);
    expect(suggestInstant('broadway 233', NYC, index, 1)?.[0]?.kind).toBe('street');
    await suggestAddresses('broadway 233', NYC, undefined, 6, index);
    expect(view(suggestInstant('broadway 233', NYC, index, 2))).toEqual([
      'address:233 BROADWAY|Manhattan|233 BROADWAY, Manhattan|nyc',
      'address:233 BROADWAY|Brooklyn|233 BROADWAY, Brooklyn|nyc',
    ]);
  });
});

describe('suggestAddresses with street lists', () => {
  afterEach(() => vi.restoreAllMocks());

  it('loads the lists it needs and confirms the typed house number, asking no city', async () => {
    const { index } = setup();
    const nyc = vi.spyOn(NYC, 'suggest');
    const rows = await suggestAddresses('233 broadway apt 4', NYC, undefined, 6, index);
    expect(view(rows)?.slice(0, 2)).toEqual([
      'address:233 BROADWAY|Manhattan|233 BROADWAY, Manhattan|nyc',
      'address:233 BROADWAY|Brooklyn|233 BROADWAY, Brooklyn|nyc',
    ]);
    expect(nyc).not.toHaveBeenCalled();
  });

  it('keeps the street when the typed number isn’t one of its addresses, after those that are', async () => {
    const { index } = setup();
    const rows = await suggestAddresses('2000 broadway', NYC, undefined, 6, index);
    expect(view(rows)?.slice(0, 2)).toEqual([
      'address:2000 BROADWAY|Manhattan|2000 BROADWAY, Manhattan|nyc',
      'street:BROADWAY|Brooklyn|233 BROADWAY, Brooklyn|nyc',
    ]);
  });

  it('finds a street in another city from its list once loaded, with no request for the text', async () => {
    const { index } = setup();
    await index.warm(['dal']);
    const rows = await suggestAddresses('marilla', NYC, undefined, 6, index);
    expect(view(rows)).toEqual(['street:MARILLA ST|Dallas|1500 MARILLA ST|dal']);
  });

  it('loads the list of a city the text names', async () => {
    const { index } = setup();
    const rows = await suggestAddresses('marilla, dallas', SF, undefined, 6, index);
    expect(rows.map((row) => row.line)).toEqual(['MARILLA ST']);
  });

  it('asks the chosen cities’ own lookups only when nothing local answers', async () => {
    const { index } = setup();
    const nyc = vi
      .spyOn(NYC, 'suggest')
      .mockResolvedValue([{ line: 'SOMEWHERE', place: 'Queens', query: 'SOMEWHERE, Queens' }]);
    const dal = vi.spyOn(DAL, 'suggest');
    const rows = await suggestAddresses('qqqq', NYC, undefined, 6, index);
    expect(view(rows)).toEqual(['address:SOMEWHERE|Queens|SOMEWHERE, Queens|nyc']);
    expect(nyc).toHaveBeenCalledWith('qqqq', 6, undefined);
    expect(dal).not.toHaveBeenCalled();
  });

  it('still asks the lookup of a chosen city with no index tonight', async () => {
    const { index } = setup();
    const dc = vi
      .spyOn(DC, 'suggest')
      .mockResolvedValue([{ line: '800 F ST NW', place: 'Washington, DC', query: '800 F St NW' }]);
    const rows = await suggestAddresses('broadway', DC, undefined, 6, index);
    expect(dc).toHaveBeenCalledOnce();
    expect(rows.map((row) => row.region.id)).toContain('dc');
    expect(rows.map((row) => row.region.id)).toContain('nyc');
  });

  it('logs nothing of what was typed when a lookup fails', async () => {
    const { index } = setup();
    vi.spyOn(NYC, 'suggest').mockRejectedValue(new Error('No match for "1 Secret Ln"'));
    const info = vi.spyOn(console, 'info').mockImplementation(() => {});
    expect(await suggestAddresses('1 Secret Ln', NYC, undefined, 6, index)).toEqual([]);
    for (const call of info.mock.calls) expect(String(call[0])).not.toMatch(/secret/i);
  });
});
