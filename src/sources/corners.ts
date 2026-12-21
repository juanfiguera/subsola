import { z } from 'zod';
import { ADDRESS_INDEX_VERSION, keyFile } from './indexFiles';

/**
 * Corners: "9th Avenue at 35th Street", "Broadway & Canal", "corner of 14th and U". A corner is
 * where two named streets meet in a city's own centerline data, at a point the segments share,
 * so a bridge over a street makes no corner (the way OpenStreetMap-based search and NYC's
 * Geosupport see it too). The nightly build (pipeline/addresses/corners.ts) files every corner
 * under both street names, cut by the first characters of the name the way the address index is
 * cut, so the search box finds a corner in the browser without sending what's typed anywhere.
 * This module is shared by the build, the browser and the MCP server.
 */

// "Ninth" and "9th" are one street, and cities file it as "9".
export const ORDINAL_WORDS: Record<string, string> = {
  FIRST: '1',
  SECOND: '2',
  THIRD: '3',
  FOURTH: '4',
  FIFTH: '5',
  SIXTH: '6',
  SEVENTH: '7',
  EIGHTH: '8',
  NINTH: '9',
  TENTH: '10',
  ELEVENTH: '11',
  TWELFTH: '12',
  THIRTEENTH: '13',
  FOURTEENTH: '14',
  FIFTEENTH: '15',
  SIXTEENTH: '16',
  SEVENTEENTH: '17',
  EIGHTEENTH: '18',
  NINETEENTH: '19',
  TWENTIETH: '20',
};

// The usual spellings of street types and directions, cut to the short form cities file (USPS
// Publication 28's, mostly), so "West 35th Street" and "W 35 ST" are one street.
const SHORT: Record<string, string> = {
  NORTH: 'N',
  SOUTH: 'S',
  EAST: 'E',
  WEST: 'W',
  NORTHEAST: 'NE',
  NORTHWEST: 'NW',
  SOUTHEAST: 'SE',
  SOUTHWEST: 'SW',
  STREET: 'ST',
  STR: 'ST',
  AVENUE: 'AVE',
  AV: 'AVE',
  AVN: 'AVE',
  BOULEVARD: 'BLVD',
  BLV: 'BLVD',
  DRIVE: 'DR',
  PLACE: 'PL',
  ROAD: 'RD',
  LANE: 'LN',
  COURT: 'CT',
  TERRACE: 'TER',
  PARKWAY: 'PKWY',
  PKY: 'PKWY',
  HIGHWAY: 'HWY',
  EXPRESSWAY: 'EXPY',
  SQUARE: 'SQ',
  CIRCLE: 'CIR',
  PLAZA: 'PLZ',
  // New York files the Grand Concourse as GRAND CONC.
  CONCOURSE: 'CONC',
  CRESCENT: 'CRES',
  TRAIL: 'TRL',
  ALLEY: 'ALY',
  BL: 'BLVD',
};

/** Long forms, so a half-typed "Stre" still finds "ST". */
export const LONG: Record<string, string[]> = {};
for (const [long, short] of Object.entries(SHORT))
  if (long.length > short.length) (LONG[short] ??= []).push(long);

const TYPES = new Set([
  'ST',
  'AVE',
  'BLVD',
  'DR',
  'PL',
  'RD',
  'LN',
  'CT',
  'TER',
  'PKWY',
  'HWY',
  'EXPY',
  'SQ',
  'CIR',
  'PLZ',
  'CRES',
  'TRL',
  'ALY',
  'WAY',
  'LOOP',
  'PATH',
  'ROW',
  'WALK',
]);
const DIRECTIONS = new Set(['N', 'S', 'E', 'W', 'NE', 'NW', 'SE', 'SW']);

/**
 * A street name as words in one spelling: capitals, no punctuation, ordinals as numbers, the
 * usual long words shortened. With `partial`, the last word may still be half typed, so it's
 * left as it is except for a half-typed ordinal ("35T"), which cities never spell.
 */
export const streetWords = (text: string, partial = false): string[] => {
  const words = text
    .toUpperCase()
    .replace(/'/g, '')
    .replace(/[^A-Z0-9 ]/g, ' ')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  return words.map((word, i) => {
    const whole = !partial || i < words.length - 1;
    if (/^\d+(ST|ND|RD|TH)$/.test(word) || (!whole && /^\d+(S|N|R|T)$/.test(word)))
      return word.replace(/[A-Z]+$/, '');
    if (!whole) return word;
    return ORDINAL_WORDS[word] ?? SHORT[word] ?? word;
  });
};

/** One way to name a street, and what leaving parts of the full name out costs. */
export interface StreetForm {
  words: string[];
  cost: number;
  /** Whether this form leaves out the direction: free, but "Broadway" still means BROADWAY
   * before E BROADWAY in the same place. */
  droppedDirection: boolean;
}

// People drop the direction all the time ("35th St" for W 35 ST), so that's free: among corners
// named that loosely, the nearest wins (see searchCorners). Dropping the type costs a little, so
// "9th Ave" finds 9 AVE before 9 ST.
const DROPPED_DIRECTION_COST = 0;
const DROPPED_TYPE_COST = 2;

/**
 * The ways a street may be named, best first: whole, then without its direction ("35 ST" for
 * "W 35 ST"), without its type ("W 35"), and with neither ("35"). DC's quadrant ("14 ST NW")
 * counts as a direction. A word that is the whole name stays: "AVE W" is a street, not a
 * direction.
 */
export const streetForms = (street: string): StreetForm[] => {
  const words = streetWords(street);
  let start = 0;
  let end = words.length;
  // NYC files some avenues type first: "AVE A", "AVE OF THE AMERICAS".
  const typeFirst = words[0] === 'AVE' && end - start > 1;
  if (typeFirst) start += 1;
  const leadingDirection = end - start > 1 && DIRECTIONS.has(words[start]!);
  if (leadingDirection) start += 1;
  const trailingDirection = end - start > 1 && DIRECTIONS.has(words[end - 1]!);
  if (trailingDirection) end -= 1;
  const trailingType = !typeFirst && end - start > 1 && TYPES.has(words[end - 1]!);
  if (trailingType) end -= 1;
  const core = words.slice(start, end);
  const type = typeFirst ? [words[0]!] : trailingType ? [words[end]!] : [];
  const before = leadingDirection ? [words[start - 1]!] : [];
  const after = trailingDirection ? [words[words.length - 1]!] : [];
  const hasDirection = leadingDirection || trailingDirection;
  const hasType = type.length > 0;
  const withType = (rest: string[]) => (typeFirst ? [...type, ...rest] : [...rest, ...type]);
  const forms: StreetForm[] = [
    { words, cost: 0, droppedDirection: false },
    {
      words: withType(core),
      cost: hasDirection ? DROPPED_DIRECTION_COST : 0,
      droppedDirection: hasDirection,
    },
    {
      words: [...before, ...core, ...after],
      cost: hasType ? DROPPED_TYPE_COST : 0,
      droppedDirection: false,
    },
    {
      words: core,
      cost: (hasDirection ? DROPPED_DIRECTION_COST : 0) + (hasType ? DROPPED_TYPE_COST : 0),
      droppedDirection: hasDirection,
    },
  ];
  const seen = new Set<string>();
  return forms
    .sort((x, y) => x.cost - y.cost)
    .filter((form) => {
      const key = form.words.join(' ');
      if (!form.words.length || seen.has(key)) return false;
      seen.add(key);
      return true;
    });
};

/** The heart of a street's name, which picks its file: "35" for "W 35 ST", "BROADWAY". */
export const streetCore = (street: string): string => streetForms(street).at(-1)!.words.join(' ');

/** How many characters of the core pick a file. */
const CORNER_KEY_LENGTH = 3;

export const cornerKey = (street: string): string => streetCore(street).slice(0, CORNER_KEY_LENGTH);

/**
 * How well typed words name a street, or null when they don't: `score` is 0 for the whole name
 * and more for each part left out. With `partial`, the typed words may stop short of the name,
 * and the last may be the start of a word, in either spelling ("Stre" for ST); stopping short
 * costs a little.
 */
export const streetMatch = (
  typed: string[],
  street: string,
  partial = false,
): { score: number; droppedDirection: boolean } | null => {
  if (!typed.length) return null;
  for (const { words: form, cost, droppedDirection } of streetForms(street)) {
    if (partial ? typed.length > form.length : typed.length !== form.length) continue;
    const fits = typed.every((word, i) => {
      const want = form[i]!;
      if (!partial || i < typed.length - 1) return word === want;
      return (
        want.startsWith(word) ||
        (LONG[want] ?? []).some((long) => long.startsWith(word)) ||
        Object.entries(ORDINAL_WORDS).some(
          ([name, number]) => number === want && name.startsWith(word),
        )
      );
    });
    if (fits)
      return {
        score: cost * 2 + (partial && typed.length < form.length ? 1 : 0),
        droppedDirection,
      };
  }
  return null;
};

export const streetScore = (typed: string[], street: string, partial = false): number | null =>
  streetMatch(typed, street, partial)?.score ?? null;

// New York's avenues change names along the way, and people use either: 6th Avenue is Avenue
// of the Americas in Manhattan's records, 9th becomes Columbus above 59th Street. Keyed by the
// typed street's words.
export const NYC_ALIASES: Record<string, string[]> = {
  '6 AVE': ['AVE OF THE AMERICAS', 'LENOX AVE'],
  'AVE OF THE AMERICAS': ['6 AVE'],
  '7 AVE': ['ADAM CLAYTON POWELL JR BLVD'],
  '8 AVE': ['CENTRAL PARK W', 'FREDERICK DOUGLASS BLVD'],
  '9 AVE': ['COLUMBUS AVE'],
  '10 AVE': ['AMSTERDAM AVE'],
  '11 AVE': ['W END AVE'],
  'LENOX AVE': ['MALCOLM X BLVD'],
  'MALCOLM X BLVD': ['LENOX AVE'],
  BWAY: ['BROADWAY'],
};

/** Other names the same street goes by, to look up too. */
export const aliasesOf = (words: string[]): string[] => NYC_ALIASES[words.join(' ')] ?? [];

// Words that join two streets. "and", "at" and "x" only as whole words, and "/" not between
// digits, so "516 1/2 Main St" stays an address.
const CONNECTOR = /\s*(?:&|@|\||\+|(?<!\d)\/|\/(?!\d))\s*|\s+(?:and|at|x)\s+/gi;
const LEADING = /^\s*(?:(?:at\s+)?(?:the\s+)?(?:corner|intersection)\s+of\s+)/i;

export interface CornerQuery {
  /** The first street, typed in full. */
  first: string;
  /** The second, which may be half typed. */
  second: string;
  /** What follows a comma: a borough or city ("Manhattan", "Washington, DC"), or "". */
  place: string;
  /** The third street a shared link names, for a pair that meets more than once ("near Ann St"). */
  near?: string;
}

const NEAR = /\s*\(near ([^)]*)\)\s*$/i;

/**
 * The ways typed text reads as two streets, one per connector in it, or none when it doesn't.
 * "Lewis and Clark Blvd at Main" reads two ways; the index decides which names a real corner.
 */
export const cornerQueries = (text: string): CornerQuery[] => {
  const comma = text.indexOf(',');
  const streets = (comma >= 0 ? text.slice(0, comma) : text).replace(LEADING, '');
  const place = comma >= 0 ? text.slice(comma + 1).trim() : '';
  const queries: CornerQuery[] = [];
  // Connectors can share a space ("Ave X and E 15 St"), so each search starts a character on.
  const connector = new RegExp(CONNECTOR.source, 'gi');
  for (let match; (match = connector.exec(streets)); connector.lastIndex = match.index + 1) {
    const first = streets.slice(0, match.index).trim();
    const rest = streets.slice(match.index + match[0].length);
    const near = NEAR.exec(rest)?.[1]?.trim();
    const second = rest.replace(NEAR, '').trim();
    // One connector can match from the space before it and from itself; that's one reading.
    if (first && !queries.some((query) => query.first === first && query.second === second))
      queries.push({ first, second, place, ...(near && { near }) });
  }
  return queries;
};

/** Whether text reads as a corner rather than a street address or a place. */
export const looksLikeCorner = (text: string) =>
  cornerQueries(text).some((query) => query.second.length > 0);

export const cornerFileUrl = (base: string, city: string, key: string) =>
  `${base}/addresses/v${ADDRESS_INDEX_VERSION}/${city}/corners/${encodeURIComponent(keyFile(key))}.json.gz`;

/**
 * One file: the places its corners are in ("Manhattan", "Washington, DC"), then each street once
 * with the streets that cross it, where, and for a pair that meets more than once in one place,
 * a third street at that corner to tell them apart.
 */
export const cornerFileSchema = z.object({
  v: z.literal(ADDRESS_INDEX_VERSION),
  places: z.array(z.string()),
  /** [the street as the city spells it, index into `places`, its corners] */
  streets: z.array(
    z.tuple([
      z.string(),
      z.number().int().nonnegative(),
      z.array(
        z.union([
          z.tuple([z.string(), z.number(), z.number()]),
          z.tuple([z.string(), z.number(), z.number(), z.string()]),
        ]),
      ),
    ]),
  ),
});
export type CornerFile = z.infer<typeof cornerFileSchema>;

/** A corner as the build finds it. */
export interface IndexedCorner {
  streets: [string, string];
  place: string;
  lngLat: [number, number];
  /** Another street at the same spot, for a pair that meets more than once in one place. */
  near?: string;
}

/** Corners filed under both of their streets, grouped into files by key, ready to write. */
export const buildCornerFiles = (corners: IndexedCorner[]): Map<string, CornerFile> => {
  const byKey = new Map<
    string,
    Map<string, { street: string; place: string; crossings: CornerFile['streets'][number][2] }>
  >();
  const round = (value: number) => Math.round(value * 1e6) / 1e6;
  for (const corner of corners) {
    for (const [street, cross] of [corner.streets, [...corner.streets].reverse()]) {
      const key = cornerKey(street!);
      if (!key) continue;
      const streets = byKey.get(key) ?? new Map();
      byKey.set(key, streets);
      const id = `${street}|${corner.place}`;
      const entry = streets.get(id) ?? { street: street!, place: corner.place, crossings: [] };
      streets.set(id, entry);
      const at = [cross!, round(corner.lngLat[0]), round(corner.lngLat[1])] as const;
      entry.crossings.push(corner.near ? [...at, corner.near] : [...at]);
    }
  }
  const files = new Map<string, CornerFile>();
  for (const [key, streets] of byKey) {
    const places = [...new Set([...streets.values()].map((entry) => entry.place))].sort();
    files.set(key, {
      v: ADDRESS_INDEX_VERSION,
      places,
      streets: [...streets.values()]
        .sort((a, b) => a.street.localeCompare(b.street) || a.place.localeCompare(b.place))
        .map((entry) => [
          entry.street,
          places.indexOf(entry.place),
          entry.crossings.sort((a, b) => a[0].localeCompare(b[0])),
        ]),
    });
  }
  return files;
};

/** A corner that answers what was typed. */
export interface CornerMatch {
  /** "9 AVE" and "W 35 ST", as the city spells them, in the order typed. */
  streets: [string, string];
  place: string;
  lngLat: [number, number];
  near?: string;
  /** Lower is better: 0 when both streets were named in full. */
  score: number;
  /** How many of the two streets were named without their direction. */
  droppedDirections: number;
}

const samePlace = (place: string, wanted: string) => {
  const want = wanted.toUpperCase();
  return !want || want.includes(place.toUpperCase()) || place.toUpperCase().includes(want);
};

/**
 * The corners in a file where the typed first street meets a street that starts with the typed
 * second, best first. `places` limits it to the borough or city named after a comma, when it
 * names one of the file's places.
 */
export const matchCornerFile = (
  file: CornerFile,
  first: string,
  second: string,
  options: { partial: boolean; place?: string; near?: string },
): CornerMatch[] => {
  const firstWords = streetWords(first);
  const secondWords = streetWords(second, options.partial);
  const wanted = options.place ?? '';
  const placeNamed = wanted && file.places.some((place) => samePlace(place, wanted));
  const matches: CornerMatch[] = [];
  for (const [street, placeIndex, crossings] of file.streets) {
    const place = file.places[placeIndex] ?? '';
    if (placeNamed && !samePlace(place, wanted)) continue;
    const firstMatch = streetMatch(firstWords, street);
    if (!firstMatch) continue;
    for (const [cross, lng, lat, near] of crossings) {
      const secondMatch = streetMatch(secondWords, cross, options.partial);
      if (!secondMatch) continue;
      // A shared link names the third street of the corner it meant; the pair's other corners
      // rank after it.
      const otherCorner =
        options.near && near && streetWords(near).join(' ') !== streetWords(options.near).join(' ');
      matches.push({
        streets: [street, cross],
        place,
        lngLat: [lng, lat],
        ...(near && { near }),
        score: firstMatch.score + secondMatch.score + (otherCorner ? 1 : 0),
        droppedDirections:
          Number(firstMatch.droppedDirection) + Number(secondMatch.droppedDirection),
      });
    }
  }
  return matches.sort(
    (a, b) =>
      a.score - b.score ||
      a.droppedDirections - b.droppedDirections ||
      a.streets[1].localeCompare(b.streets[1]) ||
      a.place.localeCompare(b.place),
  );
};
