import { describe, expect, it } from 'vitest';
import { NYC, SD } from './regions';
import { missingPrivateUtilities, notOnRecordNote } from './notOnRecord';

describe('not on record', () => {
  it('names gas, electric and telecom when no line of theirs is drawn, in that order', () => {
    expect(missingPrivateUtilities(['water', 'sewer', 'electric'])).toEqual(['gas', 'telecom']);
    expect(missingPrivateUtilities(['gas', 'electric', 'telecom', 'water'])).toEqual([]);
  });

  it("says the gap is the records', naming the owners who don't publish", () => {
    expect(notOnRecordNote(['water', 'sewer', 'electric'], SD)).toBe(
      "No public record places gas or telecom on this street. SDG&E, AT&T, Cox and Spectrum don't publish where their lines run, so they may still be there.",
    );
    expect(notOnRecordNote(['water', 'sewer'], NYC)).toBe(
      "No public record places gas, electric or telecom on this street. Con Edison, National Grid and Verizon don't publish where their lines run, so they may still be there.",
    );
    expect(notOnRecordNote(['gas', 'electric', 'water'], SD)).toContain(
      'places telecom on this street',
    );
    expect(notOnRecordNote(['gas', 'electric', 'water'], SD)).toContain('so it may still be there');
  });

  it('says nothing when all three are drawn', () => {
    expect(notOnRecordNote(['gas', 'electric', 'telecom'], SD)).toBeNull();
  });
});
