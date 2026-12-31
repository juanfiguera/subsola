import { describe, expect, it } from 'vitest';
import { homeCard, type HomeInput } from './cards';

const input = (overrides: Partial<HomeInput> = {}): HomeInput => ({
  title: '1 Times Square',
  neighborhood: 'New York',
  summaries: [],
  loading: false,
  failed: false,
  hydrants: 0,
  catchBasins: 0,
  active: [],
  records: null,
  guide: false,
  since: null,
  currentYear: 2026,
  region: { id: 'nyc', photoCredit: 'NYC Orthoimagery' },
  ...overrides,
});

const textOf = (html: string) => html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');

describe('homeCard start prompt', () => {
  it('asks for the visitor’s own street on the opening street', () => {
    const html = homeCard(input({ start: true, cityCount: 10 }));
    expect(textOf(html)).toContain("What's under your street?");
    expect(textOf(html)).toContain('in the 10 cities Subsola covers');
    expect(html).toContain('data-action="look-up"');
    expect(html).not.toContain('data-action="explainer"');
    // Nothing to share yet: the opening street isn't theirs.
    expect(html).not.toContain('data-action="share-street"');
  });

  it('names the city it opened in when that city came from the connection', () => {
    const html = homeCard(input({ start: true, cityCount: 11, startCity: 'Seattle' }));
    expect(textOf(html)).toContain(
      'The map opens in Seattle, the city Subsola covers nearest you.',
    );
    expect(textOf(html)).not.toContain('Times Square is where the map starts');
  });

  it('keeps Times Square as the start when no city was picked', () => {
    expect(textOf(homeCard(input({ start: true, cityCount: 11 })))).toContain(
      'Times Square is where the map starts.',
    );
  });

  it('folds the first-visit note in, rather than showing two boxes', () => {
    const html = homeCard(input({ start: true, cityCount: 10, guide: true }));
    expect(textOf(html)).toContain('tap a line to see where it came from');
    expect(html).toContain('data-action="explainer"');
    expect(textOf(html)).not.toContain('New here?');
  });

  it('leaves a searched street with the usual first-visit note', () => {
    const html = homeCard(input({ guide: true }));
    expect(textOf(html)).toContain('New here?');
    expect(html).not.toContain('data-action="look-up"');
    expect(html).toContain('data-action="share-street"');
  });
});

describe('homeCard block PDF offer', () => {
  it('offers the block PDF next to the lot report when asked to', () => {
    const html = homeCard(input({ pdfOffer: true }));
    expect(html).toContain('data-action="pdf"');
    expect(textOf(html)).toContain('Email me the block PDF');
  });

  it('leaves it out otherwise', () => {
    expect(homeCard(input())).not.toContain('data-action="pdf"');
  });
});
