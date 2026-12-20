import { describe, expect, it } from 'vitest';
import { buildStreetList, streetListSchema, streetListUrl } from '../../src/sources/streetList';

describe('buildStreetList', () => {
  const list = buildStreetList([
    { number: '233', street: 'BROADWAY', place: 'Manhattan' },
    { number: '1', street: 'BROADWAY', place: 'Manhattan' },
    { number: '2000', street: 'BROADWAY', place: 'Manhattan' },
    { number: '1', street: 'BROADWAY', place: 'Manhattan' },
    { number: '50', street: 'BROADWAY', place: 'Brooklyn' },
    { number: '104-20', street: 'QUEENS  BLVD', place: 'Queens' },
    { number: '0', street: 'NOWHERE ST', place: 'Manhattan' },
    { number: 'REAR', street: 'BACK ALY', place: 'Manhattan' },
    { number: '12', street: '  ', place: 'Manhattan' },
  ]);

  it('lists each street once per place with its address count and a middle house number', () => {
    expect(list.places).toEqual(['Brooklyn', 'Manhattan', 'Queens']);
    expect(list.streets).toEqual([
      ['BROADWAY', 0, 1, '50'],
      // 1, 233 and 2000: the same address twice counts once, and 233 sits in the middle.
      ['BROADWAY', 1, 3, '233'],
      ['QUEENS BLVD', 2, 1, '104-20'],
    ]);
  });

  it('skips what the address files skip: no number, a 0, no street', () => {
    expect(list.streets.map(([name]) => name)).not.toContain('NOWHERE ST');
    expect(list.streets.map(([name]) => name)).not.toContain('BACK ALY');
  });

  it('keeps a street filed by ZIP as one row, with the ZIP of the number it carries', () => {
    const la = buildStreetList([
      { number: '100', street: 'SUNSET BLVD', place: '90012' },
      { number: '6000', street: 'SUNSET BLVD', place: '90028' },
      { number: '9000', street: 'SUNSET BLVD', place: '90069' },
    ]);
    expect(la.places).toEqual(['90028']);
    expect(la.streets).toEqual([['SUNSET BLVD', 0, 3, '6000']]);
  });

  it('writes what the browser reads', () => {
    expect(streetListSchema.parse(JSON.parse(JSON.stringify(list)))).toEqual(list);
    expect(streetListUrl('https://data.test', 'nyc')).toBe(
      'https://data.test/addresses/v1/nyc/streets/all.json.gz',
    );
  });
});
