import { describe, expect, it } from 'vitest';
import { buildLotReport, type LotReport, type MainOutFront } from '../report';
import { NYC, SD } from '../regions';
import type { ServiceLine } from '../scene/services';
import { lotReportHtml, mainsTable, sectionDrawing, WARNING_ICON } from './report';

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
    // The one action comes first, before any of the reasons.
    const head = `Stop! <a href="${SD.markout.url}" target="_blank" rel="noopener">Call 811</a> before you dig.`;
    expect(warning).toContain(head);
    const estimate = 'This drawing is our best guess from public records.';
    expect(warning!.indexOf(head)).toBeLessThan(warning!.indexOf(estimate));
    expect(warning).toContain(`at least ${SD.markout.notice} ahead`);
    expect(warning).toContain('Pipe sizes are not drawn to scale.');
    expect(warning).toContain('Some lines may be missing.');
    expect(warning).toContain('dig by hand or with a vacuum truck');
  });

  it('labels the lot, sidewalk and street by name, each on its own band', () => {
    const html = sectionDrawing(withCurb, NYC);
    for (const name of ['Lot', 'Sidewalk', 'Street'])
      expect(html).toMatch(new RegExp(`<text class="place"[^>]*>${name}</text>`));
    for (const zone of ['zone-lot', 'zone-sidewalk', 'zone-street'])
      expect(html).toContain(`<rect class="${zone}"`);
    expect(html).toContain('fill="url(#lot-hatch-');
  });

  it('names one band for sidewalk and street when the curb is unknown', () => {
    const html = sectionDrawing({ ...withCurb, water: null }, NYC);
    expect(html).toMatch(/<text class="place"[^>]*>Lot<\/text>/);
    expect(html).toMatch(/<text class="place"[^>]*>Sidewalk and street<\/text>/);
    expect(html).not.toContain('zone-street');
  });

  it('says which side of the curb a line is on', () => {
    // The curb is about 8 ft out: gas 1 m from the lot line is under the sidewalk, the sewer is in
    // the street.
    const html = mainsTable({ ...withCurb, mains: [main('gas', 1), main('sewer', 11)] });
    const cells = [...html.matchAll(/<tr>([\s\S]*?)<\/tr>/g)]
      .map((row) =>
        [...row[1]!.matchAll(/<td[^>]*>([\s\S]*?)<\/td>/g)].map((cell) =>
          cell[1]!.replace(/<[^>]+>/g, ''),
        ),
      )
      .filter((row) => row.length);
    // Utility, under, from lot line, from nearer curb.
    expect(cells[0]!.slice(0, 4)).toEqual(['1Gas', 'Sidewalk', '3 ft', '5 ft']);
    expect(cells[1]!.slice(0, 4)).toEqual(['2Sewer', 'Street', '36 ft', '28 ft']);
  });

  it('draws a measured depth as about, and a standard one as min', () => {
    const measured: MainOutFront = {
      ...main('sewer', 11),
      surveyed: {
        id: 'sd-1',
        utility: 'sewer',
        depthFt: 7.5,
        use: 'sanitary',
        address: null,
        source: 'sdSewers',
        diameterIn: 8,
        material: null,
        installedYear: null,
        line: { type: 'MultiLineString', coordinates: [] },
      },
    };
    const report = { ...withCurb, mains: [main('gas', 5), measured] };
    const html = sectionDrawing(report, SD);
    expect(html).toContain(`>about 7'6"</text>`);
    expect(html).toContain(`>1'6" min</text>`);
    // Only a mapped line publishes a size; the others say so.
    const table = mainsTable(report);
    expect(table).toContain('<th>Size</th>');
    expect(table).toContain('>8 in</td>');
    expect(table).toContain('>Not published</td>');
  });

  it('gives lines with no published depth a few feet apart one shared callout', () => {
    const close = sectionDrawing(
      { ...withCurb, mains: [main('telecom', 10), main('electric', 10.4)] },
      NYC,
    );
    const apart = sectionDrawing(
      { ...withCurb, mains: [main('telecom', 4), main('electric', 14)] },
      NYC,
    );
    const wide = (html: string) => html.slice(0, html.indexOf('class="section-narrow"'));
    const labels = (html: string) => wide(html).match(/>depth<tspan/g)?.length ?? 0;
    expect(labels(close)).toBe(1);
    expect(labels(apart)).toBe(2);
    expect(wide(close).match(/class="leader"/g)).toHaveLength(2);
  });

  it('writes a distance once when a line sits at the curb, and marks the drawing an estimate', () => {
    // The curb is 2 m plus 18 in out, about 8 ft: a gas line there rounds to the same foot.
    const html = sectionDrawing({ ...withCurb, mains: [main('gas', 2 + 0.4572)] }, NYC);
    const wide = html.slice(0, html.indexOf('class="section-narrow"'));
    expect(wide.match(/<text class="tick tick-curb"[^>]*>8<\/text>/g)).toHaveLength(1);
    expect(wide).not.toMatch(/<text class="tick"[^>]*>8<\/text>/);
    expect(wide).toContain('>ESTIMATE ONLY</text>');
  });

  it('deepens the scale for a line measured below 10 ft, instead of pinning it to the bottom', () => {
    const deep: MainOutFront = {
      ...main('sewer', 8),
      surveyed: {
        id: 'sd-2',
        utility: 'sewer',
        depthFt: 20.08,
        use: 'sanitary',
        address: null,
        source: 'sdSewers',
        diameterIn: 8,
        material: null,
        installedYear: null,
        line: { type: 'MultiLineString', coordinates: [] },
      },
    };
    const html = sectionDrawing({ ...withCurb, mains: [main('gas', 5), deep] }, SD);
    const wide = html.slice(0, html.indexOf('class="section-narrow"'));
    expect(wide).toContain('>24 ft</text>');
    expect(wide).not.toContain('>10 ft</text>');
    expect(wide).toContain(`>about 20'1"</text>`);
    // Still on the usual 10 ft scale when nothing is deeper.
    expect(sectionDrawing(withCurb, NYC)).toContain('>10 ft</text>');
  });

  it('draws no warning or drawing without a main', () => {
    expect(sectionDrawing(empty, NYC)).toBe('');
  });
});
