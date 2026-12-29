import { describe, expect, it, vi } from 'vitest';
import { keyedByBuild } from './edgeCache';

const BUILT = '2026-12-28T20:37:56.671Z';
const CELL = 'https://data.subsola.com/-12_25.json.gz';

describe('keyedByBuild', () => {
  it('names the build in a plain bucket URL and keeps only successes at the edge', async () => {
    const fetcher = vi.fn<typeof fetch>(async () => new Response('ok'));
    await keyedByBuild(fetcher, BUILT)(CELL, { signal: AbortSignal.timeout(1000) });
    const [url, init] = fetcher.mock.calls[0] as unknown as [string, RequestInit & { cf: unknown }];
    expect(url).toBe(`${CELL}?built=2026-12-28T20%3A37%3A56.671Z`);
    expect(init.signal).toBeInstanceOf(AbortSignal);
    expect(init.cf).toEqual({ cacheTtlByStatus: { '200-299': 86400, '300-599': 0 } });
  });

  it('gives two builds two different URLs', async () => {
    const fetcher = vi.fn<typeof fetch>(async () => new Response('ok'));
    await keyedByBuild(fetcher, BUILT)(CELL);
    await keyedByBuild(fetcher, '2026-12-29T20:00:00.000Z')(CELL);
    const [first, second] = fetcher.mock.calls.map(([url]) => String(url));
    expect(first).not.toBe(second);
  });

  it('leaves a URL with its own query alone, such as a retry past the caches', async () => {
    const fetcher = vi.fn<typeof fetch>(async () => new Response('ok'));
    const retry = 'https://data.subsola.com/detail/-12_25.json.gz?build=abc';
    await keyedByBuild(fetcher, BUILT)(retry);
    expect(fetcher).toHaveBeenCalledWith(retry, undefined);
  });
});
