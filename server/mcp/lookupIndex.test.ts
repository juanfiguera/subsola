import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Position } from 'geojson';
import { lookupPlace } from './lookup';
import { cellFiles } from '../../pipeline/cellFiles';
import { gridCellOf } from '../../src/grid';
import type { CellIndex } from '../../src/sources/cells';

const CELLS = 'https://cells.test';
// 1420 5th Ave, Seattle.
const ADDRESS: Position = [-122.3352, 47.6106];
const cell = gridCellOf(ADDRESS);
const INDEX: CellIndex = {
  v: 1,
  builtAt: '2026-12-26T00:00:00Z',
  osm: false,
  cells: { [cell.key]: 1 },
};

const locatorAnswer = () =>
  Response.json({
    candidates: [
      {
        score: 100,
        location: { x: ADDRESS[0], y: ADDRESS[1] },
        attributes: { StAddr: '1420 5TH AVE', City: 'Seattle' },
      },
    ],
  });

/** The Seattle locator, answering only once `answer` is called. */
const heldLocator = () => {
  let answer = () => undefined as void;
  const asked = new Promise<void>((resolveAsked) => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        resolveAsked();
        await new Promise<void>((resolve) => (answer = resolve));
        return locatorAnswer();
      }),
    );
  });
  return { asked, answer: () => answer() };
};

const files = cellFiles(cell.key, 'Credits', {});
const bucket = vi.fn(async (input: RequestInfo | URL) =>
  String(input) === `${CELLS}/${cell.key}.json.gz?built=${encodeURIComponent(INDEX.builtAt)}`
    ? new Response(new Uint8Array(files.cell))
    : new Response('not found', { status: 404 }),
);

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('lookupPlace', () => {
  it('asks for the build index while the geocoder is still working', async () => {
    const locator = heldLocator();
    const cellIndex = vi.fn(async () => INDEX);
    const found = lookupPlace(
      '1420 5th Ave, Seattle',
      60,
      { cellsUrl: CELLS, cellIndex, fetcher: bucket },
      undefined,
      'sea',
    );
    await locator.asked;
    expect(cellIndex).toHaveBeenCalledTimes(1);
    locator.answer();
    const result = await found;
    expect(result.ok).toBe(true);
    // The index asked for early is the one used.
    expect(cellIndex).toHaveBeenCalledTimes(1);
  });

  it('says the data is unavailable when the index failed while the address was found', async () => {
    const errors = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => locatorAnswer()),
    );
    const result = await lookupPlace(
      '1420 5th Ave, Seattle',
      60,
      {
        cellsUrl: CELLS,
        cellIndex: () => Promise.reject(new Error('bucket down')),
        fetcher: bucket,
      },
      undefined,
      'sea',
    );
    expect(result).toEqual({ ok: false, reason: 'data-unavailable', region: 'sea' });
    expect(errors).toHaveBeenCalledWith('[subsola mcp] cell index failed', 'Error: bucket down');
  });

  it('lets a failed index go quietly when the address is not found', async () => {
    const errors = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    vi.spyOn(console, 'info').mockImplementation(() => undefined);
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => Response.json({ candidates: [] })),
    );
    const result = await lookupPlace(
      '1420 5th Ave, Seattle',
      60,
      {
        cellsUrl: CELLS,
        cellIndex: () => Promise.reject(new Error('bucket down')),
        fetcher: bucket,
      },
      undefined,
      'sea',
    );
    expect(result).toMatchObject({ ok: false, reason: 'not-found' });
    expect(errors).not.toHaveBeenCalled();
  });
});
