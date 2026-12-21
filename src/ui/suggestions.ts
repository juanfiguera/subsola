import type { CitySuggestion } from '../sources/suggest';
import { prettyAddress } from './dom';

/**
 * The search box's type-ahead, without the page: what to show for each keystroke and when. The
 * rows come from src/sources/suggest.ts; the list itself, an ARIA combobox, is drawn by
 * src/ui/searchBox.ts. Rows answered from memory show on the keystroke itself; the network path
 * waits for a pause in typing and replaces them only if the text is still the same.
 */

/**
 * Characters typed before the network is asked; fewer match too much to help. Memory answers
 * from the first letter, since asking it costs nothing.
 */
export const MIN_CHARS = 3;
/**
 * Quiet time after a keystroke before asking the network, so a quick typist sends one request,
 * not five. Memory's answer never waits for it.
 */
export const DEBOUNCE_MS = 220;

/**
 * The next highlighted row for an arrow key, where -1 is the box itself. Down from the last row
 * and Up from the first go back to what was typed, as browsers' own lists do.
 */
export const moveHighlight = (current: number, key: 'ArrowDown' | 'ArrowUp', count: number) => {
  if (count === 0) return -1;
  if (key === 'ArrowDown') return current + 1 >= count ? -1 : current + 1;
  return current <= -1 ? count - 1 : current - 1;
};

/**
 * How much of a row's start is what was typed, ignoring case and spacing, for the bold part:
 * "23" in "233 Broadway" is 2 characters.
 */
export const matchedLength = (line: string, typed: string) => {
  const want = typed.trim().toLowerCase().replace(/\s+/g, ' ');
  let matched = 0;
  for (let i = 0, j = 0; i < line.length && j < want.length; i++, j++) {
    if (line[i]!.toLowerCase() !== want[j]) break;
    matched = i + 1;
  }
  return matched;
};

export interface SuggestionRequests {
  /** Call on every edit; asks once typing pauses, and drops any answer to older text. */
  update: (text: string) => void;
  /** Stops whatever is pending or in flight. */
  cancel: () => void;
}

/**
 * Debounced, abortable requests where only the latest text's answer is shown. `ask` gets a signal
 * that aborts as soon as the text changes; an answer that arrives anyway is dropped by its
 * sequence number, since not every fetch honors the signal in time.
 */
export const createSuggestionRequests = ({
  ask,
  show,
  minChars = MIN_CHARS,
  debounceMs = DEBOUNCE_MS,
}: {
  ask: (text: string, signal: AbortSignal) => Promise<CitySuggestion[]>;
  show: (rows: CitySuggestion[], text: string) => void;
  minChars?: number;
  debounceMs?: number;
}): SuggestionRequests => {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let controller: AbortController | undefined;
  let sequence = 0;
  // The text last asked about, or null once the list was closed.
  let current: string | null = null;

  const stop = () => {
    clearTimeout(timer);
    controller?.abort();
    controller = undefined;
    sequence++;
  };

  const cancel = () => {
    stop();
    current = null;
  };

  const update = (raw: string) => {
    const text = raw.trim();
    // A space typed before the next word asks nothing new; the rows already shown still fit.
    if (text === current) return;
    stop();
    current = text;
    if (text.length < minChars) return show([], text);
    const asked = sequence;
    timer = setTimeout(() => {
      controller = new AbortController();
      const { signal } = controller;
      ask(text, signal).then(
        (rows) => {
          if (asked === sequence && !signal.aborted) show(rows, text);
        },
        // suggestAddresses already catches each city's failure; this is the last guard, quietly.
        (error: unknown) => {
          if (!signal.aborted)
            console.info(
              `[subsola] suggestions failed: ${error instanceof Error ? error.name : 'error'}`,
            );
        },
      );
    }, debounceMs);
  };

  return { update, cancel };
};

/** "233 BROADWAY" as people write it, keeping a spelled-out "200 North Spring Street" readable. */
export const lineOf = (row: CitySuggestion) =>
  // A corner's line is already written as people say it ("9th Ave & W 35th St"), and a place's
  // name is its own ("Times Square", not "Times Sq").
  row.corner || row.kind === 'place' || row.kind === 'corner'
    ? row.line
    : prettyAddress(row.line.toUpperCase());

export const placeOf = (row: CitySuggestion) =>
  // A row for an uncovered place says so where the city would be.
  row.uncovered
    ? row.place
    : // New York's rows name the borough; the city itself goes without saying beside it.
      row.region.id === 'nyc'
      ? `${prettyAddress(row.place)}, NY`
      : row.region.name;

/**
 * The parts of a row to bold, as [start, end) pairs: the start of each word that a typed word
 * begins, in the row's order, since the search matches words in any order ("sq w union" bolds
 * three words of "Union Sq W"). A row that starts with the whole typed text bolds that run.
 */
export const matchedRanges = (line: string, typed: string): [number, number][] => {
  const want = typed.trim().toLowerCase().replace(/\s+/g, ' ');
  const whole = matchedLength(line, typed);
  if (want && whole === want.length) return [[0, whole]];
  const words = [...line.matchAll(/[a-z0-9]+/gi)].map((match) => ({
    start: match.index,
    text: match[0].toLowerCase(),
  }));
  const used = new Set<number>();
  const ranges: [number, number][] = [];
  for (const part of want.split(/[^a-z0-9]+/).filter(Boolean)) {
    const at = words.findIndex((word, i) => !used.has(i) && word.text.startsWith(part));
    if (at < 0) continue;
    used.add(at);
    ranges.push([words[at]!.start, words[at]!.start + part.length]);
  }
  return ranges.sort((a, b) => a[0] - b[0]);
};

/** What the list shows. */
export type TypeaheadView =
  /** Nothing: the box isn't in use, or a letter or two with nothing loaded to answer them. */
  | { kind: 'closed' }
  /** Focused and empty: recent searches, or streets to try. */
  | { kind: 'start' }
  | { kind: 'rows'; rows: CitySuggestion[]; text: string; source: 'instant' | 'async' }
  /** Nothing matched, in memory or over the network: the message, and any near spellings. */
  | { kind: 'miss'; text: string; closest: CitySuggestion[] };

const rowKey = (row: CitySuggestion) => `${row.region.id}|${row.kind}|${row.line}|${row.place}`;

/** Whether two lists are the same rows in the same order, so the second needn't be drawn. */
export const sameRows = (a: CitySuggestion[], b: CitySuggestion[]) =>
  a.length === b.length && a.every((row, i) => rowKey(row) === rowKey(b[i]!));

/** A wait longer than this for the network shows a quiet spinner; shorter ones show nothing. */
export const SPINNER_MS = 300;

export interface Typeahead {
  /** Call on every edit, with what's in the box. */
  update: (text: string) => void;
  /** Asks memory again for the same text, once more of it has loaded. */
  refresh: () => void;
  /** Stops anything pending and closes the list, for a pick, Enter or leaving the box. */
  cancel: () => void;
  /** What's on show now. */
  view: () => TypeaheadView;
  /** Whether the text now in the box had rows from memory, and from typo matching. */
  found: () => { instantRows: boolean; typoRows: boolean };
}

/**
 * Each keystroke asks memory first (`instant`, null when the street lists aren't loaded) and
 * shows its rows at once; the network path (`ask`) is debounced and replaces them only for the
 * same text. Rows on show stay until new ones are ready, so the list never blinks empty while
 * typing; only when both paths come back empty does it say so, with the closest spellings.
 */
export const createTypeahead = ({
  instant,
  ask,
  closest,
  render,
  loading,
  minChars = MIN_CHARS,
  debounceMs = DEBOUNCE_MS,
  spinnerMs = SPINNER_MS,
}: {
  instant: (text: string) => CitySuggestion[] | null;
  ask: (text: string, signal: AbortSignal) => Promise<CitySuggestion[]>;
  closest: (text: string) => CitySuggestion[];
  render: (view: TypeaheadView) => void;
  loading: (waiting: boolean) => void;
  minChars?: number;
  debounceMs?: number;
  spinnerMs?: number;
}): Typeahead => {
  let shown: TypeaheadView = { kind: 'closed' };
  let current: string | null = null;
  // Whether memory could answer this text at all, whether it had rows, and whether any of the
  // rows seen for it needed a typo forgiven.
  let instantLoaded = false;
  let instantRows = false;
  let typoRows = false;
  let spinner: ReturnType<typeof setTimeout> | undefined;
  let spinning = false;

  const stopSpinner = () => {
    clearTimeout(spinner);
    spinner = undefined;
    if (spinning) loading(false);
    spinning = false;
  };

  const show = (view: TypeaheadView) => {
    stopSpinner();
    if (view.kind === 'rows' && shown.kind === 'rows' && sameRows(view.rows, shown.rows)) {
      // The network confirming what memory already showed: the drawn list stays, and with it
      // whichever row the arrows are on.
      shown = { ...view, source: shown.source };
      return;
    }
    shown = view;
    render(view);
  };

  const answered = (rows: CitySuggestion[], text: string) => {
    if (text !== current) return;
    if (rows.length) {
      typoRows ||= rows.some((row) => row.typo);
      return show({ kind: 'rows', rows, text, source: 'async' });
    }
    // Memory's rows stand when the network has nothing to add.
    if (instantRows) return stopSpinner();
    // Too short to ask the network, and nothing in memory yet to answer it.
    if (!instantLoaded && text.length < minChars) return show({ kind: 'closed' });
    const near = closest(text);
    typoRows ||= near.length > 0;
    show({ kind: 'miss', text, closest: near });
  };

  const requests = createSuggestionRequests({ ask, show: answered, minChars, debounceMs });

  const askMemory = (text: string) => {
    const rows = instant(text);
    instantLoaded = rows !== null;
    instantRows = !!rows?.length;
    typoRows = !!rows?.some((row) => row.typo);
    if (rows?.length) show({ kind: 'rows', rows, text, source: 'instant' });
  };

  const update = (raw: string) => {
    const text = raw.trim();
    // A space typed before the next word asks nothing new; the rows already shown still fit.
    if (text === current) return;
    current = text;
    stopSpinner();
    if (!text) {
      requests.cancel();
      instantLoaded = instantRows = typoRows = false;
      return show({ kind: 'start' });
    }
    askMemory(text);
    if (!instantRows && text.length >= minChars)
      spinner = setTimeout(() => {
        spinning = true;
        loading(true);
      }, spinnerMs);
    requests.update(text);
  };

  return {
    update,
    refresh: () => {
      if (current) askMemory(current);
    },
    cancel: () => {
      requests.cancel();
      stopSpinner();
      current = null;
      shown = { kind: 'closed' };
    },
    view: () => shown,
    found: () => ({ instantRows, typoRows }),
  };
};

/**
 * The row Enter takes: the highlighted one, or with none, the top row when every typed word
 * matched it cleanly, or when it is a typo's one clear correction (`clearTypo`). Null leaves
 * Enter to search the typed text as before, which is also where a row saying the place isn't
 * covered leads: the search then ends in the coverage message.
 *
 * A clear typo winner is taken at once rather than only after the typed text misses: the cities'
 * geocoders rarely miss outright on a typo, they answer somewhere else ("233 brodway" was 233
 * Broadway in San Francisco), so a fallback after a miss would almost never run.
 */
export const enterPick = (view: TypeaheadView, highlighted: number): number | null => {
  if (highlighted >= 0) return highlighted;
  const top = view.kind === 'rows' ? view.rows[0] : undefined;
  if (top && !top.uncovered && (top.confident || top.clearTypo)) return 0;
  return null;
};

/**
 * What the box holds while the arrows move: the highlighted row's text, so it can be edited
 * from there (Baymard's finding), and what was typed, again, back on the box itself.
 */
export const fieldText = (rows: CitySuggestion[], highlighted: number, typed: string) => {
  const row = rows[highlighted];
  return row ? lineOf(row) : typed;
};
