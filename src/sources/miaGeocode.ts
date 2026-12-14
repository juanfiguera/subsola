import { z } from 'zod';
import type { AddressSuggestion, GeocodedAddress } from './geocode';
import { prefixWhere, typedPrefix } from './suggestQuery';

/**
 * Miami-Dade County's address points are an open layer that browsers may query: every address in
 * the county, with its parts filed apart and the municipality it's in. Only the City of Miami's
 * are asked for. A typed address is split into number, quadrant, name and type ("1 SE 3rd Ave" is
 * 1, SE, 3RD, AVE) and asked for exactly. Never the folio, property or address ids the layer also
 * carries.
 */
const ADDRESSES =
  'https://services.arcgis.com/8Pc9XBTAsYuxx9Ny/arcgis/rest/services/GeoAddress_gdb/FeatureServer/0/query';

/** How Miami's streets and addresses are filed, where NYC files them by borough. */
export const MIA_BOROUGH = 'MIAMI';

const IN_MIAMI = "MUNIC_NAME = 'MIAMI'";

const FIELDS = 'HSE_NUM,PRE_DIR,ST_NAME,ST_TYPE,SUF_DIR';

const attributesSchema = z.object({
  HSE_NUM: z.number().nullish(),
  PRE_DIR: z.string().nullish(),
  ST_NAME: z.string().nullish(),
  ST_TYPE: z.string().nullish(),
  SUF_DIR: z.string().nullish(),
});

const pointsSchema = z.object({
  features: z.array(
    z.object({
      attributes: attributesSchema,
      geometry: z.object({ x: z.number(), y: z.number() }),
    }),
  ),
});

type AddressPoint = z.infer<typeof pointsSchema>['features'][number];

// The street types as the county abbreviates them.
const TYPES: Record<string, string> = {
  STREET: 'ST',
  ST: 'ST',
  AVENUE: 'AVE',
  AVE: 'AVE',
  AV: 'AVE',
  TERRACE: 'TER',
  TER: 'TER',
  TERR: 'TER',
  COURT: 'CT',
  CT: 'CT',
  ROAD: 'RD',
  RD: 'RD',
  PLACE: 'PL',
  PL: 'PL',
  DRIVE: 'DR',
  DR: 'DR',
  BOULEVARD: 'BLVD',
  BLVD: 'BLVD',
  LANE: 'LN',
  LN: 'LN',
  WAY: 'WAY',
  HIGHWAY: 'HWY',
  HWY: 'HWY',
  PLAZA: 'PLZ',
  PLZ: 'PLZ',
  CIRCLE: 'CIR',
  CIR: 'CIR',
  PARKWAY: 'PKWY',
  PKWY: 'PKWY',
  CAUSEWAY: 'CSWY',
  CSWY: 'CSWY',
  TRAIL: 'TRL',
  TRL: 'TRL',
  LOOP: 'LOOP',
};

// Miami numbers its streets out from Flagler Street and Miami Avenue, so most carry a quadrant.
const DIRECTIONS: Record<string, string> = {
  NE: 'NE',
  NORTHEAST: 'NE',
  NW: 'NW',
  NORTHWEST: 'NW',
  SE: 'SE',
  SOUTHEAST: 'SE',
  SW: 'SW',
  SOUTHWEST: 'SW',
  N: 'N',
  NORTH: 'N',
  S: 'S',
  SOUTH: 'S',
  E: 'E',
  EAST: 'E',
  W: 'W',
  WEST: 'W',
};

const ordinal = (n: number) => {
  const teen = n % 100 >= 11 && n % 100 <= 13;
  const suffix = teen ? 'TH' : (['TH', 'ST', 'ND', 'RD'][n % 10] ?? 'TH');
  return `${n}${suffix}`;
};

export interface MiaAddressParts {
  number: number;
  direction: string | null;
  name: string;
  type: string | null;
}

/**
 * "801 Brickell Ave, Miami, FL 33131" to its parts, the way the county files them: 801, no
 * quadrant, BRICKELL, AVE. "North East 2nd Avenue" reads as NE. A bare street number takes its
 * ordinal ("3 Ave" is 3RD AVE). Null for text that isn't a house number and street.
 */
export const miaAddressParts = (text: string): MiaAddressParts | null => {
  const first = text
    .split(',')[0]!
    .toUpperCase()
    .replace(/[^A-Z0-9 ]/g, ' ')
    .replace(/\b(NORTH|SOUTH) (EAST|WEST)\b/g, '$1$2')
    .replace(/\s+/g, ' ')
    .trim();
  const match = /^(\d+)\s+(.+)$/.exec(first);
  if (!match) return null;
  const words = match[2]!.split(' ');
  const direction = words.length > 1 ? (DIRECTIONS[words[0]!] ?? null) : null;
  if (direction) words.shift();
  const type = words.length > 1 ? (TYPES[words.at(-1)!] ?? null) : null;
  if (type) words.pop();
  const name = words
    .map((word) => (/^\d+$/.test(word) ? ordinal(Number(word)) : word))
    .join(' ')
    .trim();
  if (!name) return null;
  return { number: Number(match[1]), direction, name, type };
};

/** The query for an address's points, from parts already cut down to letters and digits. */
export const miaAddressWhere = ({ number, direction, name, type }: MiaAddressParts) =>
  [
    IN_MIAMI,
    `HSE_NUM = ${number}`,
    `UPPER(ST_NAME) = '${name}'`,
    ...(direction ? [`PRE_DIR = '${direction}'`] : []),
    ...(type ? [`UPPER(ST_TYPE) = '${type}'`] : []),
  ].join(' AND ');

/** "SE 3RD AVE", as the county's centerline files it. */
const streetOf = ({ attributes: a }: Pick<AddressPoint, 'attributes'>) =>
  [a.PRE_DIR, a.ST_NAME, a.ST_TYPE, a.SUF_DIR]
    .map((part) => part?.trim())
    .filter(Boolean)
    .join(' ')
    .toUpperCase();

/** "SE 3RD AVE" as people write it: "SE 3rd Ave", the quadrant kept in capitals. */
export const spokenMiaStreet = (street: string) =>
  street
    .toLowerCase()
    .replace(/(^|\s)([a-z])/g, (_, space: string, letter: string) => space + letter.toUpperCase())
    .replace(/\b(Ne|Nw|Se|Sw)\b/g, (quadrant) => quadrant.toUpperCase())
    .replace(
      /\b(\d+)(St|Nd|Rd|Th)\b/g,
      (_, digits: string, suffix: string) => `${digits}${suffix.toLowerCase()}`,
    );

const toAddress = (point: AddressPoint): GeocodedAddress => {
  const street = streetOf(point);
  return {
    label: `${[point.attributes.HSE_NUM, spokenMiaStreet(street)].filter(Boolean).join(' ')}, Miami, FL`,
    lngLat: [point.geometry.x, point.geometry.y],
    street,
    borough: MIA_BOROUGH,
    bbl: undefined,
  };
};

const getPoints = async (query: URLSearchParams, signal?: AbortSignal) => {
  const res = await fetch(`${ADDRESSES}?${query}`, { signal });
  if (!res.ok) throw new Error(`Miami-Dade address points returned ${res.status}`);
  return pointsSchema.parse(await res.json()).features;
};

export const geocodeMia = async (text: string, signal?: AbortSignal): Promise<GeocodedAddress> => {
  const parts = miaAddressParts(text);
  if (!parts) throw new Error(`No Miami address found for "${text}"`);
  const points = await getPoints(
    new URLSearchParams({
      where: miaAddressWhere(parts),
      outFields: FIELDS,
      returnGeometry: 'true',
      outSR: '4326',
      resultRecordCount: '50',
      f: 'json',
    }),
    signal,
  );
  // With no quadrant typed, a street that has none before one that does.
  const unsaid = (point: AddressPoint) =>
    !parts.direction && point.attributes.PRE_DIR?.trim() ? 1 : 0;
  const match = [...points].sort((a, b) => unsaid(a) - unsaid(b))[0];
  if (!match) throw new Error(`No Miami address found for "${text}"`);
  return toAddress(match);
};

export const reverseGeocodeMia = async (
  [lng, lat]: [number, number],
  signal?: AbortSignal,
): Promise<GeocodedAddress> => {
  const points = await getPoints(
    new URLSearchParams({
      where: IN_MIAMI,
      geometry: `${lng},${lat}`,
      geometryType: 'esriGeometryPoint',
      inSR: '4326',
      spatialRel: 'esriSpatialRelIntersects',
      distance: '150',
      units: 'esriSRUnit_Meter',
      outFields: FIELDS,
      returnGeometry: 'true',
      outSR: '4326',
      resultRecordCount: '200',
      f: 'json',
    }),
    signal,
  );
  // Close enough to the city's middle latitude for ranking by flat distance.
  const squared = ({ geometry: { x, y } }: AddressPoint) =>
    ((x - lng) * Math.cos((lat * Math.PI) / 180)) ** 2 + (y - lat) ** 2;
  const nearest = [...points].sort((a, b) => squared(a) - squared(b))[0];
  if (!nearest) throw new Error('No Miami address near that spot');
  return toAddress(nearest);
};

const rowsSchema = z.object({ features: z.array(z.object({ attributes: attributesSchema })) });

/** Each address once, as "1 SE 3RD AVE"; geocodeMia reads that back to the same point. */
export const parseMiaSuggestions = (body: unknown): AddressSuggestion[] =>
  rowsSchema.parse(body).features.flatMap((row) => {
    const street = streetOf(row);
    if (row.attributes.HSE_NUM == null || !street) return [];
    const line = `${row.attributes.HSE_NUM} ${street}`;
    return [{ line, place: 'Miami', query: line }];
  });

export const suggestMia = async (
  text: string,
  limit: number,
  signal?: AbortSignal,
): Promise<AddressSuggestion[]> => {
  const typed = typedPrefix(text);
  if (!typed) return [];
  const query = new URLSearchParams({
    // The full name starts with the quadrant, so "1 SE 3" finds SE 3RD AVE there.
    where: `${IN_MIAMI} AND ${prefixWhere(
      typed,
      {
        number: 'HSE_NUM',
        direction: 'PRE_DIR',
        name: 'ST_NAME',
        type: 'ST_TYPE',
        fullName: 'SNAME',
      },
      TYPES,
    )}`,
    outFields: FIELDS,
    returnDistinctValues: 'true',
    returnGeometry: 'false',
    orderByFields: 'ST_NAME,ST_TYPE,PRE_DIR',
    resultRecordCount: String(limit),
    f: 'json',
  });
  const res = await fetch(`${ADDRESSES}?${query}`, { signal });
  if (!res.ok) throw new Error(`Miami-Dade address points returned ${res.status}`);
  return parseMiaSuggestions(await res.json());
};
