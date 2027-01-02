import { describe, expect, it } from 'vitest';
import { localNorthDeg } from './localGrid';
import { lookingOf } from './streetAcross';

const UNION_SQUARE: [number, number] = [-73.99055, 40.7369];
const PARK_SLOPE: [number, number] = [-73.9806, 40.6721];
const DOWNTOWN_DENVER: [number, number] = [-104.9903, 39.7392];

describe('local grid north', () => {
  it("turns Manhattan's north to its grid, by borough or by BBL", () => {
    expect(localNorthDeg({ lngLat: UNION_SQUARE, borough: 'Manhattan', bbl: undefined })).toBe(29);
    expect(localNorthDeg({ lngLat: UNION_SQUARE, borough: '', bbl: '1008430029' })).toBe(29);
  });

  it('leaves other boroughs and cities on true north', () => {
    expect(localNorthDeg({ lngLat: PARK_SLOPE, borough: 'Brooklyn', bbl: '3010580001' })).toBe(0);
    expect(localNorthDeg({ lngLat: DOWNTOWN_DENVER, borough: 'Denver', bbl: undefined })).toBe(0);
  });

  it('says east down a Manhattan cross street, as New Yorkers do', () => {
    // A lot on the north side of East 17th Street: out across the street is grid south, about
    // 209 degrees true, so the reader faces about 119 degrees true.
    const rad = (209 * Math.PI) / 180;
    const outward: [number, number] = [Math.sin(rad), Math.cos(rad)];
    expect(lookingOf(outward)).toBe('southeast');
    expect(lookingOf(outward, 29)).toBe('east');
  });
});
