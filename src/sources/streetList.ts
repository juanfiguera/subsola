import { z } from 'zod';
import { ADDRESS_INDEX_VERSION } from './indexFiles';

/**
 * Every street in a city in one small file, so the search box can answer "Broadway" or "w 4th"
 * from memory after one fetch instead of a file per three keystrokes. Each street carries one
 * real house number from the middle of its range, so picking the street loads that address
 * through the city's own geocoder, as any other row does, with no coordinates of its own. The
 * nightly build writes it beside the address files (pipeline/addresses/build.ts).
 */

/** In its own folder, so the build's listing of a city's key files never takes it for one. */
export const streetListPath = (city: string) =>
  `addresses/v${ADDRESS_INDEX_VERSION}/${city}/streets/all.json.gz`;

export const streetListUrl = (base: string, city: string) => `${base}/${streetListPath(city)}`;

export const streetListSchema = z.object({
  v: z.literal(ADDRESS_INDEX_VERSION),
  places: z.array(z.string()),
  /** [the street as the city spells it, index into `places`, how many addresses, a house number] */
  streets: z.array(
    z.tuple([z.string(), z.number().int().nonnegative(), z.number().int().positive(), z.string()]),
  ),
});
export type StreetList = z.infer<typeof streetListSchema>;

// LA and San Diego file addresses under their ZIP, which their locators need. A street crosses
// many ZIPs, and nobody picks "Sunset Blvd, 90028" over "Sunset Blvd", so there the street is one
// row and keeps the ZIP of the house number it carries.
const ZIP = /^\d{5}$/;

const byNumber = (a: string, b: string) => a.localeCompare(b, 'en', { numeric: true });

/** One row per street and place, from the same address rows the address files are cut from. */
export const buildStreetList = (
  addresses: { number: string; street: string; place: string }[],
): StreetList => {
  const streets = new Map<
    string,
    { street: string; numbers: { number: string; place: string }[] }
  >();
  for (const { number, street, place } of addresses) {
    const cleanNumber = number.trim().toUpperCase();
    const cleanStreet = street.trim().replace(/\s+/g, ' ');
    // The same rows buildAddressFiles skips, so every number here is one the index can confirm.
    if (!/^\d/.test(cleanNumber) || /^0+$/.test(cleanNumber) || !cleanStreet) continue;
    const id = `${cleanStreet.toUpperCase()}|${ZIP.test(place) ? '' : place}`;
    const entry = streets.get(id) ?? { street: cleanStreet, numbers: [] };
    streets.set(id, entry);
    entry.numbers.push({ number: cleanNumber, place });
  }
  const rows = [...streets.values()].map(({ street, numbers }) => {
    const unique = [...new Map(numbers.map((row) => [`${row.number}|${row.place}`, row])).values()];
    unique.sort((a, b) => byNumber(a.number, b.number) || a.place.localeCompare(b.place));
    const middle = unique[Math.floor((unique.length - 1) / 2)]!;
    return { street, place: middle.place, count: unique.length, number: middle.number };
  });
  const places = [...new Set(rows.map((row) => row.place))].sort();
  const placeIndex = new Map(places.map((place, i) => [place, i]));
  return {
    v: ADDRESS_INDEX_VERSION,
    places,
    streets: rows
      .sort((a, b) => a.street.localeCompare(b.street) || a.place.localeCompare(b.place))
      .map((row) => [row.street, placeIndex.get(row.place)!, row.count, row.number]),
  };
};
