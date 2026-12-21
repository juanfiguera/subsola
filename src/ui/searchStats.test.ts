import { describe, expect, it } from 'vitest';
import { REGIONS } from '../regions';
import { latencyBucket, missShape, sampledSession } from './searchStats';

const none = { instantRows: false, typoRows: false };

describe('missShape', () => {
  it('describes a miss in booleans and small counts', () => {
    expect(
      missShape('123 Main St, Boston, MA 02108', { instantRows: true, typoRows: false }),
    ).toEqual({
      starts_with_digit: true,
      has_comma: true,
      has_zip: true,
      words: 6,
      names_city: false,
      names_borough: false,
      names_state: true,
      instant_rows: true,
      typo_rows: false,
    });
  });

  it('never carries any of the text', () => {
    const text = 'Zyzzogeton Lane 4417';
    const shape = missShape(text, none);
    const sent = JSON.stringify(shape);
    for (const part of ['zyzz', 'lane', '4417']) expect(sent.toLowerCase()).not.toContain(part);
    for (const value of Object.values(shape)) expect(['boolean', 'number']).toContain(typeof value);
  });

  it('counts words up to six', () => {
    expect(missShape('boston', none).words).toBe(1);
    expect(missShape('a b c d e f g h', none).words).toBe(6);
    expect(missShape('', none).words).toBe(0);
  });

  it('notices boroughs, covered cities and states', () => {
    expect(missShape('fulton st brooklyn', none)).toMatchObject({
      names_borough: true,
      names_city: false,
    });
    expect(missShape('elm st, dallas', none)).toMatchObject({ names_city: true });
    expect(missShape('main st new jersey', none)).toMatchObject({ names_state: true });
  });

  it('reads a two letter state only at the end or after a comma', () => {
    expect(missShape('elm st tx', none).names_state).toBe(true);
    expect(missShape('in the park', none).names_state).toBe(false);
    expect(missShape('main st, or 97201', none).names_state).toBe(true);
  });

  it('knows every covered city by its name', () => {
    for (const region of REGIONS) expect(missShape(region.name, none).names_city).toBe(true);
  });

  it('finds a ZIP only as a run of exactly five digits', () => {
    expect(missShape('broadway 10007', none).has_zip).toBe(true);
    expect(missShape('1234 broadway', none).has_zip).toBe(false);
    expect(missShape('123456 broadway', none).has_zip).toBe(false);
  });
});

describe('latencyBucket', () => {
  it('puts each time in its coarse bucket', () => {
    expect([0, 15.9, 16, 49, 50, 99, 100, 299, 300, 999, 1000, 5000].map(latencyBucket)).toEqual([
      '<16',
      '<16',
      '<50',
      '<50',
      '<100',
      '<100',
      '<300',
      '<300',
      '<1000',
      '<1000',
      'more',
      'more',
    ]);
  });
});

describe('sampledSession', () => {
  it('samples one session in ten', () => {
    expect(sampledSession(() => 0.05)).toBe(true);
    expect(sampledSession(() => 0.1)).toBe(false);
  });
});
