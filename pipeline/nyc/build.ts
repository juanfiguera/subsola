import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { Position } from 'geojson';
import type { GridCell } from '../../src/grid';
import {
  classifyPermit,
  groupPermits,
  permitSchema,
  type DatasetRow,
  type PermitDataset,
} from '../../src/sources/permits';
import {
  blockLocator,
  normalizeStreetName,
  streetsFromRows,
  type StreetRow,
} from '../../src/sources/streets';
import { classifyWork } from '../../src/sources/work';
import { groupWork } from '../../src/sources/workGroups';
import { currentConnectionBbl, historicConnectionBbl } from '../../src/sources/connections';
import { clipLine, clipPolygon } from '../clip';
import { specOf, type DatasetSpec } from '../datasets';
import { readRows } from '../raw';
import { createShardWriter, type ShardWriter } from '../shards';
import { everyCell, middleCell, piecesOf, type Placement } from '../placement';
import { bucketDir } from '../paths';
import { loadStormAreas } from '../ms4';

type MultiLineString = { coordinates: number[][][] };
type MultiPolygon = { coordinates: number[][][][] };

const BUCKETS = 64;

const hashOf = (text: string) => {
  let hash = 0;
  for (let i = 0; i < text.length; i++) hash = (Math.imul(hash, 31) + text.charCodeAt(i)) | 0;
  return Math.abs(hash);
};

/** Utility permits by borough: how many, how many came with a shape, and how many were placed. */
export type PermitTallies = Record<
  string,
  { utilityRows: number; withGeometry: number; placed: number }
>;
/** Non-utility street openings (work.ts), by borough. */
export type WorkTallies = Record<string, { rows: number; placed: number }>;

export interface NycLayerTools {
  shardDataset: <R>(
    name: DatasetSpec['name'],
    place: (row: R) => Placement[],
    as?: string,
  ) => Promise<void>;
}

export interface NycPermitTools {
  /** Where the permit and work groups go, kept apart from the layers' shards (see cityShards.ts). */
  shards: ShardWriter;
  stats: { permits: PermitTallies; work: WorkTallies };
  /** Time since the build started, for the log. */
  elapsed: () => string;
}

/** New York's own layers, which the other cities' builders don't share. */
export const buildNycLayers = async ({ shardDataset }: NycLayerTools): Promise<void> => {
  // Streets first. Kept whole in every cell they touch, since labels and the block locator need
  // each segment end to end.
  await shardDataset('centerline', (row: StreetRow) =>
    row.the_geom ? everyCell(row, row.the_geom.coordinates) : [],
  );

  // Roadbed and sidewalk polygons can run for many blocks; each cell keeps only its own piece.
  await shardDataset('curbs', (row: { the_geom: MultiLineString }) =>
    piecesOf(row.the_geom.coordinates, (lines, box) => {
      const coordinates = lines.flatMap((line) => clipLine(line, box));
      return coordinates.length ? { the_geom: { type: 'MultiLineString', coordinates } } : null;
    }),
  );
  for (const name of ['roadbed', 'sidewalks'] as const)
    await shardDataset(name, (row: { the_geom: MultiPolygon }) =>
      piecesOf(row.the_geom.coordinates, (polygons, box) => {
        const coordinates = polygons
          .map((polygon) => clipPolygon(polygon, box))
          .filter((p) => p.length);
        return coordinates.length ? { the_geom: { type: 'MultiPolygon', coordinates } } : null;
      }),
    );
  // Buildings are small; one cell each is enough.
  await shardDataset('buildings', (row: { the_geom: MultiPolygon }) =>
    middleCell(row, row.the_geom.coordinates),
  );
  await shardDataset('hydrants', (row: { the_geom: { coordinates: Position } }) =>
    middleCell(row, row.the_geom.coordinates),
  );
  // Each basin is tagged with the storm outfall it drains to, or '' when it's outside every
  // mapped storm sewer area (so the app can tell "checked" from "not known").
  const stormAreaOf = await loadStormAreas();
  await shardDataset('catchBasins', (row: { the_geom: { coordinates: Position } }) => {
    const area = stormAreaOf(row.the_geom.coordinates);
    return middleCell(
      { ...row, ms4_outfall: area?.outfall ?? '', ms4_water: area?.water ?? '' },
      row.the_geom.coordinates,
    );
  });
  await shardDataset('linkNyc', (row: { latitude?: string; longitude?: string }) =>
    row.latitude && row.longitude
      ? middleCell(row, [Number(row.longitude), Number(row.latitude)])
      : [],
  );

  await shardDataset('conEdStructures', (row: { LATITUDE: number; LONGITUDE: number }) =>
    middleCell(row, [row.LONGITUDE, row.LATITUDE]),
  );

  for (const name of [
    'signalsLpi',
    'signalsAccessible',
    'signalsExclusive',
    'elevations',
    'outfalls',
  ] as const)
    await shardDataset(name, (row: { the_geom: { coordinates: Position } }) =>
      middleCell(row, row.the_geom.coordinates),
    );

  // DEP files connection permits by lot with no location, so they go wherever their lot went.
  const lotCells = new Map<string, GridCell[]>();
  await shardDataset('serviceLines', (row: { tbbl: string; the_geom: MultiPolygon }) => {
    const placements = everyCell(row, row.the_geom.coordinates);
    lotCells.set(
      row.tbbl,
      placements.map(([cell]) => cell),
    );
    return placements;
  });
  const lotPlacements = (bbl: string | null, row: unknown): Placement[] =>
    (lotCells.get(bbl ?? '') ?? []).map((cell) => [cell, row]);
  await shardDataset('connectionPermits', (row: Parameters<typeof currentConnectionBbl>[0]) =>
    lotPlacements(currentConnectionBbl(row), row),
  );
  await shardDataset(
    'connectionPermitsHistoric',
    (row: Parameters<typeof historicConnectionBbl>[0]) =>
      lotPlacements(historicConnectionBbl(row), row),
  );
  lotCells.clear();
};

/**
 * New York's permits, grouped by block. They need only the street centerline, which also places
 * the permits that come with names only, so they can be built beside the layers. Returns how many
 * block groups they made.
 */
export const buildNycPermits = async ({
  shards,
  stats,
  elapsed,
}: NycPermitTools): Promise<number> => {
  let groupCount = 0;
  const streetRows: StreetRow[] = [];
  for await (const row of readRows(specOf('centerline'))) streetRows.push(row as StreetRow);
  const locate = blockLocator(streetsFromRows(streetRows));

  // Permits on one block can be filed years apart in either dataset; bucketing by borough and
  // street keeps each block's permits together so it is grouped once.
  const buckets = await createShardWriter(bucketDir);
  for (const dataset of ['permitsCurrent', 'permitsHistoric'] as PermitDataset[]) {
    const counts = { read: 0, rejected: 0 };
    for await (const row of readRows({ ...specOf(dataset), schema: permitSchema }, counts)) {
      const utility = classifyPermit(row.permittypedesc, row.permitteename, row.boroughname ?? '');
      const borough = row.boroughname ?? '';
      if (utility) {
        const tally = (stats.permits[borough] ??= { utilityRows: 0, withGeometry: 0, placed: 0 });
        tally.utilityRows += 1;
        if (row.wkt) tally.withGeometry += 1;
      } else if (classifyWork(row.permittypedesc, row.permitseriesshortdesc)) {
        (stats.work[borough] ??= { rows: 0, placed: 0 }).rows += 1;
      } else continue;
      const street = row.onstreetname
        ? `${borough}|${normalizeStreetName(row.onstreetname)}`
        : (row.wkt ?? row.permitnumber);
      await buckets.add(String(hashOf(street) % BUCKETS), dataset, row);
    }
    console.log(`${dataset}: ${counts.read.toLocaleString()} rows bucketed, ${elapsed()}`);
  }
  await buckets.flush();

  for (const bucket of await readdir(bucketDir)) {
    const rows: DatasetRow[] = (await readFile(join(bucketDir, bucket), 'utf8'))
      .split('\n')
      .filter(Boolean)
      .map((line) => {
        const tab = line.indexOf('\t');
        return {
          dataset: line.slice(0, tab) as PermitDataset,
          row: JSON.parse(line.slice(tab + 1)),
        };
      });
    const placed = new Set<string>();
    for (const group of groupPermits(rows, locate)) {
      groupCount += 1;
      for (const permit of group.properties.permits)
        placed.add(`${permit.dataset}|${permit.permitNumber}`);
      const geometry = group.geometry;
      if (!('coordinates' in geometry)) continue;
      // One cell per block: the app always loads the cells around the view, so a block reaching
      // into a neighbor still shows, and it isn't stored twice.
      for (const [cell] of middleCell(group, geometry.coordinates))
        await shards.add(cell.key, 'permitGroups', group);
    }
    // Street work goes in the same cells by the same rule, filed apart so it never draws a line.
    for (const group of groupWork(rows, locate)) {
      const geometry = group.geometry;
      if (!('coordinates' in geometry)) continue;
      for (const permit of group.properties.permits)
        placed.add(`${permit.dataset}|${permit.permitNumber}`);
      for (const [cell] of middleCell(group, geometry.coordinates))
        await shards.add(cell.key, 'workGroups', group);
    }
    for (const { row, dataset } of rows) {
      if (!placed.has(`${dataset}|${row.permitnumber}`)) continue;
      const borough = row.boroughname ?? '';
      const tally = classifyPermit(row.permittypedesc, row.permitteename, row.boroughname ?? '')
        ? stats.permits[borough]
        : stats.work[borough];
      if (tally) tally.placed += 1;
    }
  }
  return groupCount;
};
