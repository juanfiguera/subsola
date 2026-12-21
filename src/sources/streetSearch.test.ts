import { describe, expect, it } from 'vitest';
import type { StreetList } from './streetList';
import {
  citiesNamed,
  editDistance,
  prepareEntries,
  prepareStreetList,
  searchStreets,
  wordForms,
  type PreparedEntries,
  type SearchOptions,
} from './streetSearch';

const list = (places: string[], streets: [string, number, number, string][]): StreetList => ({
  v: 1,
  places,
  streets,
});

const nyc = prepareStreetList(
  'nyc',
  list(
    ['Bronx', 'Brooklyn', 'Manhattan', 'Queens'],
    [
      ['BROADWAY', 2, 2147, '1200'],
      ['BROADWAY', 1, 742, '900'],
      ['BROADWAY', 3, 705, '31-01'],
      ['BROADWAY TER', 2, 17, '20'],
      ['E BROADWAY', 2, 178, '100'],
      ['W 4 ST', 2, 147, '150'],
      ['W 4 ST', 1, 293, '400'],
      ['W 47 ST', 2, 224, '200'],
      ['E 233 ST', 0, 363, '700'],
      ['5 AVE', 2, 697, '700'],
      ['5 AVE', 1, 1531, '400'],
      ['AVE OF THE AMERICAS', 2, 475, '1000'],
      ['6 AVE', 1, 1069, '300'],
      ['UNION SQ W', 2, 15, '33'],
      ['UNION SQ E', 2, 10, '20'],
      ['ST MARKS PL', 2, 127, '20'],
      ['ST MARKS AVE', 1, 900, '500'],
      ['BCH 116 ST', 3, 71, '200'],
      ['AMSTERDAM AVE', 2, 954, '500'],
      ['QUEENS BLVD', 3, 885, '104-20'],
      ['NORTHERN BLVD', 3, 1306, '50-01'],
      ['FULTON ST', 2, 59, '100'],
      ['FULTON ST', 1, 1331, '1368'],
      ['WASHINGTON ST', 2, 150, '820'],
    ],
  ),
);
const dc = prepareStreetList(
  'dc',
  list(
    ['Washington, DC'],
    [
      ['14TH STREET NW', 0, 783, '1400'],
      ['F STREET NW', 0, 122, '800'],
      ['WASHINGTON CIRCLE NW', 0, 5, '1'],
    ],
  ),
);
const dal = prepareStreetList(
  'dal',
  list(
    ['Dallas'],
    [
      ['ELM ST', 0, 489, '2600'],
      ['BROADWAY ST', 0, 40, '100'],
      ['MARILLA ST', 0, 56, '1500'],
    ],
  ),
);
const places = prepareEntries('nyc', [
  {
    kind: 'place',
    name: 'Union Square',
    place: 'Manhattan',
    count: 1_000_000,
    number: '33 UNION SQ W, Manhattan',
  },
  {
    kind: 'place',
    name: 'Grand Central Terminal',
    aliases: ['Grand Central'],
    place: 'Manhattan',
    count: 1_000_000,
    number: '89 E 42 ST, Manhattan',
  },
]);

const sources: PreparedEntries[] = [nyc, dc, dal, places];
const zipCities = (zip: string) =>
  /^1[01]\d{3}$/.test(zip) ? ['nyc'] : /^200/.test(zip) ? ['dc'] : [];
// As from the Manhattan map.
const options: SearchOptions = { limit: 6, current: 'nyc', nearPlace: 'Manhattan', zipCities };

const search = (text: string, more: Partial<SearchOptions> = {}) =>
  searchStreets(text, sources, { ...options, ...more });
const names = (text: string, more: Partial<SearchOptions> = {}) =>
  search(text, more).map(
    (hit) => `${hit.houseNumber ? `${hit.houseNumber} ` : ''}${hit.name}|${hit.place}`,
  );

describe('wordForms', () => {
  it('answers to the long forms, ordinals and Saint', () => {
    expect(wordForms('ST')).toEqual(expect.arrayContaining(['ST', 'STREET', 'SAINT']));
    expect(wordForms('5')).toEqual(expect.arrayContaining(['5', '5TH', 'FIFTH']));
    expect(wordForms('22')).toEqual(expect.arrayContaining(['22ND']));
    expect(wordForms('BCH')).toContain('BEACH');
    expect(wordForms('W')).toContain('WEST');
  });
});

describe('editDistance', () => {
  it('counts a swap of two letters as one edit and gives up past the limit', () => {
    expect(editDistance('BROADWYA', 'BROADWAY', 2)).toBe(1);
    expect(editDistance('BRODWAY', 'BROADWAY', 2)).toBe(1);
    expect(editDistance('BROADWAY', 'BROADWAY', 1)).toBe(0);
    expect(editDistance('XYZ', 'BROADWAY', 1)).toBe(2);
  });
});

describe('searchStreets: words', () => {
  it('matches each typed word to the start of a word in the name, in any order', () => {
    expect(names('union sq w')).toContain('UNION SQ W|Manhattan');
    expect(names('sq w union')).toContain('UNION SQ W|Manhattan');
    expect(names('broadw')[0]).toBe('BROADWAY|Manhattan');
  });

  it('reads abbreviations, directions and ordinals either way', () => {
    expect(names('west 4th street')[0]).toBe('W 4 ST|Manhattan');
    expect(names('w 4 st')[0]).toBe('W 4 ST|Manhattan');
    expect(names('fifth avenue')[0]).toBe('5 AVE|Manhattan');
    expect(names('5th av')[0]).toBe('5 AVE|Manhattan');
    expect(names('fif')).toContain('5 AVE|Manhattan');
    expect(names('beach 116')[0]).toBe('BCH 116 ST|Queens');
  });

  it('reads "st" as Street or Saint', () => {
    expect(names('saint marks pl')[0]).toBe('ST MARKS PL|Manhattan');
    expect(names('st marks')).toEqual(
      expect.arrayContaining(['ST MARKS PL|Manhattan', 'ST MARKS AVE|Brooklyn']),
    );
  });

  it('finds an avenue by the other name New York calls it', () => {
    expect(names('6th ave', { nearPlace: 'Manhattan' })[0]).toBe('AVE OF THE AMERICAS|Manhattan');
    expect(names('6th ave')).toContain('6 AVE|Brooklyn');
  });

  it('finds places by name or alias', () => {
    expect(search('grand central')[0]).toMatchObject({
      kind: 'place',
      name: 'Grand Central Terminal',
      number: '89 E 42 ST, Manhattan',
    });
    expect(search('union squ')[0]).toMatchObject({ kind: 'place', name: 'Union Square' });
  });

  it('finds nothing for words no name has', () => {
    expect(search('zzz')).toEqual([]);
    expect(search('')).toEqual([]);
    // A number alone is no address, but it can be a street's number.
    expect(names('233')).toEqual(['E 233 ST|Bronx']);
  });
});

describe('searchStreets: house numbers and units', () => {
  it('takes a house number first or last', () => {
    expect(search('233 broadway')[0]).toMatchObject({ name: 'BROADWAY', houseNumber: '233' });
    expect(search('broadway 233')[0]).toMatchObject({ name: 'BROADWAY', houseNumber: '233' });
    expect(search('104-20 queens blvd')[0]).toMatchObject({
      name: 'QUEENS BLVD',
      houseNumber: '104-20',
    });
  });

  it('ignores an apartment or unit after the address', () => {
    for (const text of ['233 broadway apt 4', '233 broadway #4', '233 Broadway Unit 2B'])
      expect(search(text)[0], text).toMatchObject({ name: 'BROADWAY', houseNumber: '233' });
  });

  it('prefers a number that names the street over one read as a house number', () => {
    expect(names('e 233')[0]).toBe('E 233 ST|Bronx');
    expect(names('5 ave')[0]).toBe('5 AVE|Manhattan');
  });

  it('never offers a place for a house number', () => {
    expect(search('12 grand central')).toEqual([]);
  });
});

describe('searchStreets: places named', () => {
  it('narrows to a borough or city named after a comma', () => {
    expect(names('broadway, brooklyn')).toEqual(['BROADWAY|Brooklyn']);
    expect(names('broadway, dallas')).toEqual(['BROADWAY ST|Dallas']);
  });

  it('narrows to one named among the words, or a state or ZIP', () => {
    expect(names('broadway brooklyn')).toEqual(['BROADWAY|Brooklyn']);
    expect(names('elm st dallas')).toEqual(['ELM ST|Dallas']);
    expect(names('elm st tx')).toEqual(['ELM ST|Dallas']);
    expect(names('f st 20004')[0]).toBe('F STREET NW|Washington, DC');
    expect(names('fulton 10038')[0]).toBe('FULTON ST|Manhattan');
  });

  it('still reads a place word as a street when the street names it', () => {
    expect(names('queens blvd')[0]).toBe('QUEENS BLVD|Queens');
    expect(names('washington st')[0]).toBe('WASHINGTON ST|Manhattan');
  });

  it('says which cities the text names, to load their lists', () => {
    expect(citiesNamed('elm st, dallas', zipCities)).toEqual(['dal']);
    expect(citiesNamed('fulton 10038', zipCities)).toEqual(['nyc']);
    expect(citiesNamed('broadway', zipCities)).toEqual([]);
  });
});

describe('searchStreets: typos', () => {
  it('forgives one typo from four letters and two from eight, the first letter right', () => {
    expect(names('brodway')[0]).toBe('BROADWAY|Manhattan');
    expect(names('broadwya')[0]).toBe('BROADWAY|Manhattan');
    expect(names('amsterdm')[0]).toBe('AMSTERDAM AVE|Manhattan');
    expect(search('brodway')[0]!.typo).toBe(true);
    expect(names('xroadway')).toEqual([]);
    // Three letters get no typo.
    expect(names('elx')).toEqual([]);
  });

  it('forgives none when something matches cleanly', () => {
    // "marilla" is a clean match; MARILLA ST must not bring typo neighbors along.
    expect(search('marilla').every((hit) => !hit.typo)).toBe(true);
  });

  it('never forgives a typo in a number', () => {
    expect(names('w 49 st')).toEqual([]);
  });

  it('reads a finished number as the whole number, a number still being typed as a start', () => {
    expect(names('w 4th st')).not.toContain('W 47 ST|Manhattan');
    expect(names('w 4 ')).not.toContain('W 47 ST|Manhattan');
    expect(names('w 4')).toContain('W 47 ST|Manhattan');
  });
});

describe('searchStreets: ranking', () => {
  it('puts whole words before starts of words', () => {
    const hits = search('broadway');
    expect(hits[0]!.quality).toBe(0);
    expect(names('broad').slice(0, 3)).toEqual([
      'BROADWAY|Manhattan',
      'BROADWAY|Brooklyn',
      'BROADWAY|Queens',
    ]);
  });

  it('puts the city in view first', () => {
    expect(names('broadway', { current: 'dal', nearPlace: undefined })[0]).toBe(
      'BROADWAY ST|Dallas',
    );
    expect(names('broadway', { current: 'nyc' })[0]).toBe('BROADWAY|Manhattan');
  });

  it('then the borough nearest the map, then the street with more addresses', () => {
    expect(names('broadway', { nearPlace: 'Queens' })[0]).toBe('BROADWAY|Queens');
    expect(names('5 ave')).toEqual([
      '5 AVE|Manhattan',
      '5 AVE|Brooklyn',
      ...names('5 ave').slice(2),
    ]);
    expect(names('5 ave', { nearPlace: 'Brooklyn' })[0]).toBe('5 AVE|Brooklyn');
  });

  it('puts a name typed whole before longer names that contain it', () => {
    const order = names('broadway');
    expect(order.indexOf('BROADWAY|Queens')).toBeLessThan(order.indexOf('E BROADWAY|Manhattan'));
    expect(order.indexOf('E BROADWAY|Manhattan')).toBeLessThan(
      order.indexOf('BROADWAY TER|Manhattan'),
    );
  });

  it('puts a place before a street it matches as well', () => {
    expect(search('union sq')[0]!.kind).toBe('place');
  });

  it('keeps to the limit', () => {
    expect(search('b', { limit: 2 })).toHaveLength(2);
    expect(search('b', { limit: 0 })).toEqual([]);
  });
});

describe('searchStreets: speed', () => {
  // About New York's size: 9,400 streets across five boroughs.
  const words = ['OAK', 'MAPLE', 'PARK', 'LAKE', 'HILL', 'RIVER', 'CENTRAL', 'GRAND', 'UNION'];
  const types = ['ST', 'AVE', 'PL', 'RD', 'BLVD', 'CT', 'DR', 'TER'];
  const streets: [string, number, number, string][] = [];
  for (let i = 0; streets.length < 9_400; i++) {
    const name =
      i % 3 === 0
        ? `${['E', 'W', 'N', 'S'][i % 4]} ${(i % 250) + 1} ${types[i % types.length]}`
        : `${words[i % words.length]}${Math.floor(i / 9)} ${words[(i * 7) % words.length]} ${types[i % types.length]}`;
    streets.push([name, i % 5, (i * 37) % 2000, String(i % 900)]);
  }
  const big = prepareStreetList(
    'nyc',
    list(['Bronx', 'Brooklyn', 'Manhattan', 'Queens', 'Staten Island'], streets),
  );

  it('answers a keystroke over a city this size in a few milliseconds', () => {
    const queries = ['b', 'park', 'w 4', '233 grand ave', 'centrl', 'oak12 maple st', 'zzzz'];
    for (const query of queries) searchStreets(query, [big], options);
    const times: number[] = [];
    for (let run = 0; run < 5; run++)
      for (const query of queries) {
        const start = performance.now();
        searchStreets(query, [big], options);
        times.push(performance.now() - start);
      }
    times.sort((a, b) => a - b);
    const median = times[Math.floor(times.length / 2)]!;
    // Under 5 ms on a laptop; the bound is loose for slow CI machines.
    expect(median).toBeLessThan(25);
  });
});
