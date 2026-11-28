/**
 * Notices a page that closed normally a few seconds after opening and was opened again straight
 * away: in the Google app on iPhone the map loads, then loads again, and analytics shows a clean
 * page leave in between, so it isn't the memory kill crashes.ts watches for. The next load
 * reports how it began and when the URL was last written before the close, which says whether
 * our own history.replaceState is what the app treats as a navigation.
 */
const KEY = 'subsola:closed';
// Longer than the first URL write (after the dive), shorter than anyone reading the card.
const QUICK_CLOSE_MS = 15_000;
// A reopen this soon after the close is the browser, not the reader.
const QUICK_REOPEN_MS = 3_000;

interface ClosedPage {
  openedAt: number;
  closedAt: number;
  urlWrittenAt: number | null;
}

export interface QuickReload {
  /** How long the closed page was open, in seconds. */
  secondsOpen: number;
  /** How this load began: 'reload', 'navigate', 'back_forward' or 'unknown'. */
  navigation: string;
  /** Milliseconds from the last URL write to the close; null when the URL was never written. */
  urlWriteBeforeCloseMs: number | null;
}

const openedAt = Date.now();
let urlWrittenAt: number | null = null;

/** Called each time the page writes its URL. */
export const markUrlWritten = () => {
  urlWrittenAt = Date.now();
};

const navigationType = () => {
  const entry = performance.getEntriesByType('navigation')[0] as
    PerformanceNavigationTiming | undefined;
  return entry?.type ?? 'unknown';
};

/** Starts watching this page's close, and returns the last page's if it was a quick reload. */
export const watchForReloads = (): QuickReload | null => {
  let reload: QuickReload | null = null;
  try {
    const previous = sessionStorage.getItem(KEY);
    sessionStorage.removeItem(KEY);
    if (previous) {
      const closed = JSON.parse(previous) as ClosedPage;
      const open = closed.closedAt - closed.openedAt;
      if (open < QUICK_CLOSE_MS && openedAt - closed.closedAt < QUICK_REOPEN_MS)
        reload = {
          secondsOpen: Math.round(open / 100) / 10,
          navigation: navigationType(),
          urlWriteBeforeCloseMs:
            closed.urlWrittenAt === null ? null : closed.closedAt - closed.urlWrittenAt,
        };
    }
  } catch (error) {
    console.info('[subsola] reload check unavailable', error);
  }
  addEventListener('pagehide', () => {
    try {
      const page: ClosedPage = { openedAt, closedAt: Date.now(), urlWrittenAt };
      sessionStorage.setItem(KEY, JSON.stringify(page));
    } catch (error) {
      console.info('[subsola] reload check unavailable', error);
    }
  });
  return reload;
};
