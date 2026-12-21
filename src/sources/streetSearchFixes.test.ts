import { describe, expect, it } from 'vitest';
import { buildAddressFiles, indexKey, matchAddressFile, normalizeAddress } from './addressIndex';
import { buildCornerFiles, cornerKey, matchCornerFile } from './corners';
import { prepareStreetList, searchStreets, wordForms } from './streetSearch';

const nyc = prepareStreetList('nyc', {
  v: 1,
  places: ['Bronx', 'Manhattan'],
  streets: [
    ['GRAND CONC', 0, 518, '851'],
    ['CONCORD AVE', 0, 72, '400'],
    ['WASHINGTON ST', 1, 150, '820'],
  ],
});
const dc = prepareStreetList('dc', {
  v: 1,
  places: ['Washington, DC'],
  streets: [['E STREET SE', 0, 300, '1444']],
});

const names = (text: string) =>
  searchStreets(text, [nyc, dc], { limit: 6, current: 'nyc' }).map((hit) => hit.name);

describe('Concourse', () => {
  it('is one word with CONC, which New York files', () => {
    expect(wordForms('CONC')).toContain('CONCOURSE');
    expect(names('grand concourse')[0]).toBe('GRAND CONC');
    expect(names('grand concorse')[0]).toBe('GRAND CONC');
    expect(names('grand conc')[0]).toBe('GRAND CONC');
  });

  it('is shortened by the address index without moving any file key', () => {
    expect(normalizeAddress('851 Grand Concourse ')).toBe('851 GRAND CONC ');
    expect(indexKey(normalizeAddress('851 Grand Concourse '))).toBe('851');
    expect(indexKey(normalizeAddress('1 Concourse Vlg E '))).toBe(
      indexKey(normalizeAddress('1 CONC VLG E ')),
    );
    const files = buildAddressFiles([{ number: '851', street: 'GRAND CONC', place: 'Bronx' }]);
    expect(matchAddressFile(files.get('851')!, '851 grand concourse ', 6)).toEqual([
      { line: '851 GRAND CONC', place: 'Bronx' },
    ]);
  });

  it('names a corner on the Grand Concourse', () => {
    const files = buildCornerFiles([
      { streets: ['GRAND CONC', 'E 161 ST'], place: 'Bronx', lngLat: [-73.92, 40.83] },
    ]);
    const file = files.get(cornerKey('GRAND CONCOURSE'))!;
    expect(
      matchCornerFile(file, 'grand concourse', '161st', { partial: false }).map((m) => m.streets),
    ).toEqual([['GRAND CONC', 'E 161 ST']]);
  });
});

describe('a place name in a street name', () => {
  it('is read as the street when a street type follows it', () => {
    // Before, "washington" narrowed this to DC, where E STREET SE matched "e" and "st".
    expect(names('78 e washington st')).not.toContain('E STREET SE');
    expect(names('washington st')[0]).toBe('WASHINGTON ST');
  });
});
