import { NYC, type Region } from '../regions';
import { streetName } from '../ui/dom';
import type { AddressIndex } from './addressIndex';
import {
  aliasesOf,
  cornerKey,
  cornerQueries,
  matchCornerFile,
  streetWords,
  type CornerMatch,
} from './corners';
import type { GeocodedAddress } from './geocode';

/** A corner found in a city's index. */
export interface FoundCorner extends CornerMatch {
  region: Region;
}

// Two answers this close are one corner reached by two names ("5 Ave & E 35 St" and "5 Ave &
// W 35 St", or a street and its alias); the better named one stays.
const SAME_SPOT_M = 40;

const metersBetween = ([lng1, lat1]: [number, number], [lng2, lat2]: [number, number]) =>
  Math.hypot(
    (lng2 - lng1) * Math.cos((((lat1 + lat2) / 2) * Math.PI) / 180) * 111_320,
    (lat2 - lat1) * 110_540,
  );

/**
 * The corners what's typed names, in the cities given, best first. Each connector in the text is
 * a way to read it ("Lewis and Clark Blvd at Main"), and each street is also looked up by the
 * other names it goes by (6th Avenue, Avenue of the Americas). Equally good answers come nearest
 * `near` first, so "9th and 35th" from Manhattan is Manhattan's. With `partial`, the second
 * street may still be half typed, as in the search box.
 */
export const searchCorners = async (
  index: Pick<AddressIndex, 'corners'>,
  text: string,
  regions: Region[],
  options: { partial: boolean; near?: [number, number] },
): Promise<FoundCorner[]> => {
  const readings = cornerQueries(text).filter((query) => query.second);
  if (!readings.length) return [];
  const found: FoundCorner[] = [];
  await Promise.all(
    regions.flatMap((region) =>
      readings.flatMap(({ first, second, place, near }) => {
        const firsts = [first, ...aliasesOf(streetWords(first))];
        const seconds = options.partial ? [second] : [second, ...aliasesOf(streetWords(second))];
        return firsts.map(async (name) => {
          const key = cornerKey(name);
          const file = key ? await index.corners(region.id, key) : null;
          if (!file) return;
          for (const other of seconds)
            for (const match of matchCornerFile(file, name, other, {
              partial: options.partial,
              place,
              near,
            }))
              // An alias stands in for what was typed, so it ranks just after the name itself.
              found.push({
                ...match,
                score: match.score + (name === first && other === second ? 0 : 1),
                region,
              });
        });
      }),
    ),
  );
  const distance = (corner: FoundCorner) =>
    options.near ? metersBetween(corner.lngLat, options.near) : 0;
  const order = new Map(regions.map((region, i) => [region, i]));
  found.sort(
    (a, b) =>
      a.score - b.score ||
      order.get(a.region)! - order.get(b.region)! ||
      // In one place, the street named in full comes before one that only shares its name
      // without a direction: "Broadway" is BROADWAY before E BROADWAY. Across places, nearness
      // decides, so "9th and 35th" from Manhattan is 9 AVE & W 35 ST, not 9 ST & 35 AVE in Queens.
      (a.place === b.place ? a.droppedDirections - b.droppedDirections : 0) ||
      distance(a) - distance(b),
  );
  const kept: FoundCorner[] = [];
  for (const corner of found)
    if (!kept.some((other) => metersBetween(other.lngLat, corner.lngLat) < SAME_SPOT_M))
      kept.push(corner);
  return kept;
};

/** A street as people write it: "W 35th St", "Avenue of the Americas", "Avenue A". */
const prettyStreet = (street: string) =>
  streetName(street.replace(/\s+/g, ' '))
    // NYC files these type first ("AVE OF THE AMERICAS"), and nobody says "Ave A".
    .replace(/^Ave (?=\S)/, 'Avenue ')
    .replace(/(?<=\S) (Of|The|And|De|La|Del)\b/g, (word) => word.toLowerCase());

/** "9th Ave & W 35th St", with the third street that tells a repeated pair apart. */
export const cornerName = ({ streets, near }: Pick<CornerMatch, 'streets' | 'near'>) =>
  `${prettyStreet(streets[0])} & ${prettyStreet(streets[1])}` +
  (near ? ` (near ${prettyStreet(near)})` : '');

/** Where a corner is, as the city's own lookup would have answered: a label to show and to put
 * in a shared link, the point, and its borough or city. No lot: a corner isn't one. */
export const cornerAddress = (corner: FoundCorner): GeocodedAddress => {
  const place = corner.region.id === NYC.id ? corner.place : corner.region.name;
  return {
    label: `${cornerName(corner)}, ${place}`,
    lngLat: corner.lngLat,
    street: corner.streets[0].replace(/\s+/g, ' ').toUpperCase(),
    // The other cities' geocoders name the city itself, in capitals: "WASHINGTON", "SAN JOSE".
    borough:
      corner.region.id === NYC.id ? corner.place : corner.region.name.split(',')[0]!.toUpperCase(),
    bbl: undefined,
  };
};
