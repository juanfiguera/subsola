import { z } from 'zod';

/**
 * How the New York OpenStreetMap base is kept current, by the rules of the server it comes from.
 * download.geofabrik.de/robots.txt disallows *.osm.pbf, *.osc.gz, state.txt and *updates* for
 * every client but pyosmium, and its technical page names pyosmium-up-to-date as a way to keep an
 * extract current from its diffs. So the nightly never downloads the extract: it updates a small
 * base with the real pyosmium-up-to-date, which sends its own "pyosmium/<version>" user agent with
 * ours appended, and the base itself is seeded once by hand (docs/osm.md).
 */

/** Appended by pyosmium-up-to-date to its own "pyosmium/<version>", so Geofabrik can reach us. */
export const SUBSOLA_AGENT = 'Subsola (+https://subsola.com)';

/** Keys in the private archive bucket: a seed the owner uploaded, and each good night's base. */
export const OSM_SEED_KEY = 'osm/new-york-seed.osm.pbf';
export const OSM_BACKUP_KEY = 'osm/new-york-base.osm.pbf';

// Geofabrik moved each US state into its own folder in November 2026 and redirects the old
// "new-york-updates" path, so a seed from either side of the move is New York's.
const NEW_YORK_UPDATES = /^\/north-america\/us\/new-york(\/updates|-updates)\/?$/;

export interface ReplicationHeader {
  baseUrl: string;
  sequence: number;
  /** When the data in the file was current, from the header Geofabrik and pyosmium write. */
  timestamp: Date;
}

const fileinfoSchema = z.object({
  header: z.object({ option: z.record(z.string(), z.string()) }),
});

/**
 * The replication header from `osmium fileinfo -j`. Throws unless it is Geofabrik's New York feed,
 * since a base without one can't be updated, and one from another region would be updated with
 * the wrong diffs.
 */
export const parseReplicationHeader = (fileinfoJson: string): ReplicationHeader => {
  const options = fileinfoSchema.parse(JSON.parse(fileinfoJson)).header.option;
  const baseUrl = options.osmosis_replication_base_url ?? '';
  const sequence = Number(options.osmosis_replication_sequence_number);
  // Osmosis state files escape colons; a header copied from one may keep the backslashes.
  const timestamp = new Date((options.osmosis_replication_timestamp ?? '').replaceAll('\\', ''));
  if (!URL.canParse(baseUrl)) throw new Error('The file has no replication base URL');
  const url = new URL(baseUrl);
  if (url.protocol !== 'https:' || url.hostname !== 'download.geofabrik.de')
    throw new Error(`The file updates from ${baseUrl}, not download.geofabrik.de`);
  if (!NEW_YORK_UPDATES.test(url.pathname))
    throw new Error(`The file updates from ${baseUrl}, not Geofabrik's New York feed`);
  if (!Number.isInteger(sequence) || sequence <= 0)
    throw new Error('The file has no replication sequence number');
  if (Number.isNaN(timestamp.getTime())) throw new Error('The file has no replication timestamp');
  return { baseUrl, sequence, timestamp };
};

export type UpdateStep = 'done' | 'more' | 'failed';

/**
 * What a pyosmium-up-to-date exit code means. 0 is up to date (or nothing new); 1 is some diffs
 * applied with more on the server, after a size cap or a network error it couldn't get past;
 * anything else left the file as it was.
 */
export const updateStep = (exitCode: number | null): UpdateStep =>
  exitCode === 0 ? 'done' : exitCode === 1 ? 'more' : 'failed';

/** Days between the base's data and now, for deciding whether it may still stand in. */
export const ageInDays = (timestamp: Date, now: Date = new Date()): number =>
  (now.getTime() - timestamp.getTime()) / 86_400_000;
