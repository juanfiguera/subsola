import { describe, expect, it } from 'vitest';
import { buildLotReport, type LotReport, type MainOutFront } from '../report';
import { NYC, SD } from '../regions';
import type { ServiceLine } from '../scene/services';
import { lotReportHtml, sectionDrawing, WARNING_ICON } from './report';

const empty = buildLotReport({
  bbl: undefined,
  services: [],
  connectionPermits: new Map(),
  runs: [],
  groups: [],
  active: [],
  digSpots: [],
  fixtures: [],
});

const main = (utility: MainOutFront['utility'], distanceM: number): MainOutFront => ({
  utility,
  ref: `${utility}-0`,
  distanceM,
  digSpots: 0,
  assumed: false,
  digs: 3,
  firstYear: 2010,
  lastYear: 2024,
  permittees: [],
});

// The curb valve sits 2 m out from the lot line, so the curb lands a little past it.
const water: ServiceLine = {
  ref: 'svc-0',
  utility: 'water',
  a: [8, 0],
  b: [0, 0],
  depthFt: 4,
  curbValve: [2, 0],
  lot: {
    bbl: '1010160001',
    source: 'serviceLines',
    address: '1560 BROADWAY',
    material: 'non-lead',
    basis: 'Records',
    cityOwned: false,
    lot: { type: 'MultiPolygon', coordinates: [] },
  },
};

const withCurb: LotReport = {
  ...empty,
  water,
  mains: [main('water', 8), main('sewer', 11), main('gas', 5)],
};

const heading = (region: typeof NYC) => ({
  address: '1560 Broadway',
  neighborhood: 'Midtown, Manhattan',
  readOn: 'December 29, 2026',
  link: 'https://subsola.com/?q=x',
  region,
});

const notices = (html: string) =>
  [
    ...html.matchAll(/<div class="report-warning report-notice" role="note">([\s\S]*?)<\/div>/g),
  ].map((match) => match[1]!);

describe('the not-a-locate notice at the top of the report', () => {
  it.each([NYC, SD])('is a warning callout with a named icon and the 811 link ($id)', (region) => {
    const [notice, ...rest] = notices(lotReportHtml(empty, heading(region)));
    expect(rest).toHaveLength(0);
    expect(notice).toContain('<svg class="warning-icon"');
    expect(notice).toContain('role="img" aria-label="Warning"');
    expect(notice).toContain(
      `<p>Built from public records. This is not a utility locate. <a href="${region.markout.url}" target="_blank" rel="noopener">Call 811</a> at least ${region.markout.notice} before you dig.</p>`,
    );
  });

  it('marks the Before you dig section with the same icon', () => {
    expect(lotReportHtml(empty, heading(NYC))).toContain(`<h2>${WARNING_ICON}Before you dig</h2>`);
  });
});

describe('the section drawing', () => {
  it('opens with a warning that positions and depths are estimates, with the 811 link', () => {
    const html = sectionDrawing(withCurb, SD);
    expect(html.indexOf('report-warning-drawing')).toBeGreaterThan(-1);
    expect(html.indexOf('report-warning-drawing')).toBeLessThan(html.indexOf('<figure'));
    const warning =
      /<div class="report-warning report-warning-drawing" role="note">([\s\S]*?)<\/div>/.exec(
        html,
      )?.[1];
    expect(warning).toContain('aria-label="Warning"');
    expect(warning).toContain(
      'Every position and depth in this drawing is an estimate from public records and installation standards, not a locate.',
    );
    expect(warning).toContain(
      `<a href="${SD.markout.url}" target="_blank" rel="noopener">Call 811</a> before you dig.`,
    );
  });

  it('labels the lot, sidewalk and street by name, each on its own band', () => {
    const html = sectionDrawing(withCurb, NYC);
    for (const name of ['Lot', 'Sidewalk', 'Street'])
      expect(html).toMatch(new RegExp(`<text class="place"[^>]*>${name}</text>`));
    for (const zone of ['zone-lot', 'zone-sidewalk', 'zone-street'])
      expect(html).toContain(`<rect class="${zone}"`);
    expect(html).toContain('fill="url(#lot-hatch)"');
  });

  it('names one band for sidewalk and street when the curb is unknown', () => {
    const html = sectionDrawing({ ...withCurb, water: null }, NYC);
    expect(html).toMatch(/<text class="place"[^>]*>Lot<\/text>/);
    expect(html).toMatch(/<text class="place"[^>]*>Sidewalk and street<\/text>/);
    expect(html).not.toContain('zone-street');
  });

  it('draws no warning or drawing without a main', () => {
    expect(sectionDrawing(empty, NYC)).toBe('');
  });
});
