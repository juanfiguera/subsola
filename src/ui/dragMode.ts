/**
 * What a plain drag does on the street: move the map (the default, as on any map) or turn and
 * tilt it. A visible Turn switch for it, as ArcGIS Scene Viewer has a Rotate tool, because a turn
 * behind a right-drag or a held key is one people don't find. The choice and the one-time hint are remembered.
 */
export type DragMode = 'pan' | 'rotate';

export const DRAG_MODE_KEY = 'subsola:drag';
export const DRAG_HINT_KEY = 'subsola:drag-hint-seen';

/** Pixels a press must travel before it counts as a drag, for the hint. */
export const HINT_DRAG_PX = 12;
/** How long the hint stays up. */
export const HINT_MS = 8000;

type Store = Pick<Storage, 'getItem' | 'setItem'>;

export const readDragMode = (store: Store): DragMode => {
  try {
    return store.getItem(DRAG_MODE_KEY) === 'rotate' ? 'rotate' : 'pan';
  } catch (error) {
    console.warn('[subsola] drag choice unreadable, moving the map', error);
    return 'pan';
  }
};

export const saveDragMode = (store: Store, mode: DragMode) => {
  try {
    store.setItem(DRAG_MODE_KEY, mode);
  } catch (error) {
    console.warn('[subsola] drag choice not saved', error);
  }
};

/**
 * Whether to show the hint now: a plain left-button drag that moved the map, by someone who
 * hasn't seen it, on a screen with a mouse or trackpad (touch has its own gestures).
 */
export const hintDue = (
  store: Store,
  drag: { mode: DragMode; button: number; modified: boolean; travel: number; finePointer: boolean },
) => {
  if (drag.mode !== 'pan' || drag.button !== 0 || drag.modified || !drag.finePointer) return false;
  if (drag.travel < HINT_DRAG_PX) return false;
  try {
    return store.getItem(DRAG_HINT_KEY) !== '1';
  } catch (error) {
    console.warn('[subsola] hint state unreadable, skipping the hint', error);
    return false;
  }
};

export const markHintSeen = (store: Store) => {
  try {
    store.setItem(DRAG_HINT_KEY, '1');
  } catch (error) {
    console.warn('[subsola] hint state not saved', error);
  }
};
