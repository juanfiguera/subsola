import { describe, expect, it } from 'vitest';
import {
  EXPLODED_NOTICE_NARROW,
  EXPLODED_NOTICE_WIDE,
  explodedNoticeHtml,
  explodedNoticeShown,
} from './explodedNotice';
import { NYC, REGIONS } from '../regions';

describe('explodedNoticeShown', () => {
  it('shows only while the exploded view is open on a street', () => {
    expect(explodedNoticeShown({ preset: 'exploded', inCity: false })).toBe(true);
    expect(explodedNoticeShown({ preset: 'angled', inCity: false })).toBe(false);
    expect(explodedNoticeShown({ preset: 'above', inCity: false })).toBe(false);
    expect(explodedNoticeShown({ preset: '', inCity: false })).toBe(false);
  });

  it('hides over the city map, even with the exploded tab picked to land in', () => {
    expect(explodedNoticeShown({ preset: 'exploded', inCity: true })).toBe(false);
  });
});

describe('explodedNoticeHtml', () => {
  const html = explodedNoticeHtml(NYC.markout);
  const text = html.replace(/<[^>]+>/g, '');

  it('says the layers are not to scale, on wide screens and phones alike', () => {
    expect(EXPLODED_NOTICE_WIDE).toMatch(/^Not to scale\./);
    expect(EXPLODED_NOTICE_WIDE).toContain('spaced evenly to separate them, not by depth');
    expect(EXPLODED_NOTICE_NARROW).toMatch(/^Not to scale\./);
    expect(text).toContain(EXPLODED_NOTICE_WIDE);
    expect(text).toContain(EXPLODED_NOTICE_NARROW);
  });

  it('says it is public records, not a locate, and to call 811', () => {
    expect(EXPLODED_NOTICE_WIDE).toContain('Built from public records, not a utility locate.');
    expect(EXPLODED_NOTICE_NARROW).toContain('not a utility locate');
    expect(text).toContain('Call 811 before you dig.');
  });

  it('names its warning icon for screen readers', () => {
    expect(html).toMatch(/<svg[^>]*role="img"[^>]*aria-label="Warning"/);
  });

  it("links 811 to the street's own city's one-call center", () => {
    for (const region of REGIONS) {
      const own = explodedNoticeHtml(region.markout);
      expect(own).toContain(`href="${region.markout.url}"`);
      expect(own).toContain(region.markout.center.replace(/&/g, '&amp;'));
    }
  });

  it('keeps the phone text short', () => {
    expect(`${EXPLODED_NOTICE_NARROW} Call 811 before you dig.`.length).toBeLessThanOrEqual(80);
  });

  it('uses no em dashes', () => {
    expect(html).not.toContain('\u2014');
  });
});
