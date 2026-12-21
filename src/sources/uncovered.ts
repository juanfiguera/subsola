/**
 * Places people type that Subsola doesn't cover, so the type-ahead can say so before offering a
 * lookalike: "280 grove st, jersey city" once loaded 280 Grove St in Brooklyn, and "boston"
 * offered Boston Road in the Bronx as if it were the answer. A small fixed list (the country's
 * largest cities outside coverage, the towns next to covered ones, and the states with no
 * covered city), checked in the browser, so nothing typed is sent anywhere.
 */

/** Cities outside coverage, as people type them. */
const CITIES = [
  'Albuquerque',
  'Anaheim',
  'Arlington',
  'Atlanta',
  'Aurora',
  'Austin',
  'Bakersfield',
  'Baltimore',
  'Bellevue',
  'Berkeley',
  'Beverly Hills',
  'Boston',
  'Buffalo',
  'Cambridge',
  'Charlotte',
  'Cincinnati',
  'Cleveland',
  'Colorado Springs',
  'Columbus',
  'Corpus Christi',
  'Detroit',
  'El Paso',
  'Evanston',
  'Fort Worth',
  'Fresno',
  'Hoboken',
  'Honolulu',
  'Houston',
  'Indianapolis',
  'Jacksonville',
  'Jersey City',
  'Kansas City',
  'Las Vegas',
  'Long Beach',
  'Louisville',
  'Memphis',
  'Mesa',
  'Miami Beach',
  'Milwaukee',
  'Minneapolis',
  'Nashville',
  'New Orleans',
  'Newark',
  'Oakland',
  'Oklahoma City',
  'Omaha',
  'Orlando',
  'Pasadena',
  'Philadelphia',
  'Phoenix',
  'Pittsburgh',
  'Portland',
  'Raleigh',
  'Riverside',
  'Sacramento',
  'Saint Louis',
  'San Antonio',
  'Santa Ana',
  'Santa Monica',
  'St Louis',
  'St Paul',
  'Tampa',
  'Tucson',
  'Tulsa',
  'Virginia Beach',
  'Wichita',
  'Yonkers',
];

/** States with no covered city, by name and code. Covered: NY, DC, CA, WA, CO, IL, TX, FL. */
const STATES: Record<string, string> = {
  AL: 'Alabama',
  AK: 'Alaska',
  AZ: 'Arizona',
  AR: 'Arkansas',
  CT: 'Connecticut',
  DE: 'Delaware',
  GA: 'Georgia',
  HI: 'Hawaii',
  ID: 'Idaho',
  IN: 'Indiana',
  IA: 'Iowa',
  KS: 'Kansas',
  KY: 'Kentucky',
  LA: 'Louisiana',
  ME: 'Maine',
  MD: 'Maryland',
  MA: 'Massachusetts',
  MI: 'Michigan',
  MN: 'Minnesota',
  MS: 'Mississippi',
  MO: 'Missouri',
  MT: 'Montana',
  NE: 'Nebraska',
  NV: 'Nevada',
  NH: 'New Hampshire',
  NJ: 'New Jersey',
  NM: 'New Mexico',
  NC: 'North Carolina',
  ND: 'North Dakota',
  OH: 'Ohio',
  OK: 'Oklahoma',
  OR: 'Oregon',
  PA: 'Pennsylvania',
  RI: 'Rhode Island',
  SC: 'South Carolina',
  SD: 'South Dakota',
  TN: 'Tennessee',
  UT: 'Utah',
  VT: 'Vermont',
  VA: 'Virginia',
  WV: 'West Virginia',
  WI: 'Wisconsin',
  WY: 'Wyoming',
};

// Every state's code, covered or not, for "austin tx" (a covered state, an uncovered city).
const ALL_CODES = new Set([...Object.keys(STATES), 'NY', 'DC', 'CA', 'WA', 'CO', 'IL', 'TX', 'FL']);
const ALL_NAMES = new Set([
  ...Object.values(STATES).map((name) => name.toUpperCase()),
  'NEW YORK',
  'CALIFORNIA',
  'WASHINGTON',
  'COLORADO',
  'ILLINOIS',
  'TEXAS',
  'FLORIDA',
]);

// Codes that are also street words at the end of an address: "10 Oak Ct", "Paseo de ...".
// NE and SD are also DC's quadrant and San Diego.
const CODE_ALSO_A_WORD = new Set(['CT', 'DE', 'LA', 'IN', 'ME', 'OR', 'AL', 'NE', 'SD']);

const STREET_ENDINGS = new Set([
  'ST',
  'STREET',
  'AVE',
  'AVENUE',
  'AV',
  'BLVD',
  'BOULEVARD',
  'RD',
  'ROAD',
  'DR',
  'DRIVE',
  'PL',
  'PLACE',
  'LN',
  'LANE',
  'CT',
  'COURT',
  'WAY',
  'SQ',
  'PKWY',
  'HWY',
]);

const NAMED_FOR = new Set(['DE', 'DEL', 'LA', 'OF', 'THE']);

const words = (text: string) =>
  text
    .toUpperCase()
    .replace(/\./g, '')
    .replace(/'/g, '')
    .split(/[^A-Z0-9]+/)
    .filter(Boolean);

const cityByWords = new Map(CITIES.map((name) => [words(name).join(' '), name]));
const stateByCode = new Map(Object.entries(STATES));
const stateByName = new Map(Object.values(STATES).map((name) => [name.toUpperCase(), name]));

/** An uncovered city or state these words are, in full, or null. */
const named = (part: string[]): string | null => {
  const joined = part.join(' ');
  return (
    cityByWords.get(joined) ??
    stateByName.get(joined) ??
    (part.length === 1 ? (stateByCode.get(joined) ?? null) : null)
  );
};

/** The words left after a trailing state, by code or name, or null when none ends them. */
const withoutState = (list: string[]): string[] | null => {
  const last = list.at(-1);
  if (last && ALL_CODES.has(last)) return list.slice(0, -1);
  for (const length of [2, 1]) {
    if (list.length < length) continue;
    if (ALL_NAMES.has(list.slice(-length).join(' '))) return list.slice(0, -length);
  }
  return null;
};

/** An uncovered city at the end of the words: up to three of them. */
const cityAtEnd = (list: string[]): string | null => {
  for (const length of [3, 2, 1]) {
    if (list.length < length) continue;
    const city = cityByWords.get(list.slice(-length).join(' '));
    if (city) return city;
  }
  return null;
};

/** One comma-separated part of an address after the street: "Jersey City", "MA 02108". */
const fromPart = (part: string[]): string | null => {
  const clean = part.filter((word) => !/^\d{5}$/.test(word));
  if (!clean.length) return null;
  const whole = named(clean);
  if (whole) return whole;
  const rest = withoutState(clean);
  if (rest?.length) return named(rest);
  return null;
};

/**
 * The uncovered city or state the text names, or null. It counts when it is the whole text
 * ("atlanta", "jersey city", "new jersey"), follows a comma ("1 city hall sq, boston, ma"), ends
 * the text with a state ("hoboken nj", "123 main st austin tx", "portland or"), or ends it after
 * a street type ("100 main st boston", "12 main st nj"). A bare name after a house number and street words ("100
 * columbus") is a street more often than a city, so it doesn't.
 */
const placeNamed = (text: string): string | null => {
  const comma = text.indexOf(',');
  if (comma >= 0) {
    for (const part of text.slice(comma + 1).split(',')) {
      const found = fromPart(words(part));
      if (found) return found;
    }
    return null;
  }
  const list = words(text);
  if (!list.length) return null;
  // A one-word state alone is as often a street: "Pennsylvania" is DC's avenue.
  const whole =
    cityByWords.get(list.join(' ')) ??
    (list.length > 1 ? stateByName.get(list.join(' ')) : undefined);
  if (whole) return whole;
  const rest = withoutState(list);
  if (rest) {
    const last = list.at(-1)!;
    const city = cityAtEnd(rest);
    if (city) return city;
    // A state alone at the end names where the address is when it follows a street type ("12
    // main st nj"); after a number it is the street ("1600 pennsylvania"), and some codes are
    // ordinary words there ("10 Oak Ct").
    if (STREET_ENDINGS.has(rest.at(-1) ?? '') && !CODE_ALSO_A_WORD.has(last)) {
      const state = stateByCode.get(last) ?? stateByName.get(list.slice(-2).join(' '));
      if (state) return state;
      const single = stateByName.get(last);
      if (single) return single;
    }
    return null;
  }
  for (const length of [3, 2, 1]) {
    if (list.length <= length) continue;
    const city = cityByWords.get(list.slice(-length).join(' '));
    const before = list[list.length - length - 1]!;
    // "Paseo de San Antonio" is a street named for the city, not the city.
    if (city && !NAMED_FOR.has(before) && (length > 1 || STREET_ENDINGS.has(before))) return city;
  }
  return null;
};

/** An uncovered place the text names, and whether it is a state rather than a city. */
export interface UncoveredPlace {
  name: string;
  state: boolean;
}

const STATE_NAMES = new Set(Object.values(STATES));

export const uncoveredPlace = (text: string): UncoveredPlace | null => {
  const name = placeNamed(text);
  return name ? { name, state: STATE_NAMES.has(name) } : null;
};
