import type { Region } from './regions';
import type { UtilityKind } from './utilities';

/**
 * The utilities whose owners never publish where their lines run. When none of their lines is
 * drawn in front of an address, the gap means no record places one there, not that the street
 * has none: a gas main laid with the subdivision and never dug up again leaves no permit.
 */
const PRIVATELY_MAPPED: readonly UtilityKind[] = ['gas', 'electric', 'telecom'];

const list = (items: string[]) =>
  items.length < 3 ? items.join(' or ') : `${items.slice(0, -1).join(', ')} or ${items.at(-1)}`;

/** Gas, electric and telecom when none of their lines is drawn in front of the lot, in that order. */
export const missingPrivateUtilities = (shown: Iterable<UtilityKind>): UtilityKind[] => {
  const drawn = new Set(shown);
  return PRIVATELY_MAPPED.filter((utility) => !drawn.has(utility));
};

/**
 * One sentence on what the gap means, or null when every privately mapped utility is drawn:
 * "No public record places gas or telecom on this street. SDG&E, AT&T, Cox and Spectrum don't
 * publish where their lines run, so they may still be there."
 */
export const notOnRecordNote = (shown: Iterable<UtilityKind>, region: Region): string | null => {
  const missing = missingPrivateUtilities(shown);
  if (!missing.length) return null;
  const names = list(missing);
  return `No public record places ${names} on this street. ${region.privateOwners} don't publish where their lines run, so ${missing.length > 1 ? 'they' : 'it'} may still be there.`;
};
