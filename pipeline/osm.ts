/**
 * OpenStreetMap's manholes, street lamps and traffic signals for the five boroughs. Writes
 * data/raw/osm/points.geojsonseq for build-cells.
 *
 * Geofabrik's robots.txt lets only pyosmium fetch its extracts and diffs, so the nightly keeps a
 * small filtered base of New York State's nodes (with the Actions cache's last good copies) and
 * brings it up to date each night with pyosmium-up-to-date (pipeline/osmReplication.ts). The base
 * is seeded once by hand from a download in a browser (pnpm osm-seed, docs/osm.md). The app never
 * asks OpenStreetMap's volunteer-run Overpass servers, whose usage policy rules out commercial use.
 *
 * A night the update fails, the base as it stands is used if it is no older than
 * LAST_GOOD_MAX_DAYS, then the last good points, so an outside server can't stop every city.
 *
 *   pnpm download-osm      needs osmium-tool and pyosmium-up-to-date (pipx install osmium)
 */
import { existsSync } from 'node:fs';
import { copyFile, mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { privateBucketStore, type Store } from './archive/store';
import { ageInDays, OSM_BACKUP_KEY, OSM_SEED_KEY, type ReplicationHeader } from './osmReplication';
import { exportPoints, readReplicationHeader, updateBase } from './osmTools';
import { dataDir, LAST_GOOD_MAX_DAYS, lastGoodDir, osmBasePath, osmPointsPath } from './paths';

// The five boroughs with a little margin; the build keeps only points in cells that have city data.
const NYC_BBOX = '-74.27,40.49,-73.69,40.92';

const osmDir = join(dataDir, 'raw', 'osm');
const lastGood = lastGoodDir('osm');
const lastGoodPoints = join(lastGood, 'points.geojsonseq');
const lastGoodSavedAt = join(lastGood, 'saved-at');

type BaseSource = 'seed' | 'cache' | 'backup';

/** Writes a base from R2 beside the cached one and swaps it in only once its header checks out. */
const takeFromStore = async (store: Store, key: string): Promise<boolean> => {
  const bytes = await store.read(key);
  if (!bytes) return false;
  const incoming = `${osmBasePath}.incoming.osm.pbf`;
  await writeFile(incoming, bytes);
  try {
    const header = await readReplicationHeader(incoming);
    console.log(`Base from R2 ${key}, sequence ${header.sequence} of ${header.baseUrl}`);
  } catch (error) {
    await rm(incoming, { force: true });
    throw error;
  }
  await rename(incoming, osmBasePath);
  return true;
};

/**
 * A seed the owner uploaded wins, since it's there to replace a base too old to update; then the
 * cached base; then last good night's backup in R2, for when the Actions cache was evicted.
 */
const loadBase = async (store: Store | null): Promise<BaseSource> => {
  if (store && (await takeFromStore(store, OSM_SEED_KEY))) return 'seed';
  if (existsSync(osmBasePath)) return 'cache';
  if (store && (await takeFromStore(store, OSM_BACKUP_KEY))) return 'backup';
  throw new Error(`No OpenStreetMap base at ${osmBasePath}; seed one with pnpm osm-seed`);
};

const cutPoints = async (header: ReplicationHeader) => {
  await exportPoints(osmBasePath, NYC_BBOX, join(osmDir, 'nyc.osm.pbf'), osmPointsPath);
  const points = (await readFile(osmPointsPath, 'utf8')).split('\n').filter(Boolean).length;
  console.log(
    `${points.toLocaleString()} points as of ${header.timestamp.toISOString()} in ${osmPointsPath}`,
  );
};

/** Cuts points from the base as it stands after a failed update; says whether it was recent enough. */
const useBaseAsIs = async () => {
  if (!existsSync(osmBasePath)) return false;
  let header: ReplicationHeader;
  try {
    header = await readReplicationHeader(osmBasePath);
  } catch (error) {
    console.error(`The cached base is unreadable too: ${(error as Error).message}`);
    return false;
  }
  if (!(ageInDays(header.timestamp) <= LAST_GOOD_MAX_DAYS)) return false;
  await cutPoints(header);
  console.log(
    `::warning::OpenStreetMap points: update failed, using the base from ${header.timestamp.toISOString().slice(0, 10)}`,
  );
  return true;
};

/** Puts back the last good points after a failed night; says whether there were any recent enough. */
const restoreLastGood = async () => {
  if (!existsSync(lastGoodPoints) || !existsSync(lastGoodSavedAt)) return false;
  const savedAt = (await readFile(lastGoodSavedAt, 'utf8')).trim();
  if (!(ageInDays(new Date(savedAt)) <= LAST_GOOD_MAX_DAYS)) return false;
  await copyFile(lastGoodPoints, osmPointsPath);
  console.log(
    `::warning::OpenStreetMap points: using the last good copy, from ${savedAt.slice(0, 10)}`,
  );
  return true;
};

/** Keeps tonight's base in R2 too, so an evicted Actions cache doesn't mean seeding by hand again. */
const backUp = async (store: Store, source: BaseSource) => {
  try {
    await store.write(OSM_BACKUP_KEY, await readFile(osmBasePath), 'application/octet-stream');
    if (source === 'seed') await store.remove(OSM_SEED_KEY);
  } catch (error) {
    // The points are already good; a missed backup only matters if the cache is lost too.
    console.log(`::warning::OpenStreetMap base not backed up to R2: ${(error as Error).message}`);
  }
};

const main = async () => {
  await mkdir(osmDir, { recursive: true });
  await mkdir(lastGood, { recursive: true });
  const store = privateBucketStore(process.env, 'the OpenStreetMap base has no copy in R2');
  let source: BaseSource;
  try {
    source = await loadBase(store);
    await cutPoints(await updateBase(osmBasePath));
  } catch (error) {
    console.error(error);
    // With nothing recent enough the night fails, so a feed that stopped is noticed within a month.
    if ((await useBaseAsIs()) || (await restoreLastGood())) return;
    throw error;
  }
  await copyFile(osmPointsPath, lastGoodPoints);
  await writeFile(lastGoodSavedAt, new Date().toISOString());
  if (store) await backUp(store, source);
};

await main();
