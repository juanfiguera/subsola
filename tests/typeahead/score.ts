import { z } from 'zod';

/**
 * Scoring for the type-ahead evaluation (tests/typeahead/eval.ts): what a query expects, whether
 * a row or an Enter result is that, and the summary by category. Kept free of the engine's own
 * normalizing on purpose, so a change to the engine can't also move the yardstick.
 */

export const CATEGORIES = [
  'full_address',
  'address_with_place',
  'bare_street',
  'partial_street',
  'wrong_order',
  'ordinal',
  'abbreviation',
  'typo',
  'landmark',
  'corner',
  'apartment',
  'ambiguous',
  'uncovered',
] as const;

export const CITY_IDS = [
  'nyc',
  'dc',
  'sf',
  'la',
  'sd',
  'sea',
  'den',
  'chi',
  'dal',
  'sj',
  'mia',
] as const;

const oneOrMany = z.union([z.string(), z.array(z.string()).min(1)]);

const expectSchema = z.union([
  z.object({ city: z.literal('uncovered') }).strict(),
  z
    .object({
      city: z.enum(CITY_IDS),
      /** House number as the city files it ("350", "120-55"). */
      number: z.string().optional(),
      /** The street, or any of several (a landmark's frontages, a street's other names). */
      street: oneOrMany.optional(),
      /** Borough or city the row must name, for neighborhoods and to pin a borough. */
      place: z.string().optional(),
      /** Both streets of a corner, either order; each side may list other names. */
      corner: z.tuple([oneOrMany, oneOrMany]).optional(),
      /** For a landmark or neighborhood: Enter is right if it lands within `meters` of here. */
      near: z
        .object({ lngLat: z.tuple([z.number(), z.number()]), meters: z.number().positive() })
        .strict()
        .optional(),
    })
    .strict(),
]);

export const querySchema = z
  .object({
    id: z.string(),
    text: z.string().min(1),
    category: z.enum(CATEGORIES),
    /** The city on the map when typing; absent means a fresh visit, which opens on New York. */
    current: z.enum(CITY_IDS).optional(),
    expect: expectSchema,
    note: z.string().optional(),
  })
  .strict();

export type EvalQuery = z.infer<typeof querySchema>;
export type Expectation = EvalQuery['expect'];
export type Category = (typeof CATEGORIES)[number];

export const querySetSchema = z.array(querySchema).superRefine((queries, context) => {
  const seen = new Set<string>();
  for (const query of queries) {
    if (seen.has(query.id))
      context.addIssue({ code: 'custom', message: `duplicate id ${query.id}` });
    seen.add(query.id);
  }
});

// One spelling per word on both sides, so "West 4th Street", "W 4 ST" and "w fourth st" agree.
const WORDS: Record<string, string> = {
  NORTH: 'N',
  SOUTH: 'S',
  EAST: 'E',
  WEST: 'W',
  NORTHEAST: 'NE',
  NORTHWEST: 'NW',
  SOUTHEAST: 'SE',
  SOUTHWEST: 'SW',
  STREET: 'ST',
  AVENUE: 'AVE',
  AV: 'AVE',
  BOULEVARD: 'BLVD',
  DRIVE: 'DR',
  PLACE: 'PL',
  ROAD: 'RD',
  LANE: 'LN',
  COURT: 'CT',
  TERRACE: 'TER',
  PARKWAY: 'PKWY',
  HIGHWAY: 'HWY',
  EXPRESSWAY: 'EXPY',
  SQUARE: 'SQ',
  CIRCLE: 'CIR',
  PLAZA: 'PLZ',
  // New York files the Grand Concourse as GRAND CONC.
  CONCOURSE: 'CONC',
  // PAD's own alias for Broadway (GeoSearch answers "233 B'WAY").
  BWAY: 'BROADWAY',
  // And for Grand ("851 GD CONCOURSE").
  GD: 'GRAND',
  SAINT: 'ST',
  DOCTOR: 'DR',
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
};

/** A street in one spelling: "West 4th Street" and "W 4 ST" both become "W 4 ST". */
export const canonicalStreet = (street: string): string =>
  street
    .toUpperCase()
    .replace(/['’.]/g, '')
    .replace(/[^A-Z0-9\- ]/g, ' ')
    .split(/\s+/)
    .filter(Boolean)
    // San Francisco pads street numbers ("03RD ST").
    .map(
      (word) => WORDS[word] ?? word.replace(/^(\d+)(ST|ND|RD|TH)$/, '$1').replace(/^0+(?=\d)/, ''),
    )
    .join(' ');

/** "233 BROADWAY" to its number and street; a line without a number is all street. */
export const splitLine = (line: string): { number: string | null; street: string } => {
  const first = line.split(',')[0]!.trim();
  const match = /^(\d[\dA-Z]*(?:-\d+[A-Z]?)?)\s+(.+)$/i.exec(first);
  return match
    ? { number: match[1]!.toUpperCase(), street: canonicalStreet(match[2]!) }
    : { number: null, street: canonicalStreet(first) };
};

const asList = (value: string | string[]) => (Array.isArray(value) ? value : [value]);

const streetIn = (street: string, wanted: string | string[]) =>
  asList(wanted).some((one) => canonicalStreet(one) === street);

const samePlace = (place: string, wanted: string) =>
  canonicalStreet(place).includes(canonicalStreet(wanted));

/** A type-ahead row reduced to what scoring reads. */
export interface ScoredRow {
  city: string;
  line: string;
  place: string;
  /** A corner row's two streets, as the city spells them. */
  corner?: [string, string];
  /** Set by an engine that answers an uncovered place with a row saying so. */
  uncovered?: boolean;
  /**
   * The address a row loads when its line is a name, not an address ("Empire State Building"
   * loads "350 5 AVE"). Picking the row lands there, so it is scored too.
   */
  loads?: string;
  /** The line is a street name alone, so "3 AVE" is Third Avenue, not number 3 on AVE. */
  streetOnly?: boolean;
}

const cornerMatches = (streets: [string, string], wanted: NonNullable<CoveredExpect['corner']>) => {
  const [a, b] = streets.map(canonicalStreet) as [string, string];
  return (
    (streetIn(a, wanted[0]) && streetIn(b, wanted[1])) ||
    (streetIn(a, wanted[1]) && streetIn(b, wanted[0]))
  );
};

type CoveredExpect = Exclude<Expectation, { city: 'uncovered' }>;

/** Whether one row is what the query wanted. Uncovered queries are scored by `hitAt` instead. */
export const rowMatches = (row: ScoredRow, expect: Expectation): boolean => {
  if (expect.city === 'uncovered' || row.uncovered) return false;
  if (row.city !== expect.city) return false;
  if (expect.place && !samePlace(row.place, expect.place)) return false;
  if (expect.corner) return row.corner ? cornerMatches(row.corner, expect.corner) : false;
  if (row.corner) {
    // A corner on the street asked for gets there too, unless one house was asked for.
    if (expect.number) return false;
    if (!expect.street) return true;
    const wanted = expect.street;
    return row.corner.some((street) => streetIn(canonicalStreet(street), wanted));
  }
  const lineMatches = (line: string, streetOnly = false) => {
    const { number, street } = streetOnly
      ? { number: null, street: canonicalStreet(line) }
      : splitLine(line);
    if (expect.number && number !== expect.number.toUpperCase()) return false;
    if (expect.street && !streetIn(street, expect.street)) return false;
    return true;
  };
  return (
    lineMatches(row.line, row.streetOnly) || (row.loads !== undefined && lineMatches(row.loads))
  );
};

/**
 * Whether the top `k` rows hold the answer. For a place Subsola doesn't cover, the right answer
 * is no covered row passed off as one: nothing at all, or a row that says it isn't covered.
 */
export const hitAt = (rows: ScoredRow[], expect: Expectation, k: number): boolean => {
  const top = rows.slice(0, k);
  if (expect.city === 'uncovered') return top.length === 0 || top.some((row) => row.uncovered);
  return top.some((row) => rowMatches(row, expect));
};

/** What pressing Enter on the typed text led to, as main.ts's loadStreet would see it. */
export type EnterOutcome =
  | {
      kind: 'found';
      city: string;
      label: string;
      /** The street the geocoder named, if any ("37 STREET"). */
      street?: string;
      /** The borough ("Manhattan") or city the geocoder put it in. */
      borough?: string;
      lngLat?: [number, number];
      corner?: [string, string];
      /** outsideCoverage flagged it, so the UI shows the coverage miss instead. */
      coverageMiss: boolean;
      /** Whether Enter loaded the top row or searched the typed text. */
      via?: 'row' | 'text';
    }
  | { kind: 'miss'; via?: 'row' | 'text' };

/** Meters between two [lng, lat] points, flat-earth, which is plenty at city scale. */
export const metersBetween = ([lng1, lat1]: [number, number], [lng2, lat2]: [number, number]) =>
  Math.hypot(
    (lng2 - lng1) * Math.cos((((lat1 + lat2) / 2) * Math.PI) / 180) * 111_320,
    (lat2 - lat1) * 110_540,
  );

export const enterLandsRight = (outcome: EnterOutcome, expect: Expectation): boolean => {
  if (expect.city === 'uncovered') return outcome.kind === 'miss' || outcome.coverageMiss;
  if (outcome.kind === 'miss' || outcome.coverageMiss) return false;
  // A landmark often loads as the venue itself ("EMPIRE STATE BUILDING"), so where it landed
  // is the test, not what it was called.
  if (
    expect.near &&
    outcome.lngLat &&
    outcome.city === expect.city &&
    metersBetween(outcome.lngLat, expect.near.lngLat) <= expect.near.meters
  )
    return true;
  // New York's labels say "New York, NY", so the borough comes from the geocoder's own field.
  const place = outcome.borough ?? outcome.label.split(',').slice(1).join(',');
  const asRow: ScoredRow = {
    city: outcome.city,
    line: outcome.label,
    place,
    corner: outcome.corner,
  };
  if (rowMatches(asRow, expect)) return true;
  // Some geocoders label a landmark by name and give the street separately.
  if (!outcome.street || expect.number || expect.corner) return false;
  return rowMatches({ ...asRow, line: outcome.street }, expect);
};

/** One query's result, as the runner writes it. */
export interface QueryResult {
  id: string;
  text: string;
  category: Category;
  city: string;
  hit1: boolean;
  hit5: boolean;
  enter: boolean | null;
  /** Characters typed when the answer first showed in the top 5, or null if it never did. */
  keystrokesToCorrect: number | null;
  length: number;
}

export interface Summary {
  n: number;
  hit1: number;
  hit5: number;
  /** Share of queries where Enter was checked and landed right; null when it wasn't checked. */
  enter: number | null;
  medianKeystrokes: number | null;
  /** Median of keystrokes-to-correct over the query's length, for queries that got there. */
  medianShareTyped: number | null;
}

export const median = (values: number[]): number | null => {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle]! : (sorted[middle - 1]! + sorted[middle]!) / 2;
};

export const percentile = (values: number[], p: number): number | null => {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.floor((p / 100) * sorted.length))]!;
};

export const summarize = (results: QueryResult[]): Summary => {
  const share = (count: number) => (results.length ? count / results.length : 0);
  const entered = results.filter((result) => result.enter !== null);
  const reached = results.filter((result) => result.keystrokesToCorrect !== null);
  return {
    n: results.length,
    hit1: share(results.filter((result) => result.hit1).length),
    hit5: share(results.filter((result) => result.hit5).length),
    enter: entered.length ? entered.filter((result) => result.enter).length / entered.length : null,
    medianKeystrokes: median(reached.map((result) => result.keystrokesToCorrect!)),
    medianShareTyped: median(reached.map((result) => result.keystrokesToCorrect! / result.length)),
  };
};

export const summarizeByCategory = (results: QueryResult[]): Map<Category, Summary> =>
  new Map(
    CATEGORIES.filter((category) => results.some((result) => result.category === category)).map(
      (category) => [category, summarize(results.filter((result) => result.category === category))],
    ),
  );
