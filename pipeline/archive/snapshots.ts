/**
 * Keeps a dated copy of permits in cities that aren't on the map (Boston, Cambridge, San Antonio,
 * Philadelphia and the rolling feeds in rollingFeeds.ts) each night in a private R2 bucket, so
 * history builds up before any of them is on the map. Nothing here is served: not on the map, the
 * MCP server or the site. See docs/archive.md.
 *
 *   pnpm archive-snapshots                reads R2_* from .env.r2 locally, or from the environment in CI
 *   pnpm archive-snapshots --out <dir>    writes <dir> instead of R2, for trying it locally
 *   pnpm archive-snapshots --only a,b     only these cities, whatever the day (a weekly feed's first copy)
 *
 * It writes only to R2_ARCHIVE_BUCKET, never to the cells bucket, which data.subsola.com serves to
 * anyone. Without R2_ARCHIVE_BUCKET it writes nothing.
 */
import { BOSTON_FIELDS, BOSTON_LAYERS, fetchBostonLayer, type BostonLayer } from './boston';
import { CAMBRIDGE_DATASET, CAMBRIDGE_FIELDS, fetchCambridge } from './cambridge';
import { PHILADELPHIA_FIELDS, PHILADELPHIA_LAYER, fetchPhiladelphia } from './philadelphia';
import { SAN_ANTONIO_FIELDS, SAN_ANTONIO_LAYER, fetchSanAntonio } from './sanAntonio';
import { fetchSpec, writtenFields } from './layers';
import { FEED_CITIES } from './rollingFeeds';
import { encodeSnapshot, snapshotKey, sortRows, withheldCounts } from './snapshotFiles';
import { folderStore, outFolder, privateBucketStore, type Store } from './store';

interface Source {
  city: string;
  dataset: string;
  publisher: string;
  source: string | readonly string[];
  licence: string;
  fields: readonly string[];
  fetch: () => Promise<Record<string, unknown>[]>;
  /** What a row is keyed and sorted by, so consecutive nights diff line by line. */
  key: (row: Record<string, unknown>) => string;
  /** 0 is Sunday: copied only on that UTC day. Unset is every night. */
  weekday?: number;
}

const SOURCES: readonly Source[] = [
  {
    city: 'boston',
    dataset: 'street-permits',
    publisher: 'City of Boston, Public Works Department (Street Access Awareness)',
    source: Object.values(BOSTON_LAYERS),
    licence: 'Not stated on the layers; check before publishing anything built on them',
    fields: [...BOSTON_FIELDS, 'lon', 'lat'],
    fetch: async () => {
      const rows: Record<string, unknown>[] = [];
      for (const layer of Object.keys(BOSTON_LAYERS) as BostonLayer[]) {
        const layerRows = await fetchBostonLayer(layer);
        console.log(`  boston ${layer}: ${layerRows.length.toLocaleString()} permits`);
        rows.push(...layerRows);
      }
      return rows;
    },
    key: (row) => `${String(row.layer)}\t${String(row.permit_number)}`,
  },
  {
    city: 'cambridge',
    dataset: 'excavation-permits',
    publisher: 'City of Cambridge, Department of Public Works',
    source: CAMBRIDGE_DATASET,
    licence: 'Open Data Commons Public Domain Dedication and License (PDDL)',
    fields: CAMBRIDGE_FIELDS,
    fetch: fetchCambridge,
    key: (row) => String(row.id).padStart(12, '0'),
  },
  {
    city: 'san-antonio',
    dataset: 'row-permits',
    publisher: 'City of San Antonio, Public Works Department (ROW Permitting)',
    source: SAN_ANTONIO_LAYER,
    licence: 'Not stated on the layer; check before publishing anything built on it',
    fields: [...SAN_ANTONIO_FIELDS, 'lon', 'lat'],
    fetch: fetchSanAntonio,
    key: (row) => String(row.RECORD_ID),
  },
  {
    city: 'philadelphia',
    dataset: 'lane-closures',
    publisher: 'City of Philadelphia, Streets Department (Lane Closures)',
    source: PHILADELPHIA_LAYER,
    licence:
      'City of Philadelphia open data terms; phila.gov site terms bar commercial use without permission, unconfirmed for open data',
    fields: [...PHILADELPHIA_FIELDS, 'paths'],
    fetch: fetchPhiladelphia,
    // A permit closes several street segments, one row each.
    key: (row) => `${String(row.permitnumber)}\t${String(row.seg_id)}`,
  },
  ...FEED_CITIES.map((feed): Source => ({
    city: feed.city,
    dataset: feed.dataset,
    publisher: feed.publisher,
    source: feed.layers.length === 1 ? feed.layers[0]!.url : feed.layers.map((spec) => spec.url),
    licence: feed.licence,
    fields: [...new Set(['layer', ...feed.layers.flatMap(writtenFields)])],
    fetch: async () => {
      const rows: Record<string, unknown>[] = [];
      for (const spec of feed.layers) {
        const layerRows = await fetchSpec(feed.city, spec);
        if (feed.layers.length > 1)
          console.log(`  ${feed.city} ${spec.layer}: ${layerRows.length.toLocaleString()} rows`);
        // Not push(...rows): Tampa's 161,000 arguments overflow the stack.
        for (const row of layerRows) rows.push(row);
      }
      return rows;
    },
    key: feed.key,
    weekday: feed.weekday,
  })),
];

/** `--only a,b`: the cities to run, or null for the night's usual set. */
const onlyCities = (argv: readonly string[]) => {
  const index = argv.indexOf('--only');
  if (index === -1) return null;
  const cities = (argv[index + 1] ?? '').split(',').filter(Boolean);
  const unknown = cities.filter((city) => !SOURCES.some((source) => source.city === city));
  if (cities.length === 0 || unknown.length > 0)
    throw new Error(`--only needs known cities; unknown: ${unknown.join(', ') || '(none given)'}`);
  return new Set(cities);
};

const snapshotOne = async (store: Store, source: Source, today: string) => {
  const rows = await source.fetch();
  // An empty answer is an outage or a moved dataset, not a city with no permits.
  if (rows.length === 0) throw new Error(`${source.city} sent no rows; not writing`);
  const sorted = sortRows(rows, source.key);
  const bytes = encodeSnapshot(sorted);
  const key = snapshotKey(source.city, source.dataset, today);
  await store.write(key, bytes, 'application/gzip');
  const keys = new Set(sorted.map(source.key));
  const meta = {
    city: source.city,
    dataset: source.dataset,
    publisher: source.publisher,
    source: source.source,
    licence: source.licence,
    fields: source.fields,
    lastRun: today,
    lastKey: key,
    rows: sorted.length,
    duplicateKeys: sorted.length - keys.size,
    withheld: withheldCounts(sorted),
    bytes: bytes.length,
  };
  await store.write(
    snapshotKey(source.city, 'meta', null),
    new TextEncoder().encode(`${JSON.stringify(meta, null, 2)}\n`),
    'application/json',
  );
  console.log(
    `${source.city}: ${sorted.length.toLocaleString()} rows, ${(bytes.length / 1e6).toFixed(2)} MB -> ${key}`,
  );
};

/** The store to write to, or null when there is nowhere safe to write. */
const chooseStore = (): Store | null => {
  const out = outFolder(process.argv);
  if (out) return folderStore(out);
  return privateBucketStore(process.env, 'no permit snapshot taken');
};

const main = async () => {
  const store = chooseStore();
  if (!store) return;
  const now = new Date();
  const today = now.toISOString().slice(0, 10);
  const only = onlyCities(process.argv);
  const tonight = SOURCES.filter((source) =>
    only
      ? only.has(source.city)
      : source.weekday === undefined || source.weekday === now.getUTCDay(),
  );
  // One city's outage never costs the others their night.
  for (const source of tonight) {
    try {
      await snapshotOne(store, source, today);
    } catch (error) {
      console.log(`::warning::${source.city} snapshot failed: ${(error as Error).message}`);
      process.exitCode = 1;
    }
  }
};

await main();
