import { describe, expect, it } from 'vitest';
import {
  DRAG_HINT_KEY,
  DRAG_MODE_KEY,
  hintDue,
  markHintSeen,
  readDragMode,
  saveDragMode,
} from './dragMode';

const memory = (entries: Record<string, string> = {}) => {
  const values = new Map(Object.entries(entries));
  return {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => void values.set(key, value),
  };
};

const PLAIN_DRAG = {
  mode: 'pan',
  button: 0,
  modified: false,
  travel: 40,
  finePointer: true,
} as const;

describe('readDragMode', () => {
  it('moves the map unless turning was picked', () => {
    expect(readDragMode(memory())).toBe('pan');
    expect(readDragMode(memory({ [DRAG_MODE_KEY]: 'rotate' }))).toBe('rotate');
    expect(readDragMode(memory({ [DRAG_MODE_KEY]: 'nonsense' }))).toBe('pan');
  });

  it('remembers the choice', () => {
    const store = memory();
    saveDragMode(store, 'rotate');
    expect(readDragMode(store)).toBe('rotate');
  });

  it('moves the map when storage is blocked', () => {
    const blocked = {
      getItem: () => {
        throw new Error('blocked');
      },
      setItem: () => {
        throw new Error('blocked');
      },
    };
    expect(readDragMode(blocked)).toBe('pan');
    expect(() => saveDragMode(blocked, 'rotate')).not.toThrow();
  });
});

describe('hintDue', () => {
  it('shows once, after a plain drag that moved the map', () => {
    const store = memory();
    expect(hintDue(store, PLAIN_DRAG)).toBe(true);
    markHintSeen(store);
    expect(store.getItem(DRAG_HINT_KEY)).toBe('1');
    expect(hintDue(store, PLAIN_DRAG)).toBe(false);
  });

  it('stays quiet for anyone already turning, on touch, or for a click', () => {
    const store = memory();
    expect(hintDue(store, { ...PLAIN_DRAG, mode: 'rotate' })).toBe(false);
    expect(hintDue(store, { ...PLAIN_DRAG, button: 2 })).toBe(false);
    expect(hintDue(store, { ...PLAIN_DRAG, modified: true })).toBe(false);
    expect(hintDue(store, { ...PLAIN_DRAG, finePointer: false })).toBe(false);
    expect(hintDue(store, { ...PLAIN_DRAG, travel: 3 })).toBe(false);
  });
});
