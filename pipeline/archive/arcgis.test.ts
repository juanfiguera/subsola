import { afterEach, describe, expect, it, vi } from 'vitest';
import { fetchLayer } from './arcgis';

const LAYER = 'https://example.test/FeatureServer/0';

/** A fake layer whose rows can change between requests, as a live layer's can mid-run. */
const fakeLayer = (initial: number[], change?: (ids: Set<number>, requests: number) => void) => {
  const ids = new Set(initial);
  let rowRequests = 0;
  vi.stubGlobal(
    'fetch',
    vi.fn(async (_url: string, init: RequestInit) => {
      const params = new URLSearchParams(String(init.body));
      if (params.get('returnIdsOnly') === 'true')
        return Response.json({ objectIdFieldName: 'OBJECTID', objectIds: [...ids] });
      const asked = (params.get('objectIds') ?? '').split(',').map(Number);
      const features = asked
        .filter((id) => ids.has(id))
        .map((id) => ({ attributes: { OBJECTID: id, name: `permit ${id}` } }));
      rowRequests += 1;
      change?.(ids, rowRequests);
      return Response.json({ features });
    }),
  );
};

const range = (from: number, to: number) =>
  Array.from({ length: to - from + 1 }, (_, index) => from + index);

afterEach(() => vi.unstubAllGlobals());

describe('fetchLayer', () => {
  it('reads every row of a layer that holds still', async () => {
    fakeLayer(range(1, 4001));
    const features = await fetchLayer('test', LAYER, ['name']);
    expect(features).toHaveLength(4001);
    expect(new Set(features.map((f) => f.attributes.OBJECTID)).size).toBe(4001);
  });

  // The case paging by offset missed: one row gone and one added keep the count at 4,001, and
  // the shifted offsets skipped a row that never left the layer.
  it('refuses a night when a row leaves and another arrives mid-read', async () => {
    fakeLayer(range(1, 4001), (ids, requests) => {
      if (requests !== 1) return;
      ids.delete(1);
      ids.add(4002);
    });
    await expect(fetchLayer('test', LAYER, ['name'])).rejects.toThrow(/ids after|missing/);
  });

  it('refuses a night when a row it listed is gone by the time it is read', async () => {
    fakeLayer(range(1, 1200), (ids, requests) => {
      if (requests === 1) ids.delete(1100);
    });
    await expect(fetchLayer('test', LAYER, ['name'])).rejects.toThrow(/1 missing/);
  });

  it('asks for the id field alongside the allowlist and nothing else', async () => {
    fakeLayer([1, 2]);
    await fetchLayer('test', LAYER, ['name']);
    const bodies = vi
      .mocked(fetch)
      .mock.calls.map(([, init]) => new URLSearchParams(String(init?.body)));
    const rowRequest = bodies.find((body) => body.has('objectIds'))!;
    expect(rowRequest.get('outFields')).toBe('OBJECTID,name');
  });
});
