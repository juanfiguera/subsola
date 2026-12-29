import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { describe, expect, it, vi } from 'vitest';
import type { Theme, ThemeChoice, ThemeController } from './theme';

const BOOT = readFileSync(new URL('../public/theme.js', import.meta.url), 'utf8');

interface Page {
  theme: ThemeController;
  attributes: Map<string, string>;
  stored: Map<string, string>;
  barColor: () => string | undefined;
  setSystemDark: (dark: boolean) => void;
  fireStorage: (key: string | null) => void;
  warn: ReturnType<typeof vi.fn>;
}

/** Runs public/theme.js, the file the pages load, against a stand-in browser. */
const boot = ({
  stored = {},
  systemDark = false,
  storageThrows = false,
  hasMatchMedia = true,
}: {
  stored?: Record<string, string>;
  systemDark?: boolean;
  storageThrows?: boolean;
  hasMatchMedia?: boolean;
} = {}): Page => {
  const attributes = new Map<string, string>();
  const storage = new Map(Object.entries(stored));
  const mediaListeners: (() => void)[] = [];
  const windowListeners: ((event: { key: string | null }) => void)[] = [];
  const media = {
    matches: systemDark,
    addEventListener: (_: string, listener: () => void) => mediaListeners.push(listener),
  };
  const meta = {
    content: '#e6e9ee',
    setAttribute: (_: string, value: string) => (meta.content = value),
  };
  const guard = <T>(run: () => T): T => {
    if (storageThrows) throw new Error('SecurityError');
    return run();
  };
  const warn = vi.fn();
  const window: Record<string, unknown> = {
    addEventListener: (_: string, listener: (event: { key: string | null }) => void) =>
      windowListeners.push(listener),
  };
  if (hasMatchMedia) window.matchMedia = () => media;
  runInNewContext(BOOT, {
    window,
    console: { warn },
    localStorage: {
      getItem: (key: string) => guard(() => storage.get(key) ?? null),
      setItem: (key: string, value: string) => guard(() => storage.set(key, value)),
      removeItem: (key: string) => guard(() => storage.delete(key)),
    },
    document: {
      documentElement: {
        setAttribute: (name: string, value: string) => attributes.set(name, value),
      },
      querySelector: () => meta,
      addEventListener: () => undefined,
    },
  });
  return {
    theme: window.subsolaTheme as ThemeController,
    attributes,
    stored: storage,
    barColor: () => meta.content,
    setSystemDark: (dark) => {
      media.matches = dark;
      mediaListeners.forEach((listener) => listener());
    },
    fireStorage: (key) => windowListeners.forEach((listener) => listener({ key })),
    warn,
  };
};

describe('public/theme.js', () => {
  it.each<[ThemeChoice | undefined, boolean, Theme]>([
    [undefined, false, 'dark'],
    [undefined, true, 'dark'],
    ['light', true, 'light'],
    ['light', false, 'light'],
    ['dark', false, 'dark'],
  ])('stored %s with a %s dark system resolves to %s', (choice, systemDark, theme) => {
    const page = boot({ stored: choice ? { 'subsola:theme': choice } : {}, systemDark });
    expect(page.attributes.get('data-theme')).toBe(theme);
    expect(page.attributes.get('data-theme-choice')).toBe(choice ?? 'default');
    expect(page.theme.theme).toBe(theme);
  });

  it('is dark on a first visit, address bar included', () => {
    const page = boot();
    expect(page.theme.choice).toBe('default');
    expect(page.attributes.get('data-theme')).toBe('dark');
    expect(page.barColor()).toBe('#14181e');
  });

  it('ignores a stored value it does not know', () => {
    const page = boot({ stored: { 'subsola:theme': 'sepia' } });
    expect(page.theme.choice).toBe('default');
    expect(page.attributes.get('data-theme')).toBe('dark');
  });

  it('treats a stored "system", which it no longer offers, as the default', () => {
    const page = boot({ stored: { 'subsola:theme': 'system' } });
    expect(page.theme.choice).toBe('default');
    expect(page.attributes.get('data-theme')).toBe('dark');
  });

  it('does not follow the system setting when it changes', () => {
    const page = boot({ systemDark: true });
    page.setSystemDark(false);
    expect(page.attributes.get('data-theme')).toBe('dark');
    page.theme.set('light');
    page.setSystemDark(true);
    expect(page.attributes.get('data-theme')).toBe('light');
  });

  it('remembers a choice, and forgets it for the default', () => {
    const page = boot();
    page.theme.set('light');
    expect(page.stored.get('subsola:theme')).toBe('light');
    expect(page.attributes.get('data-theme')).toBe('light');
    expect(page.barColor()).toBe('#e6e9ee');
    page.theme.set('default');
    expect(page.stored.has('subsola:theme')).toBe(false);
    expect(page.attributes.get('data-theme')).toBe('dark');
    expect(page.barColor()).toBe('#14181e');
  });

  it('tells subscribers, and stops when asked', () => {
    const page = boot();
    const heard: [Theme, ThemeChoice][] = [];
    const stop = page.theme.subscribe((theme, choice) => heard.push([theme, choice]));
    page.theme.set('light');
    stop();
    page.theme.set('dark');
    expect(heard).toEqual([['light', 'light']]);
  });

  it('picks up a choice made in another tab', () => {
    const page = boot();
    page.stored.set('subsola:theme', 'light');
    page.fireStorage('subsola:theme');
    expect(page.attributes.get('data-theme')).toBe('light');
    page.stored.clear();
    page.fireStorage(null);
    expect(page.attributes.get('data-theme')).toBe('dark');
  });

  it('falls back to the default, with a warning, when storage is blocked', () => {
    const page = boot({ storageThrows: true });
    expect(page.attributes.get('data-theme')).toBe('dark');
    page.theme.set('light');
    expect(page.attributes.get('data-theme')).toBe('light');
    expect(page.warn).toHaveBeenCalledTimes(2);
  });

  it('is dark in a browser without matchMedia', () => {
    expect(boot({ hasMatchMedia: false }).attributes.get('data-theme')).toBe('dark');
  });
});
