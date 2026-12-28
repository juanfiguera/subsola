import type { UtilityKind } from '../../src/utilities';
import { energyWork } from '../gasOrElectric';

/**
 * San Diego's right of way permits name a holder, often a person ("SDGE, Betty Blanford", or just
 * "Ruto Vo"), and a scope that usually starts with the company ("SDGE - 300000796946 to remove 35'
 * wood pole"). Who dug is read from the company named in either; the holder's own name is never
 * kept. SDG&E runs gas and electric: a permit says which most of the time, and when it doesn't,
 * it's filed as electric, its more common work, and marked as assumed. See docs/regions/sd.md.
 */

export interface SdWork {
  utility: UtilityKind;
  owner: string;
  /** SDG&E didn't say gas or electric, so electric was assumed. */
  assumed: boolean;
}

const SDGE = /\bSDG\s?&?\s?E\b|san diego gas/i;

const COMPANIES: [RegExp, string, UtilityKind][] = [
  [/\bAT\s?&\s?T\b|\bATT\b|pacific bell|\bpac\.? bell/i, 'AT&T', 'telecom'],
  [/\bcox\b/i, 'Cox', 'telecom'],
  [/\bcharter\b|\bspectrum\b|time warner/i, 'Spectrum', 'telecom'],
  [/\bverizon\b|\bMCI(metro)?\b/i, 'Verizon', 'telecom'],
  [
    /crown castle|\bzayo\b|\blumen\b|level 3|centurylink|extenet|mobilit[iy]e|wyyerd|boldyn|sunesys|arium networks|\bT-?Mobile\b/i,
    'Telecom provider',
    'telecom',
  ],
];

// Private connections: the city's own pipe work doesn't need these permits, but a trench to a
// building's water, sewer or gas service does. Driveways, sidewalks and potholing match none.
const WATER =
  /\bwater (service|lateral|line|main|meter)|fire service|fire\/water|domestic (water|service)/i;
const SEWER = /\bsewer (lateral|connection|line|main|cleanout)|\blateral\b.*\bsewer/i;
const GAS_SERVICE = /\bgas (service|line|main|meter)/i;

/** Each utility a permit dug for; none for street work that isn't a utility's. */
export const classifySdPermit = (
  holder: string | null | undefined,
  title: string | null | undefined,
  scope: string | null | undefined,
  type: string | null | undefined,
): SdWork[] => {
  const named = `${holder ?? ''} ${title ?? ''} ${scope ?? ''}`;
  const work = `${title ?? ''} ${scope ?? ''}`;
  // SDG&E's program to bury overhead lines, often filed by its contractors.
  if (type === 'Elec. Utility Undergrnd. Prgm')
    return [{ utility: 'electric', owner: 'SDG&E', assumed: false }];
  // The holder is read only for a trade ("... Electric"); a person's name has none and isn't kept.
  if (SDGE.test(named))
    return energyWork(work, { holder: holder ?? '', fallback: 'electric' }).map((item) => ({
      ...item,
      owner: 'SDG&E',
    }));
  const company = COMPANIES.find(([pattern]) => pattern.test(named));
  if (company) return [{ utility: company[2], owner: company[1], assumed: false }];
  if (SEWER.test(work)) return [{ utility: 'sewer', owner: 'Other permit holder', assumed: false }];
  if (WATER.test(work)) return [{ utility: 'water', owner: 'Other permit holder', assumed: false }];
  if (GAS_SERVICE.test(work))
    return [{ utility: 'gas', owner: 'Other permit holder', assumed: false }];
  return [];
};

/**
 * The utility a traffic control or construction noise permit's holder names, or null. These
 * permits have no scope, so the holder is all there is: a utility company counts, a contractor or
 * a person doesn't, and a person's name is never kept.
 */
export const sdCrewOwner = (holder: string | null | undefined): string | null => {
  if (!holder) return null;
  if (SDGE.test(holder)) return 'SDG&E';
  return COMPANIES.find(([pattern]) => pattern.test(holder))?.[1] ?? null;
};

/** Approval types a house's or building's gas work is filed under: plumbing, mechanical, building. */
export const SD_BUILDING_TYPES =
  /^(?!.*(Right Of Way|Undergrnd|Fire|Traffic|Noise|Transportation)).*(Plumb|Mech|Building|Combination|Electric|No-Plan|Gas)/i;

// Gas that isn't SDG&E's: stations' gasoline, hospitals' and labs' gases, propane tanks, and gas
// detectors, which say nothing of a service. Drops a few real gas jobs too, which is the safe side.
const NOT_UTILITY_GAS =
  /gas (?:station|pumps?|price|canop\w*|dispens\w*)|fuel(?:ing)? station|medical gas|bulk gas|propane|\bLPG\b|butane|lab(?:oratory)? gas|specialty gas|inert gas|gas cylinders?|gas (?:monitor|detect)\w*|greenhouse gas|refrigerant gas|gas suppression|gas-insulated|nitrogen|oxygen|\bCO2\b|carbon dioxide|argon|helium/i;

/**
 * Whether a building permit's text names gas from the street: a gas meter, gas piping, a gas
 * water heater or furnace. In the city only SDG&E delivers gas, by main, so a building with gas
 * service fronts one. Measured on 2025 and 2026: 3,082 plumbing, mechanical and building
 * permits say "gas", 84 of them for stations, medical gas, bulk tanks or propane.
 */
export const namesGasService = (text: string) =>
  /\bgas\b/i.test(text) && !NOT_UTILITY_GAS.test(text);

/**
 * "4020 San Ardo Cv, San Diego, CA" to "4000 block of San Ardo Cv": where a building permit is
 * shown, so a house's own work isn't tied to its address.
 */
export const sdHundredBlock = (address: string | null | undefined) => {
  const first = address?.split(',')[0]?.trim() ?? '';
  const match = /^(\d+)(?:\s+\d\/\d)?\s+(.+)$/.exec(first);
  if (!match) return first;
  const street = match[2]!.replace(/\b0+(\d)/g, '$1');
  return `${Math.floor(Number(match[1]) / 100) * 100} block of ${street}`;
};

/** How near in days a crew's permit is to the same company's dig on the block to be its lane closure. */
export const SAME_DIG_DAYS = 30;
