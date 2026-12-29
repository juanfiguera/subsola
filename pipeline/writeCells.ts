import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { gridCell, gridCellBounds } from '../src/grid';
import { creditLine, OSM_CREDIT } from '../src/attribution';
import { regionAt } from '../src/regions';
import { detailPath } from '../src/sources/cellDetail';
import { cellFilesAsync } from './cellFiles';
import { cellDir, shardDir } from './paths';

/** One written cell: its key, the cell file's bytes, and its detail file's bytes if it has one. */
export type CellSize = [key: string, cellBytes: number, detailBytes: number | null];

const writeCell = async (key: string): Promise<CellSize> => {
  const bundle: Record<string, unknown[]> = {};
  for (const line of (await readFile(join(shardDir, key), 'utf8')).split('\n')) {
    if (!line) continue;
    const tab = line.indexOf('\t');
    (bundle[line.slice(0, tab)] ??= []).push(JSON.parse(line.slice(tab + 1)));
  }
  // Each file carries its own credits, as ODbL and the cities' licenses ask of a copy that
  // travels without the site around it.
  const [i, j] = key.split('_').map(Number);
  const [west, south, east, north] = gridCellBounds(gridCell(i!, j!));
  const region = regionAt([(west + east) / 2, (south + north) / 2]);
  const credits = region ? creditLine(region.id) : OSM_CREDIT.text;
  const { cell, detail } = await cellFilesAsync(key, credits, bundle);
  await writeFile(join(cellDir, `${key}.json.gz`), cell);
  if (detail) await writeFile(join(cellDir, detailPath(key)), detail);
  return [key, cell.length, detail ? detail.length : null];
};

// A few cells in flight at once, so one cell's disk reads and writes and its gzip on libuv's
// threads overlap the next cell's JSON work on the main thread.
const CELLS_IN_FLIGHT = 4;

/** Writes the cell (and detail) files for these shards, sizes in the order of `keys`. */
export const writeCells = async (keys: string[]): Promise<CellSize[]> => {
  const sizes: CellSize[] = new Array(keys.length);
  let next = 0;
  const lane = async () => {
    while (next < keys.length) {
      const index = next++;
      sizes[index] = await writeCell(keys[index]!);
    }
  };
  await Promise.all(Array.from({ length: Math.min(CELLS_IN_FLIGHT, keys.length) }, lane));
  return sizes;
};
