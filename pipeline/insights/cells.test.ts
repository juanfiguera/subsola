import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';
import type { Geometry } from 'geojson';
import { cellFiles } from '../cellFiles';
import { permitGroupFeature, type PermitRecord } from '../../src/sources/permits';

const line: Geometry = {
  type: 'LineString',
  coordinates: [
    [-73.99, 40.73],
    [-73.98, 40.74],
  ],
};

const permit = (overrides: Partial<PermitRecord>): PermitRecord => ({
  permitNumber: 'M01-1',
  utility: 'gas',
  type: 'GAS SERVICE',
  permittee: ' CONSOLIDATED EDISON ',
  issued: '2025-06-01',
  workStart: '2025-06-02',
  workEnd: '2025-07-01',
  status: 'ISSUED',
  street: 'BROADWAY between W 42 ST and W 43 ST',
  purpose: 'NEW SERVICE',
  locationNote: undefined,
  mentionsMain: false,
  dataset: 'permitsCurrent',
  ...overrides,
});

let dir: string;

beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), 'subsola-insights-'));
  process.env.SUBSOLA_DATA_DIR = dir;
  const cells = join(dir, 'cells');
  await mkdir(join(cells, 'detail'), { recursive: true });
  await writeFile(join(cells, 'index.json'), JSON.stringify({ builtAt: '2026-12-26T00:00:00Z' }));
  const group = (key: string, number: string) =>
    permitGroupFeature(key, line, [permit({ permitNumber: number })]);
  // One cell from before the detail split, one after, with its detail file beside it.
  await writeFile(
    join(cells, '-1_1.json.gz'),
    gzipSync(JSON.stringify({ v: 1, key: '-1_1', permitGroups: [group('gas|A|B|C|D', 'M01-1')] })),
  );
  const thin = cellFiles('-1_2', 'Credits', { permitGroups: [group('gas|E|F|G|H', 'M01-2')] });
  await writeFile(join(cells, '-1_2.json.gz'), thin.cell);
  await writeFile(join(cells, 'detail', '-1_2.json.gz'), thin.detail!);
});

afterAll(async () => {
  delete process.env.SUBSOLA_DATA_DIR;
  await rm(dir, { recursive: true, force: true });
});

describe('readCells', () => {
  it('reads the permits of cells in either format, and not the detail files', async () => {
    const { readCells } = await import('./cells');
    const { digs } = await readCells();
    expect(digs).toHaveLength(2);
    expect(digs.map((dig) => [dig.block, dig.holder, dig.opening])).toEqual([
      ['A|B|C|D', 'CONSOLIDATED EDISON', true],
      ['E|F|G|H', 'CONSOLIDATED EDISON', true],
    ]);
  });
});
