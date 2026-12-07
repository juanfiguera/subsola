import { z } from 'zod';
import { CONTEXT_RADIUS_M } from '../../../../src/street';
import { cellsUrlFor, indexCacheFor, lookupPlace } from '../../../../server/mcp/lookup';
import { KEEP_SECONDS, checkLimit } from '../../../../server/mcp/limit';
import { REPORT_LIMITS, handleBlockReport } from '../../../../server/report/handler';

// Workers forbid eval; without this zod tries new Function once to find out.
z.config({ jitless: true });

/** The D1 calls the limiter needs; the full type lives in @cloudflare/workers-types. */
interface D1Statement {
  bind: (...values: unknown[]) => D1Statement;
  run: () => Promise<unknown>;
}
interface D1 {
  prepare: (sql: string) => D1Statement;
  batch: <T>(statements: D1Statement[]) => Promise<{ results: T[] }[]>;
}

interface Env {
  // The counters share /mcp's table under their own names (server/report/handler.ts).
  FEEDBACK_DB: D1;
  FEEDBACK_SALT: string;
  CELLS_URL?: string;
  /** Lets the hosted PDF service skip the limit. Unset on self-hosted copies: no one skips. */
  REPORT_BYPASS_SECRET?: string;
}

interface Context {
  request: Request;
  env: Env;
  waitUntil: (promise: Promise<unknown>) => void;
}

const UPSERT =
  'INSERT INTO mcp_hits (key, bucket, n) VALUES (?1, ?2, 1) ON CONFLICT (key, bucket) DO UPDATE SET n = n + 1 RETURNING n';

/** GET /api/report/v1/block: every lot on a New York City block, as JSON (docs/biz-api.md). */
export const onRequest = ({ request, env, waitUntil }: Context) => {
  const now = () => new Date();
  const cellsUrl = cellsUrlFor(env.CELLS_URL, request.url);
  const lookupDeps = { cellsUrl, cellIndex: indexCacheFor(cellsUrl) };
  return handleBlockReport(request, {
    now,
    bypassSecret: env.REPORT_BYPASS_SECRET,
    lookup: (address) => lookupPlace(address, CONTEXT_RADIUS_M, lookupDeps, undefined, 'nyc'),
    limit: (req) =>
      checkLimit(req, {
        salt: env.FEEDBACK_SALT,
        now,
        limits: REPORT_LIMITS,
        count: async (counters) => {
          const results = await env.FEEDBACK_DB.batch<{ n: number }>(
            counters.map(({ key, bucket }) => env.FEEDBACK_DB.prepare(UPSERT).bind(key, bucket)),
          );
          if (Math.random() < 0.01)
            waitUntil(
              env.FEEDBACK_DB.prepare('DELETE FROM mcp_hits WHERE bucket < ?1')
                .bind(Math.floor(Date.now() / 1000) - KEEP_SECONDS)
                .run(),
            );
          return results.map((result) => result.results[0]?.n ?? 0);
        },
      }),
  });
};
