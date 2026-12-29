/**
 * Turns the downloads in data/raw into one bundle per 250 m cell in data/cells, holding the rows
 * the app would have fetched for that ground. Permits are grouped by block here, since placing
 * blocks is the slow part; everything else stays as rows for the app to convert as usual.
 *
 *   pnpm build-cells
 *
 * Cities never share a cell, so each city's shards are built in a worker process of its own, as
 * many at once as there are cores, New York first since it takes longest; its layers and its
 * permits each get a worker. As a city finishes, its cells are written by whichever workers are
 * free. The files are the same bytes either way;
 * SUBSOLA_BUILD_SEQUENTIAL=1 runs it all in this one process, one city after another, for
 * debugging, and SUBSOLA_BUILD_WORKERS=n sets how many workers.
 */
import { existsSync } from 'node:fs';
import { mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { availableParallelism } from 'node:os';
import { dirname, join } from 'node:path';
import { z } from 'zod';
import { creditLine, OSM_CREDIT } from '../src/attribution';
import { REGIONS, type RegionId } from '../src/regions';
import { detailPath } from '../src/sources/cellDetail';
import { buildsCity } from './city';
import {
  elapsedSince,
  type CityShards,
  type DatasetCounts,
  type NycPermitShards,
} from './cityShards';
import { runBuildTask, type BuildResult, type BuildTask } from './buildTasks';
import { startBuildWorker } from './buildWorkers';
import { runTasks, type TaskRunner } from './taskPool';
import type { CellSize } from './writeCells';
import { bucketDir, cellDir, dataDir, nycPermitShardDir, osmPointsPath, shardDir } from './paths';
import type { PermitTallies, WorkTallies } from './nyc/build';

interface Stats {
  datasets: Record<string, DatasetCounts>;
  permits: PermitTallies;
  /** Non-utility street openings (work.ts), by borough. */
  work: WorkTallies;
  cells: number;
  bytes: number;
  /** The cells' detail files (cellDetail.ts), which the app reads only for a card or the report. */
  detailBytes: number;
}

// The order the cities' layers went into stats.json when they were built one after another.
const CITY_ORDER: RegionId[] = [
  'nyc',
  'dc',
  'sf',
  'la',
  'sd',
  'sea',
  'den',
  'chi',
  'dal',
  'sj',
  'mia',
];

// Split finer than one batch per worker, since cells differ in size (Midtown's against Staten
// Island's) and a worker left with the heavy end would hold up the rest.
const CELL_BATCHES_PER_WORKER = 4;
const MIN_CELL_BATCH = 100;

const optionsSchema = z.object({
  SUBSOLA_BUILD_SEQUENTIAL: z.enum(['', '0', '1']).default(''),
  SUBSOLA_BUILD_WORKERS: z.coerce.number().int().positive().optional(),
});

const batchesOf = (keys: string[], size: number): string[][] =>
  Array.from({ length: Math.ceil(keys.length / size) }, (_, i) =>
    keys.slice(i * size, (i + 1) * size),
  );

const main = async () => {
  const startedAt = Date.now();
  const options = optionsSchema.parse(process.env);
  const sequential = options.SUBSOLA_BUILD_SEQUENTIAL === '1';
  await Promise.all(
    [shardDir, nycPermitShardDir, bucketDir, cellDir].map((dir) =>
      rm(dir, { recursive: true, force: true }),
    ),
  );
  await mkdir(join(cellDir, dirname(detailPath('_'))), { recursive: true });

  const cities = CITY_ORDER.filter((city) => buildsCity(city));
  const missing = REGIONS.filter((region) => !CITY_ORDER.includes(region.id));
  if (missing.length) throw new Error(`build.ts has no place in CITY_ORDER for ${missing[0]!.id}`);

  const workerCount = sequential ? 1 : (options.SUBSOLA_BUILD_WORKERS ?? availableParallelism());
  const batchSize = (keys: string[]) =>
    sequential
      ? Math.max(keys.length, 1)
      : Math.max(MIN_CELL_BATCH, Math.ceil(keys.length / (workerCount * CELL_BATCHES_PER_WORKER)));

  const shardsByCity = new Map<RegionId, CityShards>();
  const cityOfCell = new Map<string, RegionId>();
  const sizes = new Map<string, CellSize>();
  // Two cities in one cell would each write half of it, and in whichever order they finished.
  const claim = (city: RegionId, keys: string[]) => {
    for (const key of keys) {
      const other = cityOfCell.get(key);
      if (other)
        throw new Error(`${city} and ${other} both have cell ${key}; build them one at a time`);
      cityOfCell.set(key, city);
    }
  };
  const cellTasks = (keys: string[]): BuildTask[] =>
    batchesOf(keys, batchSize(keys)).map((batch) => ({ kind: 'cells', keys: batch }));

  // New York's layers and permits are built side by side, and put together once both are done.
  let nycLayers: CityShards | null = null;
  let nycPermits: NycPermitShards | null = null;
  const finishNycWhenReady = (): BuildTask[] =>
    nycLayers && nycPermits
      ? [{ kind: 'nycFinish', layerKeys: nycLayers.keys, permitKeys: nycPermits.keys }]
      : [];

  const onResult = (task: BuildTask, result: BuildResult): BuildTask[] => {
    switch (result.kind) {
      case 'cells':
        for (const size of result.sizes) sizes.set(size[0], size);
        return [];
      case 'city': {
        if (task.kind !== 'city') throw new Error(`A ${task.kind} task came back as a city`);
        if (task.city === 'nyc') {
          nycLayers = result.shards;
          return finishNycWhenReady();
        }
        claim(task.city, result.shards.keys);
        shardsByCity.set(task.city, result.shards);
        return cellTasks(result.shards.keys);
      }
      case 'nycPermits':
        nycPermits = result.shards;
        return finishNycWhenReady();
      case 'nycFinish': {
        if (!nycLayers || !nycPermits) throw new Error('New York finished before it was built');
        claim('nyc', result.keys);
        const { permits, work, groupCount } = nycPermits;
        shardsByCity.set('nyc', {
          ...nycLayers,
          permits,
          work,
          groupCount,
          osmPlaced: result.osmPlaced,
          keys: result.keys,
        });
        return cellTasks(result.keys);
      }
    }
  };

  // New York first, since it takes longest.
  const firstTasks = cities.flatMap((city): BuildTask[] =>
    city === 'nyc'
      ? [
          { kind: 'city', city, startedAt },
          { kind: 'nycPermits', startedAt },
        ]
      : [{ kind: 'city', city, startedAt }],
  );
  const workers = sequential ? [] : Array.from({ length: workerCount }, startBuildWorker);
  const runners: TaskRunner<BuildTask, BuildResult>[] = sequential
    ? [runBuildTask]
    : workers.map((worker) => worker.run);
  console.log(
    sequential
      ? 'Building cities one after another in this process'
      : `Building cities in ${workerCount} worker processes`,
  );
  try {
    await runTasks(firstTasks, runners, onResult);
  } finally {
    for (const worker of workers) worker.stop();
  }

  const stats: Stats = { datasets: {}, permits: {}, work: {}, cells: 0, bytes: 0, detailBytes: 0 };
  let groupCount = 0;
  for (const city of cities) {
    const shards = shardsByCity.get(city)!;
    Object.assign(stats.datasets, shards.datasets);
    Object.assign(stats.permits, shards.permits);
    Object.assign(stats.work, shards.work);
    groupCount += shards.groupCount;
  }

  const hasOsm = existsSync(osmPointsPath);
  if (hasOsm) {
    const read = (await readFile(osmPointsPath, 'utf8')).split('\n').filter(Boolean).length;
    let placed = 0;
    for (const city of cities) placed += shardsByCity.get(city)!.osmPlaced;
    stats.datasets.osm = { read, rejected: 0, cells: placed, placed };
    console.log(`osm: ${placed.toLocaleString()} of ${read.toLocaleString()} points placed`);
  } else console.warn(`No ${osmPointsPath}; run pnpm download-osm for OpenStreetMap's points.`);

  await rm(bucketDir, { recursive: true, force: true });
  await rm(nycPermitShardDir, { recursive: true, force: true });
  console.log(`permits: ${groupCount.toLocaleString()} block groups, ${elapsedSince(startedAt)}`);

  // The index lists cells in the shard directory's order, as it did when one process wrote them.
  const index: Record<string, number> = {};
  for (const key of await readdir(shardDir)) {
    const size = sizes.get(key);
    if (!size) throw new Error(`Cell ${key} has a shard but no cell file was written`);
    const [, cellBytes, detailBytes] = size;
    if (detailBytes !== null) stats.detailBytes += detailBytes;
    index[key] = cellBytes;
    stats.cells += 1;
    stats.bytes += cellBytes;
  }
  if (stats.cells !== sizes.size)
    throw new Error(`Wrote ${sizes.size} cells but found ${stats.cells} shards`);
  await rm(shardDir, { recursive: true, force: true });
  await writeFile(
    join(cellDir, 'index.json'),
    JSON.stringify({
      v: 1,
      builtAt: new Date().toISOString(),
      osm: hasOsm,
      credits: {
        ...Object.fromEntries(REGIONS.map((region) => [region.id, creditLine(region.id)])),
        osm: `${OSM_CREDIT.text} OpenStreetMap-derived layers (osm, and signals matched against it) are under ODbL 1.0: https://opendatacommons.org/licenses/odbl/1-0/`,
        all: 'https://subsola.com/credits',
      },
      cells: index,
    }),
  );
  await writeFile(join(dataDir, 'stats.json'), JSON.stringify(stats, null, 2));
  console.log(
    `${stats.cells.toLocaleString()} cells, ${(stats.bytes / 1e6).toFixed(0)} MB and ${(stats.detailBytes / 1e6).toFixed(0)} MB of detail, ${elapsedSince(startedAt)}`,
  );
};

await main();
