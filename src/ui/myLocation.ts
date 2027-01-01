import { distanceMeters } from '../geo';
import type { Region } from '../regions';

/**
 * What "Use my location" found: a point inside a covered city to open, or why there is none.
 * The point never leaves the browser except to the city's own reverse geocoder, as a tap on the
 * city map does; analytics only hear the city.
 */
export type LocateOutcome =
  | { kind: 'found'; lngLat: [number, number] }
  /** The phone knows where it is, but that's outside every covered city. */
  | { kind: 'outside' }
  /** Known only to within more than ROUGHEST_M, so the nearest address would be a guess. */
  | { kind: 'rough'; accuracyM: number }
  | { kind: 'denied' }
  | { kind: 'unavailable' };

/**
 * Past this, a fix is a neighborhood, not a street: desktops located by Wi-Fi or IP land
 * kilometers off, and opening the wrong street with confidence is worse than asking for an
 * address. A phone's GPS fix is usually under 50 m.
 */
export const ROUGHEST_M = 500;

// GeolocationPositionError's codes; the constants aren't on the error in every browser.
const PERMISSION_DENIED = 1;

export const locateOutcome = (
  result: GeolocationPosition | Pick<GeolocationPositionError, 'code'>,
  regionAt: (lngLat: [number, number]) => Region | null,
): LocateOutcome => {
  if (!('coords' in result))
    return result.code === PERMISSION_DENIED ? { kind: 'denied' } : { kind: 'unavailable' };
  const { longitude, latitude, accuracy } = result.coords;
  const lngLat: [number, number] = [longitude, latitude];
  // Outside first: a rough fix in another state is still outside, and saying so is more useful.
  if (!regionAt(lngLat)) return { kind: 'outside' };
  if (accuracy > ROUGHEST_M) return { kind: 'rough', accuracyM: accuracy };
  return { kind: 'found', lngLat };
};

/** How long a tap waits for a fix: GPS outdoors can take seconds, and the person asked. */
export const TAP_WAIT_MS = 15_000;
/**
 * How long opening the page waits on a remembered yes before showing the city instead: the
 * visitor didn't ask, and a blank map for fifteen seconds would read as broken.
 */
export const OPENING_WAIT_MS = 6_000;

/** Asks the browser once. A fresh fix, since a cached one can be from the last job site. */
export const locate = (
  geolocation: Geolocation,
  regionAt: (lngLat: [number, number]) => Region | null,
  timeout = TAP_WAIT_MS,
): Promise<LocateOutcome> =>
  new Promise((resolve) =>
    geolocation.getCurrentPosition(
      (position) => resolve(locateOutcome(position, regionAt)),
      (error) => resolve(locateOutcome(error, regionAt)),
      { enableHighAccuracy: true, timeout, maximumAge: 30_000 },
    ),
  );

/**
 * Whether this browser already said yes to location for Subsola, so asking shows no prompt.
 * Only reads the answer; never asks. Opening the page on someone's street is for people who
 * allowed it before, never a prompt nobody has seen a reason for.
 */
export const locationAllowed = async (permissions: Permissions | undefined): Promise<boolean> => {
  if (!permissions) return false;
  try {
    return (await permissions.query({ name: 'geolocation' })).state === 'granted';
  } catch (error) {
    // Older browsers can't be asked about geolocation: that's no remembered yes, not a fault.
    console.info('[subsola] location permission unreadable', error);
    return false;
  }
};

/**
 * How far the nearest address may be from the fix. A city's reverse geocoder answers with its
 * nearest address however far: from Jersey City it could open a street across the river in Manhattan.
 */
export const FARTHEST_ADDRESS_M = 250;

export const addressTooFar = (fix: [number, number], address: [number, number]) =>
  distanceMeters(fix, { type: 'Point', coordinates: address }) > FARTHEST_ADDRESS_M;
