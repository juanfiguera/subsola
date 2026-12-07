import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import type { Lookup } from '../mcp/lookup';
import { BYPASS_HEADER, handleBlockReport, sameSecret, type BlockHandlerDeps } from './handler';
import { blockReportV1 } from './blockSchema';

const SECRET = 'a-long-shared-secret-value';
const now = () => new Date('2026-12-06T15:00:00Z');

const deps = (overrides: Partial<BlockHandlerDeps> = {}): BlockHandlerDeps => ({
  lookup: vi.fn(async (): Promise<Lookup> => ({ ok: false, reason: 'not-found' })),
  limit: vi.fn(async () => null),
  now,
  bypassSecret: SECRET,
  ...overrides,
});

const get = (query: string, headers: Record<string, string> = {}) =>
  new Request(`https://subsola.com/api/report/v1/block${query}`, { headers });

describe('handleBlockReport', () => {
  it('asks for an address and caps the lots', async () => {
    expect((await handleBlockReport(get(''), deps())).status).toBe(400);
    const tooMany = Array.from({ length: 31 }, (_, i) => i + 1).join(',');
    expect((await handleBlockReport(get(`?address=1+Main&lots=${tooMany}`), deps())).status).toBe(
      400,
    );
    expect(
      (await handleBlockReport(get('?address=25-87+37th+St&lots=12,abc'), deps())).status,
    ).toBe(400);
  });

  it('takes GET only, and answers a preflight', async () => {
    const post = new Request('https://subsola.com/api/report/v1/block', { method: 'POST' });
    expect((await handleBlockReport(post, deps())).status).toBe(405);
    const options = new Request('https://subsola.com/api/report/v1/block', { method: 'OPTIONS' });
    expect((await handleBlockReport(options, deps())).status).toBe(204);
  });

  it('turns a caller away once over the limit, with when to come back', async () => {
    const limited = deps({ limit: vi.fn(async () => 42) });
    const res = await handleBlockReport(get('?address=25-87+37th+St'), limited);
    expect(res.status).toBe(429);
    expect(res.headers.get('Retry-After')).toBe('42');
    expect(await res.json()).toMatchObject({ error: 'rate_limited' });
    expect(limited.lookup).not.toHaveBeenCalled();
  });

  it('skips the limit for the shared secret, and only for it', async () => {
    const limit = vi.fn(async () => 42);
    const bypassed = await handleBlockReport(
      get('?address=25-87+37th+St', { [BYPASS_HEADER]: SECRET }),
      deps({ limit }),
    );
    expect(bypassed.status).toBe(404);
    expect(limit).not.toHaveBeenCalled();

    const wrong = await handleBlockReport(
      get('?address=25-87+37th+St', { [BYPASS_HEADER]: 'guess' }),
      deps({ limit }),
    );
    expect(wrong.status).toBe(429);
  });

  it('never lets a missing or short secret bypass anything', async () => {
    for (const bypassSecret of [undefined, '', 'short']) {
      const limit = vi.fn(async () => 5);
      const res = await handleBlockReport(
        get('?address=25-87+37th+St', { [BYPASS_HEADER]: bypassSecret ?? '' }),
        deps({ limit, bypassSecret }),
      );
      expect(res.status).toBe(429);
    }
  });

  it('says why a lookup failed without detail from inside', async () => {
    const res = await handleBlockReport(
      get('?address=25-87+37th+St'),
      deps({ lookup: async () => ({ ok: false, reason: 'data-unavailable' }) }),
    );
    expect(res.status).toBe(503);
    expect(await res.json()).toEqual({
      error: 'data_unavailable',
      message: expect.any(String),
    });
  });

  it('passes the address on to the lookup', async () => {
    const lookup = vi.fn(async (): Promise<Lookup> => ({ ok: false, reason: 'timeout' }));
    const res = await handleBlockReport(get('?address=%2025-87%2037th%20St%20'), deps({ lookup }));
    expect(res.status).toBe(504);
    expect(lookup).toHaveBeenCalledWith('25-87 37th St');
  });
});

describe('sameSecret', () => {
  it('matches only the same string', () => {
    expect(sameSecret(SECRET, SECRET)).toBe(true);
    expect(sameSecret(`${SECRET}x`, SECRET)).toBe(false);
    expect(sameSecret('', SECRET)).toBe(false);
  });
});

describe('the committed v1 fixture', () => {
  it('still parses with the v1 schema', () => {
    const fixture: unknown = JSON.parse(
      readFileSync(new URL('./fixtures/block-v1.json', import.meta.url), 'utf8'),
    );
    expect(blockReportV1.safeParse(fixture).success).toBe(true);
  });
});
