import { describe, expect, it, vi } from 'vitest';
import { NYC } from '../regions';
import { cornerAddress, cornerName, searchCorners } from './cornerSearch';
import { buildCornerFiles } from './corners';

const files = buildCornerFiles([
  { streets: ['BROADWAY', 'CANAL ST'], place: 'Manhattan', lngLat: [-74.00189, 40.71941] },
  { streets: ['E BROADWAY', 'CANAL ST'], place: 'Manhattan', lngLat: [-73.9935, 40.7143] },
  { streets: ['AVE OF THE AMERICAS', 'W 42 ST'], place: 'Manhattan', lngLat: [-73.9841, 40.7548] },
]);
const index = {
  corners: vi.fn(async (city: string, key: string) =>
    city === 'nyc' ? (files.get(key) ?? null) : null,
  ),
};

describe('searchCorners', () => {
  it('puts the street named in full before one that only shares the name', async () => {
    // From closer to East Broadway, still Broadway first.
    const found = await searchCorners(index, 'Broadway at Can', [NYC], {
      partial: true,
      near: [-73.99, 40.714],
    });
    expect(found.map((corner) => corner.streets[0])).toEqual(['BROADWAY', 'E BROADWAY']);
  });

  it('finds a street by the other name it goes by', async () => {
    const found = await searchCorners(index, '6th Avenue and 42nd Street', [NYC], {
      partial: false,
    });
    expect(found.map(cornerName)).toEqual(['Avenue of the Americas & W 42nd St']);
  });

  it('reads nothing that is not a corner', async () => {
    expect(await searchCorners(index, '233 Broadway', [NYC], { partial: true })).toEqual([]);
  });
});

describe('cornerAddress', () => {
  it('labels a corner with its borough, with no lot', async () => {
    const [corner] = await searchCorners(index, 'Broadway & Canal St', [NYC], { partial: false });
    expect(cornerAddress(corner!)).toEqual({
      label: 'Broadway & Canal St, Manhattan',
      lngLat: [-74.00189, 40.71941],
      street: 'BROADWAY',
      borough: 'Manhattan',
      bbl: undefined,
    });
  });
});

describe('cornerName', () => {
  it('writes streets as people do', () => {
    expect(cornerName({ streets: ['9 AVE', 'W  35 ST'] })).toBe('9th Ave & W 35th St');
    expect(cornerName({ streets: ['AVE A', 'E 10 ST'] })).toBe('Avenue A & E 10th St');
    expect(cornerName({ streets: ['14TH ST NW', 'U ST NW'] })).toBe('14th St NW & U St NW');
    expect(cornerName({ streets: ['BROADWAY', 'PARK ROW'], near: 'ANN ST' })).toBe(
      'Broadway & Park Row (near Ann St)',
    );
  });
});
