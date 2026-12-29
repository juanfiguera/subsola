import { afterEach, describe, expect, it, vi } from 'vitest';
import { fetchCell, fetchCellIfBuilt } from './cells';
import { fetchConEdStructures } from './conEd';
import { isPaused, pausedNote, PAUSED_SOURCES } from './catalog';
import type { GridCell } from '../grid';

const line = {
  type: 'MultiLineString',
  coordinates: [
    [
      [-77.02, 38.9],
      [-77.01, 38.9],
    ],
  ],
};

// A cell built before the pause, still carrying DC Water's mains, Con Edison's structures and
// San Diego's street lamps beside layers that stay.
const oldCell = {
  v: 1,
  key: 'test',
  mains: [
    { id: 'dc-1', source: 'dcMains', the_geom: line },
    { id: 'sd-1', utility: 'sewer', source: 'sdSewers', the_geom: line },
  ],
  conEdStructures: [{ STRUCT_NUMBER: 'M123', LATITUDE: 40.75, LONGITUDE: -73.98 }],
  assets: [
    {
      kind: 'street-lamp',
      utility: null,
      title: 'Street lamp',
      facts: [],
      source: 'sdLights',
      lngLat: [-117.16, 32.71],
    },
    {
      kind: 'hydrant',
      utility: 'water',
      title: 'Hydrant',
      facts: [],
      source: 'sdHydrants',
      lngLat: [-117.16, 32.71],
    },
  ],
};

afterEach(() => vi.unstubAllGlobals());

describe('paused sources', () => {
  it('are the layers held back for their terms or a new sign-in, each with its owner and a lookup link', () => {
    expect(Object.keys(PAUSED_SOURCES).sort()).toEqual(
      [
        'conEdStructures',
        'dcMains',
        'dcServiceLines',
        'denServiceLines',
        'sdLights',
        'sdServiceLines',
        'sdSignals',
        'sfSewerMains',
        'sfSewerNodes',
        'sfSideSewers',
        'sjServiceLines',
      ].sort(),
    );
    expect(isPaused('sdHydrants')).toBe(false);
    expect(pausedNote('denServiceLines')).toBe(
      "Not shown while Subsola asks Denver Water for permission to republish it. Look it up on Denver Water's own site: https://www.denverwater.org/lead",
    );
    expect(pausedNote('sfSideSewers')).toBe(
      'Not shown while Subsola asks SF Public Works whether its map service, which now asks for a sign-in, is meant to be public. Ask SF Public Works for the records: https://sfpublicworks.org/records',
    );
  });

  it('are dropped from a cell built before the pause, on every path that reads cells', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(JSON.stringify(oldCell))),
    );
    const data = await fetchCell('https://data.example', { key: 'test' } as GridCell);
    expect(data.mains.map((main) => main.source)).toEqual(['sdSewers']);
    expect(data.assets.map((asset) => asset.properties.sourceKey)).toEqual(['sdHydrants']);
  });

  it("never asks Con Edison's server while its map is paused", async () => {
    const fetchSpy = vi.fn();
    vi.stubGlobal('fetch', fetchSpy);
    expect(await fetchConEdStructures([-73.98, 40.75], 200)).toEqual([]);
    expect(fetchSpy).not.toHaveBeenCalled();
  });
});

describe('a cell read without the index', () => {
  const cell = { key: '-12_26', i: -12, j: 26 } as GridCell;

  it('is null when the build has no file for it', async () => {
    const fetcher = vi.fn(async () => new Response('', { status: 404 }));
    expect(await fetchCellIfBuilt('https://data.example', cell, undefined, fetcher)).toBeNull();
    expect(fetcher).toHaveBeenCalledWith('https://data.example/-12_26.json.gz', {
      signal: undefined,
    });
  });

  it('fails on any other error, so a broken host is not taken for an empty one', async () => {
    const fetcher = vi.fn(async () => new Response('', { status: 503 }));
    await expect(
      fetchCellIfBuilt('https://data.example', cell, undefined, fetcher),
    ).rejects.toThrow('503');
  });

  it('reads a cell the same as fetchCell does', async () => {
    const fetcher = async () => new Response(JSON.stringify({ ...oldCell, key: cell.key }));
    const direct = await fetchCellIfBuilt('https://data.example', cell, undefined, fetcher);
    const indexed = await fetchCell('https://data.example', cell, undefined, fetcher);
    expect(direct).toEqual(indexed);
    expect(direct?.mains.map((main) => main.source)).toEqual(['sdSewers']);
  });
});
