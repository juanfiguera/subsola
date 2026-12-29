/**
 * Switches the scene answers by flipping a deck.gl layer's `visible` flag. Every other switch
 * filters the pipes and features out of the scene's data, which rebuilds it; buildings are
 * context, not records, so turning them off only stops drawing them and costs no rebuild.
 */
const DRAW_ONLY: ReadonlySet<string> = new Set(['buildings']);

/** Whether the switches changed in a way that changes what the scene's data holds. */
export const hiddenDataChanged = (
  previous: ReadonlySet<string>,
  next: ReadonlySet<string>,
): boolean => {
  if (previous === next) return false;
  const filtering = (set: ReadonlySet<string>) => [...set].filter((key) => !DRAW_ONLY.has(key));
  const before = filtering(previous);
  const after = new Set(filtering(next));
  return before.length !== after.size || before.some((key) => !after.has(key));
};
