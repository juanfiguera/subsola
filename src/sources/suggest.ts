import { NYC, REGIONS, type Region } from '../regions';
import type { AddressIndex, IndexedLine } from './addressIndex';
import { cornerAddress, cornerName, searchCorners, type FoundCorner } from './cornerSearch';
import { looksLikeCorner } from './corners';
import type { AddressSuggestion } from './geocode';
import { KNOWN_PLACES, nearestBorough } from './places';
import {
  citiesNamed,
  prepareEntries,
  prepareStreetList,
  searchStreets,
  type PreparedEntries,
  type SearchHit,
} from './streetSearch';
import { uniqueBy } from './suggestQuery';

/** What a row is, for its icon. Every kind loads through `query` but a corner, which has `corner`. */
export type SuggestionKind = 'address' | 'street' | 'corner' | 'place';

/** A row of the search box's type-ahead and the city whose lookup gave it. */
export interface CitySuggestion extends AddressSuggestion {
  region: Region;
  /** Unset on rows from before there were kinds, which are addresses. */
  kind?: SuggestionKind;
  /** Set for a corner, which loads from the index alone, with no geocoder to ask. */
  corner?: FoundCorner;
  /** Other corners named as well, to keep on offer once this one loads. */
  cornerChoices?: FoundCorner[];
  /**
   * Every typed word was a whole word or the start of one in the row, with no typo forgiven, so
   * Enter can take the row without it being highlighted. Unset on a city's own lookup's rows.
   */
  confident?: boolean;
  /** A typo was forgiven to find it. */
  typo?: boolean;
  /** From the person's recent searches (src/ui/recentSearches.ts), not from what was typed. */
  recent?: boolean;
}

/** Rows shown under the search box at most. */
export const SUGGESTION_LIMIT = 6;

// New York's region names no words of its own (geocodeAnywhere tries it first anyway), so the
// type-ahead keeps its own: the city and its boroughs, and its ZIPs (100xx to 104xx, 110xx to
// 116xx).
const SAYS_NEW_YORK =
  /new york|\bnyc\b|manhattan|brooklyn|queens|bronx|staten island|\b1(0[0-4]|1[0-6])\d\d\b/i;

const says = (region: Region) => (region === NYC ? SAYS_NEW_YORK : region.says);

/**
 * Which cities' lookups to ask for what's typed so far. Asking all ten on every keystroke would
 * send a half-typed address to servers that can't know it and multiply the load on public
 * services, so at most two are asked:
 *
 * - After a comma, the text names its city (", Dallas", ", DC 20004"): only the cities it names.
 * - Otherwise the city on the map, since that's where most people search next, and New York,
 *   which gets most visits. A city named without a comma ("800 F St NW") takes New York's place:
 *   its words could also be a street ("233 Washington St"), so the city on the map stays in.
 *
 * The house number is set aside first, so "20012 ..." isn't read as DC's ZIP.
 */
/** The cities named after a comma (", Dallas", ", DC 20004"), if any. */
const namedAfterComma = (text: string): Region[] => {
  const comma = text.indexOf(',');
  if (comma < 0) return [];
  const place = text.slice(comma + 1);
  return REGIONS.filter((region) => says(region)?.test(place));
};

export const citiesToAsk = (text: string, current: Region | null): Region[] => {
  const here = current ?? NYC;
  const named = namedAfterComma(text);
  if (named.length) return named.slice(0, 2);
  const street = text.replace(/^\s*\d[\d-]*[A-Z]?\s+/i, '');
  const inStreet = REGIONS.find((region) => region !== here && says(region)?.test(street));
  return [...new Set([here, inStreet ?? NYC])];
};

/**
 * Each city's rows in turn, up to `limit`: every city gets its share first, so the city on the map
 * can't crowd out New York's one good match, and spare places go to whoever has more.
 */
export const mergeSuggestions = (lists: CitySuggestion[][], limit: number): CitySuggestion[] => {
  const share = Math.floor(limit / Math.max(lists.length, 1));
  const taken = lists.map((list) => Math.min(list.length, share));
  let spare = limit - taken.reduce((sum, count) => sum + count, 0);
  lists.forEach((list, i) => {
    const more = Math.min(list.length - taken[i]!, spare);
    taken[i]! += more;
    spare -= more;
  });
  return lists.flatMap((list, i) => list.slice(0, taken[i]));
};

/**
 * What's typed before the first comma. The rest names the city, which has already picked whose
 * lookup to ask, and LA's and King County's suggest find nothing for a half-typed street with
 * the city after it ("200 N Spr, Los Angeles"), though they find the street alone.
 */
export const streetPart = (text: string) => {
  const comma = text.indexOf(',');
  return comma >= 0 ? text.slice(0, comma).trim() : text;
};

// Cities whose geocoder needs the place the index filed an address under: New York's borough,
// since "233 Broadway" alone could be Brooklyn's, and the ZIP for LA's and San Diego's locators,
// which find nothing for a bare street line. The rest read the line back as typed.
const PLACE_IN_QUERY = new Set(['nyc', 'la', 'sd']);

/** What to hand the city's geocoder for an address from the index. */
export const indexQuery = (region: Region, line: string, place: string) =>
  PLACE_IN_QUERY.has(region.id) && place ? `${line}, ${place}` : line;

// The address files are cut by the start of the address, so they answer only text that starts
// with a house number.
const STARTS_WITH_NUMBER = /^\s*\d/;

const failed = (what: string, error: unknown, signal?: AbortSignal) => {
  if (!signal?.aborted)
    console.info(
      `[subsola] ${what} suggestions failed: ${error instanceof Error ? error.name : 'error'}`,
    );
};

/** Corner rows from the index, in every city, the chosen ones first. */
const cornerRows = async (
  text: string,
  asked: Region[],
  index: AddressIndex,
  limit: number,
  near: [number, number] | undefined,
  signal: AbortSignal | undefined,
): Promise<CitySuggestion[]> => {
  const named = namedAfterComma(text);
  const regions = named.length ? named : [...new Set([...asked, ...REGIONS])];
  try {
    const corners = await searchCorners(index, text, regions, { partial: true, near });
    return corners.slice(0, limit).map((corner) => ({
      kind: 'corner',
      line: cornerName(corner),
      place: corner.place,
      query: cornerAddress(corner).label,
      region: corner.region,
      corner,
    }));
  } catch (error) {
    failed('corner', error, signal);
    return [];
  }
};

/** The suggest path for an index without street lists: an older deploy, or a test's stand-in. */
const suggestWithoutStreets = async (
  text: string,
  asked: Region[],
  signal: AbortSignal | undefined,
  limit: number,
  index: AddressIndex | undefined,
): Promise<CitySuggestion[]> => {
  const street = streetPart(text);
  const indexed = index && STARTS_WITH_NUMBER.test(street);
  // Searching the index sends nothing anywhere, so a street address is looked for in every city,
  // the chosen ones first: "233 S Wacker" finds Chicago from the New York map. A city named after
  // a comma still narrows it to that city.
  const regions =
    indexed && !namedAfterComma(text).length ? [...new Set([...asked, ...REGIONS])] : asked;
  const lists = await Promise.all(
    regions.map(async (region): Promise<CitySuggestion[]> => {
      try {
        const fromIndex = indexed ? await index.lookup(region.id, street, limit) : null;
        if (fromIndex)
          return fromIndex.map((row) => ({
            ...row,
            kind: 'address',
            query: indexQuery(region, row.line, row.place),
            region,
            // The index answers only addresses that start with what was typed.
            confident: true,
          }));
        // Only the chosen cities' own lookups are asked; the rest are reached through the index.
        if (!asked.includes(region)) return [];
        const rows = await region.suggest(street, limit, signal);
        return rows.map((row) => ({ ...row, kind: 'address', region }));
      } catch (error) {
        failed(region.short, error, signal);
        return [];
      }
    }),
  );
  return mergeSuggestions(lists, limit);
};

const REGION_BY_ID = new Map(REGIONS.map((region) => [region.id as string, region]));

/** The cities a five digit ZIP is in, by the same patterns that pick whose lookup to ask. */
const zipCities = (zip: string) =>
  REGIONS.filter((region) => says(region)?.test(zip)).map((region) => region.id);

// Places outrank streets that match them as well: "Wall Street" the place before WALL ST, since
// someone who typed a place's whole name most likely meant it.
const PLACE_WEIGHT = 1_000_000;

let placeSources: PreparedEntries[] | null = null;
const knownPlaces = () =>
  (placeSources ??= REGIONS.map((region) =>
    prepareEntries(
      region.id,
      KNOWN_PLACES.filter((place) => place.city === region.id).map((place) => ({
        kind: 'place',
        name: place.name,
        place: place.place,
        count: PLACE_WEIGHT,
        number: place.query,
        ...(place.aliases && { aliases: place.aliases }),
      })),
    ),
  ));

/** Whether the index has street lists to search; an older one or a test's stand-in may not. */
const searchable = (
  index: AddressIndex | undefined,
): index is AddressIndex & Required<Pick<AddressIndex, 'warm' | 'streetsLoaded' | 'streetList'>> =>
  !!index?.warm && !!index.streetsLoaded && !!index.streetList;

/** The streets and places that answer `text` in every city whose list is in memory. */
const searchLocal = (
  text: string,
  here: Region,
  index: AddressIndex & Required<Pick<AddressIndex, 'streetList'>>,
  limit: number,
  near: [number, number] | undefined,
  extraTypos = 0,
): SearchHit[] => {
  const lists = REGIONS.flatMap((region) => {
    const list = index.streetList(region.id);
    return list ? [prepareStreetList(region.id, list)] : [];
  });
  return searchStreets(text, [...lists, ...knownPlaces()], {
    limit,
    current: here.id,
    // Only New York's streets are filed by borough; elsewhere the city in view already decides.
    ...(here === NYC && near && { nearPlace: nearestBorough(near) }),
    zipCities,
    ...(extraTypos && { extraTypos }),
  });
};

/** A row for a hit: a place, a confirmed address, or the street, which loads at a real number. */
const hitRow = (hit: SearchHit, found: IndexedLine | null | undefined): CitySuggestion => {
  const region = REGION_BY_ID.get(hit.city)!;
  const match = hit.typo ? { confident: false, typo: true } : { confident: true };
  if (hit.kind === 'place')
    return { kind: 'place', line: hit.name, place: hit.place, query: hit.number, region, ...match };
  if (found)
    return {
      kind: 'address',
      line: found.line,
      place: found.place,
      query: indexQuery(region, found.line, found.place),
      region,
      ...match,
    };
  return {
    kind: 'street',
    line: hit.name,
    place: hit.place,
    query: indexQuery(region, `${hit.number} ${hit.name}`, hit.place),
    region,
    ...match,
  };
};

const rowKey = (row: CitySuggestion) => `${row.region.id}|${row.kind}|${row.line}|${row.place}`;

/** Confirmed addresses before streets the typed number isn't known on, each row once. */
const confirmedFirst = (rows: CitySuggestion[]) =>
  uniqueBy(
    [
      ...rows.filter((row) => row.kind !== 'street'),
      ...rows.filter((row) => row.kind === 'street'),
    ],
    rowKey,
  );

/** The rows hits make from memory alone, an address only where its file is already loaded. */
const instantRows = (hits: SearchHit[], index: AddressIndex) =>
  confirmedFirst(
    hits.map((hit) =>
      hitRow(
        hit,
        hit.houseNumber && hit.kind === 'street'
          ? index.addressNow?.(hit.city, hit.houseNumber, hit.name, hit.place)
          : undefined,
      ),
    ),
  );

/**
 * Suggestions from memory alone, for the keystroke just typed: synchronous, no request. Null
 * when what it needs isn't loaded yet (the street list of the city on the map, or of a city the
 * text names), or for a corner, which needs its file; the caller then waits for
 * suggestAddresses, which it should run anyway, since that confirms house numbers and asks a
 * city's own lookup when nothing local answers. A street typed with a house number comes back
 * as the street until its address file has been loaded once.
 */
export const suggestInstant = (
  text: string,
  current: Region | null,
  index: AddressIndex | null | undefined,
  limit: number = SUGGESTION_LIMIT,
  near?: [number, number],
): CitySuggestion[] | null => {
  if (!index || !searchable(index)) return null;
  if (!text.trim()) return [];
  if (looksLikeCorner(text)) return null;
  const here = current ?? NYC;
  const needed = [here.id, ...citiesNamed(text, zipCities)];
  if (!needed.every((city) => index.streetsLoaded(city))) return null;
  return instantRows(searchLocal(text, here, index, limit, near), index).slice(0, limit);
};

/**
 * The nearest streets and places to text that matched nothing, forgiving one typo more than the
 * rows do, for the search box's miss message. From memory only, so empty until the lists load.
 */
export const suggestClosest = (
  text: string,
  current: Region | null,
  index: AddressIndex | null | undefined,
  limit = 3,
): CitySuggestion[] => {
  if (!index || !searchable(index) || !text.trim() || looksLikeCorner(text)) return [];
  const hits = searchLocal(text, current ?? NYC, index, limit, undefined, 1);
  return confirmedFirst(hits.map((hit) => ({ ...hitRow(hit, null), confident: false })));
};

/**
 * Suggestions for what's typed so far. Corners and street addresses come from Subsola's own
 * index, and streets and places from the street lists and the places list, all searched in the
 * browser, so nothing typed leaves the page. A city's own lookup is asked only for the cities
 * `citiesToAsk` picks, and only when nothing local answers or the city has no index tonight. A
 * city that fails just has no rows: type-ahead is a help, never in the way. What was typed is
 * never logged.
 */
export const suggestAddresses = async (
  text: string,
  current: Region | null,
  signal?: AbortSignal,
  limit: number = SUGGESTION_LIMIT,
  index?: AddressIndex,
  /** Where the map is looking, so equally good corners and streets come nearest first. */
  near?: [number, number],
): Promise<CitySuggestion[]> => {
  const asked = citiesToAsk(text, current);
  // A corner ("9th Ave & 35", "Broadway at Can") comes from the index too, in every city, the
  // chosen ones first. Nothing that looks like a corner goes to the cities' address lookups,
  // which answer a corner with the nearest-sounding street address somewhere else.
  if (index && looksLikeCorner(text)) return cornerRows(text, asked, index, limit, near, signal);
  if (!searchable(index)) return suggestWithoutStreets(text, asked, signal, limit, index);

  const here = current ?? NYC;
  const named = citiesNamed(text, zipCities);
  await index.warm([...new Set([...asked.map((region) => region.id), here.id, ...named])]);
  if (signal?.aborted) return [];

  const hits = searchLocal(text, here, index, limit, near);
  const local = confirmedFirst(
    await Promise.all(
      hits.map(async (hit) => {
        if (!hit.houseNumber || hit.kind !== 'street' || !index.address) return hitRow(hit, null);
        try {
          return hitRow(hit, await index.address(hit.city, hit.houseNumber, hit.name, hit.place));
        } catch (error) {
          failed(REGION_BY_ID.get(hit.city)!.short, error, signal);
          return hitRow(hit, null);
        }
      }),
    ),
  );

  // A house number typed first still reads the address files as before: "233" alone, before
  // any street, lists the addresses that start with it. Every city, since it sends nothing.
  const street = streetPart(text);
  const numbered = STARTS_WITH_NUMBER.test(street);
  const commaNamed = namedAfterComma(text);
  const regions = commaNamed.length ? commaNamed : [...new Set([...asked, ...REGIONS])];
  const noIndex = new Set<Region>();
  const byNumber = await Promise.all(
    regions.map(async (region): Promise<CitySuggestion[]> => {
      if (!numbered) {
        if (!index.streetsLoaded(region.id)) noIndex.add(region);
        return [];
      }
      try {
        const rows = await index.lookup(region.id, street, limit);
        if (!rows) {
          noIndex.add(region);
          return [];
        }
        return rows.map((row) => ({
          ...row,
          kind: 'address',
          query: indexQuery(region, row.line, row.place),
          region,
          confident: true,
        }));
      } catch (error) {
        failed(region.short, error, signal);
        return [];
      }
    }),
  );
  const found = uniqueBy([...local, ...mergeSuggestions(byNumber, limit)], rowKey);

  // A city's own lookup, only for the chosen cities, and only those that have nothing local
  // tonight, or when nothing local answered at all.
  const remote = asked.filter((region) => !found.length || noIndex.has(region));
  if (!remote.length) return found.slice(0, limit);
  const lists = await Promise.all(
    remote.map(async (region): Promise<CitySuggestion[]> => {
      try {
        const rows = await region.suggest(street, limit, signal);
        return rows.map((row) => ({ ...row, kind: 'address', region }));
      } catch (error) {
        failed(region.short, error, signal);
        return [];
      }
    }),
  );
  const fromCities = mergeSuggestions(lists, limit);
  return found.length ? mergeSuggestions([found, fromCities], limit) : fromCities;
};
