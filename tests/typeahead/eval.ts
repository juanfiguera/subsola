import { execFileSync } from 'node:child_process';
import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { NYC, REGIONS, geocodeAnywhere, geocodeIn, type Region } from '../../src/regions';
import * as suggestModule from '../../src/sources/suggest';
import * as suggestionsUi from '../../src/ui/suggestions';
import {
  ADDRESS_MANIFEST,
  addressFileSchema,
  addressFileUrl,
  createAddressIndex,
  indexKey,
  normalizeAddress,
  type AddressIndex,
} from '../../src/sources/addressIndex';
import { cornerAddress, searchCorners } from '../../src/sources/cornerSearch';
import { looksLikeCorner } from '../../src/sources/corners';
import { readGzipJson } from '../../src/sources/gzipJson';
import { outsideCoverage } from '../../src/ui/outsideCoverage';
import { createCachingFetch, type CachedEntry } from './cachingFetch';
import { formatReport, type KeystrokeTiming, type RunReport } from './report';
import {
  canonicalStreet,
  enterLandsRight,
  hitAt,
  querySetSchema,
  type EvalQuery,
  type EnterOutcome,
  type QueryResult,
  type ScoredRow,
} from './score';

/**
 * Offline evaluation of the search box's type-ahead: types each query in tests/typeahead/
 * queries.json one character at a time through the branch's own suggest code, as the UI would,
 * and scores the rows. Run with `pnpm eval:typeahead` (see docs/typeahead-eval.md for flags).
 *
 * Every keystroke is treated as a pause long enough for the debounce to fire, so "keystrokes to
 * correct" means "the earliest a typist who stopped would have seen the answer".
 */

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '../..');
const workDir = join(root, '.typeahead-eval');

const args = process.argv.slice(2);
const flag = (name: string) => args.includes(name);
const option = (name: string) => {
  const at = args.indexOf(name);
  return at >= 0 ? args[at + 1] : undefined;
};

const offline = flag('--offline');
const replayLatency = flag('--replay-latency');
const skipEnter = flag('--no-enter');
const verbose = flag('--verbose');
const only = option('--only');
// Expected cities to keep ("nyc,dal,dc"), to score only where a rollout has reached.
const cities = option('--cities')?.split(',');
const indexBase = (process.env.TYPEAHEAD_INDEX_URL ?? 'https://data.subsola.com').replace(
  /\/$/,
  '',
);

// A fresh visit opens on 1 Times Square (DEFAULT_ADDRESS in main.ts), so that is where the map is.
const TIMES_SQUARE: [number, number] = [-73.9855, 40.758];

const centerOf = (region: Region): [number, number] => {
  const [west, south, east, north] = region.bounds;
  return [(west + east) / 2, (south + north) / 2];
};

// The engine under test is whatever this branch has. `suggestInstant` answers from memory only
// (null until the street lists it needs are loaded), so each visit warms them first, as the search
// box does on focus.
type CityRow = suggestModule.CitySuggestion;
type InstantSuggest = (
  text: string,
  current: Region | null,
  index: AddressIndex,
  limit: number,
  near?: [number, number],
) => CityRow[] | null;
const suggestInstant = (suggestModule as unknown as { suggestInstant?: InstantSuggest })
  .suggestInstant;
const MIN_CHARS = suggestionsUi.MIN_CHARS;
const DEBOUNCE_MS = suggestionsUi.DEBOUNCE_MS;
const LIMIT = suggestModule.SUGGESTION_LIMIT;

const toScored = (row: CityRow): ScoredRow => {
  const extra = row as CityRow & { uncovered?: boolean; kind?: string };
  return {
    city: row.region?.id ?? 'unknown',
    line: row.line,
    place: row.place ?? '',
    corner: row.corner?.streets,
    uncovered: extra.uncovered === true,
    // A place row is named for the landmark and loads the address in its query.
    ...(extra.kind === 'place' && { loads: row.query }),
    ...((extra.kind === 'street' || extra.kind === 'place') && { streetOnly: true }),
  };
};

const cache = createCachingFetch({
  dir: join(workDir, 'cache'),
  offline,
  replayLatency,
  // The local index proxy (tests/typeahead/indexProxy.ts) keeps its own cache of the live index.
  passthroughHosts: indexBase.startsWith('http://localhost') ? [new URL(indexBase).host] : [],
});
// The cities' geocoders call the global fetch, so it is swapped for the caching one.
globalThis.fetch = cache.fetch;

// The code under test logs each city that fails ("[subsola] SF suggestions failed"); offline
// that is every uncached call, so the lines are counted and shown only with --verbose.
let quietedLogs = 0;
const info = console.info.bind(console);
console.info = (...parts: unknown[]) => {
  if (!verbose && typeof parts[0] === 'string' && parts[0].startsWith('[subsola]')) {
    quietedLogs++;
    return;
  }
  info(...parts);
};

const timed = async <T>(task: () => T | Promise<T>) => {
  const callsBefore = cache.stats.calls;
  const started = performance.now();
  const value = await task();
  return { value, ms: performance.now() - started, fetches: cache.stats.calls - callsBefore };
};

const regionById = (id: string | undefined) => REGIONS.find((region) => region.id === id) ?? null;

// A branch whose search box takes a row on Enter exports the rule; older ones search the text.
type EnterPick = (
  view: { kind: 'rows'; rows: CityRow[] } | { kind: 'closed' },
  highlighted: number,
) => number | null;
const enterPick = (suggestionsUi as unknown as { enterPick?: EnterPick }).enterPick;

/**
 * What Enter does with nothing highlighted, as main.ts would without the screen: load the row
 * the branch's `enterPick` takes (as a pick, which skips the coverage check), or else search the
 * typed text (loadStreet).
 */
const pressEnter = async (
  text: string,
  current: Region | null,
  index: AddressIndex,
  near: [number, number],
  shown: CityRow[],
): Promise<EnterOutcome> => {
  let found: Awaited<ReturnType<typeof geocodeAnywhere>>;
  let corner: [string, string] | undefined;
  const picked = enterPick && shown.length ? enterPick({ kind: 'rows', rows: shown }, -1) : null;
  const row = picked === null ? undefined : shown[picked];
  try {
    if (row?.corner) {
      found = { address: cornerAddress(row.corner), region: row.corner.region };
      corner = row.corner.streets;
    } else if (row) {
      found = await geocodeIn(row.region, row.query, undefined, row.magicKey);
    } else if (looksLikeCorner(text)) {
      const named = REGIONS.filter((region) => region.says?.test(text));
      const regions = [...new Set([...named, current ?? NYC, NYC, ...REGIONS])];
      const [best] = await searchCorners(index, text, regions, { partial: false, near });
      if (!best) return { kind: 'miss', via: 'text' };
      found = { address: cornerAddress(best), region: best.region };
      corner = best.streets;
    } else {
      // Each city that doesn't know the address is an expected miss on the way to one that does.
      found = await geocodeAnywhere(text, undefined, (region, error) => {
        if (verbose) info(`[eval] enter: ${region.short} missed: ${String(error)}`);
      });
    }
  } catch (error) {
    if (verbose) info(`[eval] enter: no city found "${text}": ${String(error)}`);
    return { kind: 'miss', via: row ? 'row' : 'text' };
  }
  return {
    kind: 'found',
    city: found.region.id,
    label: found.address.label,
    street: found.address.street,
    borough: found.address.borough,
    lngLat: found.address.lngLat,
    corner,
    // A picked row loads as a pick, which main.ts never checks against coverage.
    coverageMiss: row ? false : outsideCoverage(text, found) !== null,
    via: row ? 'row' : 'text',
  };
};

interface QueryDetail extends QueryResult {
  finalRows: ScoredRow[];
  enterOutcome: EnterOutcome | null;
  keystrokes: KeystrokeTiming[];
  /** Uncached calls answered empty under --offline while running this query. */
  offlineMisses: number;
  /** How long loading the street lists took before typing, or null without an instant path. */
  warmMs: number | null;
}

const runQuery = async (query: EvalQuery): Promise<QueryDetail> => {
  // A new visit per query: the index starts empty, as on a fresh page load.
  const index = createAddressIndex(indexBase, cache.fetch);
  const current = regionById(query.current);
  const near = current ? centerOf(current) : TIMES_SQUARE;
  const keystrokes: KeystrokeTiming[] = [];
  let lastAsked: string | null = null;
  let shown: CityRow[] = [];
  let keystrokesToCorrect: number | null = null;
  const offlineBefore = cache.stats.offlineMisses;
  // Timed apart from typing: in the browser this happens on focus, before the first keystroke.
  const warmStarted = performance.now();
  if (suggestInstant && index.warm) await index.warm([...new Set([current?.id ?? 'nyc', 'nyc'])]);
  const warmMs = suggestInstant ? performance.now() - warmStarted : null;

  for (let typed = 1; typed <= query.text.length; typed++) {
    // The UI trims before asking, and a trailing space asks nothing new.
    const text = query.text.slice(0, typed).trim();
    if (text !== lastAsked) {
      lastAsked = text;
      let instantRows: CityRow[] = [];
      if (suggestInstant) {
        const run = await timed(() => suggestInstant(text, current, index, LIMIT, near));
        instantRows = run.value ?? [];
        keystrokes.push({ path: 'instant', chars: typed, ms: run.ms, cold: run.fetches > 0 });
        // Rows on screen before the debounce count too: that is the point of answering instantly.
        if (
          keystrokesToCorrect === null &&
          query.expect.city !== 'uncovered' &&
          hitAt(instantRows.map(toScored), query.expect, 5)
        )
          keystrokesToCorrect = typed;
      }
      if (text.length < MIN_CHARS) shown = instantRows;
      else {
        const run = await timed(() =>
          suggestModule.suggestAddresses(text, current, undefined, LIMIT, index, near),
        );
        keystrokes.push({ path: 'async', chars: typed, ms: run.ms, cold: run.fetches > 0 });
        shown = run.value;
      }
    }
    if (
      keystrokesToCorrect === null &&
      query.expect.city !== 'uncovered' &&
      hitAt(shown.map(toScored), query.expect, 5)
    )
      keystrokesToCorrect = typed;
  }

  const finalRows = shown.map(toScored);
  const enterOutcome = skipEnter
    ? null
    : await pressEnter(query.text.trim(), current, index, near, shown);
  return {
    id: query.id,
    text: query.text,
    category: query.category,
    city: query.expect.city,
    hit1: hitAt(finalRows, query.expect, 1),
    hit5: hitAt(finalRows, query.expect, 5),
    enter: enterOutcome ? enterLandsRight(enterOutcome, query.expect) : null,
    keystrokesToCorrect,
    length: query.text.length,
    finalRows: finalRows.slice(0, 5),
    enterOutcome,
    keystrokes,
    offlineMisses: cache.stats.offlineMisses - offlineBefore,
    warmMs,
  };
};

/**
 * Checks the answers themselves: every expected house number and street is in that city's index
 * tonight. A query whose answer isn't there would score the data, not the type-ahead.
 */
const validate = async (queries: EvalQuery[]) => {
  const problems: string[] = [];
  for (const query of queries) {
    const { expect } = query;
    if (expect.city === 'uncovered' || !expect.number || !expect.street) continue;
    const streets = Array.isArray(expect.street) ? expect.street : [expect.street];
    let found = false;
    for (const street of streets) {
      const key = indexKey(normalizeAddress(`${expect.number} ${street} `));
      if (!key) continue;
      const res = await cache.fetch(addressFileUrl(indexBase, expect.city, key));
      if (!res.ok) continue;
      const file = addressFileSchema.parse(await readGzipJson(res));
      found ||= file.streets.some(
        ([name, , numbers]) =>
          canonicalStreet(name) === canonicalStreet(street) && numbers.includes(expect.number!),
      );
    }
    if (!found)
      problems.push(`${query.id}: ${expect.number} ${streets.join(' | ')} not in ${expect.city}`);
  }
  return problems;
};

/** Network times recorded in the cache when each answer was first fetched, by kind of host. */
const recordedNetwork = async () => {
  const dir = join(workDir, 'cache');
  const names = (await readdir(dir).catch(() => [])).filter((name) => name.endsWith('.json'));
  const index: number[] = [];
  const remote: number[] = [];
  for (const name of names) {
    const entry = JSON.parse(await readFile(join(dir, name), 'utf8')) as CachedEntry;
    (new URL(entry.url).host === 'data.subsola.com' ? index : remote).push(entry.elapsedMs);
  }
  return { index, remote };
};

const gitCommit = () => {
  try {
    return execFileSync('git', ['rev-parse', '--short', 'HEAD'], { cwd: root }).toString().trim();
  } catch (error) {
    return `unknown (${error instanceof Error ? error.message : 'git failed'})`;
  }
};

const main = async () => {
  // An index that answers nothing scores as a broken engine, so a wrong URL stops the run here.
  const probe = await cache.fetch(`${indexBase}/${ADDRESS_MANIFEST}`);
  if (!probe.ok)
    throw new Error(`${indexBase} has no manifest (${probe.status}); is the proxy up?`);
  const queries = querySetSchema.parse(
    JSON.parse(await readFile(join(here, 'queries.json'), 'utf8')),
  );
  if (flag('--validate')) {
    const problems = await validate(queries);
    console.log(problems.length ? problems.join('\n') : 'Every expected address is in the index.');
    console.log(`network requests: ${cache.stats.network}, cached: ${cache.stats.cached}`);
    process.exitCode = problems.length ? 1 : 0;
    return;
  }
  const chosen = (
    cities ? queries.filter((query) => cities.includes(query.expect.city)) : queries
  ).filter((query) => !only || query.id === only || query.category === only);
  const started = performance.now();
  const details: QueryDetail[] = [];
  for (const [i, query] of chosen.entries()) {
    const detail = await runQuery(query);
    details.push(detail);
    if (verbose || (i + 1) % 25 === 0)
      console.error(`[eval] ${i + 1}/${chosen.length} (network so far ${cache.stats.network})`);
  }
  const report: RunReport = {
    commit: gitCommit(),
    ranAt: new Date().toISOString(),
    engine: {
      instant: Boolean(suggestInstant),
      minChars: MIN_CHARS,
      debounceMs: DEBOUNCE_MS,
      limit: LIMIT,
    },
    mode: { offline, replayLatency, enter: !skipEnter },
    wallSeconds: (performance.now() - started) / 1000,
    fetch: { ...cache.stats, coldTimings: undefined },
    thisRunNetworkMs: cache.stats.coldTimings.map((timing) => timing.ms),
    recordedNetworkMs: await recordedNetwork(),
    quietedLogs,
    results: details,
  };
  const resultsDir = join(workDir, 'results');
  await mkdir(resultsDir, { recursive: true });
  const json = JSON.stringify(report, null, 1);
  const stamp = report.ranAt.replace(/[:.]/g, '-');
  await writeFile(join(resultsDir, `${stamp}.json`), json);
  await writeFile(join(resultsDir, 'latest.json'), json);
  console.log(formatReport(report));
  console.log(`\nResults: ${join(resultsDir, `${stamp}.json`)}`);
};

await main();
