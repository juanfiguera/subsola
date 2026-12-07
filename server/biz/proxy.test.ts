import { describe, expect, it, vi } from 'vitest';
import { handleBizProxy } from './proxy';

const request = () =>
  new Request('https://subsola.com/api/biz/v1/pdf-requests', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Origin: 'https://subsola.com' },
    body: '{"email":"pat@example.com"}',
  });

describe('handleBizProxy', () => {
  it('answers 503 biz_unavailable without a binding', async () => {
    const res = await handleBizProxy(request(), undefined);
    expect(res.status).toBe(503);
    expect(await res.json()).toEqual({ error: 'biz_unavailable' });
  });

  it('forwards the request unchanged and passes the answer back', async () => {
    const fetch = vi.fn<(forwarded: Request) => Promise<Response>>(
      async () => new Response('{"ok":true,"id":"7"}', { status: 202 }),
    );
    const res = await handleBizProxy(request(), { fetch });
    const forwarded = fetch.mock.calls[0]![0];
    expect(forwarded.method).toBe('POST');
    expect(forwarded.url).toBe('https://subsola.com/api/biz/v1/pdf-requests');
    expect(forwarded.headers.get('Origin')).toBe('https://subsola.com');
    expect(await forwarded.text()).toBe('{"email":"pat@example.com"}');
    expect(res.status).toBe(202);
    expect(await res.json()).toEqual({ ok: true, id: '7' });
  });

  it("keeps a 4xx's words, meant for the reader", async () => {
    const fetch = async () =>
      new Response('{"error":"rate_limited","message":"Try again later."}', { status: 429 });
    const res = await handleBizProxy(request(), { fetch });
    expect(res.status).toBe(429);
    expect(await res.json()).toMatchObject({ message: 'Try again later.' });
  });

  it("strips a 5xx's body and a thrown error's message", async () => {
    const errors = vi.spyOn(console, 'error').mockImplementation(() => {});
    const crashed = await handleBizProxy(request(), {
      fetch: async () => new Response('Error: D1_ERROR at store.ts:42', { status: 500 }),
    });
    expect(crashed.status).toBe(502);
    expect(await crashed.text()).toBe('{"error":"biz_error"}');

    const thrown = await handleBizProxy(request(), {
      fetch: async () => {
        throw new Error('internal detail');
      },
    });
    expect(thrown.status).toBe(503);
    expect(await thrown.text()).toBe('{"error":"biz_unavailable"}');
    errors.mockRestore();
  });

  it('gives up on a Worker that never answers', async () => {
    const errors = vi.spyOn(console, 'error').mockImplementation(() => {});
    const res = await handleBizProxy(request(), { fetch: () => new Promise(() => {}) }, 20);
    expect(res.status).toBe(503);
    expect(await res.json()).toEqual({ error: 'biz_unavailable' });
    errors.mockRestore();
  });
});
