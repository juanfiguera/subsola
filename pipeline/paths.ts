import { join, resolve } from 'node:path';

/** Where downloads and built cells go; outside the repo in the cloud, ./data locally. */
export const dataDir = resolve(process.env.SUBSOLA_DATA_DIR ?? 'data');

/** OpenStreetMap points cut from the Geofabrik-updated base by download-osm. */
export const osmPointsPath = join(dataDir, 'raw', 'osm', 'points.geojsonseq');

// The last complete download of each optional source, kept between nightly runs (see
// nightly.yml), so a server that turns us away for a night costs a day's freshness, not the layer.
export const lastGoodDir = (name: string) => join(dataDir, 'last-good', name);
// Older than this, a layer is better left out than shown as if current.
export const LAST_GOOD_MAX_DAYS = 30;

/**
 * New York State's OpenStreetMap nodes that the app draws, kept current by download-osm. It lives
 * with the last good copies so the nightly's existing cache carries it from night to night.
 */
export const osmBasePath = join(lastGoodDir('osm'), 'base.osm.pbf');

/** build-cells' working files: one file of tagged rows per cell, and NYC permits by street. */
export const shardDir = join(dataDir, 'shards');
export const bucketDir = join(dataDir, 'buckets');
/** New York's permit groups, built beside its layers and added to their shards after. */
export const nycPermitShardDir = join(dataDir, 'shards-nyc-permits');
/** build-cells' output, which upload-cells sends. */
export const cellDir = join(dataDir, 'cells');
