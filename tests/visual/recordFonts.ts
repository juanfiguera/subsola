/**
 * Records the page's Google Fonts into fonts.har.zip, which street.pw.ts replays for every city.
 * They live apart from the cities' recordings so a change to the fonts link in index.html needs
 * this one re-run, not every city re-recorded; with no recording for the link, the replay aborts
 * the request and the pictures come out in a fallback face.
 *
 *   pnpm exec tsx tests/visual/recordFonts.ts
 */
import { readFile } from 'node:fs/promises';
import { chromium } from '@playwright/test';

const root = new URL('../../', import.meta.url);
const out = new URL('./fonts.har.zip', import.meta.url).pathname;

const html = await readFile(new URL('index.html', root), 'utf8');
const cssUrl = html.match(/href="(https:\/\/fonts\.googleapis\.com\/css2\?[^"]+)"/)?.[1];
if (!cssUrl) throw new Error('No Google Fonts link in index.html');

// Every family and weight the link asks for, so each face's file is in the recording whichever
// of them a test's page happens to use.
const faces = [...new URL(cssUrl.replaceAll('&amp;', '&')).searchParams.getAll('family')].flatMap(
  (family) => {
    const [name, axes] = family.split(':');
    const weights = axes?.split('@')[1]?.split(';') ?? ['400'];
    return weights.map((weight) => ({ name: name!.replaceAll('+', ' '), weight }));
  },
);

const browser = await chromium.launch();
// Google sends each OS its own build of a face (Mac gets one meant for its own rendering), so it's
// asked as the Linux Chromium the screenshots are taken in, whatever machine records.
const userAgent = `Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) HeadlessChrome/${browser.version()} Safari/537.36`;
const context = await browser.newContext({
  userAgent,
  recordHar: { path: out, urlFilter: /fonts\.(googleapis|gstatic)\.com/, content: 'attach' },
});
const page = await context.newPage();
await page.setContent(`<link rel="stylesheet" href="${cssUrl}">`);
await page.waitForLoadState('networkidle');
const loaded = await page.evaluate(
  async (list) =>
    Promise.all(
      list.map(async ({ name, weight }) => {
        const found = await document.fonts.load(`${weight} 16px "${name}"`, 'Aa0×');
        return `${name} ${weight}: ${found.length ? 'ok' : 'missing'}`;
      }),
    ),
  faces,
);
console.log(loaded.join('\n'));
await context.close();
await browser.close();
if (loaded.some((line) => line.endsWith('missing'))) throw new Error('A face failed to load');
console.log(`Wrote ${out}`);
