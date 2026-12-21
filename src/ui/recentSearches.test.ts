import { describe, expect, it, vi } from 'vitest';
import { DAL, NYC } from '../regions';
import type { CitySuggestion } from '../sources/suggest';
import { createRecentSearches, RECENT_KEY, type RecentStorage } from './recentSearches';

const memoryStorage = (): RecentStorage & { values: Map<string, string> } => {
  const values = new Map<string, string>();
  return {
    values,
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => void values.set(key, value),
    removeItem: (key) => void values.delete(key),
  };
};

const row = (line: string, extra: Partial<CitySuggestion> = {}): CitySuggestion => ({
  line,
  place: 'Manhattan',
  query: `${line}, Manhattan`,
  region: NYC,
  kind: 'address',
  ...extra,
});

describe('createRecentSearches', () => {
  it('keeps the newest three, newest first', () => {
    const recents = createRecentSearches(memoryStorage());
    for (const line of ['1 BROADWAY', '2 BROADWAY', '3 BROADWAY', '4 BROADWAY'])
      recents.add(row(line));
    expect(recents.list().map((recent) => recent.line)).toEqual([
      '4 BROADWAY',
      '3 BROADWAY',
      '2 BROADWAY',
    ]);
  });

  it('moves a search picked again to the top instead of listing it twice', () => {
    const recents = createRecentSearches(memoryStorage());
    recents.add(row('1 BROADWAY'));
    recents.add(row('2 BROADWAY'));
    recents.add(row('1 Broadway'));
    expect(recents.list().map((recent) => recent.line)).toEqual(['1 Broadway', '2 BROADWAY']);
  });

  it('gives back rows that load like the ones picked, marked recent', () => {
    const recents = createRecentSearches(memoryStorage());
    recents.add(row('1500 MARILLA ST', { region: DAL, place: 'Dallas', magicKey: 'abc' }));
    const [recent] = recents.list();
    expect(recent).toMatchObject({ line: '1500 MARILLA ST', region: DAL, recent: true });
    // A city's magic key expires; the row is geocoded again from its query.
    expect(recent).not.toHaveProperty('magicKey');
  });

  it('clears the list from storage', () => {
    const storage = memoryStorage();
    const recents = createRecentSearches(storage);
    recents.add(row('1 BROADWAY'));
    expect(storage.values.has(RECENT_KEY)).toBe(true);
    recents.clear();
    expect(recents.list()).toEqual([]);
    expect(storage.values.has(RECENT_KEY)).toBe(false);
  });

  it('starts over from a value it cannot read', () => {
    const info = vi.spyOn(console, 'info').mockImplementation(() => {});
    const storage = memoryStorage();
    storage.values.set(RECENT_KEY, '{not json');
    expect(createRecentSearches(storage).list()).toEqual([]);
    storage.values.set(RECENT_KEY, JSON.stringify([{ city: 'nyc' }]));
    expect(createRecentSearches(storage).list()).toEqual([]);
    info.mockRestore();
  });

  it('lasts the page without storage', () => {
    const recents = createRecentSearches(null);
    recents.add(row('1 BROADWAY'));
    expect(recents.list()).toHaveLength(1);
  });
});
