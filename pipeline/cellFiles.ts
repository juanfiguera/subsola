import { promisify } from 'node:util';
import { gzip, gzipSync } from 'node:zlib';
import type { Feature, Geometry } from 'geojson';
import type { PermitGroupProperties } from '../src/sources/permits';
import type { WorkGroupProperties } from '../src/sources/work';
import { thinPermitLayers } from '../src/sources/cellPermits';
import { cellDetailOf } from '../src/sources/cellDetail';

/** The format pipeline/build.ts writes; src/sources/cells.ts reads it and format 1. */
export const CELL_FORMAT = 2;

const GZIP_OS_BYTE = 9;
const GZIP_OS_UNKNOWN = 255;

// Seven decimal places of a degree is about a centimeter, finer than any of these surveys.
const roundCoordinates = (_key: string, value: unknown) =>
  typeof value === 'number' && !Number.isInteger(value) ? Math.round(value * 1e7) / 1e7 : value;

// gzip records the OS that wrote the file (3 on Linux, 19 on macOS). Pinned to "unknown" so a
// laptop build and a nightly build of the same data are the same bytes and upload skips them.
const pinOs = (body: Buffer) => {
  body[GZIP_OS_BYTE] = GZIP_OS_UNKNOWN;
  return body;
};

const gzipAsync = promisify(gzip);

export interface CellFileBodies {
  cell: Buffer;
  detail: Buffer | null;
}

/** A cell and its detail file as JSON, before compression. */
const cellText = (
  key: string,
  credits: string,
  layers: Record<string, unknown[]>,
): { cell: string; detail: string | null } => {
  const { permitGroups = [], workGroups = [], ...rest } = layers;
  // Written by groupPermits, groupWork and the cities' builders from these types; read back as is.
  const permits = permitGroups as Feature<Geometry, PermitGroupProperties>[];
  const work = workGroups as Feature<Geometry, WorkGroupProperties>[];
  const keys = new Set<string>();
  for (const { properties } of [...permits, ...work]) {
    // The detail file finds a group by its key, so two in one cell would take each other's text.
    if (keys.has(properties.key)) throw new Error(`Cell ${key} has two groups ${properties.key}`);
    keys.add(properties.key);
  }
  const detail = cellDetailOf(key, permits, work);
  const thin = thinPermitLayers(permits, work);
  return {
    cell: JSON.stringify(
      {
        v: CELL_FORMAT,
        key,
        credits,
        ...rest,
        text: thin.text,
        permitGroups: thin.permitGroups,
        workGroups: thin.workGroups,
        ...(detail && { detail: detail.hash }),
      },
      roundCoordinates,
    ),
    detail: detail && JSON.stringify(detail),
  };
};

/**
 * One cell's files from its shards: the cell, and its detail file when any permit in it has a
 * purpose or status. `layers` is everything the shards held for the cell, by layer name.
 */
export const cellFiles = (
  key: string,
  credits: string,
  layers: Record<string, unknown[]>,
): CellFileBodies => {
  const text = cellText(key, credits, layers);
  return {
    cell: pinOs(gzipSync(text.cell)),
    detail: text.detail === null ? null : pinOs(gzipSync(text.detail)),
  };
};

/**
 * The same bytes as cellFiles, compressed on libuv's threads so the build can get on with the
 * next cell meanwhile.
 */
export const cellFilesAsync = async (
  key: string,
  credits: string,
  layers: Record<string, unknown[]>,
): Promise<CellFileBodies> => {
  const text = cellText(key, credits, layers);
  const [cell, detail] = await Promise.all([
    gzipAsync(text.cell),
    text.detail === null ? null : gzipAsync(text.detail),
  ]);
  return { cell: pinOs(cell), detail: detail && pinOs(detail) };
};
