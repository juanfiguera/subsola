import { existsSync } from 'node:fs';
import { appendFile, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { RegionId } from '../src/regions';
import { gridCellOf } from '../src/grid';
import { OSM_KEPT_TAGS } from '../src/sources/assets';
import { specOf, type DatasetSpec } from './datasets';
import { readRows, type RowCounts } from './raw';
import { createShardWriter, type ShardWriter } from './shards';
import type { Placement } from './placement';
import { nycPermitShardDir, osmPointsPath, shardDir } from './paths';
import { buildNycLayers, buildNycPermits, type PermitTallies, type WorkTallies } from './nyc/build';
import { buildDc } from './dc/build';
import { buildSf } from './sf/build';
import { buildLa } from './la/build';
import { buildSd } from './sd/build';
import { buildSea } from './sea/build';
import { buildDen } from './den/build';
import { buildChi } from './chi/build';
import { buildDal } from './dal/build';
import { buildSj } from './sj/build';
import { buildMia } from './mia/build';

export type DatasetCounts = RowCounts & { cells: number; placed: number };

/** What one city's shards came to, for stats.json and for writing its cells. */
export interface CityShards {
  datasets: Record<string, DatasetCounts>;
  permits: PermitTallies;
  work: WorkTallies;
  groupCount: number;
  /** OpenStreetMap points that went into this city's cells. */
  osmPlaced: number;
  /** Every cell the city wrote a shard for. */
  keys: string[];
}

/** New York's permit and work groups, shards apart until finishNycShards adds them in. */
export interface NycPermitShards {
  permits: PermitTallies;
  work: WorkTallies;
  groupCount: number;
  keys: string[];
}

export const elapsedSince = (startedAt: number) =>
  `${Math.round((Date.now() - startedAt) / 1000)}s`;

interface CityTools {
  shardDataset: <R>(
    name: DatasetSpec['name'],
    place: (row: R) => Placement[],
    as?: string,
  ) => Promise<void>;
  readRows: (name: DatasetSpec['name']) => AsyncIterable<unknown>;
  shards: ShardWriter;
}

const CITY_BUILDERS: Record<Exclude<RegionId, 'nyc'>, (tools: CityTools) => Promise<number>> = {
  dc: buildDc,
  sf: buildSf,
  la: buildLa,
  sd: buildSd,
  sea: buildSea,
  den: buildDen,
  chi: buildChi,
  dal: buildDal,
  sj: buildSj,
  mia: buildMia,
};

/**
 * OpenStreetMap points go only into cells the city's own data made, so the clip box's corners
 * of New Jersey, Westchester and Nassau don't become cells of lamps alone. Cities never share a
 * cell, so each city placing the points in its own cells is the same as one pass over them all.
 */
const placeOsmPoints = async (
  shards: ShardWriter,
  inCity: (key: string) => boolean,
): Promise<number> => {
  if (!existsSync(osmPointsPath)) return 0;
  let placed = 0;
  for (const line of (await readFile(osmPointsPath, 'utf8')).split('\n')) {
    if (!line) continue;
    const feature = JSON.parse(line) as {
      id: string;
      geometry: { coordinates: [number, number] };
      properties: Record<string, string>;
    };
    const [lon, lat] = feature.geometry.coordinates;
    const cell = gridCellOf([lon, lat]);
    if (!inCity(cell.key)) continue;
    const tags = Object.fromEntries(
      OSM_KEPT_TAGS.flatMap((key) =>
        feature.properties[key] ? [[key, feature.properties[key]]] : [],
      ),
    );
    // osmium's type_id ids look like n12345.
    await shards.add(cell.key, 'osm', { id: Number(feature.id.slice(1)), lat, lon, tags });
    placed += 1;
  }
  return placed;
};

/**
 * Streams one city's downloads into shards, one file of tagged rows per cell under shardDir. Each
 * city has a writer of its own, so cities can be built side by side into the same directory.
 * New York's are only its layers: buildNycPermitShards makes its permits alongside, and
 * finishNycShards puts the two together and adds the OpenStreetMap points.
 */
export const buildCityShards = async (city: RegionId, startedAt: number): Promise<CityShards> => {
  const shards = await createShardWriter(shardDir);
  const result: CityShards = {
    datasets: {},
    permits: {},
    work: {},
    groupCount: 0,
    osmPlaced: 0,
    keys: [],
  };
  const elapsed = () => elapsedSince(startedAt);

  /**
   * Streams a dataset into cells: each row, or the piece of it inside, goes to the cells `place`
   * picks, filed under `as` (another city's data goes in under the NYC name the app reads).
   */
  const shardDataset = async <R>(
    name: DatasetSpec['name'],
    place: (row: R) => Placement[],
    as: string = name,
  ) => {
    const counts = { read: 0, rejected: 0, cells: 0, placed: 0 };
    for await (const row of readRows(specOf(name), counts) as AsyncIterable<R>) {
      const placements = place(row);
      if (placements.length) counts.placed += 1;
      for (const [cell, piece] of placements) await shards.add(cell.key, as, piece);
      counts.cells += placements.length;
    }
    result.datasets[name] = counts;
    console.log(
      `${name}: ${counts.placed.toLocaleString()} of ${counts.read.toLocaleString()} rows placed (${counts.rejected} rejected), ${elapsed()}`,
    );
  };

  if (city === 'nyc') {
    await buildNycLayers({ shardDataset });
  } else {
    result.groupCount = await CITY_BUILDERS[city]({
      shardDataset,
      readRows: (name) => readRows(specOf(name)),
      shards,
    });
    result.osmPlaced = await placeOsmPoints(shards, shards.has);
  }
  await shards.flush();
  result.keys = shards.keys();
  return result;
};

/** New York's permit and work groups, into shards of their own under nycPermitShardDir. */
export const buildNycPermitShards = async (startedAt: number): Promise<NycPermitShards> => {
  const shards = await createShardWriter(nycPermitShardDir);
  const stats = { permits: {}, work: {} };
  const groupCount = await buildNycPermits({
    shards,
    stats,
    elapsed: () => elapsedSince(startedAt),
  });
  await shards.flush();
  return { ...stats, groupCount, keys: shards.keys() };
};

/**
 * Appends New York's permit shards to its layer shards, then its OpenStreetMap points, so each
 * cell's shard holds its rows in the order one process building New York alone wrote them:
 * layers, then groups, then points. Returns the points placed and every New York cell.
 */
export const finishNycShards = async (
  layerKeys: string[],
  permitKeys: string[],
): Promise<{ osmPlaced: number; keys: string[] }> => {
  for (const key of permitKeys)
    await appendFile(join(shardDir, key), await readFile(join(nycPermitShardDir, key)));
  const keys = new Set([...layerKeys, ...permitKeys]);
  const shards = await createShardWriter(shardDir);
  const osmPlaced = await placeOsmPoints(shards, (key) => keys.has(key));
  await shards.flush();
  return { osmPlaced, keys: [...keys] };
};
