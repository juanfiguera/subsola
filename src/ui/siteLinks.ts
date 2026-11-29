import { REPO_URL } from '../site';
import { SOURCES } from '../sources/catalog';

/**
 * About, the other pages, support and the legal pages, in one quiet row: in the map's bottom
 * corner on a wide screen, and at the foot of the card on a phone, where the corner is taken by
 * the sheet. The corner row is one line no wider than the card, so it carries fewer links:
 * GitHub is in the top bar, Credits ends every home card just above, and Insights is in every
 * other page's nav. The phone row wraps, so it keeps them all.
 */
export const siteLinks = (where: 'corner' | 'card') => {
  const phone = where === 'card';
  return `
  <nav class="site-links site-links-${where}" aria-label="About Subsola">
    <a href="/about">About</a>
    ${phone ? '<a href="/insights">Insights</a>' : ''}
    <a href="/mcp" data-mcp-link="${phone ? 'card links' : 'site links'}">${phone ? 'Use with AI assistants' : 'AI assistants'}</a>
    <a href="/faq">FAQ</a>
    ${phone ? '<a href="/credits">Credits</a>' : ''}
    <a href="/support">Support</a>
    <a href="/privacy">Privacy</a>
    <a href="/terms">Terms</a>
    ${phone ? `<a href="${REPO_URL}" target="_blank" rel="noopener">GitHub</a>` : ''}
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
