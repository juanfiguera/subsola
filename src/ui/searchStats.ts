/**
 * What the search box reports about itself, made so no part of what was typed can leave the
 * page: a miss is described by booleans and small counts, and speed by a coarse bucket. See
 * docs/analytics.md, `search_miss_shape` and `suggest_latency`.
 */

/** The shape of a search that found nothing, for `search_miss_shape`. */
export interface MissShape {
  starts_with_digit: boolean;
  has_comma: boolean;
  has_zip: boolean;
  /** Words typed, 6 meaning six or more. */
  words: number;
  names_city: boolean;
  names_borough: boolean;
  names_state: boolean;
  instant_rows: boolean;
  typo_rows: boolean;
}

const MAX_WORDS = 6;

// The covered cities as people write them; "Washington" alone is also a state and a street name,
// so it counts only as "Washington DC" or "DC".
// Kept in step with src/regions.ts by a test.
const CITY_NAMES = [
  'new york',
  'nyc',
  'washington dc',
  'washington d c',
  'dc',
  'san francisco',
  'los angeles',
  'san diego',
  'seattle',
  'denver',
  'chicago',
  'dallas',
  'san jose',
  'miami',
];

const BOROUGHS = ['manhattan', 'brooklyn', 'queens', 'bronx', 'staten island'];

const STATE_NAMES = [
  'alabama',
  'alaska',
  'arizona',
  'arkansas',
  'california',
  'colorado',
  'connecticut',
  'delaware',
  'florida',
  'georgia',
  'hawaii',
  'idaho',
  'illinois',
  'indiana',
  'iowa',
  'kansas',
  'kentucky',
  'louisiana',
  'maine',
  'maryland',
  'massachusetts',
  'michigan',
  'minnesota',
  'mississippi',
  'missouri',
  'montana',
  'nebraska',
  'nevada',
  'new hampshire',
  'new jersey',
  'new mexico',
  'north carolina',
  'north dakota',
  'ohio',
  'oklahoma',
  'oregon',
  'pennsylvania',
  'rhode island',
  'south carolina',
  'south dakota',
  'tennessee',
  'texas',
  'utah',
  'vermont',
  'virginia',
  'washington state',
  'west virginia',
  'wisconsin',
  'wyoming',
];

// Two letter codes, counted only after a comma or as the last word: "in", "or" and "me" are
// words too.
const STATE_CODES = new Set(
  'al ak az ar ca co ct de fl ga hi id il in ia ks ky la me md ma mi mn ms mo mt ne nv nh nj nm ny nc nd oh ok or pa ri sc sd tn tx ut vt va wa wv wi wy'.split(
    ' ',
  ),
);

/** Lowercase words with punctuation as spaces, padded so a name matches only whole words. */
const wordsOf = (text: string) =>
  ` ${text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()} `;

const namesAny = (padded: string, names: string[]) =>
  names.some((name) => padded.includes(` ${name} `));

const namesStateCode = (text: string) => {
  const words = wordsOf(text).trim().split(' ');
  const last = words.at(-1) ?? '';
  const comma = text.indexOf(',');
  const afterComma =
    comma >= 0
      ? wordsOf(text.slice(comma + 1))
          .trim()
          .split(' ')
      : [];
  return [last, ...afterComma].some((word) => STATE_CODES.has(word));
};

/**
 * Describes a missed search without keeping any of it. `instantRows` is whether the in-memory
 * path had rows for this text, `typoRows` whether typo matching found any.
 */
export const missShape = (
  text: string,
  { instantRows, typoRows }: { instantRows: boolean; typoRows: boolean },
): MissShape => {
  const padded = wordsOf(text);
  const words = padded.trim() ? padded.trim().split(' ').length : 0;
  return {
    starts_with_digit: /^\s*\d/.test(text),
    has_comma: text.includes(','),
    has_zip: /(^|\D)\d{5}(\D|$)/.test(text),
    words: Math.min(words, MAX_WORDS),
    names_city: namesAny(padded, CITY_NAMES),
    names_borough: namesAny(padded, BOROUGHS),
    names_state: namesAny(padded, STATE_NAMES) || namesStateCode(text),
    instant_rows: instantRows,
    typo_rows: typoRows,
  };
};

/** Keystroke to rows on screen, in the buckets `suggest_latency` reports. */
export type LatencyBucket = '<16' | '<50' | '<100' | '<300' | '<1000' | 'more';

export const latencyBucket = (ms: number): LatencyBucket => {
  if (ms < 16) return '<16';
  if (ms < 50) return '<50';
  if (ms < 100) return '<100';
  if (ms < 300) return '<300';
  if (ms < 1000) return '<1000';
  return 'more';
};

/** One session in ten reports its type-ahead speed; plenty to see a pattern, little traffic. */
export const LATENCY_SAMPLE = 0.1;

export const sampledSession = (random: () => number = Math.random) => random() < LATENCY_SAMPLE;
