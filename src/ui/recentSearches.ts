import { z } from 'zod';
import { REGIONS } from '../regions';
import type { CitySuggestion } from '../sources/suggest';

/**
 * The last few rows picked from the search box, shown when it's focused and empty. Kept in this
 * browser's local storage and nowhere else: they're addresses, so they're never sent, and the
 * list has a clear button. A corner keeps only its name and searches it again when picked, since
 * the corner itself is a large object and searching its name finds it.
 */

export const RECENT_LIMIT = 3;
export const RECENT_KEY = 'subsola.recent-searches';

const recentSchema = z.array(
  z.object({
    city: z.string(),
    kind: z.enum(['address', 'street', 'corner', 'place']),
    line: z.string().max(200),
    place: z.string().max(200),
    query: z.string().max(300),
  }),
);

type Recent = z.infer<typeof recentSchema>[number];

/** The parts of Storage the list uses, so tests can hand in a plain map. */
export type RecentStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

export interface RecentSearches {
  /** Newest first, as rows the search box can show and pick. */
  list: () => CitySuggestion[];
  add: (row: CitySuggestion) => void;
  clear: () => void;
}

const sameRow = (a: Recent, b: Recent) =>
  a.city === b.city && a.line.toUpperCase() === b.line.toUpperCase() && a.place === b.place;

/**
 * `storage` is null where local storage is off (private modes, some in-app browsers): the list
 * is then kept for this page only.
 */
export const createRecentSearches = (
  storage: RecentStorage | null,
  limit = RECENT_LIMIT,
): RecentSearches => {
  let memory: Recent[] = [];
  const read = (): Recent[] => {
    if (!storage) return memory;
    try {
      const parsed = recentSchema.safeParse(JSON.parse(storage.getItem(RECENT_KEY) ?? '[]'));
      return parsed.success ? parsed.data.slice(0, limit) : [];
    } catch (error) {
      // A full or blocked storage, or someone else's value under the key: start over.
      console.info(`[subsola] recent searches unreadable: ${(error as Error).name}`);
      return [];
    }
  };
  const write = (entries: Recent[]) => {
    memory = entries;
    if (!storage) return;
    try {
      if (entries.length) storage.setItem(RECENT_KEY, JSON.stringify(entries));
      else storage.removeItem(RECENT_KEY);
    } catch (error) {
      console.info(`[subsola] recent searches not saved: ${(error as Error).name}`);
    }
  };
  return {
    list: () =>
      read().flatMap((entry): CitySuggestion[] => {
        const region = REGIONS.find((candidate) => candidate.id === entry.city);
        if (!region) return [];
        return [{ ...entry, region, recent: true }];
      }),
    add: (row) => {
      const entry: Recent = {
        city: row.region.id,
        kind: row.kind ?? 'address',
        line: row.line,
        place: row.place,
        query: row.query,
      };
      write([entry, ...read().filter((old) => !sameRow(old, entry))].slice(0, limit));
    },
    clear: () => write([]),
  };
};

/** This browser's local storage, or null where it's turned off. */
export const browserStorage = (): RecentStorage | null => {
  try {
    return window.localStorage;
  } catch (error) {
    // Reading localStorage itself throws where it's disabled; the list then lasts the page.
    console.info(`[subsola] no local storage for recent searches: ${(error as Error).name}`);
    return null;
  }
};
