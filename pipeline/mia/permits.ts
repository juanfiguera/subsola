import type { UtilityKind } from '../../src/utilities';

/**
 * Miami's Public Works permits. The city's table names each permit's contacts, one row per contact
 * and kind of work, with the company as typed; it never names the utility as such. So the company
 * is matched on the server against the utilities known to dig here (MIA_HOLDERS), and only the
 * match's number comes down: a company typed as a person's name, and the contacts themselves,
 * never leave the city's server. The kinds of work a permit lists ("Gas Main", "Handhole/ Pull
 * Box", "Down Guy /Pole Anchor") say the rest. The table carries no free-text description for
 * utility permits. See docs/regions/mia.md.
 */

export interface MiaWork {
  utility: UtilityKind;
  owner: string;
  /** WASD didn't say water or sewer, so water, its more common work here, was assumed. */
  assumed: boolean;
  /** Every kind of work listed leaves the ground alone: cable pulled through, a street closed. */
  noOpening?: true;
}

export type MiaSkip = 'small cell' | 'overhead' | 'no utility named';

/** Shown where the permit names no owner Subsola can tell: a contractor, a builder or a person. */
export const OTHER_HOLDER = 'Other permit holder';

interface Holder {
  code: number;
  owner: string;
  /** The holder's own utility, or null for a city or county agency that digs for several. */
  utility: UtilityKind | 'wasd' | null;
  /** SQL LIKE patterns on the upper-cased company name. */
  patterns: string[];
}

// Each permit keeps the highest code among its contacts, so a utility outranks the city or county
// agency on the same permit, and WASD's sewer and water divisions outrank WASD unnamed. Checked
// against every company with 25 or more rows on the 2018 to 2026 utility permits.
export const MIA_HOLDERS: Holder[] = [
  { code: 1, owner: 'City of Miami', utility: null, patterns: ['CITY OF MIAMI%'] },
  {
    code: 2,
    owner: 'Miami-Dade County',
    utility: null,
    patterns: ['MIAMI%DADE COUNTY%', 'MIAMI DADE COUNTY%'],
  },
  {
    code: 10,
    owner: 'Miami-Dade Water and Sewer',
    utility: 'wasd',
    patterns: ['%WATER & SEWER%', '%WATER AND SEWER%', 'WASD%'],
  },
  {
    code: 11,
    owner: 'Miami-Dade Water and Sewer',
    utility: 'water',
    patterns: ['WASD%WATER TRANSMISSION%', 'WASD%WATER DISTRIBUTION%'],
  },
  {
    code: 12,
    owner: 'Miami-Dade Water and Sewer',
    utility: 'sewer',
    patterns: ['WASD%WASTEWATER%', 'WASD%SEWER COLLECTION%'],
  },
  { code: 20, owner: 'FPL', utility: 'electric', patterns: ['FPL%', '%FLORIDA POWER%'] },
  { code: 21, owner: 'TECO Peoples Gas', utility: 'gas', patterns: ['%PEOPLE%GAS%', 'TECO%'] },
  { code: 22, owner: 'Florida City Gas', utility: 'gas', patterns: ['%FLORIDA CITY GAS%'] },
  {
    code: 30,
    owner: 'AT&T',
    utility: 'telecom',
    patterns: ['%BELLSOUTH%', 'AT&T%', '%NEW CINGULAR%', '%ATT FLORIDA%'],
  },
  { code: 31, owner: 'Comcast', utility: 'telecom', patterns: ['%COMCAST%'] },
  { code: 32, owner: 'Crown Castle', utility: 'telecom', patterns: ['%CROWN CASTLE%'] },
  {
    code: 33,
    owner: 'Verizon',
    utility: 'telecom',
    patterns: ['%MCIMETRO%', '%CELLCO%', '%VERIZON%'],
  },
  { code: 34, owner: 'Hotwire Communications', utility: 'telecom', patterns: ['%HOTWIRE%'] },
  {
    code: 35,
    owner: 'Lumen',
    utility: 'telecom',
    patterns: ['%LEVEL 3%', '%LUMEN%', '%CENTURYLINK%'],
  },
  {
    code: 36,
    owner: 'Breezeline',
    utility: 'telecom',
    patterns: ['%ATLANTIC BROADBAND%', '%BREEZELINE%'],
  },
  { code: 37, owner: 'Zayo', utility: 'telecom', patterns: ['%ZAYO%'] },
  { code: 38, owner: 'Lightpath', utility: 'telecom', patterns: ['%LIGHTPATH%'] },
  { code: 39, owner: 'FiberNet Direct', utility: 'telecom', patterns: ['%FIBERNET DIRECT%'] },
  { code: 40, owner: 'Tillman FiberCo', utility: 'telecom', patterns: ['%TILLMAN%'] },
  { code: 41, owner: 'Mobilitie', utility: 'telecom', patterns: ['%MOBILITIE%'] },
  { code: 42, owner: 'InterMetro Fiber', utility: 'telecom', patterns: ['%INTERMETRO%'] },
];

const quote = (text: string) => `'${text.replace(/'/g, "''")}'`;

/**
 * The holder's code for one row, worked out on the city's server; 0 for anyone else. More
 * specific patterns come first, since a CASE takes the first that matches.
 */
export const holderCase = () =>
  `CASE ${[...MIA_HOLDERS]
    .sort((a, b) => b.code - a.code)
    .map(
      ({ code, patterns }) =>
        `WHEN (${patterns.map((pattern) => `UPPER(CompanyName) LIKE ${quote(pattern)}`).join(' OR ')}) THEN ${code}`,
    )
    .join(' ')} ELSE 0 END`;

const holderByCode = new Map(MIA_HOLDERS.map((holder) => [holder.code, holder]));

// The city's pick list of work, by what each says of the ground and the utility.
const WATER = new Set([
  'Water Main',
  'Fire Hydrant Connection',
  'Fire Line Connection',
  'Irrigation Line Connection',
]);
const SEWER = new Set(['Sanitary Sewer Main', 'Stormwater Main', 'Catch Basin / Drainage Inlet']);
const GAS = new Set(['Gas Main']);
const ELECTRIC = new Set([
  'Electric Service',
  'Electrical Conduits / Duct Bank',
  'Electrical Cable Pulling & Splicing',
  'H Frame',
]);
const TELECOM = new Set([
  'Telecommunication Connection',
  'Telecommunication Conduits / Duct Bank',
  'Telecommunication Cable Pulling & Splicing',
]);
// Up a pole or above the street, or not a utility's work at all.
const OVERHEAD = new Set([
  'Down Guy /Pole Anchor',
  'Telecommunication Pole',
  'Sign Installation',
  'Sign',
  'Speed Hump Installation and Sign Installation',
  'Tree Planting',
]);
const SMALL_CELL = new Set(['Antennae', 'Small Cabinet']);
// Work that leaves the ground closed: cable pulled through conduit already there, a street closed
// or fenced, crews at night.
const NO_OPENING = new Set([
  'Non-Excavation Utility',
  'Cable Pulling',
  'Electrical Cable Pulling & Splicing',
  'Telecommunication Cable Pulling & Splicing',
  'Temporary Traffic Control (TTC) Placement',
  'Night Work',
  'Full Street Closure',
  'Construction Fence',
]);
const MAINS = new Set(['Water Main', 'Sanitary Sewer Main', 'Stormwater Main', 'Gas Main']);

/** The city's work type with its stray spaces gone: "Down Guy  /Pole Anchor" is "Down Guy /Pole Anchor". */
export const miaWorkType = (value: string | null | undefined) =>
  (value ?? '').replace(/\s+/g, ' ').trim();

const kindsOf = (types: string[]): UtilityKind[] => {
  const kinds = new Set<UtilityKind>();
  for (const type of types) {
    if (WATER.has(type)) kinds.add('water');
    if (SEWER.has(type)) kinds.add('sewer');
    if (GAS.has(type)) kinds.add('gas');
    if (ELECTRIC.has(type)) kinds.add('electric');
    if (TELECOM.has(type)) kinds.add('telecom');
  }
  return [...kinds];
};

/** Whether any work listed is on a main rather than a service or a box. */
export const miaMentionsMain = (types: string[]) =>
  types.map(miaWorkType).some((type) => MAINS.has(type));

/**
 * Each utility a permit dug for, or why it's left out, from the holder's code and every kind of
 * work the permit lists.
 */
export const classifyMiaPermit = (code: number, workTypes: string[]): MiaWork[] | MiaSkip => {
  const types = [...new Set(workTypes.map(miaWorkType).filter(Boolean))];
  if (types.length && types.every((type) => SMALL_CELL.has(type))) return 'small cell';
  const groundTypes = types.filter((type) => !OVERHEAD.has(type) && !SMALL_CELL.has(type));
  if (types.length && !groundTypes.length) return 'overhead';
  const noOpening = groundTypes.length > 0 && groundTypes.every((type) => NO_OPENING.has(type));

  const holder = holderByCode.get(code);
  const named = kindsOf(groundTypes);
  let works: MiaWork[];
  if (holder?.utility === 'wasd' || holder?.utility === 'water' || holder?.utility === 'sewer') {
    const said =
      holder.utility === 'wasd' ? named.filter((kind) => kind === 'water' || kind === 'sewer') : [];
    works =
      holder.utility !== 'wasd'
        ? [{ utility: holder.utility, owner: holder.owner, assumed: false }]
        : said.length
          ? said.map((utility) => ({ utility, owner: holder.owner, assumed: false }))
          : [{ utility: 'water', owner: holder.owner, assumed: true }];
  } else if (holder?.utility)
    works = [{ utility: holder.utility, owner: holder.owner, assumed: false }];
  else
    works = named.map((utility) => ({
      utility,
      owner: holder?.owner ?? OTHER_HOLDER,
      assumed: false,
    }));
  if (!works.length) return 'no utility named';
  return noOpening ? works.map((work) => ({ ...work, noOpening: true })) : works;
};

export const isMiaSkip = (value: MiaWork[] | MiaSkip): value is MiaSkip =>
  typeof value === 'string';

/**
 * Why a permit isn't counted as work in the street, or null when it is: still pending or never
 * issued. Closed, expired and extended permits were all issued.
 */
export const miaPermitStatusSkip = (
  status: string | null | undefined,
  issued: number | null | undefined,
): 'never issued' | null => (!issued || status?.trim() === 'Pending' ? 'never issued' : null);

/**
 * The year and kind an application number gives: "PW26002307UP" is a 2026 utility permit. UP and
 * DR (drainage) are filed as utility permits in the city's table; RW is a right of way closure,
 * and the sidewalk cafe, newsrack, banner and pay phone permits have letters of their own.
 */
export const miaApplication = (
  appId: string | null | undefined,
): { year: number; kind: string } | null => {
  const match = /^PW(\d{2})\d+([A-Z]+)$/.exec(appId?.trim().toUpperCase() ?? '');
  return match ? { year: 2000 + Number(match[1]), kind: match[2]! } : null;
};

/** Utility (UP) and drainage (DR) permits; the iPWPermits layers file them as types 1 and 2. */
export const MIA_UTILITY_KINDS = new Set(['UP', 'DR']);
