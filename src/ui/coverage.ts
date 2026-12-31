import { REGIONS, cityNames, type Region } from '../regions';
import { escapeHtml } from './dom';
import { waitlistSection } from './leadForms';

/**
 * What the card says when a search lands nowhere Subsola can show: an address outside the cities
 * it covers, or one inside a city that the records don't reach yet. Worded like the MCP server's
 * misses (server/mcp/misses.ts): what went wrong, what Subsola covers, and how to ask again,
 * so a person never stares at an empty street wondering if it's clear.
 */
export type CoverageMiss =
  /** No city's geocoder knew the address. */
  | { kind: 'not-found'; typed: string }
  /** Typed as a corner, and no city has those two streets meeting. */
  | { kind: 'no-corner'; typed: string }
  /** The address names a state or ZIP code outside the covered cities. */
  | { kind: 'other-state'; typed: string }
  /** The address names a place that isn't one of the covered cities or their neighborhoods. */
  | { kind: 'unknown-place'; typed: string; place: string }
  /** Found inside a city, but the nightly build has no records for that street. */
  | { kind: 'no-records'; address: string; region: Region }
  /** "Use my location" found the phone outside every covered city. */
  | { kind: 'here-outside' }
  /** "Use my location" landed inside a city's box with no address near: a park, the water, or
   * just over the city line, such as Jersey City inside New York's box. */
  | { kind: 'here-no-address' }
  /** "Use my location" got a fix too rough to pick a street from. */
  | { kind: 'location-rough'; accuracyM: number }
  /** "Use my location" got no fix: permission refused, or none in time. */
  | { kind: 'location-off'; denied: boolean };

/** Misses about the phone's location rather than a search, which never offer the waitlist's place. */
type LocationMiss = Extract<CoverageMiss, { kind: 'location-rough' | 'location-off' }>;

const HOW_TO_FIX =
  "If it's in one of them, search a house number, street and city, like 25-87 37th St, Queens, or 800 F St NW, Washington, DC, or open the city map and zoom in on a street. If it's somewhere else, Subsola doesn't map it yet.";

export const coverageMessage = (miss: CoverageMiss): { title: string; text: string } => {
  switch (miss.kind) {
    case 'not-found':
      return {
        title: "Can't find that address",
        text: `Couldn't find "${miss.typed}" in ${cityNames('or')}. ${HOW_TO_FIX}`,
      };
    case 'no-corner':
      return {
        title: "Can't find that corner",
        text: `Couldn't find a corner where the streets in "${miss.typed}" meet, in ${cityNames('or')}. Check both street names, or add the borough or city, like 9th Ave & W 35th St, Manhattan. If it's somewhere else, Subsola doesn't map it yet.`,
      };
    case 'other-state':
      return {
        title: 'Outside the cities Subsola maps',
        text: `"${miss.typed}" names a state or ZIP code outside ${cityNames('and')}, which are the only places Subsola covers. Search an address in one of them, or open the city map.`,
      };
    case 'unknown-place':
      return {
        title: 'Outside the cities Subsola maps',
        text: `"${miss.place}" isn't one of the cities Subsola covers (${cityNames('and')}), so "${miss.typed}" wasn't looked up elsewhere. If the address is in a covered city, name that city or borough instead.`,
      };
    case 'no-records':
      return {
        title: 'No records for this street yet',
        text: `Found ${miss.address} in ${miss.region.name}, but Subsola's records don't reach that street yet, so nothing is drawn. That doesn't mean the street is clear. Try a nearby street, or open the city map to see where lines are mapped.`,
      };
    case 'here-outside':
      return {
        title: 'Outside the cities Subsola maps',
        text: `You're not in ${cityNames('or')}, which are the only places Subsola covers. Search an address in one of them, or open the city map.`,
      };
    case 'here-no-address':
      return {
        title: 'No address where you are',
        text: `Couldn't find a street address near your location. You may be in a park or just outside ${cityNames('or')}. Search the address, or open the city map.`,
      };
    case 'location-rough':
      return {
        title: 'Your location is too rough',
        text: `Your device only knows where you are to within about ${roughDistance(miss.accuracyM)}, too far to pick the right street. Turn on precise location, try again outside, or search the address.`,
      };
    case 'location-off':
      return miss.denied
        ? {
            title: 'Location is off for Subsola',
            text: "Your browser didn't share your location. Allow it for subsola.com in the browser's settings and try again, or search the address.",
          }
        : {
            title: "Couldn't find your location",
            text: "Your device didn't return a location in time. Try again with location services on, or search the address.",
          };
  }
};

/** "About 2 km", "about 800 m": how far off a location fix may be, said plainly. */
const roughDistance = (meters: number) =>
  meters >= 1000 ? `${Math.round(meters / 1000)} km` : `${Math.round(meters / 100) * 100} m`;

/** Whether the card offers a way to ask for a city: not for a street inside one, or a failed fix. */
export const offersWaitlist = (
  miss: CoverageMiss,
): miss is Exclude<CoverageMiss, { kind: 'no-records' } | LocationMiss> =>
  miss.kind !== 'no-records' && miss.kind !== 'location-rough' && miss.kind !== 'location-off';

/**
 * The place a waitlist sign-up names at first: the place Subsola didn't know, else the search.
 * From the phone's location there is no name, so the person types one.
 */
export const waitlistPlace = (
  miss: Exclude<CoverageMiss, { kind: 'no-records' } | LocationMiss>,
) =>
  miss.kind === 'unknown-place'
    ? miss.place
    : miss.kind === 'here-outside' || miss.kind === 'here-no-address'
      ? ''
      : miss.typed;

/**
 * The card for a miss, with a way back to the street that was showing, if any. With `waitlist`
 * (the hosted service is there, VITE_BIZ) a miss outside coverage offers the waitlist form;
 * without it, the feedback form.
 */
export const coverageCard = (
  miss: CoverageMiss,
  backTo: string | null,
  { waitlist = false }: { waitlist?: boolean } = {},
) => {
  const { title, text } = coverageMessage(miss);
  const covered = REGIONS.map((region) => region.name);
  return `
    <span class="hood">Search</span>
    <h1 class="card-title">${escapeHtml(title)}</h1>
    <p class="hero-line">${escapeHtml(text)}</p>
    <div class="coverage-actions">
      <button class="pill pill-ink" data-action="open-city">Open the city map</button>
      ${backTo ? `<button class="pill" data-action="back">Back to ${escapeHtml(backTo)}</button>` : ''}
    </div>
    <section class="card-section">
      <h2>Subsola maps</h2>
      <ul class="coverage-cities">${covered.map((name) => `<li>${escapeHtml(name)}</li>`).join('')}</ul>
    </section>
    ${
      !offersWaitlist(miss)
        ? ''
        : waitlist
          ? waitlistSection(waitlistPlace(miss))
          : '<p class="fine">Subsola adds the cities people ask for. <button class="link" data-action="feedback">Ask for your city</button></p>'
    }
    <p class="fine">Planning to dig anywhere? Call 811 first: it's free, and it's the law.</p>`;
};
