import { describe, expect, it } from 'vitest';
import { captionLines } from './snapshot';

describe('captionLines', () => {
  it('dates the records and ends with the 811 line', () => {
    const [records, notice] = captionLines({ title: '1 Market St', recordsAsOf: 'Dec 5, 2026' });
    expect(records).toContain('as of Dec 5, 2026.');
    expect(notice).toContain('Call 811 before you dig.');
  });

  it('says so when the records were read live', () => {
    expect(captionLines({ title: '1 Market St', recordsAsOf: null })[0]).toContain('read today');
  });
});
