import { describe, expect, it, vi } from 'vitest';
import { nightlyNotStartedMail, NIGHTLY_CRON, startNightly } from './nightly';

const TOKEN = 'github_pat_test';

describe('startNightly', () => {
  it('asks GitHub to run nightly.yml on main with the token', async () => {
    const fetcher = vi.fn<typeof fetch>(async () => new Response(null, { status: 204 }));
    await startNightly({ token: TOKEN, fetcher });
    const [url, init] = fetcher.mock.calls[0]!;
    expect(url).toBe(
      'https://api.github.com/repos/juanfiguera/subsola/actions/workflows/nightly.yml/dispatches',
    );
    expect(init?.method).toBe('POST');
    expect(JSON.parse(String(init?.body))).toEqual({ ref: 'main' });
    const headers = new Headers(init?.headers);
    expect(headers.get('Authorization')).toBe(`Bearer ${TOKEN}`);
    expect(headers.get('User-Agent')).toBe('subsola-health');
  });

  it("throws with GitHub's status and message when it refuses", async () => {
    const fetcher = vi.fn<typeof fetch>(
      async () => new Response('{"message":"Bad credentials"}', { status: 401 }),
    );
    await expect(startNightly({ token: TOKEN, fetcher })).rejects.toThrow(
      'GitHub answered 401: {"message":"Bad credentials"}',
    );
  });

  it('throws without asking GitHub when the token is missing', async () => {
    const fetcher = vi.fn<typeof fetch>();
    await expect(startNightly({ token: undefined, fetcher })).rejects.toThrow(
      'GITHUB_DISPATCH_TOKEN is not set',
    );
    expect(fetcher).not.toHaveBeenCalled();
  });
});

describe('nightlyNotStartedMail', () => {
  it('says why and how to start the build by hand', () => {
    const mail = nightlyNotStartedMail(
      'GitHub answered 401: Bad credentials',
      new Date('2026-12-30T08:37:00Z'),
    );
    expect(mail.subject).toBe('Subsola nightly build did not start');
    expect(mail.text).toContain('2026-12-30 08:37 UTC');
    expect(mail.text).toContain('GitHub answered 401: Bad credentials');
    expect(mail.text).toContain('gh workflow run nightly.yml --ref main');
  });
});

describe('NIGHTLY_CRON', () => {
  it("is one of the Worker's crons", async () => {
    const { readFileSync } = await import('node:fs');
    const toml = readFileSync(new URL('../wrangler.toml', import.meta.url), 'utf8');
    expect(toml).toContain(`"${NIGHTLY_CRON}"`);
  });
});
