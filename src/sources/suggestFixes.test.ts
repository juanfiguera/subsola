import { afterEach, describe, expect, it, vi } from 'vitest';
import { DAL, NYC, SF } from '../regions';
import { enterPick, placeOf } from '../ui/suggestions';
import { buildAddressFiles, createAddressIndex, keyFile } from './addressIndex';
import { KNOWN_PLACES } from './places';
import { buildStreetList } from './streetList';
import { indexQuery, suggestAddresses, suggestInstant, type CitySuggestion } from './suggest';

type Row = { number: string; street: string; place: string };

const cities: Record<string, Row[]> = {
  nyc: [
    { number: '10', street: 'YOUNG ST', place: 'Staten Island' },
    { number: '52', street: 'LARKIN ST', place: 'Staten Island' },
    { number: '233', street: 'BROADWAY', place: 'Manhattan' },
    { number: '1200', street: 'BROADWAY', place: 'Manhattan' },
    { number: '20', street: 'E BROADWAY', place: 'Manhattan' },
    { number: '350', street: '5 AVE', place: 'Manhattan' },
    { number: '12', street: 'FISH AVE', place: 'Bronx' },
    { number: '30', street: 'FISHER AVE', place: 'Staten Island' },
    { number: '1', street: 'CENTRAL PARK W', place: 'Manhattan' },
    { number: '1', street: 'CENTRE ST', place: 'Manhattan' },
    { number: '100', street: 'FLATBUSH AVE', place: 'Brooklyn' },
    { number: '1', street: 'FLATBUSH AVE EXT', place: 'Brooklyn' },
    { number: '280', street: 'GROVE ST', place: 'Brooklyn' },
    { number: '400', street: 'ATLANTIC AVE', place: 'Brooklyn' },
    { number: '851', street: 'GRAND CONC', place: 'Bronx' },
  ],
  dal: [{ number: '1515', street: 'YOUNG ST', place: 'Dallas' }],
  // San Francisco has address files tonight but no street list yet.
  sf: [{ number: '100', street: 'LARKIN ST', place: 'San Francisco' }],
};

const bucket = new Map<string, unknown>();
const manifest = { v: 1, cities: {} as Record<string, string[]>, streets: ['nyc', 'dal'] };
for (const [city, rows] of Object.entries(cities)) {
  const files = buildAddressFiles(rows);
  for (const [key, file] of files) bucket.set(`${city}/${keyFile(key)}.json.gz`, file);
  manifest.cities[city] = [...files.keys()];
  if (manifest.streets.includes(city))
    bucket.set(`${city}/streets/all.json.gz`, buildStreetList(rows));
}

const setup = async () => {
  const fetcher = (async (url: string) => {
    if (url.endsWith('/index.json.gz')) return new Response(JSON.stringify(manifest));
    const body = bucket.get(decodeURIComponent(url.replace('https://data.test/addresses/v1/', '')));
    return body ? new Response(JSON.stringify(body)) : new Response('', { status: 404 });
  }) as typeof fetch;
  const index = createAddressIndex('https://data.test', fetcher);
  await index.warm(['nyc', 'dal']);
  return index;
};

const enter = (rows: CitySuggestion[] | null) =>
  rows?.length ? enterPick({ kind: 'rows', rows, text: '', source: 'async' }, -1) : null;

afterEach(() => vi.restoreAllMocks());

describe('a typed house number', () => {
  it('puts the address that has it above a bare street in the city in view', async () => {
    const index = await setup();
    const rows = await suggestAddresses('1515 Young St', NYC, undefined, 6, index);
    expect(rows[0]).toMatchObject({ kind: 'address', line: '1515 YOUNG ST', region: DAL });
    const street = rows.find((row) => row.kind === 'street' && row.line === 'YOUNG ST');
    expect(street?.confident).toBe(false);
    expect(enter(rows)).toBe(0);
    // Memory alone says the same once the address file is in.
    expect(suggestInstant('1515 Young St', NYC, index)![0]).toMatchObject({ region: DAL });
  });

  it('does the same for a city with address files but no street list', async () => {
    const index = await setup();
    vi.spyOn(SF, 'suggest').mockResolvedValue([]);
    const rows = await suggestAddresses('100 Larkin St', SF, undefined, 6, index);
    expect(rows[0]).toMatchObject({ kind: 'address', line: '100 LARKIN ST', region: SF });
    expect(rows.filter((row) => row.kind === 'street').every((row) => !row.confident)).toBe(true);
  });

  it('keeps a bare street confident when no row has the number', async () => {
    const index = await setup();
    const rows = await suggestAddresses('9999 young st', NYC, undefined, 6, index);
    expect(rows.every((row) => row.kind === 'street')).toBe(true);
    expect(rows[0]!.confident).toBe(true);
  });
});

describe('a place outside coverage', () => {
  it('leads with a row saying so, and nothing after it is confident', async () => {
    const index = await setup();
    const nyc = vi.spyOn(NYC, 'suggest');
    const rows = await suggestAddresses('280 grove st, jersey city, nj', NYC, undefined, 6, index);
    expect(rows[0]).toMatchObject({ uncovered: true, line: 'Jersey City' });
    expect(rows.slice(1).map((row) => row.line)).toContain('280 GROVE ST');
    expect(rows.every((row) => !row.confident && !row.clearTypo)).toBe(true);
    expect(enter(rows)).toBeNull();
    // Nothing goes to a city's lookup for a place that isn't theirs.
    expect(nyc).not.toHaveBeenCalled();
  });

  it('shows the message first for a city typed alone, with near streets after it', async () => {
    const index = await setup();
    const rows = suggestInstant('atlanta', NYC, index)!;
    expect(rows[0]).toMatchObject({ uncovered: true, line: 'Atlanta' });
    expect(placeOf(rows[0]!)).toBe('City not covered');
    expect(enter(rows)).toBeNull();
  });
});

describe('a typo with one clear correction', () => {
  it('can be taken by Enter, though it is not confident', async () => {
    const index = await setup();
    const rows = suggestInstant('brodway', NYC, index)!;
    expect(rows[0]).toMatchObject({ line: 'BROADWAY', typo: true, confident: false });
    expect(rows[0]!.clearTypo).toBe(true);
    expect(enter(rows)).toBe(0);
  });

  it('counts only streets that have the typed number as rivals', async () => {
    const index = await setup();
    // Fish Ave and Fisher Ave are as near to "fith" as 5th Ave, but neither has a 350.
    const rows = await suggestAddresses('350 fith ave', NYC, undefined, 6, index);
    expect(rows[0]).toMatchObject({ line: '350 5 AVE', clearTypo: true });
    expect(enter(rows)).toBe(0);
  });

  it('is left alone when two streets are as near', async () => {
    const index = await setup();
    const rows = suggestInstant('fith ave', NYC, index)!;
    expect(rows[0]!.clearTypo).toBeFalsy();
    expect(enter(rows)).toBeNull();
  });
});

describe('a street name only started', () => {
  it('isn’t taken by Enter when the start fits two different words', async () => {
    const index = await setup();
    const rows = await suggestAddresses('1 Cent', NYC, undefined, 6, index);
    expect(rows[0]!.confident).toBe(false);
    expect(enter(rows)).toBeNull();
  });

  it('is when the other names only read further', async () => {
    const index = await setup();
    expect(suggestInstant('Flatbu', NYC, index)![0]).toMatchObject({
      line: 'FLATBUSH AVE',
      confident: true,
    });
  });
});

describe('Grand Concourse', () => {
  it('is found by its full name, a typo in it, and in an address', async () => {
    const index = await setup();
    expect(suggestInstant('grand concourse', NYC, index)![0]).toMatchObject({ line: 'GRAND CONC' });
    expect(suggestInstant('grand concorse', NYC, index)![0]).toMatchObject({ line: 'GRAND CONC' });
    const rows = await suggestAddresses('851 Grand Concourse', NYC, undefined, 6, index);
    expect(rows[0]).toMatchObject({ kind: 'address', line: '851 GRAND CONC' });
  });
});

describe('landmarks', () => {
  it('include the ones people search for most', () => {
    const named = (name: string) => KNOWN_PLACES.find((place) => place.name === name)?.query;
    expect(named('Empire State Building')).toBe('350 5 AVE, Manhattan');
    expect(named('Rockefeller Center')).toBe('30 ROCKEFELLER PLAZA, Manhattan');
    expect(named('Yankee Stadium')).toBe('1 E 161 ST, Bronx');
    expect(named('Barclays Center')).toBe('620 ATLANTIC AVE, Brooklyn');
  });
});

describe('indexQuery', () => {
  it('spells Plaza out for New York’s geocoder, which can’t find PLZ', () => {
    expect(indexQuery(NYC, '1 POLICE PLZ', 'Manhattan')).toBe('1 POLICE PLAZA, Manhattan');
    expect(indexQuery(NYC, '4 PENN PLZ', 'Manhattan')).toBe('4 PENN PLAZA, Manhattan');
    expect(indexQuery(DAL, '100 MAIN PLZ', 'Dallas')).toBe('100 MAIN PLZ');
  });
});
