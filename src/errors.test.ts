import { afterEach, describe, expect, it, vi } from 'vitest';
import { isNetworkFailure, startErrorReporting, withoutQuery, withoutQuoted } from './errors';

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
