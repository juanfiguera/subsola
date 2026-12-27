import type { z } from 'zod';
import type { SubdivisionStreet } from '../../src/sources/streets';
import type { sdLotSchema, sdStreetSchema } from './datasets';

/**
 * Which San Diego streets were built in a subdivision recorded after its utilities had to go
 * underground, from SanGIS's lots: each lot names the road segment it fronts and the county map
 * that created it. The rule that draws them, and its sources, is in src/scene/subdivisionRule.ts.
 */

type LotGroup = z.infer<typeof sdLotSchema>;
type StreetRow = z.infer<typeof sdStreetSchema>;

/**
 * SDG&E's Electric Rule 15 (sections A.3.a and H.1.a) requires underground lines in new
 * residential subdivisions, and allows overhead ones only where the lots existed as legally
 * described parcels before May 5, 1970.
 */
export const ELECTRIC_UNDERGROUND_FROM = Date.UTC(1970, 4, 5);
/**
 * San Diego Municipal Code section 144.0240(b)(1), added by O-18451 and in effect from
 * January 1, 2000: all privately owned utility systems serving a new subdivision go underground.
 */
export const ALL_UNDERGROUND_FROM = Date.UTC(2000, 0, 1);

// Recorded subdivision maps. Parcel maps (PM) make four lots or fewer, which Rule 15 doesn't count
// as a subdivision; lot books, deeds and the rest are older than any of these rules.
const SUBDIVISION_MAP = 'MAP';
// A street counts when at least this share of the lots on it come from a map recorded after the
// rule, so a corner lot left from an older map doesn't keep a whole new street off.
const MIN_SHARE = 0.5;
// The county numbers its maps in the order they're recorded, and SanGIS has no date for many of
// them. An undated map takes its era from the dated maps numbered just below it; checked over all
// 4,569 dated maps in the city's box, only 2 fall out of order around 1970.
const NEIGHBORS = 5;
const LOCAL_STREET = '5';
const DEDICATED = 'D';

const mapNumber = (mapnum: string | null | undefined) => {
  const digits = mapnum?.trim();
  return digits && /^\d+$/.test(digits) ? Number(digits) : null;
};

/**
 * Whether each subdivision map was recorded on or after `from`: by its own date when SanGIS has
 * one, otherwise only when every one of the dated maps numbered just below it was. A map with no
 * date and no dated neighbors is left out.
 */
export const mapsRecordedFrom = (groups: LotGroup[], from: number): Map<string, boolean> => {
  const dated = new Map<number, number>();
  for (const group of groups) {
    const number = mapNumber(group.mapnum);
    if (group.maptype !== SUBDIVISION_MAP || number === null || !group.recorded) continue;
    dated.set(number, Math.max(dated.get(number) ?? 0, group.recorded));
  }
  const numbers = [...dated.keys()].sort((a, b) => a - b);
  const before = (number: number) => {
    // The first dated map numbered at or above this one; the ones before it are below.
    let low = 0;
    let high = numbers.length;
    while (low < high) {
      const middle = (low + high) >> 1;
      if (numbers[middle]! < number) low = middle + 1;
      else high = middle;
    }
    return numbers.slice(Math.max(0, low - NEIGHBORS), low);
  };
  const result = new Map<string, boolean>();
  for (const group of groups) {
    const number = mapNumber(group.mapnum);
    if (group.maptype !== SUBDIVISION_MAP || number === null) continue;
    const key = String(number);
    if (result.has(key)) continue;
    const own = dated.get(number);
    if (own !== undefined) {
      result.set(key, own >= from);
      continue;
    }
    const neighbors = before(number);
    result.set(
      key,
      neighbors.length === NEIGHBORS && neighbors.every((other) => dated.get(other)! >= from),
    );
  }
  return result;
};

/**
 * Each dedicated local street whose lots mostly come from subdivision maps recorded after the
 * electric rule, by road segment id, with the map most of them come from and which utilities the
 * rules required underground when it was recorded.
 */
export const subdivisionStreets = (groups: LotGroup[]): Map<number, SubdivisionStreet> => {
  const electric = mapsRecordedFrom(groups, ELECTRIC_UNDERGROUND_FROM);
  const all = mapsRecordedFrom(groups, ALL_UNDERGROUND_FROM);
  const recordedOf = new Map<string, number>();
  const bySegment = new Map<number, LotGroup[]>();
  for (const group of groups) {
    if (group.roadsegid == null) continue;
    bySegment.set(group.roadsegid, [...(bySegment.get(group.roadsegid) ?? []), group]);
    const number = mapNumber(group.mapnum);
    if (number !== null && group.recorded) recordedOf.set(String(number), group.recorded);
  }
  const streets = new Map<number, SubdivisionStreet>();
  for (const [segment, lots] of bySegment) {
    const total = lots.reduce((sum, group) => sum + group.lots, 0);
    const lotsOf = new Map<string, number>();
    for (const group of lots) {
      const number = mapNumber(group.mapnum);
      if (group.maptype !== SUBDIVISION_MAP || number === null) continue;
      if (!electric.get(String(number))) continue;
      lotsOf.set(String(number), (lotsOf.get(String(number)) ?? 0) + group.lots);
    }
    const newer = [...lotsOf.values()].reduce((sum, count) => sum + count, 0);
    if (!total || newer / total < MIN_SHARE) continue;
    const [map] = [...lotsOf.entries()].sort((a, b) => b[1] - a[1])[0]!;
    const recorded = recordedOf.get(map);
    streets.set(segment, {
      map,
      ...(recorded ? { recorded: new Date(recorded).toISOString().slice(0, 10) } : {}),
      utilities: all.get(map) ? ['electric', 'telecom'] : ['electric'],
    });
  }
  return streets;
};

/**
 * The rule's facts for one street, or undefined where it doesn't apply: only dedicated public
 * local streets, the kind the city's standard drawings lay out.
 */
export const subdivisionOf = (
  row: Pick<StreetRow, 'roadsegid' | 'rightway' | 'dedstat' | 'segclass'>,
  streets: Map<number, SubdivisionStreet>,
): SubdivisionStreet | undefined => {
  if (row.roadsegid == null || row.dedstat !== DEDICATED || row.segclass !== LOCAL_STREET)
    return undefined;
  const street = streets.get(row.roadsegid);
  if (!street) return undefined;
  return row.rightway && row.rightway > 0 ? { ...street, rightOfWayFt: row.rightway } : street;
};
