import { LONG, NYC_ALIASES, ORDINAL_WORDS, streetWords } from './corners';
import type { StreetList } from './streetList';

/**
 * The search box's matching, over the street lists (src/sources/streetList.ts) and the places
 * list (src/sources/places.ts), all in memory, so it runs on every keystroke with no request.
 * Each typed word is the start of some word in the name, in any order; a house number may come
 * first or last; a city, borough, state or ZIP anywhere narrows where to look rather than
 * naming the street; and only when nothing matches cleanly are small typos forgiven. Pure: no
 * fetching, no regions, so the build, the browser and the tests share it.
 */

/** A street or a place, as the search sees it. */
export interface SearchEntry {
  kind: 'street' | 'place';
  /** The street as the city spells it ("W 4 ST"), or the place's name ("Union Square"). */
  name: string;
  /** The borough or city it's in, or the ZIP its house number is filed under. */
  place: string;
  /** How many addresses the street has; well known streets have more. */
  count: number;
  /** A real house number on the street, or the place's address line ("1560 BROADWAY"). */
  number: string;
  /** Other names it answers to: "6 AVE" for AVE OF THE AMERICAS, "Grand Central" for its terminal. */
  aliases?: string[];
}

/** A city's entries, prepared once so each keystroke only compares words. */
export interface PreparedEntries {
  city: string;
  entries: SearchEntry[];
  /** Each distinct word once, with the spellings it answers to. */
  forms: string[][];
  /** Per entry, the words of its name and of each alias, as indexes into `forms`. */
  wordSets: number[][][];
}

export interface SearchHit extends SearchEntry {
  city: string;
  /** The house number typed with the street, when one was. */
  houseNumber?: string;
  /** Lower is better: 0 when every typed word was a whole word of the name. */
  quality: number;
  /** Whether any typed word needed a typo forgiven. */
  typo: boolean;
  /** Every word of the name was typed (allowing typos): "brodway" is all of BROADWAY. */
  complete: boolean;
}

export interface SearchOptions {
  limit: number;
  /** The city on the map, whose answers come first among equally good ones. */
  current?: string;
  /** The borough (or city) nearest the map, next. */
  nearPlace?: string;
  /** The cities a five digit ZIP belongs to, for "10007" or "Broadway 10007". */
  zipCities?: (zip: string) => string[];
  /**
   * Typos forgiven on top of the usual, from three letters: for the closest rows offered when
   * nothing matched, never for the rows themselves.
   */
  extraTypos?: number;
}

// The same word spelled other ways in city records: "ST" is Street and Saint ("ST MARKS PL"),
// New York files Beach and Fort short.
const MORE_FORMS: Record<string, string[]> = {
  ST: ['SAINT'],
  SAINT: ['ST'],
  STE: ['SAINTE'],
  BCH: ['BEACH'],
  FT: ['FORT'],
  MT: ['MOUNT'],
  BWAY: ['BROADWAY'],
  MLK: ['MARTIN'],
};

const ORDINAL_NAME = new Map(Object.entries(ORDINAL_WORDS).map(([name, n]) => [n, name]));

const ordinalSuffix = (n: number) => {
  const teen = n % 100 >= 11 && n % 100 <= 13;
  return teen ? 'TH' : (['TH', 'ST', 'ND', 'RD'][n % 10] ?? 'TH');
};

/** The spellings a city's word answers to: itself, its long forms, and a number's ordinals. */
export const wordForms = (word: string): string[] => {
  const forms = [word, ...(LONG[word] ?? []), ...(MORE_FORMS[word] ?? [])];
  if (/^\d+$/.test(word)) {
    forms.push(`${word}${ordinalSuffix(Number(word))}`);
    const name = ORDINAL_NAME.get(word);
    if (name) forms.push(name);
  }
  return [...new Set(forms)];
};

/** Splits names into words once per list; kept for the life of the list. */
export const prepareEntries = (city: string, entries: SearchEntry[]): PreparedEntries => {
  const ids = new Map<string, number>();
  const forms: string[][] = [];
  const idOf = (word: string) => {
    let id = ids.get(word);
    if (id === undefined) {
      id = forms.length;
      ids.set(word, id);
      forms.push(wordForms(word));
    }
    return id;
  };
  const wordSets = entries.map((entry) =>
    [entry.name, ...(entry.aliases ?? [])].map((name) => streetWords(name).map(idOf)),
  );
  return { city, entries, forms, wordSets };
};

// New York's avenues by the other names people call them (src/sources/corners.ts), turned around:
// AVE OF THE AMERICAS answers to "6th Ave".
const NYC_ALSO_CALLED = new Map<string, string[]>();
for (const [called, names] of Object.entries(NYC_ALIASES))
  for (const name of names)
    NYC_ALSO_CALLED.set(name, [...(NYC_ALSO_CALLED.get(name) ?? []), called]);

const prepared = new WeakMap<StreetList, PreparedEntries>();

/** A city's street list as entries, prepared once per list. */
export const prepareStreetList = (city: string, list: StreetList): PreparedEntries => {
  let ready = prepared.get(list);
  if (!ready) {
    ready = prepareEntries(
      city,
      list.streets.map(([name, placeIndex, count, number]) => {
        const aliases =
          city === 'nyc' ? NYC_ALSO_CALLED.get(streetWords(name).join(' ')) : undefined;
        return {
          kind: 'street' as const,
          name,
          place: list.places[placeIndex] ?? '',
          count,
          number,
          ...(aliases && { aliases }),
        };
      }),
    );
    prepared.set(list, ready);
  }
  return ready;
};

// What people type after an address that isn't part of it: "apt 4", "#4", "unit 2B", "fl 3".
const UNIT =
  /(?:\b(?:apt|apartment|unit|suite|ste|fl|floor|rm|room)\b\.?\s*#?\s*[a-z]?\d[\w-]*|#\s*[\w-]+)/gi;

const HOUSE_NUMBER = /^(\d+[A-Z]?|\d+-\d+[A-Z]?)$/;

// Words that name where rather than which street, by city id. A borough narrows New York to it.
const PLACE_WORDS: { words: string[]; cities: string[]; place?: string }[] = [
  { words: ['NEW', 'YORK'], cities: ['nyc'] },
  { words: ['NYC'], cities: ['nyc'] },
  { words: ['NY'], cities: ['nyc'] },
  { words: ['MANHATTAN'], cities: ['nyc'], place: 'Manhattan' },
  { words: ['BROOKLYN'], cities: ['nyc'], place: 'Brooklyn' },
  { words: ['QUEENS'], cities: ['nyc'], place: 'Queens' },
  { words: ['THE', 'BRONX'], cities: ['nyc'], place: 'Bronx' },
  { words: ['BRONX'], cities: ['nyc'], place: 'Bronx' },
  { words: ['STATEN', 'ISLAND'], cities: ['nyc'], place: 'Staten Island' },
  { words: ['WASHINGTON'], cities: ['dc'] },
  { words: ['DC'], cities: ['dc'] },
  { words: ['SAN', 'FRANCISCO'], cities: ['sf'] },
  { words: ['SF'], cities: ['sf'] },
  { words: ['LOS', 'ANGELES'], cities: ['la'] },
  { words: ['LA'], cities: ['la'] },
  { words: ['SAN', 'DIEGO'], cities: ['sd'] },
  { words: ['SEATTLE'], cities: ['sea'] },
  { words: ['WA'], cities: ['sea'] },
  { words: ['DENVER'], cities: ['den'] },
  { words: ['CO'], cities: ['den'] },
  { words: ['CHICAGO'], cities: ['chi'] },
  { words: ['IL'], cities: ['chi'] },
  { words: ['DALLAS'], cities: ['dal'] },
  { words: ['TX'], cities: ['dal'] },
  { words: ['SAN', 'JOSE'], cities: ['sj'] },
  { words: ['MIAMI'], cities: ['mia'] },
  { words: ['FL'], cities: ['mia'] },
  { words: ['CA'], cities: ['sf', 'la', 'sd', 'sj'] },
  { words: ['USA'], cities: [] },
];

interface Token {
  /** In capitals as typed: "233", "5TH", "BROA". */
  raw: string;
  /** In the shared spelling (streetWords): "5", "W", "BROA". */
  word: string;
  /** The last word, still being typed. */
  partial: boolean;
}

/** Where a reading looks: some cities, and maybe one borough. Null cities: anywhere. */
interface PlaceFilter {
  cities: Set<string> | null;
  place?: string;
}

interface PlaceSpan {
  start: number;
  end: number;
  filter: PlaceFilter;
}

const tokenize = (text: string, partialLast: boolean): Token[] => {
  const raws = text
    .toUpperCase()
    .replace(/'/g, '')
    .split(/[^A-Z0-9-]+/)
    .filter(Boolean)
    .flatMap((raw) => (HOUSE_NUMBER.test(raw) ? [raw] : raw.split('-').filter(Boolean)));
  return raws.map((raw, i) => {
    const partial = partialLast && i === raws.length - 1;
    return { raw, word: HOUSE_NUMBER.test(raw) ? raw : streetWords(raw, partial)[0]!, partial };
  });
};

const intersect = (a: PlaceFilter, b: PlaceFilter): PlaceFilter | null => {
  const cities =
    a.cities && b.cities
      ? new Set([...a.cities].filter((city) => b.cities!.has(city)))
      : (a.cities ?? b.cities);
  if (cities && !cities.size) return null;
  if (a.place && b.place && a.place !== b.place) return null;
  const place = a.place ?? b.place;
  return { cities, ...(place && { place }) };
};

const STREET_TYPES = new Set([
  'ST',
  'AVE',
  'BLVD',
  'RD',
  'PL',
  'DR',
  'LN',
  'CT',
  'TER',
  'PKWY',
  'HWY',
  'SQ',
  'CIR',
  'PLZ',
  'WAY',
  'EXPY',
  'CONC',
]);

/** The places named in the words, in order, none overlapping: "the bronx" is one. */
const placeSpans = (tokens: Token[], zipCities?: (zip: string) => string[]): PlaceSpan[] => {
  const spans: PlaceSpan[] = [];
  for (let i = 0; i < tokens.length;) {
    // Five digits are a ZIP even while typing: no city's house numbers run to six.
    const zip = /^\d{5}$/.test(tokens[i]!.raw) ? zipCities?.(tokens[i]!.raw) : undefined;
    if (zip?.length) {
      spans.push({ start: i, end: i + 1, filter: { cities: new Set(zip) } });
      i += 1;
      continue;
    }
    const found = PLACE_WORDS.find(({ words }) =>
      words.every((word, j) => tokens[i + j]?.raw === word),
    );
    // A place name before a street type is the street's own name: "E Washington St" in Chicago,
    // "Queens Blvd", "Brooklyn Ave".
    const typeAfter = found && STREET_TYPES.has(tokens[i + found.words.length]?.word ?? '');
    if (found && !typeAfter) {
      spans.push({
        start: i,
        end: i + found.words.length,
        filter: {
          cities: found.cities.length ? new Set(found.cities) : null,
          ...(found.place && { place: found.place }),
        },
      });
      i += found.words.length;
    } else i += 1;
  }
  return spans;
};

/** One way to read the typed words: which name the street, and which number or place. */
interface Reading {
  street: number[];
  /** How many typed words it reads as a place. */
  placeWords: number;
  houseNumber?: string;
  filter: PlaceFilter;
}

const readingsOf = (
  tokens: Token[],
  commaFilter: PlaceFilter,
  zipCities?: (zip: string) => string[],
): Reading[] => {
  const spans = placeSpans(tokens, zipCities);
  const readings: Reading[] = [];
  for (const usePlaces of spans.length ? [false, true] : [false]) {
    let filter: PlaceFilter | null = commaFilter;
    const taken = new Set<number>();
    let placeWords = 0;
    if (usePlaces)
      for (const span of spans) {
        filter = filter && intersect(filter, span.filter);
        for (let i = span.start; i < span.end; i++) taken.add(i);
        placeWords += span.end - span.start;
      }
    if (!filter) continue;
    const left = tokens.map((_, i) => i).filter((i) => !taken.has(i));
    const numberAt = [-1];
    const first = left[0];
    const last = left.at(-1);
    if (first !== undefined && HOUSE_NUMBER.test(tokens[first]!.raw)) numberAt.push(first);
    if (last !== undefined && last !== first && HOUSE_NUMBER.test(tokens[last]!.raw))
      numberAt.push(last);
    for (const at of numberAt) {
      const street = left.filter((i) => i !== at);
      if (!street.length) continue;
      readings.push({
        street,
        placeWords,
        ...(at >= 0 && { houseNumber: tokens[at]!.raw }),
        filter,
      });
    }
  }
  return readings;
};

/** Optimal string alignment distance, giving up past `max`: a swap of two letters is one edit. */
export const editDistance = (a: string, b: string, max: number): number => {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let previous2: number[] = [];
  let previous = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const row = [i];
    let best = i;
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      let value = Math.min(previous[j]! + 1, row[j - 1]! + 1, previous[j - 1]! + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1])
        value = Math.min(value, previous2[j - 2]! + 1);
      row.push(value);
      best = Math.min(best, value);
    }
    if (best > max) return max + 1;
    previous2 = previous;
    previous = row;
  }
  return previous[b.length]!;
};

/** Algolia's defaults: one typo from four letters, two from eight. */
const typosAllowed = (word: string) => (word.length >= 8 ? 2 : word.length >= 4 ? 1 : 0);

const NO_MATCH = 255;
const EXACT = 0;
const PREFIX = 1;
const TYPO = 2;

/**
 * How well one typed word fits each distinct word of a city: exact, the start of it, or (with
 * `typos`) the start of it but for a typo or two, the first letter always right. A typed number
 * never forgives a typo: 34 isn't 35.
 */
const wordQualities = (token: Token, forms: string[][], typos: boolean, extra = 0): Uint8Array => {
  const out = new Uint8Array(forms.length).fill(NO_MATCH);
  const typed = token.word;
  const letters = /^[A-Z]+$/.test(typed);
  const allowed = typos && letters ? typosAllowed(typed) + (typed.length >= 3 ? extra : 0) : 0;
  // A finished number is the whole number: "w 4th st" names 4th Street, never 47th. Finished
  // words of letters may still be a start ("Lex Ave"), since people shorten names the city spells out.
  const startsCount = token.partial || letters;
  for (let id = 0; id < forms.length; id++) {
    const spellings = forms[id]!;
    let best = NO_MATCH;
    for (const form of spellings) {
      if (form === typed) {
        best = EXACT;
        break;
      }
      if (startsCount && form.startsWith(typed)) best = Math.min(best, PREFIX);
    }
    if (best === NO_MATCH && allowed)
      for (const form of spellings) {
        if (form[0] !== typed[0]) continue;
        // Against the word's start, a letter shorter or longer, since the typo may be a letter
        // dropped or doubled ("brodway", "broaadway").
        for (let length = typed.length - allowed; length <= typed.length + allowed; length++) {
          if (length < 1 || length > form.length) continue;
          const edits = editDistance(typed, form.slice(0, length), allowed);
          if (edits <= allowed) best = Math.min(best, TYPO + edits);
        }
      }
    out[id] = best;
  }
  return out;
};

/** A candidate's standing under one reading; the entry itself is looked up only for the winners. */
interface Ranked {
  source: number;
  entry: number;
  /** How many typed words named the street: more beats any quality. */
  streetWords: number;
  /** How many named a place that this entry is in. */
  placeWords: number;
  quality: number;
  typo: boolean;
  /** Every word of the name was typed: "Broadway" is BROADWAY before E BROADWAY. */
  complete: boolean;
  houseNumber?: string;
}

const ranker = (sources: PreparedEntries[], options: SearchOptions) => {
  const entryOf = (hit: Ranked) => sources[hit.source]!.entries[hit.entry]!;
  const cityOf = (hit: Ranked) => sources[hit.source]!.city;
  return (a: Ranked, b: Ranked): number => {
    const first =
      b.streetWords - a.streetWords || b.placeWords - a.placeWords || a.quality - b.quality;
    if (first) return first;
    const x = entryOf(a);
    const y = entryOf(b);
    return (
      Number(cityOf(b) === options.current) - Number(cityOf(a) === options.current) ||
      Number(b.complete) - Number(a.complete) ||
      Number(y.place === options.nearPlace) - Number(x.place === options.nearPlace) ||
      y.count - x.count ||
      x.name.length - y.name.length ||
      x.name.localeCompare(y.name) ||
      x.place.localeCompare(y.place)
    );
  };
};

/** How well one reading names one set of words, or null when some typed word fits none. */
const fit = (
  reading: Reading,
  qualities: Map<number, Uint8Array>,
  ids: number[],
): { quality: number; typo: boolean; complete: boolean } | null => {
  let quality = 0;
  let typo = false;
  // Each typed word takes its best word of the name not already taken.
  let used = 0;
  for (const i of reading.street) {
    const q = qualities.get(i)!;
    let pick = -1;
    let pickQuality = NO_MATCH;
    for (let w = 0; w < ids.length; w++) {
      if (used & (1 << w)) continue;
      const value = q[ids[w]!]!;
      if (value < pickQuality) {
        pickQuality = value;
        pick = w;
      }
    }
    if (pick < 0) return null;
    used |= 1 << pick;
    quality += pickQuality;
    if (pickQuality >= TYPO) typo = true;
  }
  return { quality, typo, complete: used === (1 << ids.length) - 1 };
};

const searchOnce = (
  tokens: Token[],
  readings: Reading[],
  sources: PreparedEntries[],
  options: SearchOptions,
  typos: boolean,
): Ranked[] => {
  const compare = ranker(sources, options);
  // The best `limit` so far, best first; anything worse than the last is passed over.
  const top: Ranked[] = [];
  const offer = (hit: Ranked) => {
    if (top.length === options.limit && compare(hit, top.at(-1)!) >= 0) return;
    let at = top.length;
    while (at > 0 && compare(hit, top[at - 1]!) < 0) at--;
    top.splice(at, 0, hit);
    if (top.length > options.limit) top.pop();
  };
  sources.forEach((source, s) => {
    const readable = readings.filter(
      (reading) => !reading.filter.cities || reading.filter.cities.has(source.city),
    );
    if (!readable.length) return;
    const qualities = new Map<number, Uint8Array>();
    for (const reading of readable)
      for (const i of reading.street)
        if (!qualities.has(i))
          qualities.set(
            i,
            wordQualities(tokens[i]!, source.forms, typos, typos ? options.extraTypos : 0),
          );
    for (let e = 0; e < source.entries.length; e++) {
      const entry = source.entries[e]!;
      let best: Ranked | null = null;
      for (const reading of readable) {
        if (reading.filter.place && reading.filter.place !== entry.place) continue;
        if (reading.houseNumber && entry.kind === 'place') continue;
        for (const ids of source.wordSets[e]!) {
          const found = fit(reading, qualities, ids);
          if (!found) continue;
          const hit: Ranked = {
            source: s,
            entry: e,
            streetWords: reading.street.length,
            placeWords: reading.placeWords,
            ...found,
            ...(reading.houseNumber && { houseNumber: reading.houseNumber }),
          };
          if (!best || compare(hit, best) < 0) best = hit;
        }
      }
      if (best) offer(best);
    }
  });
  return top;
};

/** Reads the typed text: the street part before a comma, and what the part after names. */
const parse = (text: string, zipCities?: (zip: string) => string[]) => {
  const stripped = text.replace(UNIT, ' ');
  const comma = stripped.indexOf(',');
  const streetPart = comma >= 0 ? stripped.slice(0, comma) : stripped;
  const tokens = tokenize(streetPart, comma < 0 && !/\s$/.test(streetPart));
  let commaFilter: PlaceFilter = { cities: null };
  if (comma >= 0) {
    for (const span of placeSpans(tokenize(stripped.slice(comma + 1), false), zipCities))
      commaFilter = intersect(commaFilter, span.filter) ?? commaFilter;
  }
  return { tokens, readings: readingsOf(tokens, commaFilter, zipCities) };
};

/** The cities the typed text names (after a comma or among its words), for warming their lists. */
export const citiesNamed = (text: string, zipCities?: (zip: string) => string[]): string[] => {
  const { readings } = parse(text, zipCities);
  const named = new Set<string>();
  for (const reading of readings) for (const city of reading.filter.cities ?? []) named.add(city);
  return [...named];
};

/**
 * The streets and places that answer what's typed, best first: more of the typed words naming
 * the street, then whole words over starts of words over typos, then the city on the map, the
 * borough nearest it, the street with more addresses, and the shorter name. One row per street
 * and place.
 */
export const searchStreets = (
  text: string,
  sources: PreparedEntries[],
  options: SearchOptions,
): SearchHit[] => {
  const { tokens, readings } = parse(text, options.zipCities);
  if (!readings.length || options.limit <= 0) return [];
  let hits = options.extraTypos ? [] : searchOnce(tokens, readings, sources, options, false);
  if (!hits.length) hits = searchOnce(tokens, readings, sources, options, true);
  return hits.map(({ source, entry, quality, typo, complete, houseNumber }) => ({
    ...sources[source]!.entries[entry]!,
    city: sources[source]!.city,
    ...(houseNumber && { houseNumber }),
    quality,
    typo,
    complete,
  }));
};
