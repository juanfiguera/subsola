import { REGIONS, cityNames } from '../regions';
import type { FiguresByCity } from './cities';
import { cityPage, cityPath } from './cityPage';
import { llmsTxt, notFoundPage, robotsTxt, sitemapXml } from './siteFiles';
import { privacyPage } from './privacy';
import { creditsPage } from './credits';
import { faqPage } from './faq';
import { aboutPage } from './about';
import { supportPage } from './support';
import { termsPage } from './terms';

/**
 * What the build writes beside the map, by file name in dist/: one page per city (seattle.html,
 * which Pages serves at /seattle), the about, privacy, terms, support, credits and FAQ pages, the 404 page, robots.txt, sitemap.xml and llms.txt. vite.config.ts loads
 * this through Vite's module runner, so the config itself doesn't import the app's code.
 */

export { readFigures } from './cities';
export { fillShell } from './shell';

export const pageFiles = (stylesheet: string, figures: FiguresByCity): Record<string, string> => ({
  ...Object.fromEntries(
    REGIONS.map((region) => [
      `${cityPath(region).slice(1)}.html`,
      cityPage(region, figures[region.id], stylesheet),
    ]),
  ),
  '404.html': notFoundPage(stylesheet),
  'privacy.html': privacyPage(stylesheet),
  'credits.html': creditsPage(stylesheet),
  'faq.html': faqPage(stylesheet),
  'about.html': aboutPage(stylesheet),
  'terms.html': termsPage(stylesheet),
  'support.html': supportPage(stylesheet),
  'robots.txt': robotsTxt(),
  'llms.txt': llmsTxt(),
  'sitemap.xml': sitemapXml(),
});

/** "New York City, Washington, DC, ... or Denver", for the map's search box label. */
export const searchCities = () => cityNames('or');
