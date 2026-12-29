import { describe, expect, it } from 'vitest';
import { hiddenDataChanged } from './hiddenLayers';

describe('hiddenDataChanged', () => {
  it('does not rebuild the scene when only the buildings switch flips', () => {
    expect(hiddenDataChanged(new Set(['hydrant']), new Set(['hydrant', 'buildings']))).toBe(false);
    expect(hiddenDataChanged(new Set(['hydrant', 'buildings']), new Set(['hydrant']))).toBe(false);
  });

  it('rebuilds when a switch that filters the data flips', () => {
    expect(hiddenDataChanged(new Set(['hydrant']), new Set(['hydrant', 'gas']))).toBe(true);
    expect(hiddenDataChanged(new Set(['hydrant', 'gas']), new Set(['gas']))).toBe(true);
    expect(hiddenDataChanged(new Set(['buildings']), new Set(['gas']))).toBe(true);
  });

  it('sees the same switches in a new set as no change', () => {
    expect(hiddenDataChanged(new Set(['gas', 'work']), new Set(['work', 'gas']))).toBe(false);
  });
});
