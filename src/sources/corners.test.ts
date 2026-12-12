import { describe, expect, it } from 'vitest';
import {
  aliasesOf,
  buildCornerFiles,
  cornerKey,
  cornerQueries,
  looksLikeCorner,
  matchCornerFile,
  streetCore,
  streetForms,
  streetScore,
  streetWords,
  type IndexedCorner,
} from './corners';

describe('cornerQueries', () => {
  it('reads every common way of joining two streets', () => {
    for (const text of [
      '9th Avenue at 35th Street',
      '9th Ave & W 35th St',
      '9th and 35th',
      '9th Ave @ 35th',
      '9th Ave / 35th St',
      '9th Ave x 35th St',
      'corner of 9th Ave and 35th St',
      'at the corner of 9th Ave and 35th St',
      'intersection of 9th Ave and 35th St',
    ])
      expect(cornerQueries(text)[0]?.first, text).toMatch(/^9th/);
  });

  it('keeps what follows a comma as the place', () => {
    expect(cornerQueries('Broadway & Canal St, Manhattan')).toEqual([
      { first: 'Broadway', second: 'Canal St', place: 'Manhattan' },
    ]);
  });

  it('offers each connector as a reading, for street names with "and" in them', () => {
    expect(cornerQueries('Lewis and Clark Blvd at Main St').map((query) => query.first)).toEqual([
      'Lewis',
      'Lewis and Clark Blvd',
    ]);
  });

  it('reads Brooklyn\'s "Ave X" both ways, for the index to settle', () => {
    expect(
      cornerQueries('Ave X and E 15th St').map(({ first, second }) => [first, second]),
    ).toEqual([
      ['Ave', 'and E 15th St'],
      ['Ave X', 'E 15th St'],
    ]);
  });

  it("reads back a shared link's third street", () => {
    expect(cornerQueries('Broadway & Park Row (near Ann St), Manhattan')).toEqual([
      { first: 'Broadway', second: 'Park Row', place: 'Manhattan', near: 'Ann St' },
    ]);
  });

  it('reads a second street still to be typed', () => {
    expect(cornerQueries('Broadway & ')).toEqual([{ first: 'Broadway', second: '', place: '' }]);
    expect(looksLikeCorner('Broadway & ')).toBe(false);
    expect(looksLikeCorner('Broadway & C')).toBe(true);
  });

  it('leaves street addresses and half house numbers alone', () => {
    expect(looksLikeCorner('233 Broadway')).toBe(false);
    expect(looksLikeCorner('516 1/2 Main St')).toBe(false);
    expect(looksLikeCorner('Times Square')).toBe(false);
    expect(looksLikeCorner('1 Xavier St')).toBe(false);
  });
});

describe('streetWords', () => {
  it('spells a street one way', () => {
    expect(streetWords('West 35th Street')).toEqual(['W', '35', 'ST']);
    expect(streetWords('Ninth Avenue')).toEqual(['9', 'AVE']);
    expect(streetWords("B'way")).toEqual(['BWAY']);
    expect(streetWords('Avenue of the Americas')).toEqual(['AVE', 'OF', 'THE', 'AMERICAS']);
  });

  it('leaves a half-typed last word as typed, except a half-typed ordinal', () => {
    expect(streetWords('West 35th Stre', true)).toEqual(['W', '35', 'STRE']);
    expect(streetWords('35t', true)).toEqual(['35']);
  });
});

const formWords = (street: string) => streetForms(street).map((form) => form.words);

describe('streetForms', () => {
  it('names a street with and without its direction and type', () => {
    expect(formWords('W  35 ST')).toEqual([['W', '35', 'ST'], ['35', 'ST'], ['W', '35'], ['35']]);
    expect(formWords('14TH STREET NW')).toEqual([
      ['14', 'ST', 'NW'],
      ['14', 'ST'],
      ['14', 'NW'],
      ['14'],
    ]);
    expect(formWords('BROADWAY')).toEqual([['BROADWAY']]);
  });

  it('keeps a name that is all type or direction whole', () => {
    expect(formWords('AVE W')).toEqual([['AVE', 'W'], ['W']]);
    expect(formWords('AVE OF THE AMERICAS').at(-1)).toEqual(['OF', 'THE', 'AMERICAS']);
    expect(streetCore('CENTRAL PARK W')).toBe('CENTRAL PARK');
  });

  it('files a street by its core', () => {
    expect(cornerKey('W  35 ST')).toBe('35');
    expect(cornerKey('9 AVE')).toBe('9');
    expect(cornerKey('BROADWAY')).toBe('BRO');
  });
});

describe('streetScore', () => {
  it('costs nothing for a dropped direction and a little for a dropped type', () => {
    expect(streetScore(['W', '35', 'ST'], 'W 35 ST')).toBe(0);
    expect(streetScore(['35', 'ST'], 'W 35 ST')).toBe(0);
    expect(streetScore(['35'], 'W 35 ST')).toBe(4);
    expect(streetScore(['9', 'AVE'], '9 AVE')).toBeLessThan(streetScore(['9'], '9 AVE')!);
    expect(streetScore(['36'], 'W 35 ST')).toBeNull();
    expect(streetScore(['35', 'AVE'], 'W 35 ST')).toBeNull();
  });

  it('takes the start of a name while it is typed, in either spelling', () => {
    expect(streetScore(['W', '35', 'STRE'], 'W 35 ST', true)).toBe(0);
    expect(streetScore(['CAN'], 'CANAL ST', true)).not.toBeNull();
    expect(streetScore(['NIN'], '9 AVE', true)).not.toBeNull();
    expect(streetScore(['CAN'], 'CANAL ST')).toBeNull();
  });
});

describe('aliasesOf', () => {
  it("knows New York's renamed avenues", () => {
    expect(aliasesOf(streetWords('6th Avenue'))).toContain('AVE OF THE AMERICAS');
    expect(aliasesOf(streetWords('Broadway'))).toEqual([]);
  });
});

describe('corner files', () => {
  const corners: IndexedCorner[] = [
    { streets: ['9 AVE', 'W  35 ST'], place: 'Manhattan', lngLat: [-73.99582, 40.75406] },
    { streets: ['9 ST', '35 AVE'], place: 'Queens', lngLat: [-73.93, 40.76] },
    { streets: ['BROADWAY', 'CANAL ST'], place: 'Manhattan', lngLat: [-74.00189, 40.71941] },
    {
      streets: ['BROADWAY', 'W  35 ST'],
      place: 'Manhattan',
      lngLat: [-73.9873, 40.7505],
    },
  ];
  const files = buildCornerFiles(corners);

  it('files each corner under both streets', () => {
    expect([...files.keys()].sort()).toEqual(['35', '9', 'BRO', 'CAN']);
    expect(files.get('35')!.streets.map(([street]) => street)).toEqual(['35 AVE', 'W  35 ST']);
  });

  it('finds a corner by both names, in either order', () => {
    const match = matchCornerFile(files.get('9')!, '9th Avenue', 'West 35th Street', {
      partial: false,
    });
    expect(match[0]).toMatchObject({
      streets: ['9 AVE', 'W  35 ST'],
      place: 'Manhattan',
      score: 0,
    });
    const reversed = matchCornerFile(files.get('35')!, 'W 35th St', '9th Ave', { partial: false });
    expect(reversed[0]?.streets).toEqual(['W  35 ST', '9 AVE']);
  });

  it('lists every corner a loose pair names; which comes first is for nearness to decide', () => {
    const matches = matchCornerFile(files.get('9')!, '9th', '35th', { partial: false });
    expect(matches.map((match) => match.place).sort()).toEqual(['Manhattan', 'Queens']);
    expect(
      matchCornerFile(files.get('9')!, '9th', '35th', { partial: false, place: 'Queens' }),
    ).toHaveLength(1);
  });

  it("puts the corner a shared link's third street names first", () => {
    const twice = buildCornerFiles([
      {
        streets: ['BROADWAY', 'PARK ROW'],
        place: 'Manhattan',
        lngLat: [-74.0, 40.71],
        near: 'ANN ST',
      },
      {
        streets: ['BROADWAY', 'PARK ROW'],
        place: 'Manhattan',
        lngLat: [-74.01, 40.72],
        near: 'VESEY ST',
      },
    ]).get('BRO')!;
    const pick = (near: string) =>
      matchCornerFile(twice, 'Broadway', 'Park Row', { partial: false, near })[0]?.near;
    expect(pick('Ann St')).toBe('ANN ST');
    expect(pick('Vesey St')).toBe('VESEY ST');
  });

  it('completes the second street as it is typed', () => {
    const matches = matchCornerFile(files.get('BRO')!, 'Broadway', 'Ca', { partial: true });
    expect(matches.map((match) => match.streets[1])).toEqual(['CANAL ST']);
  });
});
