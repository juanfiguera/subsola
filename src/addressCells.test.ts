import { describe, expect, it } from 'vitest';
import { builtFromReads, outcomeOf, type CellOutcome } from './addressCells';
import { gridCell } from './grid';

const reads = (...outcomes: CellOutcome[]) =>
  outcomes.map((outcome, index) => ({ cell: gridCell(index, 0), outcome }));

describe('address cells read without the index', () => {
  it('loads the cells that came back, nearest first, once any did', () => {
    expect(builtFromReads(reads('present', 'absent', 'present'))?.map((cell) => cell.key)).toEqual([
      '0_0',
      '2_0',
    ]);
  });

  it('keeps a failed cell beside found ones, for its second try', () => {
    expect(builtFromReads(reads('absent', 'failed', 'present'))?.map((cell) => cell.key)).toEqual([
      '1_0',
      '2_0',
    ]);
  });

  it('is outside the build when every cell is missing', () => {
    expect(builtFromReads(reads('absent', 'absent'))).toEqual([]);
    expect(builtFromReads([])).toEqual([]);
  });

  it('leaves it to the index when nothing came back and some reads failed', () => {
    expect(builtFromReads(reads('absent', 'failed'))).toBeNull();
    expect(builtFromReads(reads('failed'))).toBeNull();
  });

  it('tells a file from a 404 from an error', async () => {
    expect(await outcomeOf(Promise.resolve({ streets: [] }))).toBe('present');
    expect(await outcomeOf(Promise.resolve(null))).toBe('absent');
    expect(await outcomeOf(Promise.reject(new TypeError('Failed to fetch')))).toBe('failed');
  });
});
