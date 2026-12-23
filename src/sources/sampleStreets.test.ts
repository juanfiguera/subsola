import { describe, expect, it } from 'vitest';
import { DAL, DC, NYC } from '../regions';
import { buildAddressFiles, createAddressIndex, keyFile } from './addressIndex';
import { sampleStreets } from './sampleStreets';
import { buildStreetList } from './streetList';

const many = (street: string, place: string, count: number) =>
  Array.from({ length: count }, (_, i) => ({ number: String(100 + i * 2), street, place }));

const cities = {
  nyc: [
    ...many('ST MARKS PL', 'Manhattan', 3),
    ...many('W 14 ST', 'Manhattan', 3),
    ...many('UNION SQ W', 'Manhattan', 2),
    ...many('BEDFORD AVE', 'Brooklyn', 40),
  ],
  dal: [
    ...many('GREENVILLE AVE', 'Dallas', 30),
    ...many('ROYAL LN', 'Dallas', 25),
    ...many('HARRY HINES BLVD', 'Dallas', 20),
    ...many('MARILLA ST', 'Dallas', 2),
  ],
};

const setup = () => {
  const bucket = new Map<string, unknown>();
  for (const [city, rows] of Object.entries(cities)) {
    for (const [key, file] of buildAddressFiles(rows))
      bucket.set(`${city}/${keyFile(key)}.json.gz`, file);
    bucket.set(`${city}/streets/all.json.gz`, buildStreetList(rows));
  }
  const manifest = {
    v: 1,
    cities: Object.fromEntries(
      Object.entries(cities).map(([city, rows]) => [city, [...buildAddressFiles(rows).keys()]]),
    ),
    streets: Object.keys(cities),
  };
  const fetcher = (async (url: string) => {
    if (url.endsWith('/index.json.gz')) return new Response(JSON.stringify(manifest));
    const body = bucket.get(decodeURIComponent(url.replace('https://data.test/addresses/v1/', '')));
    return body ? new Response(JSON.stringify(body)) : new Response('', { status: 404 });
  }) as typeof fetch;
  return createAddressIndex('https://data.test', fetcher);
};

const lines = (rows: { line: string; place: string }[]) =>
  rows.map((row) => `${row.line}|${row.place}`);

describe('sampleStreets', () => {
  it("offers New York's hand-picked streets, not its busiest", async () => {
    const index = setup();
    await index.warm(['nyc']);
    const rows = sampleStreets(NYC, index);
    expect(rows).toHaveLength(3);
    expect(rows.every((row) => row.place === 'Manhattan' && row.region.id === 'nyc')).toBe(true);
    expect(lines(rows).join()).not.toMatch(/bedford/i);
  });

  it("offers another city's busiest streets, busiest first, as rows of that city", async () => {
    const index = setup();
    await index.warm(['dal']);
    const rows = sampleStreets(DAL, index);
    expect(rows.map((row) => row.line.toLowerCase())).toEqual([
      expect.stringContaining('greenville'),
      expect.stringContaining('royal'),
      expect.stringContaining('harry hines'),
    ]);
    expect(rows.every((row) => row.region.id === 'dal')).toBe(true);
  });

  it("is empty until the city's street list is in memory, or when it has none", async () => {
    const index = setup();
    expect(sampleStreets(DAL, index)).toEqual([]);
    expect(sampleStreets(DAL, null)).toEqual([]);
    await index.warm(['dc']);
    expect(sampleStreets(DC, index)).toEqual([]);
  });
});
