import { describe, expect, it } from 'vitest';
import { REGIONS } from '../regions';
import { captionLines, NOT_TO_SCALE, wrapWords } from './snapshot';

const caption = {
  title: '1560 Broadway, New York City',
  recordsAsOf: null,
  notice: 'two full working days',
  exploded: false,
};
const warningFor = (notice: string) => captionLines({ ...caption, notice }).warnings[0];

describe('captionLines', () => {
  it('dates the records', () => {
    expect(captionLines({ ...caption, recordsAsOf: 'Dec 5, 2026' }).records).toContain(
      'as of Dec 5, 2026.',
    );
  });

  it('says so when the records were read live', () => {
    expect(captionLines(caption).records).toContain('read today');
  });

  it('carries the 811 warning word for word', () => {
    expect(captionLines(caption).warnings).toEqual([
      'Built from public records. This is not a utility locate. Call 811 at least two full working days before you dig.',
    ]);
  });

  it("gives each city its own notice period, the lot report's", () => {
    const notices = Object.fromEntries(
      REGIONS.map((region) => [region.id, warningFor(region.markout.notice)]),
    );
    expect(notices.nyc).toContain('at least two full working days before you dig.');
    expect(notices.sd).toBe(
      'Built from public records. This is not a utility locate. Call 811 at least two working days before you dig.',
    );
    expect(notices.dc).toContain('at least four working days (96 hours) before you dig.');
    for (const region of REGIONS)
      expect(notices[region.id]).toBe(
        `Built from public records. This is not a utility locate. Call 811 at least ${region.markout.notice} before you dig.`,
      );
  });

  it('says the exploded view is not to scale, after the 811 warning', () => {
    const { warnings } = captionLines({ ...caption, exploded: true });
    expect(warnings).toHaveLength(2);
    expect(warnings[0]).toContain('Call 811 at least two full working days before you dig.');
    expect(warnings[1]).toBe('Not to scale: layers are spaced evenly, not by depth.');
  });

  it('leaves the scale line off the views drawn to depth', () => {
    expect(captionLines(caption).warnings).not.toContain(NOT_TO_SCALE);
  });
});

describe('wrapWords', () => {
  const measure = (line: string) => line.length;

  it('keeps a line that fits whole', () => {
    expect(wrapWords('Call 811 first', 20, measure)).toEqual(['Call 811 first']);
  });

  it('breaks between words, never inside one', () => {
    expect(wrapWords('Call 811 at least two days', 12, measure)).toEqual([
      'Call 811 at',
      'least two',
      'days',
    ]);
  });
});
