/**
 * Production error reporting to Sentry. Most failures here are caught and logged with
 * console.error rather than thrown, so those logs are reported too, not only uncaught errors.
 * Failures the reader expects and the app recovers from (an address that isn't found, a dropped
 * connection with a fallback) log with console.warn instead, so they stay out of Sentry.
 * No DSN (local builds, previews) means nothing is sent.
 */
/** A URL without its query, where addresses travel. */
export const withoutQuery = (url: string) => url.split('?')[0]!;

/** A message without what it quotes: 'Couldn't find "12 Main St"' keeps the shape, not the address. */
export const withoutQuoted = (text: string) => text.replace(/"[^"]*"/g, '"…"');

/** A request that never got a response: a phone losing signal, not a fault in Subsola. */
export const isNetworkFailure = (error: unknown) =>
  error instanceof TypeError && /Failed to fetch|Load failed|NetworkError/.test(error.message);

export interface Reporting {
  dsn: string | undefined;
  /** The deployed commit, which ties events to the source maps uploaded for it. */
  release: string | undefined;
}

export const startErrorReporting = ({ dsn, release }: Reporting) => {
  if (!dsn) return;
  // The SDK downloads beside the app instead of ahead of it, which keeps about 30 KB (compressed)
  // off a phone's first load. Uncaught errors and console.error logs from the moment between are
  // held and sent once it arrives. The logs matter most: the report of a load that died for
  // memory (crashes.ts) is logged at startup, before the SDK is here to see it.
  const early: unknown[] = [];
  const earlyLogs: string[] = [];
  const holdError = (event: ErrorEvent) => early.push(event.error ?? event.message);
  const holdRejection = (event: PromiseRejectionEvent) => early.push(event.reason);
  const consoleError = console.error;
  console.error = (...args: unknown[]) => {
    earlyLogs.push(args.map(String).join(' '));
    consoleError.apply(console, args);
  };
  window.addEventListener('error', holdError);
  window.addEventListener('unhandledrejection', holdRejection);
  void import('./sentry')
    .then(({ startSentry }) => {
      window.removeEventListener('error', holdError);
      window.removeEventListener('unhandledrejection', holdRejection);
      // Back to the original before the SDK wraps it, so later logs aren't held as well as sent.
      console.error = consoleError;
      startSentry({ dsn, release }, early, earlyLogs);
    })
    .catch((error: unknown) => console.info('[subsola] error reporting did not load', error));
};

const STALE_RELOAD_KEY = 'subsola:stale-reload';
// Long enough to cover a reload's own startup, so a chunk that's truly gone fails once, not forever.
const STALE_RELOAD_WINDOW_MS = 30_000;

/**
 * A page opened before a deploy asks for chunk names the deploy removed, and the import fails.
 * Reloading picks up the new names; the URL keeps the reader's place. Only once in a while, so a
 * chunk that is really missing still fails and gets reported instead of reloading in a loop.
 */
export const reloadOnStaleChunks = () => {
  window.addEventListener('vite:preloadError', (event) => {
    try {
      const last = Number(sessionStorage.getItem(STALE_RELOAD_KEY) ?? 0);
      if (Date.now() - last < STALE_RELOAD_WINDOW_MS) return;
      sessionStorage.setItem(STALE_RELOAD_KEY, String(Date.now()));
    } catch (error) {
      // Without storage there's no guard against a loop, so the failure goes through as it is.
      console.info('[subsola] stale chunk reload unavailable', error);
      return;
    }
    event.preventDefault();
    location.reload();
  });
};
