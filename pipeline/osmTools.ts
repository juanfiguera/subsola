/**
 * The osmium and pyosmium commands the OpenStreetMap ingest runs. osmium comes from osmium-tool
 * (brew install osmium-tool, apt install osmium-tool); pyosmium-up-to-date from the osmium Python
 * package (pipx install osmium).
 */
import { execFile, spawn } from 'node:child_process';
import { copyFile, rename, rm } from 'node:fs/promises';
import { promisify } from 'node:util';
import { OSM_FILTERS } from '../src/sources/assets';
import {
  parseReplicationHeader,
  type ReplicationHeader,
  SUBSOLA_AGENT,
  updateStep,
} from './osmReplication';

const run = promisify(execFile);

// Each pass applies up to pyosmium's 1 GB of diffs, about three days of the whole planet's, so New
// York's catch up in one; the rest are for a pass a network error cut short.
const MAX_UPDATE_PASSES = 5;

export const readReplicationHeader = async (path: string): Promise<ReplicationHeader> => {
  const { stdout } = await run('osmium', ['fileinfo', '-j', path]);
  return parseReplicationHeader(stdout);
};

/**
 * Keeps only the nodes the app draws, which takes New York State's 480 MB extract to a few MB.
 * Each diff carries whole objects, so a node that gains a manhole tag arrives complete and one that
 * loses it is dropped on the next filter: updating the filtered file gives what updating the whole
 * extract and filtering it would. tags-filter keeps the replication header, which extract doesn't,
 * so the base is filtered here and only clipped to the city when the points are cut.
 */
export const filterBase = async (input: string, output: string): Promise<ReplicationHeader> => {
  await run('osmium', ['tags-filter', input, ...OSM_FILTERS, '-o', output, '--overwrite']);
  return readReplicationHeader(output);
};

const pyosmiumUpToDate = (path: string) =>
  new Promise<number | null>((resolve, reject) => {
    // The user agent is pyosmium's own; --user-agent only appends ours to it.
    const child = spawn('pyosmium-up-to-date', ['-v', '--user-agent', SUBSOLA_AGENT, path], {
      stdio: 'inherit',
    });
    child.on('error', reject);
    child.on('exit', resolve);
  });

/**
 * Brings the base at `path` up to Geofabrik's latest diff and filters it again. The base is only
 * replaced once both finish, so a failed night leaves yesterday's in place for the cache.
 */
export const updateBase = async (path: string): Promise<ReplicationHeader> => {
  const working = `${path}.updating.osm.pbf`;
  const filtered = `${path}.filtered.osm.pbf`;
  await copyFile(path, working);
  try {
    for (let pass = 1; ; pass++) {
      const step = updateStep(await pyosmiumUpToDate(working));
      if (step === 'done') break;
      if (step === 'failed' || pass === MAX_UPDATE_PASSES)
        throw new Error(`pyosmium-up-to-date stopped on pass ${pass} (${step})`);
    }
    const header = await filterBase(working, filtered);
    await rename(filtered, path);
    return header;
  } finally {
    await rm(working, { force: true });
    await rm(filtered, { force: true });
  }
};

/** The base's points inside `bbox`, one GeoJSON feature per line, for build-cells. */
export const exportPoints = async (base: string, bbox: string, clipped: string, output: string) => {
  await run('osmium', ['extract', '-b', bbox, base, '-o', clipped, '--overwrite']);
  await run('osmium', [
    'export',
    clipped,
    '-f',
    'geojsonseq',
    '--add-unique-id=type_id',
    '--format-option=print_record_separator=false',
    '-o',
    output,
    '--overwrite',
  ]);
};
