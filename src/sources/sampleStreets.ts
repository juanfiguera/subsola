import { NYC, type Region } from '../regions';
import type { AddressIndex } from './addressIndex';
import { suggestInstant, type CitySuggestion } from './suggest';

// New York's are picked by hand, since it gets most visits and its busiest streets by address
// count (Bedford Ave, Jamaica Ave) mean little to someone who hasn't lived there.
const NYC_SAMPLES = [
  { text: 'St Marks Place', place: 'Manhattan' },
  { text: 'West 14th Street', place: 'Manhattan' },
  { text: 'Union Square West', place: 'Manhattan' },
];

const SAMPLE_COUNT = 3;

const rowFor = (
  text: string,
  place: string,
  region: Region,
  index: AddressIndex,
): CitySuggestion | undefined => {
  const here = suggestInstant(text, region, index)?.filter((found) => found.place === place);
  return here?.find((found) => found.kind === 'street') ?? here?.[0];
};

/**
 * Streets that read well in an empty search box, for the city in view: elsewhere than New York,
 * the ones with the most addresses, which are a city's main roads (Greenville Ave, Georgia Ave
 * NW). Each goes through suggestInstant, so a pick loads like any typed row. Empty until that
 * city's street list is in memory.
 */
export const sampleStreets = (region: Region, index: AddressIndex | null): CitySuggestion[] => {
  if (!index?.streetList) return [];
  if (region.id === NYC.id)
    return NYC_SAMPLES.flatMap(({ text, place }) => {
      const row = rowFor(text, place, region, index);
      return row ? [row] : [];
    });
  const list = index.streetList(region.id);
  if (!list) return [];
  const busiest = [...list.streets].sort((a, b) => b[2] - a[2]);
  const rows: CitySuggestion[] = [];
  for (const [street, placeIndex] of busiest) {
    if (rows.length === SAMPLE_COUNT) break;
    const row = rowFor(street, list.places[placeIndex] ?? '', region, index);
    if (row && !rows.some((picked) => picked.line === row.line)) rows.push(row);
  }
  return rows;
};
