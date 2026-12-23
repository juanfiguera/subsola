import { afterEach, describe, expect, it, vi } from 'vitest';
import { boroughNamed, geocode } from './geocode';

const feature = (label: string, street: string, borough: string, lng: number) => ({
  geometry: { coordinates: [lng, 40.6] },
  properties: {
    label: `${label}, ${borough}, NY, USA`,
    housenumber: label.split(' ')[0],
    street,
    borough,
  },
});

// What GeoSearch answered for "1 BAY ST, Staten Island" on 2026-12-23: the Bronx first.
const bayStreet = {
  features: [
    feature('1 BAY STREET', 'BAY STREET', 'Bronx', -73.8),
    feature('1 BAY STREET', 'BAY STREET', 'Staten Island', -74.07),
    feature('1 BAY STREET', 'BAY STREET', 'Brooklyn', -74.0),
  ],
};

const answering = (body: unknown) =>
  vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(JSON.stringify(body)));

describe('boroughNamed', () => {
  it('reads a borough after a comma, in any case, with or without "the"', () => {
    expect(boroughNamed('1 Bay St, Staten Island')).toBe('Staten Island');
    expect(boroughNamed('1 bay st, staten island, NY')).toBe('Staten Island');
    expect(boroughNamed('100 Main St, The Bronx')).toBe('Bronx');
    expect(boroughNamed('233 Broadway, Manhattan')).toBe('Manhattan');
  });

  it('reads nothing from the street itself or with no borough', () => {
    expect(boroughNamed('1 Brooklyn Ave')).toBeUndefined();
    expect(boroughNamed('1 Queens Blvd, NY')).toBeUndefined();
    expect(boroughNamed('233 Broadway')).toBeUndefined();
  });
});

describe('geocode', () => {
  afterEach(() => vi.restoreAllMocks());

  it('takes the borough that was typed when GeoSearch lists another first', async () => {
    answering(bayStreet);
    const found = await geocode('1 BAY ST, Staten Island');
    expect(found.borough).toBe('Staten Island');
    expect(found.lngLat[0]).toBe(-74.07);
  });

  it('keeps GeoSearch first match when no borough was typed', async () => {
    answering(bayStreet);
    expect((await geocode('1 Bay St')).borough).toBe('Bronx');
  });

  // GeoSearch has no 233 Broadway in Brooklyn and offers 1785 instead, which is no nearer.
  it('keeps the first match when the typed borough has only another house number', async () => {
    answering({
      features: [
        feature('233 BROADWAY', 'BROADWAY', 'Manhattan', -74.01),
        feature('1785 BROADWAY', 'BROADWAY', 'Brooklyn', -73.91),
      ],
    });
    expect((await geocode('233 BROADWAY, Brooklyn')).label).toMatch(/^233 BROADWAY/);
  });

  it("keeps the first match on the street when the typed borough isn't among them", async () => {
    answering(bayStreet);
    expect((await geocode('1 Bay St, Queens')).borough).toBe('Bronx');
  });
});
