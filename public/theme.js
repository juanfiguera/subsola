// @ts-check
// Sets the color theme before the first paint, so a dark page never flashes light. Loaded as a
// plain blocking script in <head>: a module or a bundled file would run after the first paint, and
// an inline script would need a hash in the security policy. See docs/dark-mode.md.
(() => {
  const KEY = 'subsola:theme';
  // Dark is the site's look and light is the option. The system setting is not consulted: every
  // first visit sees the dark model, whatever the device prefers.
  const DEFAULT = 'dark';
  // The ground of each theme, for the browser's own chrome (the address bar on a phone).
  const BARS = { light: '#e6e9ee', dark: '#14181e' };
  const root = document.documentElement;
  /** @type {Set<(theme: 'light' | 'dark', choice: 'light' | 'dark' | 'default') => void>} */
  const listeners = new Set();

  /** @returns {'light' | 'dark' | 'default'} */
  const stored = () => {
    try {
      const value = localStorage.getItem(KEY);
      return value === 'light' || value === 'dark' ? value : 'default';
    } catch (error) {
      // Storage can be blocked outright; the default is the right answer then.
      console.warn('[subsola] theme choice unreadable, using the default', error);
      return 'default';
    }
  };

  let choice = stored();
  /** @returns {'light' | 'dark'} */
  const resolve = () => (choice === 'default' ? DEFAULT : choice);

  const apply = () => {
    const theme = resolve();
    root.setAttribute('data-theme', theme);
    root.setAttribute('data-theme-choice', choice);
    const bar = document.querySelector('meta[name="theme-color"]');
    if (bar) bar.setAttribute('content', BARS[theme]);
    listeners.forEach((listener) => listener(theme, choice));
  };

  /** @param {'light' | 'dark' | 'default'} next */
  const set = (next) => {
    choice = next;
    try {
      if (next === 'default') localStorage.removeItem(KEY);
      else localStorage.setItem(KEY, next);
    } catch (error) {
      console.warn('[subsola] theme choice not saved; it lasts until the page closes', error);
    }
    apply();
  };

  // A choice made in another tab.
  window.addEventListener('storage', (event) => {
    if (event.key !== KEY && event.key !== null) return;
    choice = stored();
    apply();
  });
  // The theme-color tag may come after this script in <head>.
  document.addEventListener('DOMContentLoaded', apply);

  apply();

  /** @type {Window & { subsolaTheme?: unknown }} */ (window).subsolaTheme = {
    get choice() {
      return choice;
    },
    get theme() {
      return resolve();
    },
    set,
    /** @param {(theme: 'light' | 'dark', choice: 'light' | 'dark' | 'default') => void} listener */
    subscribe: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
})();
