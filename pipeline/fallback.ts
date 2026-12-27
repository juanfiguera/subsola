/**
 * What the download does with each dataset once every request has stopped: keep tonight's copy
 * as the last good one, fall back on the last good copy, or count the night as failed. Kept apart
 * from download.ts, which runs on import, so the rules can be tested.
 *
 * One source failing should cost only that source. An optional layer that fails is left out
 * (with a warning) once its last good copy runs out, and the night goes on. A required layer that
 * keeps a last good copy fails the night only on the last try with no copy left, since the
 * city can't be built right without it. A required layer with no copy (NYC Open Data's
 * biggest) fails the night, but only after every other dataset has had its turn.
 */

export interface FallbackSpec {
  name: string;
  optional?: boolean;
  /** Whether a last good copy is kept for it (see lastGood.ts). */
  keepsLastGood: boolean;
}

/**
 * keep: tonight's download is whole, save it as the last good copy.
 * restore: tonight's failed, put the last good copy back.
 * fail: tonight's failed and there's nothing to fall back on yet; the night fails, to be retried.
 * none: whole, and no copy is kept for it.
 */
export type FallbackStep = 'keep' | 'restore' | 'fail' | 'none';

export const planFallback = (
  spec: FallbackSpec,
  failed: boolean,
  lastTry: boolean,
): FallbackStep => {
  if (!failed) return spec.optional || spec.keepsLastGood ? 'keep' : 'none';
  if (spec.optional) return 'restore';
  // An earlier try leaves the pages it got for the next try to finish, so tonight's data wins
  // over an old copy whenever the source comes back within the night.
  return spec.keepsLastGood && lastTry ? 'restore' : 'fail';
};

export type Outcome =
  | { name: string; status: 'restored'; reason: string; savedAt: string }
  | { name: string; status: 'left out'; reason: string }
  | { name: string; status: 'unrecovered'; reason: string }
  | { name: string; status: 'failed'; reason: string };

/**
 * Errors that mean the owner put a sign-in in front of the data (an ArcGIS token, HTTP 401), as
 * opposed to an outage. Whether that's a choice is for a person to decide, so it's flagged from
 * the first night rather than left to the 30 days of last good copies.
 */
const SIGN_IN = /\b(?:401|498|499)\b|Token Required|Invalid Token|Unauthorized/i;

export const asksForSignIn = (reason: string) => SIGN_IN.test(reason);

const daysOld = (savedAt: string, now: Date) =>
  Math.floor((now.getTime() - Date.parse(savedAt)) / 86_400_000);

/** One GitHub Actions annotation per dataset that didn't download whole tonight. */
export const annotation = (outcome: Outcome, now = new Date()): string => {
  const signIn = asksForSignIn(outcome.reason)
    ? ' The service now asks for a sign-in: decide whether to pause it (PAUSED_SOURCES).'
    : '';
  const why = `(${outcome.reason.slice(0, 300)})`;
  switch (outcome.status) {
    case 'restored':
      return `::warning::${outcome.name} failed tonight ${why}; using its last good copy, from ${outcome.savedAt.slice(0, 10)} (${daysOld(outcome.savedAt, now)} days old).${signIn}`;
    case 'left out':
      return `::warning::${outcome.name} left out tonight ${why}: no last good copy from the past 30 days.${signIn}`;
    case 'unrecovered':
      return `::error::${outcome.name} failed tonight ${why} and has no last good copy from the past 30 days.${signIn}`;
    case 'failed':
      return `::error::${outcome.name} failed ${why}; the next try picks up where this one stopped.${signIn}`;
  }
};

/** A Markdown table of the same, for the run's summary page. Empty when every dataset was whole. */
export const summary = (outcomes: Outcome[], lastTry = false, now = new Date()): string => {
  if (!outcomes.length) return '';
  const cell = (text: string) => text.replace(/\|/g, '\\|').replace(/\s+/g, ' ').slice(0, 200);
  const rows = outcomes.map((outcome) => {
    const copy =
      outcome.status === 'restored'
        ? `${outcome.savedAt.slice(0, 10)} (${daysOld(outcome.savedAt, now)} days)`
        : '';
    const flag = asksForSignIn(outcome.reason) ? ' Asks for a sign-in.' : '';
    return `| ${outcome.name} | ${outcome.status} | ${copy} | ${cell(outcome.reason)}${flag} |`;
  });
  return [
    // The nightly runs the download up to three times, each adding its own table.
    `### Datasets not downloaded whole${lastTry ? ', last try' : ''}`,
    '',
    '| Dataset | Status | Last good copy | Why |',
    '| --- | --- | --- | --- |',
    ...rows,
    '',
  ].join('\n');
};
