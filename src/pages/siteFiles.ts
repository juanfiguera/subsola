import { REGIONS } from '../regions';
import { escapeHtml } from '../ui/dom';
import { REPO_URL, SITE_NAME, SITE_URL } from '../site';
import { cityLink, cityPath } from './cityPage';
import { page } from './shell';

/**
 * The files a site is expected to have at its root: robots.txt, sitemap.xml and the 404 page.
 * Cloudflare Pages serves 404.html, with a 404 status, for any path that matches no file or
 * function; without it, every unknown path got the map with a 200.
 */

/** Every page worth indexing, as paths. The map itself is one page; share links aren't listed. */
export const sitemapPaths = (): string[] => [
  '/',
  '/insights',
  '/mcp',
  '/privacy',
  '/credits',
  '/faq',
  '/about',
  '/support',
  '/terms',
  ...REGIONS.map(cityPath),
];

export const sitemapXml = (
  paths: string[] = sitemapPaths(),
) => `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${paths.map((path) => `  <url><loc>${escapeHtml(`${SITE_URL}${path}`)}</loc></url>`).join('\n')}
</urlset>
`;

export const robotsTxt = () => `User-agent: *
Allow: /

Sitemap: ${SITE_URL}/sitemap.xml
`;

/**
 * /llms.txt (llmstxt.org): what the site is and where its readable pages are, in Markdown, for
 * assistants that fetch the site. The map itself is a WebGL page with little to read; this points
 * them at the pages and the MCP server that answer in text.
 */
export const llmsTxt = () => `# ${SITE_NAME}

> ${SITE_NAME} shows what public records say is under US city streets: the water, sewer, gas, electric, telecom and steam lines in front of an address, their expected depths, the water service line's lead status where the city publishes it, and utility excavation permits and street work. It covers ${REGIONS.map((region) => region.name).join('; ')}. Records are rebuilt nightly. It is research from public records, not a survey or a utility locate: anyone digging must call 811 first.

The map at ${SITE_URL}/ is a 3D WebGL view. To look up an address in text, use the MCP server below, or link people to the map with the address in the query string: ${SITE_URL}/?q=117%20West%20St%2C%20New%20York. Searches take a street address or a corner ("9th Ave & W 35th St, Manhattan").

## Ask about an address

- [MCP server](${SITE_URL}/mcp): a free remote MCP server (streamable HTTP at ${SITE_URL}/mcp) with two tools: \`whats_under\` (utilities, depths and lead status at an address) and \`recent_digs\` (excavation permits nearby). The page has setup steps for Claude, ChatGPT and other clients.

## Cities

${REGIONS.map((region) => `- [${region.name}](${SITE_URL}${cityPath(region)}): what the map shows there and the records behind it`).join('\n')}

## About

- [FAQ](${SITE_URL}/faq): before you dig, the data, privacy, cost
- [About](${SITE_URL}/about): what ${SITE_NAME} is and who it is for
- [Data credits](${SITE_URL}/credits): every public source, city by city
- [Insights](${SITE_URL}/insights): citywide figures from the records

## Optional

- [Source code](${REPO_URL}): open source under the AGPL
- [Support](${SITE_URL}/support)
- [Privacy](${SITE_URL}/privacy)
- [Terms](${SITE_URL}/terms)
`;

export const notFoundPage = (stylesheet: string) =>
  page({
    head: {
      title: `Page not found | ${SITE_NAME}`,
      description: 'There is no page at this address.',
      path: null,
      stylesheet,
    },
    intro: {
      label: '404',
      title: 'No page here',
      lede: "There's no page at this address. To see what's under a street, open the map and search an address, like <i>117 West St, New York</i>.",
      after: '<a class="cta" href="/">Open the map</a>',
    },
    body: `<nav class="block" aria-labelledby="cities-title">
        <h2 id="cities-title">Cities</h2>
        <ul class="city-list">${REGIONS.map(cityLink).join('')}</ul>
      </nav>`,
  });
