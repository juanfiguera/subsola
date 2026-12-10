import { describe, expect, it, vi } from 'vitest';
import { DATA_ORIGIN, handleDataRequest } from './dataProxy';

const upstream = (body: string, status = 200, headers: Record<string, string> = {}) =>
  vi.fn(async () => new Response(body, { status, headers }));

describe('handleDataRequest', () => {
  it('serves a cell from the data host, with the headers the page reads it by', async () => {
    const fetcher = upstream('gz', 200, {
      'content-type': 'application/gzip',
      'cache-control': 'public, max-age=3600',
      'set-cookie': 'x=1',
    });
    const res = await handleDataRequest('-13_24.json.gz', fetcher);
    expect(fetcher).toHaveBeenCalledWith(`${DATA_ORIGIN}/-13_24.json.gz`, expect.anything());
    expect(res.status).toBe(200);
    expect(await res.text()).toBe('gz');
    expect(res.headers.get('content-type')).toBe('application/gzip');
    expect(res.headers.get('cache-control')).toBe('public, max-age=3600');
    expect(res.headers.get('set-cookie')).toBeNull();
  });

  it('keeps an address file name encoded as the page asked for it', async () => {
    const fetcher = upstream('{}');
    await handleDataRequest('addresses/v1/nyc/33_U%27.json.gz', fetcher);
    expect(fetcher).toHaveBeenCalledWith(
      `${DATA_ORIGIN}/addresses/v1/nyc/33_U%27.json.gz`,
      expect.anything(),
    );
  });

  it('passes a missing file through as missing', async () => {
    const res = await handleDataRequest('index.json', upstream('', 404));
    expect(res.status).toBe(404);
  });

  it('refuses anything but the build files, so it is no open proxy', async () => {
    const fetcher = upstream('nope');
    for (const path of [
      '../secret.json',
      'a/../../b.json',
      'index.html',
      '',
      'cells/',
      'a//b.json',
    ])
      expect((await handleDataRequest(path, fetcher)).status).toBe(404);
    expect(fetcher).not.toHaveBeenCalled();
  });
});
