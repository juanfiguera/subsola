import { REPO_URL } from '../site';
import { SOURCES } from '../sources/catalog';

/**
 * About, the other pages, support and the legal pages, in one quiet row: in the map's bottom
 * corner on a wide screen, and at the foot of the card on a phone, where the corner is taken by
 * the sheet. GitHub is in the top bar on a wide screen, so only the phone row carries it.
 */
export const siteLinks = (where: 'corner' | 'card') => `
  <nav class="site-links site-links-${where}" aria-label="About Subsola">
    <a href="/about">About</a>
    <a href="/insights">Insights</a>
    <a href="/mcp" data-mcp-link="${where === 'corner' ? 'site links' : 'card links'}">${where === 'corner' ? 'AI assistants' : 'Use with AI assistants'}</a>
    <a href="/faq">FAQ</a>
    <a href="/credits">Credits</a>
    <a href="/support">Support</a>
    <a href="/privacy">Privacy</a>
    <a href="/terms">Terms</a>
    ${where === 'card' ? `<a href="${REPO_URL}" target="_blank" rel="noopener">GitHub</a>` : ''}
  </nav>`;

/**
 * The OpenStreetMap credit ODbL asks for wherever its data is shown. It sits apart from
 * Subsola's own links, worded as a data credit, so it can't read as whose product this is. Only
 * New York's street features come from OpenStreetMap today, but the city map's basemap is
 * OpenStreetMap data in every city, so it shows everywhere.
 */
export const mapCredit = (where: 'corner' | 'card') =>
  `<p class="map-credit map-credit-${where}">Map data © <a href="${SOURCES.osm.url}" target="_blank" rel="noopener">OpenStreetMap</a> contributors</p>`;
