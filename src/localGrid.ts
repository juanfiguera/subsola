import type { GeocodedAddress } from './sources/geocode';
import { regionAt, type RegionId } from './regions';

/**
 * A street grid that doesn't run true north, and the way its people name directions along it.
 * New Yorkers call Manhattan's avenues north-south and its streets east-west, though the grid
 * is turned about 29 degrees clockwise from true north; a report that says "looking southeast"
 * down East 17th Street reads wrong to them. Another city with a turned grid gets an entry here.
 */
export interface LocalGrid {
  /** "Manhattan's street grid", for a comment or a note. */
  name: string;
  /** How far the grid's own north is turned clockwise from true north, in degrees. */
  northDeg: number;
  /** Whether an address is on this grid. */
  covers: (address: Pick<GeocodedAddress, 'borough' | 'bbl'>) => boolean;
}

const LOCAL_GRIDS: Partial<Record<RegionId, LocalGrid[]>> = {
  nyc: [
    {
      // The Commissioners' Plan of 1811 laid the grid about 29 degrees east of true north.
      name: "Manhattan's street grid",
      northDeg: 29,
      // A Manhattan tax lot's BBL starts with its borough code, 1.
      covers: (address) => address.borough === 'Manhattan' || address.bbl?.startsWith('1') === true,
    },
  ],
};

/** The turned street grid an address is on, or null off any. */
export const localGridOf = (
  address: Pick<GeocodedAddress, 'lngLat' | 'borough' | 'bbl'>,
): LocalGrid | null => {
  const region = regionAt(address.lngLat);
  return (region && LOCAL_GRIDS[region.id]?.find((entry) => entry.covers(address))) ?? null;
};

/** How far local north is turned from true north at an address: 0 off any turned grid. */
export const localNorthDeg = (
  address: Pick<GeocodedAddress, 'lngLat' | 'borough' | 'bbl'>,
): number => localGridOf(address)?.northDeg ?? 0;
