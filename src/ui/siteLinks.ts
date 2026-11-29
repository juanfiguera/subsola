import { FOOT_LINKS, REPO_URL } from '../site';
import { SOURCES } from '../sources/catalog';

// The corner row is one line no wider than the card, so it leaves out what's a click away there:
// Insights is in every other page's nav, and every home card ends with its data credits.
const CORNER_SKIPS = new Set(['/', '/insights', '/credits']);

/**
 * The site's links in one quiet row, in the same order as every page's footer (FOOT_LINKS): in
 * the map's bottom corner on a wide screen, and at the foot of the card on a phone, where the
 * corner is taken by the sheet. The map itself is left out, being the page they're on. The phone
 * row wraps, so it keeps every link, and adds GitHub, which the wide screen's top bar has.
 */
export const siteLinks = (where: 'corner' | 'card') => {
  const links = FOOT_LINKS.filter(({ href }) =>
    where === 'corner' ? !CORNER_SKIPS.has(href) : href !== '/',
  ).map(({ href, label }) =>
    href === '/mcp'
      ? `<a href="${href}" data-mcp-link="${where === 'corner' ? 'site links' : 'card links'}">${label}</a>`
      : `<a href="${href}">${label}</a>`,
  );
  if (where === 'card')
    links.push(`<a href="${REPO_URL}" target="_blank" rel="noopener">GitHub</a>`);
  return `
  <nav class="site-links site-links-${where}" aria-label="About Subsola">
    ${links.join('\n    ')}
  </nav>`;
};

/**
 * The OpenStreetMap credit ODbL asks for wherever its data is shown. It sits apart from
 * Subsola's own links, worded as a data credit, so it can't read as whose product this is. Only
 * New York's street features come from OpenStreetMap today, but the city map's basemap is
 * OpenStreetMap data in every city, so it shows everywhere.
 */
export const mapCredit = (where: 'corner' | 'card') =>
  `<p class="map-credit map-credit-${where}">Map data © <a href="${SOURCES.osm.url}" target="_blank" rel="noopener">OpenStreetMap</a> contributors</p>`;
