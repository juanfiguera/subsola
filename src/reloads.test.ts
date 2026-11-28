import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const storage = new Map<string, string>();
let pagehide: (() => void) | null = null;

beforeEach(() => {
  vi.resetModules();
  storage.clear();
  vi.stubGlobal('sessionStorage', {
    getItem: (key: string) => storage.get(key) ?? null,
    setItem: (key: string, value: string) => storage.set(key, value),
    removeItem: (key: string) => storage.delete(key),
  });
  vi.stubGlobal('addEventListener', (type: string, listener: () => void) => {
    if (type === 'pagehide') pagehide = listener;
  });
  vi.spyOn(performance, 'getEntriesByType').mockReturnValue([
    { type: 'reload' } as PerformanceNavigationTiming,
  ]);
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

const load = async () => (await import('./reloads')).watchForReloads();

describe('watchForReloads', () => {
  it('reports a page that closed seconds after opening and came straight back', async () => {
    vi.useFakeTimers({ now: 1_000_000, toFake: ['Date'] });
    const { markUrlWritten, watchForReloads } = await import('./reloads');
    expect(watchForReloads()).toBeNull();
    vi.setSystemTime(1_002_500);
    markUrlWritten();
    vi.setSystemTime(1_003_000);
    pagehide?.();
    vi.setSystemTime(1_003_200);
    vi.resetModules();
    expect(await load()).toEqual({
      secondsOpen: 3,
      navigation: 'reload',
      urlWriteBeforeCloseMs: 500,
    });
  });

  it('ignores a page someone read for a while before leaving', async () => {
    vi.useFakeTimers({ now: 1_000_000, toFake: ['Date'] });
    await load();
    vi.setSystemTime(1_060_000);
    pagehide?.();
    vi.setSystemTime(1_060_500);
    vi.resetModules();
    expect(await load()).toBeNull();
  });
});
