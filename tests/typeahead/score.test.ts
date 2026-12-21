import { mkdtemp, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { createCachingFetch } from './cachingFetch';
import {
  canonicalStreet,
  enterLandsRight,
  hitAt,
  querySetSchema,
  rowMatches,
  splitLine,
  summarize,
  type Expectation,
  type QueryResult,
  type ScoredRow,
} from './score';

const row = (line: string, extra: Partial<ScoredRow> = {}): ScoredRow => ({
  city: 'nyc',
  line,
  place: 'Manhattan',
  ...extra,
});

describe('canonicalStreet', () => {
  it('spells a street one way however it was written', () => {
    expect(canonicalStreet('West 4th Street')).toBe('W 4 ST');
    expect(canonicalStreet('w fourth st')).toBe('W 4 ST');
    expect(canonicalStreet('FIFTH AVENUE')).toBe('5 AVE');
    expect(canonicalStreet('03RD ST')).toBe('3 ST');
    expect(canonicalStreet('Grand Concourse')).toBe('GRAND CONC');
    expect(canonicalStreet("Saint Mark's Place")).toBe('ST MARKS PL');
  });
});

describe('splitLine', () => {
  it('keeps Queens house numbers whole', () => {
    expect(splitLine('120-55 QUEENS BOULEVARD, Queens')).toEqual({
      number: '120-55',
      street: 'QUEENS BLVD',
    });
    expect(splitLine('Times Square')).toEqual({ number: null, street: 'TIMES SQ' });
  });
});

describe('rowMatches', () => {
  const esb = { city: 'nyc', number: '350', street: '5 AVE', place: 'Manhattan' } as const;

  it('needs the city, borough, number and street to agree', () => {
    expect(rowMatches(row('350 5 AVENUE'), esb)).toBe(true);
    expect(rowMatches(row('350 5 AVENUE', { place: 'Brooklyn' }), esb)).toBe(false);
    expect(rowMatches(row('3500 5 AVENUE'), esb)).toBe(false);
    expect(rowMatches(row('350 5 AVENUE', { city: 'sd' }), esb)).toBe(false);
  });

  it('takes any of a street list, and a corner on the street when no house was asked for', () => {
    const times: Expectation = { city: 'nyc', street: ['TIMES SQ', 'BROADWAY'] };
    expect(rowMatches(row('1501 BROADWAY'), times)).toBe(true);
    expect(
      rowMatches(row('Broadway & W 42nd St', { corner: ['BROADWAY', 'W 42 ST'] }), times),
    ).toBe(true);
    expect(rowMatches(row('Broadway & W 42nd St', { corner: ['BROADWAY', 'W 42 ST'] }), esb)).toBe(
      false,
    );
  });

  it('reads a street row as a street, and a place row by the address it loads', () => {
    const third: Expectation = { city: 'nyc', street: '3 AVE' };
    expect(rowMatches(row('3 AVE'), third)).toBe(false);
    expect(rowMatches(row('3 AVE', { streetOnly: true }), third)).toBe(true);
    const esb: Expectation = { city: 'nyc', street: ['5 AVE', 'W 34 ST'] };
    const place = row('Empire State Building', { streetOnly: true });
    expect(rowMatches(place, esb)).toBe(false);
    expect(rowMatches({ ...place, loads: '350 5 AVE, Manhattan' }, esb)).toBe(true);
  });

  it('matches a corner in either order', () => {
    const corner: Expectation = { city: 'nyc', corner: ['BROADWAY', 'W 42 ST'] };
    expect(rowMatches(row('', { corner: ['W 42 ST', 'BROADWAY'] }), corner)).toBe(true);
    expect(rowMatches(row('', { corner: ['E 42 ST', 'BROADWAY'] }), corner)).toBe(false);
    expect(rowMatches(row('1501 BROADWAY'), corner)).toBe(false);
  });
});

describe('hitAt', () => {
  const woolworth = { city: 'nyc', number: '233', street: 'BROADWAY' } as const;
  const rows = [row('233 BROADWAY', { place: 'Brooklyn' }), row('233 BROADWAY')];

  it('looks only at the top k rows', () => {
    expect(hitAt(rows, { ...woolworth, place: 'Manhattan' }, 1)).toBe(false);
    expect(hitAt(rows, { ...woolworth, place: 'Manhattan' }, 5)).toBe(true);
  });

  it('counts an uncovered place right when nothing covered is offered', () => {
    expect(hitAt([], { city: 'uncovered' }, 1)).toBe(true);
    expect(hitAt(rows, { city: 'uncovered' }, 5)).toBe(false);
    expect(hitAt([row('Boston', { uncovered: true })], { city: 'uncovered' }, 1)).toBe(true);
  });
});

describe('enterLandsRight', () => {
  it('reads the label, and treats a coverage miss as no answer', () => {
    const found = {
      kind: 'found',
      city: 'nyc',
      label: '233 Broadway, Manhattan, New York, NY',
      coverageMiss: false,
    } as const;
    const expectation = {
      city: 'nyc',
      number: '233',
      street: 'BROADWAY',
      place: 'Manhattan',
    } as const;
    expect(enterLandsRight(found, expectation)).toBe(true);
    expect(enterLandsRight({ ...found, coverageMiss: true }, expectation)).toBe(false);
    expect(enterLandsRight({ kind: 'miss' }, { city: 'uncovered' })).toBe(true);
    expect(enterLandsRight({ ...found, coverageMiss: true }, { city: 'uncovered' })).toBe(true);
    expect(enterLandsRight(found, { city: 'uncovered' })).toBe(false);
  });
});

describe('enterLandsRight for New York and landmarks', () => {
  it('takes the borough from the geocoder, not the label', () => {
    const outcome = {
      kind: 'found',
      city: 'nyc',
      label: '476 5 AVENUE, New York, NY',
      borough: 'Brooklyn',
      coverageMiss: false,
    } as const;
    const nypl: Expectation = { city: 'nyc', number: '476', street: '5 AVE', place: 'Manhattan' };
    expect(enterLandsRight(outcome, nypl)).toBe(false);
    expect(enterLandsRight({ ...outcome, borough: 'Manhattan' }, nypl)).toBe(true);
  });

  it('counts a venue that lands near the landmark', () => {
    const esb: Expectation = {
      city: 'nyc',
      street: ['5 AVE', 'W 34 ST'],
      near: { lngLat: [-73.9857, 40.7484], meters: 200 },
    };
    const venue = {
      kind: 'found',
      city: 'nyc',
      label: 'EMPIRE STATE BUILDING, New York, NY',
      lngLat: [-73.9856, 40.7486],
      coverageMiss: false,
    } as const;
    expect(enterLandsRight({ ...venue, lngLat: [-73.9856, 40.7486] }, esb)).toBe(true);
    expect(enterLandsRight({ ...venue, lngLat: [-73.95, 40.7486] }, esb)).toBe(false);
  });
});

describe('summarize', () => {
  it('reports shares and the median keystrokes over queries that got there', () => {
    const base: QueryResult = {
      id: 'a',
      text: '233 Broadway',
      category: 'full_address',
      city: 'nyc',
      hit1: true,
      hit5: true,
      enter: true,
      keystrokesToCorrect: 6,
      length: 12,
    };
    const summary = summarize([
      base,
      { ...base, id: 'b', hit1: false, keystrokesToCorrect: 10, enter: false },
      { ...base, id: 'c', hit1: false, hit5: false, keystrokesToCorrect: null, enter: null },
    ]);
    expect(summary).toMatchObject({ n: 3, medianKeystrokes: 8, enter: 0.5 });
    expect(summary.hit1).toBeCloseTo(1 / 3);
    expect(summary.hit5).toBeCloseTo(2 / 3);
  });
});

describe('the query set', () => {
  it('parses, with unique ids', async () => {
    const raw = JSON.parse(await readFile(join(import.meta.dirname, 'queries.json'), 'utf8'));
    const queries = querySetSchema.parse(raw);
    expect(queries.length).toBeGreaterThanOrEqual(150);
  });
});

describe('createCachingFetch', () => {
  it('retries a 429, then answers the next run from disk without the network', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'typeahead-cache-'));
    const answers = [new Response('slow down', { status: 429 }), new Response('{"ok":1}')];
    const calls: string[] = [];
    const baseFetch = (async (url: string) => {
      calls.push(url);
      return answers.shift()!;
    }) as typeof fetch;
    const noWait = async () => {};
    const first = createCachingFetch({ dir, baseFetch, sleep: noWait });
    expect(await (await first.fetch('https://example.test/a')).text()).toBe('{"ok":1}');
    expect(first.stats).toMatchObject({ network: 2, retries: 1 });

    const second = createCachingFetch({ dir, baseFetch, sleep: noWait, offline: true });
    expect(await (await second.fetch('https://example.test/a')).text()).toBe('{"ok":1}');
    expect((await second.fetch('https://example.test/b')).status).toBe(503);
    expect(second.stats).toMatchObject({ network: 0, cached: 1, offlineMisses: 1 });
    expect(calls).toHaveLength(2);
  });
});
