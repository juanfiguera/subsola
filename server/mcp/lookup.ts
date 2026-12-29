import { createAddressIndex, type AddressIndex } from '../../src/sources/addressIndex';
import type { Feature, FeatureCollection, Geometry, Position } from 'geojson';
import type { Region, RegionId } from '../../src/regions';
import type { GeocodedAddress } from '../../src/sources/geocode';
import { keyedByBuild } from './edgeCache';
import { fetchCellIndex, type CellData, type CellIndex } from '../../src/sources/cells';
import type { PermitGroupProperties } from '../../src/sources/permits';
import type { WorkGroupProperties } from '../../src/sources/work';
import type { ConnectionPermit } from '../../src/sources/connections';
import type { AssetFeature } from '../../src/sources/assets';
import {
  geometryKey,
  groupKey,
  lotKey,
  mainKey,
  mergeAssets,
  spotKey,
  streetKey,
} from '../../src/sources/merge';
import { builtCellsAround } from '../../src/grid';
import { mergeBy } from '../../src/tiles';
import { curbsOf } from '../../src/scene/ground';
import { createFrame, ringsOf, type LocalFrame } from '../../src/scene/local';
import { distanceMeters } from '../../src/geo';
import type { StreetRecords } from '../../src/street';
import { findAddress, type AddressProblem } from './findAddress';
import { loadCells, type CellFilter } from './cellLoads';

export type { CellFilter } from './cellLoads';

/** Where the citywide build lives, the same bucket the site reads. */
export const CELLS_URL = 'https://data.subsola.com';
// Each upstream call (the geocoders together, the index, each cell) gets this long.
export const UPSTREAM_TIMEOUT_MS = 8_000;
// The bucket caches the index for 5 minutes too, so a fresher copy wouldn't come any sooner.
const INDEX_TTL_MS = 5 * 60_000;

/**
 * Where the cells are for this deployment: CELLS_URL when set (a self-hosted copy points it at its
 * own files), else the public bucket. A relative path is read against the request's own origin.
 */
export const cellsUrlFor = (configured: string | undefined, requestUrl: string) =>
  new URL(configured?.trim() || CELLS_URL, requestUrl).href.replace(/\/$/, '');

const indexCaches = new Map<string, () => Promise<CellIndex>>();

/** One index cache per cells URL, kept for the isolate's life. */
export const indexCacheFor = (cellsUrl: string) => {
  let cache = indexCaches.get(cellsUrl);
  if (!cache) indexCaches.set(cellsUrl, (cache = createIndexCache(cellsUrl)));
  return cache;
};

/** The build's index, fetched at most once per 5 minutes per isolate. */
export const createIndexCache = (cellsUrl: string, now: () => number = Date.now) => {
  let cached: { at: number; task: Promise<CellIndex> } | null = null;
  return (): Promise<CellIndex> => {
    if (cached && now() - cached.at < INDEX_TTL_MS) return cached.task;
    const task = fetchCellIndex(cellsUrl, AbortSignal.timeout(UPSTREAM_TIMEOUT_MS));
    const entry = { at: now(), task };
    cached = entry;
    // A failed fetch isn't kept, so the next question tries again.
    task.catch(() => {
      if (cached === entry) cached = null;
    });
    return task;
  };
};

export interface PlaceRecords extends StreetRecords {
  /** NYC's non-utility street openings by block (work.ts); empty elsewhere. */
  workGroups: Feature<Geometry, WorkGroupProperties>[];
  connectionPermits: Map<string, ConnectionPermit[]>;
  assets: AssetFeature[];
  /** Outer rings of the buildings around the address, in lng/lat (see `forStreetAt`). */
  buildings: Position[][];
}

export interface Place {
  address: GeocodedAddress;
  region: Region;
  frame: LocalFrame;
  /** When the build these records came from was made. */
  builtAt: string;
  records: PlaceRecords;
  /** Cells that failed to load, so an answer can say it may be missing something. */
  cellsMissing: number;
  /** Whether the address found reads differently from the one asked about. */
  differs: boolean;
}

export type LookupFailure = 'not-found' | 'timeout' | 'no-records' | 'data-unavailable';

export type Lookup =
  | { ok: true; place: Place }
  | {
      ok: false;
      reason: LookupFailure;
      problem?: AddressProblem | null;
      /** The city the address was found in, when it was found before the failure. */
      region?: RegionId;
    };

export interface LookupDeps {
  cellsUrl: string;
  cellIndex: () => Promise<CellIndex>;
  /** What fetches the cells and their detail files; the global fetch unless a test gives one. */
  fetcher?: typeof fetch;
}

const emptyRecords = (): PlaceRecords => ({
  permitGroups: [],
  workGroups: [],
  streets: [],
  mains: [],
  serviceLots: [],
  spots: [],
  curbs: [],
  connectionPermits: new Map(),
  assets: [],
  buildings: [],
});

/** One more cell's records, each street, block, lot and main kept once. */
const mergeCell = (records: PlaceRecords, cell: CellData): PlaceRecords => ({
  ...records,
  permitGroups: mergeBy<Feature<Geometry, PermitGroupProperties>>(
    records.permitGroups,
    cell.permitGroups,
    groupKey,
  ),
  workGroups: mergeBy<Feature<Geometry, WorkGroupProperties>>(
    records.workGroups,
    cell.workGroups,
    groupKey,
  ),
  streets: mergeBy(records.streets, cell.streets, streetKey),
  // A main crossing several cells comes in each of them.
  mains: mergeBy(records.mains, cell.mains, mainKey),
  serviceLots: mergeBy(records.serviceLots, cell.serviceLots, lotKey),
  spots: mergeBy(records.spots, cell.spots, spotKey),
  connectionPermits: new Map([...records.connectionPermits, ...cell.connectionPermits]),
  assets: mergeAssets(records.assets, cell.assets),
});

/** The cells' records together, with curbs in the frame's meters. */
export const mergeCells = (frame: LocalFrame, cells: CellData[]): PlaceRecords => {
  let records = emptyRecords();
  let curbs: FeatureCollection['features'] = [];
  let buildings: FeatureCollection['features'] = [];
  for (const cell of cells) {
    records = mergeCell(records, cell);
    curbs = mergeBy(curbs, cell.ground.curbs.features, geometryKey);
    buildings = mergeBy(buildings, cell.ground.buildings.features, geometryKey);
  }
  return {
    ...records,
    curbs: curbsOf(frame, { type: 'FeatureCollection', features: curbs }),
    buildings: buildings.flatMap((feature) =>
      ringsOf(feature.geometry).flatMap((polygon) => (polygon[0] ? [polygon[0]] : [])),
    ),
  };
};

const none = (): FeatureCollection => ({ type: 'FeatureCollection', features: [] });

/** What the lot report reads: everything but the ground, apart from its curbs. */
export const forStreet: CellFilter = (cell) => ({
  ...cell,
  ground: {
    curbs: cell.ground.curbs,
    roadbed: none(),
    sidewalks: none(),
    buildings: { type: 'FeatureCollection', features: [] },
  },
});

// Only buildings this close to the address could be its own; a dense cell's thousands of others
// are dropped as it lands.
const OWN_BUILDING_M = 200;

/**
 * What the lot report reads: `forStreet`, plus the buildings around the address, whose
 * frontage places the lot line for an address set far back from its street (src/frontage.ts).
 */
export const forStreetAt =
  (origin: Position): CellFilter =>
  (cell) => {
    const kept = forStreet(cell);
    const near = cell.ground.buildings.features.filter((feature) =>
      ringsOf(feature.geometry).some(
        ([outer]) =>
          outer !== undefined &&
          distanceMeters(origin, { type: 'LineString', coordinates: outer }) <= OWN_BUILDING_M,
      ),
    );
    return {
      ...kept,
      ground: { ...kept.ground, buildings: { ...cell.ground.buildings, features: near } },
    };
  };

/** Only the permit and street work blocks that pass `keep`. */
export const permitsOnly =
  (keep: (group: Feature<Geometry, unknown>) => boolean): CellFilter =>
  (cell) => ({
    streets: [],
    ground: {
      curbs: none(),
      roadbed: none(),
      sidewalks: none(),
      buildings: { type: 'FeatureCollection', features: [] },
    },
    permitGroups: cell.permitGroups.filter(keep),
    workGroups: cell.workGroups.filter(keep),
    serviceLots: [],
    mains: [],
    connectionPermits: new Map(),
    assets: [],
    spots: [],
  });

// One per data host, kept for the isolate's life, so the manifest and the corner files a
// conversation asks for are fetched once.
const cornerIndexes = new Map<string, AddressIndex>();
const cornerIndex = (base: string) => {
  let index = cornerIndexes.get(base);
  if (!index) cornerIndexes.set(base, (index = createAddressIndex(base)));
  return index;
};

/**
 * Finds the address (findAddress.ts) and loads the built cells within `reachM` of it, keeping what `filter`
 * (given the address's position) keeps. Never throws: a miss, a timeout or missing data comes
 * back as a reason the tool can explain.
 */
export const lookupPlace = async (
  text: string,
  reachM: number,
  deps: LookupDeps,
  filter: (origin: Position) => CellFilter = forStreetAt,
  city?: RegionId,
): Promise<Lookup> => {
  // Asked for while the geocoders work, not after: the cells can't be chosen without it.
  const index = deps.cellIndex();
  // A failure is reported once there is an address to report it for (placeAt).
  index.catch(() => undefined);
  const found = await findAddress(text, {
    city,
    corners: cornerIndex(deps.cellsUrl),
    signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
    onMiss: (region) => console.info(`[subsola mcp] ${region.short} geocoder had no match`),
  });
  if (!found.ok)
    return found.reason === 'timeout'
      ? { ok: false, reason: 'timeout' }
      : { ok: false, reason: 'not-found', problem: found.problem };
  return placeAt(found.address, found.region, deps, {
    reachM,
    filter,
    differs: found.differs,
    index,
  });
};

/**
 * The records around an address already placed, with no geocoding: the saved street picture
 * knows its spot from the map (functions/og/layers.ts), so it skips the city's lookup.
 */
export const placeAt = async (
  address: GeocodedAddress,
  region: Region,
  deps: LookupDeps,
  {
    reachM,
    filter = forStreetAt,
    differs = false,
    detail = true,
    index: indexTask,
  }: {
    reachM: number;
    filter?: (origin: Position) => CellFilter;
    differs?: boolean;
    /** Whether to read the permits' purposes and statuses; a picture of the lines needs neither. */
    detail?: boolean;
    /** The index when it was already asked for; otherwise it is asked for now. */
    index?: Promise<CellIndex>;
  },
): Promise<Lookup> => {
  let index: CellIndex;
  try {
    index = await (indexTask ?? deps.cellIndex());
  } catch (error) {
    console.error('[subsola mcp] cell index failed', String(error));
    return { ok: false, reason: 'data-unavailable', region: region.id };
  }
  const frame = createFrame(address.lngLat);
  const wanted = builtCellsAround(frame, [0, 0], reachM, index.cells);
  if (!wanted.length) return { ok: false, reason: 'no-records', region: region.id };

  const { loaded, failed } = await loadCells(
    {
      cellsUrl: deps.cellsUrl,
      timeoutMs: UPSTREAM_TIMEOUT_MS,
      fetcher: keyedByBuild(deps.fetcher ?? fetch, index.builtAt),
    },
    wanted,
    filter(address.lngLat),
    detail,
  );
  // The count only: a cell's name says roughly where the address is.
  if (failed) console.error(`[subsola mcp] ${failed} of ${wanted.length} cells failed to load`);
  if (!loaded.length) return { ok: false, reason: 'data-unavailable', region: region.id };

  return {
    ok: true,
    place: {
      address,
      region,
      differs,
      frame,
      builtAt: index.builtAt,
      records: mergeCells(frame, loaded),
      cellsMissing: failed,
    },
  };
};
