import { describe, expect, it, vi } from 'vitest';
import { createDataFetch } from './dataFallback';

const PRIMARY = 'https://data.subsola.com';
const FALLBACK = 'https://subsola.com/data';

describe('createDataFetch', () => {
  it('uses the data host while it answers', async () => {
    const fetcher = vi.fn(async () => new Response('ok'));
    const data = createDataFetch(PRIMARY, FALLBACK, { fetcher });
    await data.fetch(`${PRIMARY}/index.json`);
    expect(fetcher).toHaveBeenCalledWith(`${PRIMARY}/index.json`, undefined);
    expect(data.base()).toBe(PRIMARY);
  });

  it('moves to the site address after a network failure, for the rest of the visit', async () => {
    const fetcher = vi.fn(async (url: string) => {
      if (url.startsWith(PRIMARY)) throw new TypeError('Failed to fetch');
      return new Response('ok');
    });
    const onSwitch = vi.fn();
    const data = createDataFetch(PRIMARY, FALLBACK, {
      fetcher: fetcher as unknown as typeof fetch,
      onSwitch,
    });
    expect(await (await data.fetch(`${PRIMARY}/index.json`)).text()).toBe('ok');
    await data.fetch(`${PRIMARY}/-13_24.json.gz`);
    expect(fetcher.mock.calls.map(([url]) => url)).toEqual([
      `${PRIMARY}/index.json`,
      `${FALLBACK}/index.json`,
      `${FALLBACK}/-13_24.json.gz`,
    ]);
    expect(onSwitch).toHaveBeenCalledTimes(1);
    expect(data.base()).toBe(FALLBACK);
  });

  it('keeps a real answer from the data host, even an error status', async () => {
    const fetcher = vi.fn(async () => new Response('', { status: 404 }));
    const data = createDataFetch(PRIMARY, FALLBACK, { fetcher });
    expect((await data.fetch(`${PRIMARY}/missing.json`)).status).toBe(404);
    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  it('does not switch when the reader moved on and the request was aborted', async () => {
    const controller = new AbortController();
    controller.abort();
    const fetcher = vi.fn(async () => {
      throw new TypeError('Failed to fetch');
    });
    const data = createDataFetch(PRIMARY, FALLBACK, { fetcher });
    await expect(data.fetch(`${PRIMARY}/a.json`, { signal: controller.signal })).rejects.toThrow();
    expect(data.base()).toBe(PRIMARY);
  });

  it('leaves other hosts alone', async () => {
    const fetcher = vi.fn(async () => new Response('ok'));
    const data = createDataFetch(PRIMARY, FALLBACK, { fetcher });
    await data.fetch('https://data.cityofnewyork.us/x.json');
    expect(fetcher).toHaveBeenCalledWith('https://data.cityofnewyork.us/x.json', undefined);
  });
});
