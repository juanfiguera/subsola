import type { FetchStats } from './cachingFetch';
import {
  percentile,
  summarize,
  summarizeByCategory,
  type EnterOutcome,
  type QueryResult,
  type ScoredRow,
  type Summary,
} from './score';

/** One call the runner made while typing: the instant path, or the debounced one. */
export interface KeystrokeTiming {
  path: 'instant' | 'async';
  /** Characters typed so far. */
  chars: number;
  ms: number;
  /** Whether the call fetched anything, so a browser would have waited on the network. */
  cold: boolean;
}

export interface RunReport {
  commit: string;
  ranAt: string;
  engine: { instant: boolean; minChars: number; debounceMs: number; limit: number };
  mode: { offline: boolean; replayLatency: boolean; enter: boolean };
  wallSeconds: number;
  fetch: Omit<FetchStats, 'coldTimings'> & { coldTimings?: undefined };
  thisRunNetworkMs: number[];
  recordedNetworkMs: { index: number[]; remote: number[] };
  quietedLogs: number;
  results: (QueryResult & {
    finalRows: ScoredRow[];
    enterOutcome: EnterOutcome | null;
    keystrokes: KeystrokeTiming[];
    offlineMisses?: number;
    warmMs?: number | null;
  })[];
}

const pct = (value: number | null) => (value === null ? 'n/a' : `${Math.round(value * 100)}%`);
const num = (value: number | null, digits = 0) => (value === null ? 'n/a' : value.toFixed(digits));

const row = (label: string, summary: Summary) =>
  `| ${label} | ${summary.n} | ${pct(summary.hit1)} | ${pct(summary.hit5)} | ${pct(summary.enter)} | ${num(summary.medianKeystrokes, 1)} | ${pct(summary.medianShareTyped)} |`;

const HEADER =
  '| | n | hit@1 | hit@5 | Enter lands right | median keystrokes to correct | median share typed |\n|---|---|---|---|---|---|---|';

const spread = (values: number[], digits = 1) =>
  `p50 ${num(percentile(values, 50), digits)} / p90 ${num(percentile(values, 90), digits)} ms (n=${values.length})`;

/** The run as Markdown, ready to read in a terminal or paste into docs/typeahead-eval.md. */
export const formatReport = (report: RunReport): string => {
  const { results } = report;
  const byCategory = summarizeByCategory(results);
  const nyc = results.filter((result) => result.city === 'nyc');
  const elsewhere = results.filter(
    (result) => result.city !== 'nyc' && result.city !== 'uncovered',
  );
  const keystrokes = results.flatMap((result) => result.keystrokes);
  const asyncCalls = keystrokes.filter((call) => call.path === 'async');
  const instantCalls = keystrokes.filter((call) => call.path === 'instant');
  const coldAsync = asyncCalls.filter((call) => call.cold).map((call) => call.ms);
  const warmAsync = asyncCalls.filter((call) => !call.cold).map((call) => call.ms);
  const withDebounce = (values: number[]) => values.map((ms) => ms + report.engine.debounceMs);
  const misses = results.filter((result) => !result.hit5);

  const lines = [
    `Commit ${report.commit}, ${report.ranAt}. Engine: ${report.engine.instant ? 'suggestInstant + suggestAddresses' : 'suggestAddresses only'}, MIN_CHARS ${report.engine.minChars}, debounce ${report.engine.debounceMs} ms, ${report.engine.limit} rows.`,
    `Mode: ${report.mode.offline ? 'offline' : 'online'}${report.mode.replayLatency ? ', replaying recorded network latency' : ', cached answers served at disk speed'}${report.mode.enter ? '' : ', Enter not checked'}. ${report.results.length} queries in ${report.wallSeconds.toFixed(0)} s.`,
    '',
    HEADER,
    row('**All**', summarize(results)),
    row('New York', summarize(nyc)),
    row('Other covered cities', summarize(elsewhere)),
    row('Uncovered places', summarize(results.filter((result) => result.city === 'uncovered'))),
    '',
    '**By category**',
    '',
    HEADER,
    ...[...byCategory].map(([category, summary]) => row(category, summary)),
    '',
    '**Latency per keystroke** (wall time from the call to rows, in this process)',
    '',
    `- Debounced path, cold (fetched something): ${spread(coldAsync)}`,
    `- Debounced path, warm (all in memory): ${spread(warmAsync)}`,
    `- Keystroke to rows incl. the ${report.engine.debounceMs} ms debounce: cold ${spread(withDebounce(coldAsync))}; warm ${spread(withDebounce(warmAsync))}`,
    instantCalls.length
      ? `- Instant path (no debounce): cold ${spread(instantCalls.filter((call) => call.cold).map((call) => call.ms))}; warm ${spread(instantCalls.filter((call) => !call.cold).map((call) => call.ms))}`
      : '- Instant path: none on this branch',
    `- Street lists loaded before typing (on focus in the browser; local files here, no network): ${spread(results.flatMap((result) => (typeof result.warmMs === 'number' ? [result.warmMs] : [])))}`,
    '',
    '**Network**',
    '',
    `- This run: ${report.fetch.calls} fetches by the code under test; ${report.fetch.network} went over the network (${report.fetch.retries} retries, ${report.fetch.failures} failures), ${report.fetch.cached} from the cache, ${report.fetch.local ?? 0} to the local index proxy, ${report.fetch.offlineMisses} answered empty offline${
      report.fetch.offlineMisses
        ? ` (${Object.entries(report.fetch.offlineHosts ?? {})
            .map(([host, count]) => `${host} ${count}`)
            .join(', ')}; queries touched: ${results
            .filter((result) => result.offlineMisses)
            .map((result) => result.id)
            .join(', ')})`
        : ''
    }.`,
    report.thisRunNetworkMs.length
      ? `- Fresh fetches this run: ${spread(report.thisRunNetworkMs, 0)}`
      : '- No fresh fetches this run.',
    `- Recorded when first fetched (whole cache): data.subsola.com ${spread(report.recordedNetworkMs.index, 0)}; city services ${spread(report.recordedNetworkMs.remote, 0)}`,
    '',
    `**Misses at hit@5** (${misses.length})`,
    '',
    ...misses.map(
      (result) =>
        `- ${result.category} \`${result.id}\` "${result.text}": top row ${result.finalRows[0] ? `${result.finalRows[0].line} (${result.finalRows[0].city})` : 'none'}`,
    ),
  ];
  return lines.join('\n');
};
