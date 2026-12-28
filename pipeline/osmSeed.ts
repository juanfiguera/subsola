/**
 * Seeds the OpenStreetMap base from an extract the owner downloaded by hand. Geofabrik's
 * robots.txt keeps scripts other than pyosmium off its .osm.pbf files, and pyosmium only updates a
 * file it already has, so the first copy comes from a person in a browser (docs/osm.md).
 *
 *   pnpm osm-seed ~/Downloads/new-york-latest.osm.pbf
 *
 * Writes the filtered base where download-osm keeps it and, when R2_ARCHIVE_BUCKET is set (from
 * .env.r2), uploads it as the seed the next nightly takes in place of its cached base.
 */
import { existsSync } from 'node:fs';
import { mkdir, readFile, rename } from 'node:fs/promises';
import { dirname } from 'node:path';
import { privateBucketStore } from './archive/store';
import { OSM_SEED_KEY } from './osmReplication';
import { filterBase } from './osmTools';
import { osmBasePath } from './paths';

const main = async () => {
  const extract = process.argv[2];
  if (!extract)
    throw new Error('Usage: pnpm osm-seed <path to the New York .osm.pbf from Geofabrik>');
  // Geofabrik's file can download as new-york-latest.osm.pbf or with its date, new-york-261226.
  if (!existsSync(extract))
    throw new Error(
      `No file at ${extract}. The download may carry its date in the name: try ls ~/Downloads/new-york-*.osm.pbf`,
    );
  await mkdir(dirname(osmBasePath), { recursive: true });
  const filtered = `${osmBasePath}.seed.osm.pbf`;
  const header = await filterBase(extract, filtered);
  await rename(filtered, osmBasePath);
  console.log(
    `Base at ${osmBasePath}: sequence ${header.sequence} (${header.timestamp.toISOString()}) of ${header.baseUrl}`,
  );
  const store = privateBucketStore(
    process.env,
    'the seed stays local; the nightly will not see it',
  );
  if (!store) return;
  await store.write(OSM_SEED_KEY, await readFile(osmBasePath), 'application/octet-stream');
  console.log(`Uploaded as ${OSM_SEED_KEY}; the next nightly takes it in place of its cached base`);
};

await main();
