import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Geometry } from 'geojson';
import { loadCells, oneAtATime } from './cellLoads';
import { cellFiles } from '../../pipeline/cellFiles';
import { gridCell, type GridCell } from '../../src/grid';
import { permitGroupFeature, type PermitRecord } from '../../src/sources/permits';
import type { CellData } from '../../src/sources/cells';

const CELLS = 'https://cells.test';
const keepAll = (cell: CellData) => cell;

const record = (overrides: Partial<PermitRecord>): PermitRecord => ({
  permitNumber: 'SUUTIL0001',
  utility: 'gas',
  type: 'Utility Infrastructure',
  permittee: 'Puget Sound Energy',
  issued: '2026-10-01',
  workStart: '2026-10-15',
  workEnd: '2026-12-15',
  status: 'Issued',
  street: '5TH AVE between UNION ST and PIKE ST',
  purpose: 'Replace gas service',
  locationNote: undefined,
  mentionsMain: false,
  dataset: 'seaPermits',
  ...overrides,
});

const line: Geometry = {
  type: 'LineString',
  coordinates: [
    [-122.3352, 47.6106],
    [-122.3352, 47.6116],
  ],
};

/** A cell's files as format 2 writes them, its one permit numbered after the cell. */
const thinFiles = (cell: GridCell) =>
  cellFiles(cell.key, 'Credits', {
    permitGroups: [
      permitGroupFeature(`gas|${cell.key}`, line, [
        record({ permitNumber: `P${cell.key}`, purpose: `Purpose ${cell.key}` }),
      ]),
    ],
  });

/** A format 1 cell: every permit whole, no detail file beside it. */
const fullCell = (cell: GridCell) =>
  JSON.stringify({
    v: 1,
    key: cell.key,
    permitGroups: [
      permitGroupFeature(`gas|${cell.key}`, line, [
        record({ permitNumber: `P${cell.key}`, purpose: `Purpose ${cell.key}` }),
      ]),
    ],
  });

type Files = Record<string, BodyInit | null>;

/** A bucket holding `files` by path; anything else is a 404. */
const bucket = (files: Files) =>
  vi.fn(async (input: RequestInfo | URL) => {
    const path = String(input).slice(CELLS.length + 1);
    const body = files[path];
    return body === undefined || body === null
      ? new Response('not found', { status: 404 })
      : new Response(body);
  });

const thinBucket = (cells: GridCell[]): Files =>
  Object.fromEntries(
    cells.flatMap((cell) => {
      const files = thinFiles(cell);
      return [
        [`${cell.key}.json.gz`, new Uint8Array(files.cell)],
        [`detail/${cell.key}.json.gz`, files.detail && new Uint8Array(files.detail)],
      ];
    }),
  );

const purposesOf = (loaded: CellData[]) =>
  loaded.flatMap((cell) =>
    cell.permitGroups.flatMap((group) => group.properties.permits.map((permit) => permit.purpose)),
  );

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('loadCells', () => {
  const cells = [gridCell(1, 1), gridCell(1, 2), gridCell(2, 1)];

  it('asks for every cell and its detail file before any of them has landed', async () => {
    const files = thinBucket(cells);
    const held: (() => void)[] = [];
    const asked: string[] = [];
    const fetcher = vi.fn(async (input: RequestInfo | URL) => {
      asked.push(String(input));
      await new Promise<void>((resolve) => held.push(resolve));
      return bucket(files)(input);
    });
    const loading = loadCells({ cellsUrl: CELLS, timeoutMs: 1_000, fetcher }, cells, keepAll, true);
    await vi.waitFor(() => expect(asked).toHaveLength(6));
    expect(asked).toEqual(
      cells.flatMap((cell) => [
        `${CELLS}/${cell.key}.json.gz`,
        `${CELLS}/detail/${cell.key}.json.gz`,
      ]),
    );
    for (const release of held) release();
    const { loaded, failed } = await loading;
    expect(failed).toBe(0);
    expect(purposesOf(loaded)).toEqual(cells.map((cell) => `Purpose ${cell.key}`));
    // The detail file asked for with the cell was the one read; none was asked for again.
    expect(fetcher).toHaveBeenCalledTimes(6);
  });

  it('gives the cells back in the order asked, whatever order they land in', async () => {
    const files = thinBucket(cells);
    const delays: Record<string, number> = { '1_1': 30, '1_2': 15, '2_1': 0 };
    const fetcher = vi.fn(async (input: RequestInfo | URL) => {
      const key = String(input).match(/(\d+_\d+)\.json\.gz/)![1]!;
      await new Promise((resolve) => setTimeout(resolve, delays[key]));
      return bucket(files)(input);
    });
    const { loaded } = await loadCells(
      { cellsUrl: CELLS, timeoutMs: 1_000, fetcher },
      cells,
      keepAll,
      true,
    );
    expect(loaded.map((cell) => cell.permitGroups[0]!.properties.permits[0]!.permitNumber)).toEqual(
      cells.map((cell) => `P${cell.key}`),
    );
  });

  it('reads format 1 cells whole and drops their missing detail files without a word', async () => {
    const errors = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const fetcher = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      const cell = cells.find((each) => url === `${CELLS}/${each.key}.json.gz`);
      return cell ? new Response(fullCell(cell)) : new Response('not found', { status: 404 });
    });
    const { loaded, failed } = await loadCells(
      { cellsUrl: CELLS, timeoutMs: 1_000, fetcher },
      cells,
      keepAll,
      true,
    );
    expect(failed).toBe(0);
    expect(purposesOf(loaded)).toEqual(cells.map((cell) => `Purpose ${cell.key}`));
    expect(errors).not.toHaveBeenCalled();
  });

  it('keeps a cell whose detail file is missing, its permits without purposes', async () => {
    const errors = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const files = thinBucket(cells);
    files[`detail/${cells[1]!.key}.json.gz`] = null;
    const { loaded, failed } = await loadCells(
      { cellsUrl: CELLS, timeoutMs: 1_000, fetcher: bucket(files) },
      cells,
      keepAll,
      true,
    );
    expect(failed).toBe(0);
    expect(purposesOf(loaded)).toEqual([`Purpose ${cells[0]!.key}`, undefined, `Purpose 2_1`]);
    expect(loaded[1]!.permitGroups[0]!.properties.detailIn).toBeUndefined();
    expect(errors).toHaveBeenCalledWith(
      expect.stringContaining(`detail for cell ${cells[1]!.key} failed`),
      expect.any(String),
    );
  });

  it('asks again past the caches when the detail file is from another build than its cell', async () => {
    const [cell] = cells;
    const fresh = thinFiles(cell!);
    const stale = cellFiles(cell!.key, 'Credits', {
      permitGroups: [
        permitGroupFeature(`gas|${cell!.key}`, line, [
          record({ permitNumber: `P${cell!.key}`, purpose: 'Last night' }),
        ]),
      ],
    });
    const fetcher = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url === `${CELLS}/${cell!.key}.json.gz`) return new Response(new Uint8Array(fresh.cell));
      if (url === `${CELLS}/detail/${cell!.key}.json.gz`)
        return new Response(new Uint8Array(stale.detail!));
      if (url.startsWith(`${CELLS}/detail/${cell!.key}.json.gz?build=`))
        return new Response(new Uint8Array(fresh.detail!));
      return new Response('not found', { status: 404 });
    });
    const { loaded } = await loadCells(
      { cellsUrl: CELLS, timeoutMs: 1_000, fetcher },
      [cell!],
      keepAll,
      true,
    );
    expect(purposesOf(loaded)).toEqual([`Purpose ${cell!.key}`]);
    expect(fetcher).toHaveBeenCalledTimes(3);
  });

  it('counts a cell that fails and still loads the rest', async () => {
    const files = thinBucket(cells);
    files[`${cells[0]!.key}.json.gz`] = null;
    const { loaded, failed } = await loadCells(
      { cellsUrl: CELLS, timeoutMs: 1_000, fetcher: bucket(files) },
      cells,
      keepAll,
      true,
    );
    expect(failed).toBe(1);
    expect(purposesOf(loaded)).toEqual(cells.slice(1).map((cell) => `Purpose ${cell.key}`));
  });

  it('asks for no detail file when the permits need none', async () => {
    const fetcher = bucket(thinBucket(cells));
    await loadCells({ cellsUrl: CELLS, timeoutMs: 1_000, fetcher }, cells, keepAll, false);
    expect(fetcher.mock.calls.map(([url]) => String(url))).toEqual(
      cells.map((cell) => `${CELLS}/${cell.key}.json.gz`),
    );
  });

  it('reads one cell at a time, each trimmed before the next is unzipped', async () => {
    let reading = 0;
    let most = 0;
    // Unzipping is where a cell's read starts taking memory; trimming is where it ends.
    class CountedDecompression extends DecompressionStream {
      constructor(format: CompressionFormat) {
        super(format);
        reading += 1;
        most = Math.max(most, reading);
      }
    }
    vi.stubGlobal('DecompressionStream', CountedDecompression);
    const filter = (cell: CellData) => {
      reading -= 1;
      return cell;
    };
    const { loaded } = await loadCells(
      { cellsUrl: CELLS, timeoutMs: 1_000, fetcher: bucket(thinBucket(cells)) },
      cells,
      filter,
      false,
    );
    expect(loaded).toHaveLength(cells.length);
    expect(most).toBe(1);
  });
});

describe('oneAtATime', () => {
  it('runs tasks in the order given, never two together, past a failure', async () => {
    const turn = oneAtATime();
    const log: string[] = [];
    let running = 0;
    const task = (name: string, fail = false) =>
      turn(async () => {
        running += 1;
        log.push(`${name}:${running}`);
        await new Promise((resolve) => setTimeout(resolve, 5));
        running -= 1;
        if (fail) throw new Error(name);
        return name;
      });
    const results = await Promise.allSettled([task('a'), task('b', true), task('c')]);
    expect(log).toEqual(['a:1', 'b:1', 'c:1']);
    expect(results.map((result) => result.status)).toEqual(['fulfilled', 'rejected', 'fulfilled']);
  });
});
