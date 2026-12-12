import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  entryScriptIn,
  isNetworkFailure,
  reloadOnStaleChunks,
  startErrorReporting,
  withoutQuery,
  withoutQuoted,
} from './errors';

const { startSentry } = vi.hoisted(() => ({ startSentry: vi.fn() }));
vi.mock('./sentry', () => ({ startSentry }));

describe('error report scrubbing', () => {
  it('drops the address from URLs and messages', () => {
    expect(withoutQuery('https://subsola.com/?q=12+Main+St&cam=40.7,-73.9')).toBe(
      'https://subsola.com/',
    );
    expect(withoutQuoted('[subsola] Couldn\'t find "12 Main St" in New York City')).toBe(
      '[subsola] Couldn\'t find "…" in New York City',
    );
  });
});

describe('startErrorReporting', () => {
  const consoleError = console.error;
  afterEach(() => {
    console.error = consoleError;
    vi.unstubAllGlobals();
  });

  it('sends what was logged before Sentry loaded, then stops holding logs', async () => {
    vi.stubGlobal('window', { addEventListener: vi.fn(), removeEventListener: vi.fn() });
    const logged = vi.fn();
    console.error = logged;
    startErrorReporting({ dsn: 'https://key@o1.ingest.sentry.io/1', release: 'abc123' });
    console.error('[subsola] the last page load ended without closing', 'at stage: diving');
    await vi.waitFor(() => expect(startSentry).toHaveBeenCalled());
    expect(startSentry).toHaveBeenCalledWith(
      { dsn: 'https://key@o1.ingest.sentry.io/1', release: 'abc123' },
      [],
      ['[subsola] the last page load ended without closing at stage: diving'],
    );
    expect(logged).toHaveBeenCalledTimes(1);
    expect(console.error).toBe(logged);
  });
});

describe('isNetworkFailure', () => {
  it('knows a dropped request in Chrome, Safari and Firefox from a real fault', () => {
    expect(isNetworkFailure(new TypeError('Failed to fetch'))).toBe(true);
    expect(isNetworkFailure(new TypeError('Load failed'))).toBe(true);
    expect(isNetworkFailure(new TypeError('NetworkError when attempting to fetch resource.'))).toBe(
      true,
    );
    expect(
      isNetworkFailure(new TypeError("Cannot read properties of undefined (reading 'x')")),
    ).toBe(false);
    expect(isNetworkFailure(new Error('Failed to fetch'))).toBe(false);
  });
});

describe('entryScriptIn', () => {
  it('finds the hashed entry script in the built page', () => {
    const html =
      '<script src="/theme.js"></script><script type="module" crossorigin src="/assets/main-BRsKjpvG.js"></script>';
    expect(entryScriptIn(html)).toBe('/assets/main-BRsKjpvG.js');
    expect(entryScriptIn('<html></html>')).toBeNull();
  });
});

describe('reloadOnStaleChunks', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  const setUp = (deployedEntry: () => string | Error) => {
    const store = new Map<string, string>();
    let listener: ((event: Event) => void) | null = null;
    const reload = vi.fn();
    vi.stubGlobal('window', {
      addEventListener: (type: string, handler: (event: Event) => void) => {
        if (type === 'vite:preloadError') listener = handler;
      },
    });
    vi.stubGlobal('document', {
      querySelector: () => ({ src: 'https://subsola.com/assets/main-old.js' }),
    });
    vi.stubGlobal('location', { href: 'https://subsola.com/?q=x', reload });
    vi.stubGlobal('sessionStorage', {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => store.set(key, value),
    });
    const fetcher = vi.fn(async () => {
      const entry = deployedEntry();
      if (entry instanceof Error) throw entry;
      return new Response(`<script type="module" crossorigin src="${entry}"></script>`);
    });
    reloadOnStaleChunks(fetcher as unknown as typeof fetch);
    const fail = async () => {
      const event = { preventDefault: vi.fn() };
      listener?.(event as unknown as Event);
      await vi.waitFor(() => expect(fetcher).toHaveBeenCalled());
      await new Promise((resolve) => setTimeout(resolve, 0));
      return event.preventDefault;
    };
    return { fail, reload };
  };

  it('reloads once for a chunk a deploy removed, then lets a repeat failure be', async () => {
    vi.useFakeTimers({ now: 1_000_000, toFake: ['Date'] });
    const { fail, reload } = setUp(() => '/assets/main-new.js');
    // The failure is never cancelled: cancelling makes the import resolve to undefined.
    expect(await fail()).not.toHaveBeenCalled();
    expect(reload).toHaveBeenCalledTimes(1);

    vi.setSystemTime(1_005_000);
    await fail();
    expect(reload).toHaveBeenCalledTimes(1);

    vi.setSystemTime(1_100_000);
    await fail();
    expect(reload).toHaveBeenCalledTimes(2);
  });

  it('does not reload when the deploy is unchanged, as on a network that drops chunks', async () => {
    const { fail, reload } = setUp(() => '/assets/main-old.js');
    await fail();
    expect(reload).not.toHaveBeenCalled();
  });

  it('does not reload when the check itself fails', async () => {
    vi.spyOn(console, 'info').mockImplementation(() => {});
    const { fail, reload } = setUp(() => new TypeError('Failed to fetch'));
    await fail();
    expect(reload).not.toHaveBeenCalled();
  });
});
