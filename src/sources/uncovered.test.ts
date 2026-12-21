import { describe, expect, it } from 'vitest';
import { uncoveredPlace } from './uncovered';
import type { GeocodedAddress } from './geocode';
import { outsideCoverage } from '../ui/outsideCoverage';
import { NYC } from '../regions';

const BROOKLYN_FOUND: GeocodedAddress = {
  label: '280 Grove Street, Brooklyn, NY, USA',
  lngLat: [-73.92, 40.7],
  street: 'GROVE STREET',
  borough: 'Brooklyn',
  bbl: undefined,
};

const name = (text: string) => uncoveredPlace(text)?.name ?? null;

describe('uncoveredPlace', () => {
  it('finds a city outside coverage after a comma', () => {
    expect(name('280 grove st, jersey city, nj')).toBe('Jersey City');
    expect(name('1 city hall sq, boston, ma')).toBe('Boston');
    expect(name('1700 convention center dr, miami beach')).toBe('Miami Beach');
  });

  it('finds one typed alone, or ending the text with a state', () => {
    expect(name('atlanta')).toBe('Atlanta');
    expect(name('jersey city')).toBe('Jersey City');
    expect(name('hoboken nj')).toBe('Hoboken');
    expect(name('portland or')).toBe('Portland');
    expect(name('123 main st austin tx')).toBe('Austin');
    expect(name('100 congress ave austin texas')).toBe('Austin');
    expect(name('100 main st boston')).toBe('Boston');
    expect(uncoveredPlace('12 main st nj')).toEqual({ name: 'New Jersey', state: true });
  });

  it('leaves covered places and streets named for places alone', () => {
    for (const text of [
      '851 Grand Concourse, Bronx, NY 10451',
      '1000 4th ave seattle wa',
      '601 biscayne blvd miami fl',
      '1600 pennsylvania',
      'pennsylvania ave',
      '100 columbus',
      'boston rd',
      '800 F St NE',
      '10 Oak Ct',
      '525 w santa clara st san jose ca 95113',
      'Paseo de San Antonio',
      'broadway',
    ])
      expect(name(text), text).toBeNull();
  });
});

describe('outsideCoverage with the type-ahead’s list', () => {
  it('catches a city typed without a comma that a geocoder answered anyway', () => {
    expect(outsideCoverage('hoboken nj', { address: BROOKLYN_FOUND, region: NYC })).toEqual({
      kind: 'unknown-place',
      typed: 'hoboken nj',
      place: 'Hoboken',
    });
    expect(outsideCoverage('atlanta', null)).toMatchObject({ place: 'Atlanta' });
    expect(outsideCoverage('233 Broadway', { address: BROOKLYN_FOUND, region: NYC })).toBeNull();
  });
});
