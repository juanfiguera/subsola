import { describe, expect, it } from 'vitest';
import { REGIONS } from '../../src/regions';
import { CITY_FACTS } from '../../src/pages/cities';
import { connectionPosition, nearestRegion, startAddress } from './startCity';

const withCf = (cf: unknown) => Object.assign(new Request('https://subsola.com/'), { cf });

describe('connectionPosition', () => {
  it('reads the decimal-degree strings Cloudflare gives', () => {
    expect(connectionPosition(withCf({ latitude: '47.6062', longitude: '-122.3321' }))).toEqual([
      -122.3321, 47.6062,
    ]);
  });

  it('gives null without a position, or with one that is not on Earth', () => {
    expect(connectionPosition(new Request('https://subsola.com/'))).toBeNull();
    expect(connectionPosition(withCf({ country: 'US' }))).toBeNull();
    expect(connectionPosition(withCf({ latitude: 'x', longitude: '-122' }))).toBeNull();
    expect(connectionPosition(withCf({ latitude: '91', longitude: '-122' }))).toBeNull();
  });
});

describe('nearestRegion', () => {
  it('picks the city the position is in', () => {
    expect(nearestRegion([-122.3321, 47.6062])?.id).toBe('sea');
    expect(nearestRegion([-87.6298, 41.8781])?.id).toBe('chi');
  });

  it('reaches the suburbs: Bellevue opens Seattle, Oakland opens San Francisco', () => {
    expect(nearestRegion([-122.2015, 47.6101])?.id).toBe('sea');
    expect(nearestRegion([-122.2712, 37.8044])?.id).toBe('sf');
  });

  it('leaves a city it does not cover alone', () => {
    expect(nearestRegion([-71.0589, 42.3601])).toBeNull(); // Boston
    expect(nearestRegion([-97.7431, 30.2672])).toBeNull(); // Austin
  });
});

describe('startAddress', () => {
  it('gives the city page address of the nearest covered city', () => {
    expect(startAddress([-122.3321, 47.6062])).toBe(CITY_FACTS.sea!.mapAddress);
  });

  it('keeps Times Square for New York, unknown positions and uncovered places', () => {
    expect(startAddress([-73.9857, 40.7484])).toBeNull();
    expect(startAddress([-74.0776, 40.7282])).toBeNull(); // Jersey City, nearest is New York
    expect(startAddress(null)).toBeNull();
    expect(startAddress([-71.0589, 42.3601])).toBeNull();
  });

  it('has a street for every city but New York', () => {
    for (const region of REGIONS.filter(({ id }) => id !== 'nyc')) {
      const [west, south, east, north] = region.bounds;
      expect(startAddress([(west + east) / 2, (south + north) / 2])).toBe(
        CITY_FACTS[region.id]!.mapAddress,
      );
    }
  });
});
