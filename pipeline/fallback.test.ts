import { describe, expect, it } from 'vitest';
import { annotation, asksForSignIn, planFallback, summary, type Outcome } from './fallback';

const optional = { name: 'sfSewerMains', optional: true, keepsLastGood: true };
const required = { name: 'sdPermits', keepsLastGood: true };
const nycRequired = { name: 'hydrants', keepsLastGood: false };

describe('planFallback', () => {
  it('keeps a whole download as the last good copy', () => {
    expect(planFallback(optional, false, false)).toBe('keep');
    expect(planFallback(required, false, true)).toBe('keep');
  });

  it('keeps nothing for a layer with no last good copy', () => {
    expect(planFallback(nycRequired, false, true)).toBe('none');
  });

  it('falls back on any try for an optional layer, so one source never fails the night', () => {
    expect(planFallback(optional, true, false)).toBe('restore');
    expect(planFallback(optional, true, true)).toBe('restore');
  });

  it('retries a required layer before falling back on its copy on the last try', () => {
    expect(planFallback(required, true, false)).toBe('fail');
    expect(planFallback(required, true, true)).toBe('restore');
  });

  it('fails the night for a required layer that keeps no copy, on every try', () => {
    expect(planFallback(nycRequired, true, false)).toBe('fail');
    expect(planFallback(nycRequired, true, true)).toBe('fail');
  });

  // Nov 27, 2026: San Diego's permit CSV failed, nothing marked it as failed, and the code saved
  // the missing download as the last good copy, deleting the real one and crashing the night.
  it('never keeps a failed download as the last good copy', () => {
    for (const spec of [optional, required, nycRequired])
      for (const lastTry of [false, true])
        expect(planFallback(spec, true, lastTry)).not.toBe('keep');
  });
});

describe('asksForSignIn', () => {
  it("tells an owner's sign-in from an outage", () => {
    expect(
      asksForSignIn(
        'Error: No count from https://gis.sf.gov/x/FeatureServer/2: {"code":499,"message":"Token Required","details":[]}',
      ),
    ).toBe(true);
    expect(asksForSignIn('Error: HTTP 401: Unauthorized')).toBe(true);
    expect(asksForSignIn('Error: Gave up after 6 tries (HTTP 503)')).toBe(false);
    expect(asksForSignIn('TypeError: fetch failed')).toBe(false);
  });

  it("doesn't read a row count or page number as a status code", () => {
    expect(asksForSignIn('Error: sfPermits page 4990 cut off')).toBe(false);
  });
});

describe('annotations', () => {
  const now = new Date('2026-12-31T06:00:00Z');
  const token = 'Error: No count from layer: {"code":499,"message":"Token Required"}';

  it('warns about a copy in use, with its age, and flags a sign-in', () => {
    const outcome: Outcome = {
      name: 'sfSewerMains',
      status: 'restored',
      reason: token,
      savedAt: '2026-12-02T06:00:00.000Z',
    };
    expect(annotation(outcome, now)).toBe(
      `::warning::sfSewerMains failed tonight (${token}); using its last good copy, from 2026-12-02 (29 days old). The service now asks for a sign-in: decide whether to pause it (PAUSED_SOURCES).`,
    );
  });

  it('warns about a layer left out and errors on a required one with nothing left', () => {
    expect(annotation({ name: 'sfSideSewers', status: 'left out', reason: 'x' })).toMatch(
      /^::warning::sfSideSewers left out tonight/,
    );
    expect(annotation({ name: 'sdPermits', status: 'unrecovered', reason: 'x' })).toMatch(
      /^::error::sdPermits failed tonight/,
    );
  });

  it('summarizes only the datasets that had trouble, escaping table pipes', () => {
    expect(summary([])).toBe('');
    const table = summary([{ name: 'laPermits', status: 'left out', reason: 'a | b' }], true, now);
    expect(table).toContain('### Datasets not downloaded whole, last try');
    expect(table).toContain('| laPermits | left out |  | a \\| b |');
  });
});
