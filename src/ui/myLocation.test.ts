import { describe, expect, it, vi } from 'vitest';
import {
  addressTooFar,
  locate,
  locateOutcome,
  locationAllowed,
  OPENING_WAIT_MS,
  ROUGHEST_M,
  TAP_WAIT_MS,
} from './myLocation';
import { regionAt } from '../regions';

const fix = (longitude: number, latitude: number, accuracy = 20) =>
  ({ coords: { longitude, latitude, accuracy }, timestamp: 0 }) as GeolocationPosition;

describe('locateOutcome', () => {
  it('opens a fix inside a covered city', () => {
    expect(locateOutcome(fix(-73.9903, 40.7359), regionAt)).toEqual({
      kind: 'found',
      lngLat: [-73.9903, 40.7359],
    });
  });

  it('says outside for a fix in no covered city', () => {
    // Boston.
    expect(locateOutcome(fix(-71.0589, 42.3601), regionAt)).toEqual({ kind: 'outside' });
  });

  it('says outside before rough, since another state is the more useful answer', () => {
    expect(locateOutcome(fix(-71.0589, 42.3601, 5000), regionAt)).toEqual({ kind: 'outside' });
  });

  it('refuses a fix too rough to pick a street', () => {
    expect(locateOutcome(fix(-73.9903, 40.7359, ROUGHEST_M + 1), regionAt)).toEqual({
      kind: 'rough',
      accuracyM: ROUGHEST_M + 1,
    });
  });

  it('tells a refused permission from a fix that never came', () => {
    expect(locateOutcome({ code: 1 }, regionAt)).toEqual({ kind: 'denied' });
    expect(locateOutcome({ code: 2 }, regionAt)).toEqual({ kind: 'unavailable' });
    expect(locateOutcome({ code: 3 }, regionAt)).toEqual({ kind: 'unavailable' });
  });
});

describe('locate', () => {
  it('asks for a fresh, precise fix once', async () => {
    const getCurrentPosition = vi.fn<Geolocation['getCurrentPosition']>((done) =>
      done(fix(-73.9903, 40.7359)),
    );
    const outcome = await locate({ getCurrentPosition } as unknown as Geolocation, regionAt);
    expect(outcome.kind).toBe('found');
    expect(getCurrentPosition).toHaveBeenCalledTimes(1);
    expect(getCurrentPosition.mock.calls[0]![2]).toMatchObject({
      enableHighAccuracy: true,
      maximumAge: 30_000,
    });
  });

  it('turns an error into an outcome instead of throwing', async () => {
    const getCurrentPosition = vi.fn((_: PositionCallback, failed: PositionErrorCallback) =>
      failed({ code: 1 } as GeolocationPositionError),
    );
    expect(await locate({ getCurrentPosition } as unknown as Geolocation, regionAt)).toEqual({
      kind: 'denied',
    });
  });
});

describe('locate waits', () => {
  it('waits longer for a tap than for opening the page', async () => {
    const getCurrentPosition = vi.fn<Geolocation['getCurrentPosition']>((done) =>
      done(fix(-73.9903, 40.7359)),
    );
    const geolocation = { getCurrentPosition } as unknown as Geolocation;
    await locate(geolocation, regionAt);
    await locate(geolocation, regionAt, OPENING_WAIT_MS);
    expect(getCurrentPosition.mock.calls[0]![2]?.timeout).toBe(TAP_WAIT_MS);
    expect(getCurrentPosition.mock.calls[1]![2]?.timeout).toBe(OPENING_WAIT_MS);
    expect(OPENING_WAIT_MS).toBeLessThan(TAP_WAIT_MS);
  });
});

describe('locationAllowed', () => {
  const permissions = (query: Permissions['query']) => ({ query }) as Permissions;

  it('is true only for a remembered yes', async () => {
    const answer = (state: PermissionState) =>
      permissions(async () => ({ state }) as PermissionStatus);
    expect(await locationAllowed(answer('granted'))).toBe(true);
    expect(await locationAllowed(answer('prompt'))).toBe(false);
    expect(await locationAllowed(answer('denied'))).toBe(false);
  });

  it('asks about geolocation and nothing else', async () => {
    const query = vi.fn<Permissions['query']>(
      async () => ({ state: 'granted' }) as PermissionStatus,
    );
    await locationAllowed(permissions(query));
    expect(query).toHaveBeenCalledWith({ name: 'geolocation' });
  });

  it('is false where the browser can’t say', async () => {
    const info = vi.spyOn(console, 'info').mockImplementation(() => {});
    expect(await locationAllowed(undefined)).toBe(false);
    expect(
      await locationAllowed(
        permissions(async () => {
          throw new TypeError('unsupported');
        }),
      ),
    ).toBe(false);
    info.mockRestore();
  });
});

describe('addressTooFar', () => {
  it('keeps an address on the same block', () => {
    // About 80 m apart on Union Square West.
    expect(addressTooFar([-73.9903, 40.7359], [-73.9906, 40.7366])).toBe(false);
  });

  it('refuses an address across the river', () => {
    // Exchange Place, Jersey City, to the nearest Manhattan pier, about 1.3 km.
    expect(addressTooFar([-74.0327, 40.7163], [-74.0168, 40.7128])).toBe(true);
  });
});
