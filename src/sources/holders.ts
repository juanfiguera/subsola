import { ownerName } from '../ui/dom';

/**
 * NYC lists the raw permittee, which can be a person (a plumber or a homeowner). Only names that
 * read as a company or agency are shown; the rest are counted under one label. The insights page
 * (pipeline/insights/permits.ts) and the block report (server/report/block.ts) both count holders
 * this way, so their figures agree.
 */
const COMPANY =
  /\b(INC|CORP|CORPORATION|CO|COMPANY|LLC|L\.?L\.?C|LTD|LP|EDISON|GRID|KEYSPAN|VERIZON|SPECTRUM|CHARTER|ALTICE|CABLEVISION|LIGHTOWER|ZAYO|CROWN CASTLE|EMPIRE CITY SUBWAY|DEPARTMENT|DEPT|AUTHORITY|DEP|DDC|NYC|CITY|SERVICES?|CONSTRUCTION|CONTRACTING|CONTRACTORS?|ENTERPRISES|INDUSTRIES|GROUP|ASSOCIATES|PLUMBING|SEWER|UTILITIES|UTILITY|ELECTRIC|GAS|TECHNOLOGIES|COMMUNICATIONS|NETWORKS?|ENERGY|TRANSIT|MTA|TELEPORT|FIBER|PSEG|NATIONAL)\b/;

export const NAME_HIDDEN = 'Holder not shown (may be a person)';

export const readsAsCompany = (holder: string) => COMPANY.test(holder.toUpperCase());

/** A permit holder as shown to readers: a company by name, a possible person never. */
export const shownHolder = (permittee: string) => {
  const raw = permittee.trim();
  if (!raw) return 'Not listed';
  return readsAsCompany(raw) ? ownerName(raw) : NAME_HIDDEN;
};
