import { describe, expect, it } from 'vitest';
import { DC, SF } from './regions';
import { buildLotReport } from './report';
import { lotReportHtml } from './ui/report';
import { cityPage } from './pages/cityPage';
import { pausedLabel } from './sources/catalog';

// While a source is paused its rows are gone, so every page has to say it's held back rather
// than describe the empty result as the record.
describe('text for paused sources', () => {
  const report = buildLotReport({
    bbl: undefined,
    services: [],
    connectionPermits: new Map(),
    runs: [],
    groups: [],
    active: [],
    digSpots: [],
    fixtures: [],
  });
  const heading = {
    address: '1 Dr Carlton B Goodlett Pl',
    neighborhood: 'Civic Center',
    readOn: 'December 26, 2026',
    link: 'https://subsola.com/?q=x',
    region: SF,
  };

  it("says San Francisco's house sewer is held back, not missing from the records", () => {
    const html = lotReportHtml(report, heading);
    expect(html).not.toContain('Not on record');
    expect(html).not.toContain('no entry under this address');
    expect(html).toContain('Not shown');
    expect(html).toContain('now asks for a sign-in');
    expect(html).toContain('href="https://sfpublicworks.org/records"');
    // Credits name only what the report drew from.
    expect(html).not.toContain('Sewers, side sewers and sewer structures from');
  });

  it("doesn't name a paused source as drawn on a city page", () => {
    const sf = cityPage(SF, undefined, '');
    expect(sf).not.toContain("they're drawn on those routes");
    expect(sf).toContain('are not drawn, while Subsola asks SF Public Works whether');
    const dc = cityPage(DC, undefined, '');
    expect(dc).not.toContain("they're drawn on those routes, from DC Water");
    expect(dc).toContain('is not drawn, while Subsola asks DC Water for permission');
  });

  it('labels a pause by its reason', () => {
    expect(pausedLabel('sfSewerMains')).toBe('Paused, checking with the owner');
    expect(pausedLabel('dcMains')).toBe('Paused, asking for permission');
  });
});
