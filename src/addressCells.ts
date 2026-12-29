import type { GridCell } from './grid';

/** How reading one cell of the build ended: a file, a 404 (no cell there), or an error. */
export type CellOutcome = 'present' | 'absent' | 'failed';

export const outcomeOf = (read: Promise<unknown>): Promise<CellOutcome> =>
  read.then(
    (data) => (data ? 'present' : 'absent'),
    () => 'failed',
  );

/**
 * Which cells around an address to load from the build, told by reading them rather than by the
 * index, so the street needn't wait for the index to download. One cell found means the address
 * is in the build: the found cells load, and so do the failed ones, which get a second try the
 * way a cell the index lists always did. Every cell missing means it isn't. Nothing found but
 * some failed (a network that drops the data host, say) can't be told apart from either, so it's
 * null: the caller asks the index, as before.
 */
export const builtFromReads = (
  reads: { cell: GridCell; outcome: CellOutcome }[],
): GridCell[] | null => {
  if (reads.some((read) => read.outcome === 'present'))
    return reads.filter((read) => read.outcome !== 'absent').map((read) => read.cell);
  return reads.some((read) => read.outcome === 'failed') ? null : [];
};
