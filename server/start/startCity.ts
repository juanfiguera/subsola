import { z } from 'zod';
import { distanceMeters } from '../../src/geo';
import { NYC, REGIONS, type Region } from '../../src/regions';
import { CITY_FACTS } from '../../src/pages/cities';

/**
 * Where the map opens for someone who didn't bring an address: the covered city nearest the
 * rough position Cloudflare reads from their internet connection, so a visitor in Seattle sees a
 * Seattle street first, not Times Square. The position is a city-level guess (on a phone's data
 * connection it can be a whole metro off), so it picks a city, never a street, and is used only
 * for this answer: nothing about it is kept.
 */

/**
 * How far past a city's box a visitor can be and still open there: the suburbs and the next
 * town over, not the next state. Bellevue opens in Seattle; Boston stays on Times Square.
 */
export const START_REACH_M = 50_000;

// Cloudflare gives these as strings of decimal degrees on request.cf.
const cfSchema = z.object({
  latitude: z.coerce.number().min(-90).max(90),
  longitude: z.coerce.number().min(-180).max(180),
});

/** The rough [lng, lat] Cloudflare puts on the request, or null where it gives none. */
export const connectionPosition = (request: Request): [number, number] | null => {
  const cf = cfSchema.safeParse((request as Request & { cf?: unknown }).cf);
  return cf.success ? [cf.data.longitude, cf.data.latitude] : null;
};

/** Meters from a point to the nearest edge of a city's box; zero inside it. */
const distanceToBounds = ([lng, lat]: [number, number], region: Region): number => {
  const [west, south, east, north] = region.bounds;
  const nearest = [Math.min(Math.max(lng, west), east), Math.min(Math.max(lat, south), north)];
  return distanceMeters([lng, lat], { type: 'Point', coordinates: nearest });
};

/** The covered city within reach of a position, nearest first, or null. */
export const nearestRegion = (position: [number, number]): Region | null => {
  const reachable = REGIONS.map((region) => ({
    region,
    meters: distanceToBounds(position, region),
  }))
    .filter(({ meters }) => meters <= START_REACH_M)
    .sort((a, b) => a.meters - b.meters);
  return reachable[0]?.region ?? null;
};

/**
 * The address the map should open on instead of Times Square, or null to keep Times Square:
 * when the connection gives no position, is near no covered city, or is near New York already.
 */
export const startAddress = (position: [number, number] | null): string | null => {
  if (!position) return null;
  const region = nearestRegion(position);
  if (!region || region.id === NYC.id) return null;
  return CITY_FACTS[region.id]?.mapAddress ?? null;
};
