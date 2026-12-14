import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const session = new Map<string, string>();
const local = new Map<string, string>();
const listeners = new Map<string, () => void>();
// A phone unless a test says otherwise: only phones and tablets report.
const touch = { maxTouchPoints: 5 };
const page = { visibilityState: 'visible' as DocumentVisibilityState, wasDiscarded: false };

const storage = (store: Map<string, string>) => ({
  getItem: (key: string) => store.get(key) ?? null,
  setItem: (key: string, value: string) => store.set(key, value),
  removeItem: (key: string) => store.delete(key),
});

beforeEach(() => {
  vi.resetModules();
  session.clear();
  local.clear();
  listeners.clear();
  page.visibilityState = 'visible';
  page.wasDiscarded = false;
  touch.maxTouchPoints = 5;
  vi.stubGlobal('sessionStorage', storage(session));
  vi.stubGlobal('localStorage', storage(local));
  vi.stubGlobal('document', page);
  vi.stubGlobal('navigator', touch);
  vi.stubGlobal('addEventListener', (type: string, listener: () => void) =>
    listeners.set(type, listener),
  );
  vi.spyOn(console, 'error').mockImplementation(() => {});
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

/** A fresh page load in the same tab: new module state, same sessionStorage. */
const nextLoad = async () => {
  vi.resetModules();
  listeners.clear();
  return import('./crashes');
};

describe('watchForCrashes', () => {
  it('reports a load that died on screen, with the stage it reached', async () => {
    const first = await nextLoad();
    first.watchForCrashes();
    first.markStage('diving');

    const second = await nextLoad();
    expect(second.watchForCrashes()).toMatchObject({ stage: 'diving' });
    expect(console.error).toHaveBeenCalledWith(expect.stringContaining('at stage: diving'));
  });

  it('keeps a desktop load that ended on screen for ?debug but does not report it', async () => {
    touch.maxTouchPoints = 0;
    const first = await nextLoad();
    first.watchForCrashes();
    first.markStage('diving');

    const second = await nextLoad();
    expect(second.watchForCrashes()).toBeNull();
    expect(console.error).not.toHaveBeenCalled();
    expect(second.pastCrashes()).toMatchObject([{ stage: 'diving', desktop: true }]);
  });

  it('reports nothing after a normal close', async () => {
    const first = await nextLoad();
    first.watchForCrashes();
    listeners.get('pagehide')?.();

    const second = await nextLoad();
    expect(second.watchForCrashes()).toBeNull();
    expect(console.error).not.toHaveBeenCalled();
  });

  it('keeps a load that went away while hidden for ?debug but does not report it', async () => {
    const first = await nextLoad();
    first.watchForCrashes();
    first.markStage('loading cells around the view');
    page.visibilityState = 'hidden';
    listeners.get('visibilitychange')?.();
    // Loading carries on in the background; the page is still hidden.
    first.markStage('street built');

    const second = await nextLoad();
    expect(second.watchForCrashes()).toBeNull();
    expect(console.error).not.toHaveBeenCalled();
    expect(second.pastCrashes()).toMatchObject([{ stage: 'street built', hidden: true }]);
  });

  it('reports a load that was hidden, came back on screen, then died', async () => {
    const first = await nextLoad();
    first.watchForCrashes();
    page.visibilityState = 'hidden';
    listeners.get('visibilitychange')?.();
    page.visibilityState = 'visible';
    listeners.get('visibilitychange')?.();

    const second = await nextLoad();
    expect(second.watchForCrashes()).not.toBeNull();
  });

  it('ignores a background tab Chrome discarded', async () => {
    const first = await nextLoad();
    first.watchForCrashes();

    page.wasDiscarded = true;
    const second = await nextLoad();
    expect(second.watchForCrashes()).toBeNull();
  });
});
