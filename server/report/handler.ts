import { z } from 'zod';
import { ADDRESS_MAX } from '../../src/share';
import type { Lookup } from '../mcp/lookup';
import type { LimitRule } from '../mcp/limit';
import { buildBlockReport, MAX_LOTS } from './block';

/**
 * GET /api/report/v1/block?address=<NYC street address>[&lots=12,14,4006280016]: the block report
 * as JSON (blockSchema.ts). Public and rate-limited like /mcp, since each answer geocodes with the
 * city's service and reads map cells. The hosted PDF service sends REPORT_BYPASS_SECRET in
 * BYPASS_HEADER to skip the limit; it already limits its own users.
 */

export const BYPASS_HEADER = 'X-Subsola-Report-Key';

// A block answer reads the same cells as one address but builds up to MAX_LOTS reports, so the
// per-visitor allowance is a fifth of /mcp's. Counter names differ from /mcp's so neither eats
// into the other.
export const REPORT_LIMITS: readonly LimitRule[] = [
  { name: 'report-visitor-minute', seconds: 60, max: 6, perVisitor: true },
  { name: 'report-visitor-day', seconds: 86_400, max: 120, perVisitor: true },
  { name: 'report-all-minute', seconds: 60, max: 60, perVisitor: false },
];

const lotEntry = z.string().regex(/^(\d{1,4}|\d{10})$/);

export const blockQuerySchema = z.object({
  address: z.string().trim().min(3).max(ADDRESS_MAX),
  lots: z
    .string()
    .optional()
    .transform((value) =>
      (value ?? '')
        .split(',')
        .map((entry) => entry.trim())
        .filter(Boolean),
    )
    .pipe(z.array(lotEntry).max(MAX_LOTS)),
});

export interface BlockHandlerDeps {
  /** Finds the address in New York City and loads the records around it (lookup.ts). */
  lookup: (address: string) => Promise<Lookup>;
  /** Seconds to wait, or null to answer (limit.ts). Not called for a valid bypass key. */
  limit: (request: Request) => Promise<number | null>;
  now: () => Date;
  bypassSecret: string | undefined;
}

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type',
  'Access-Control-Max-Age': '86400',
};

const json = (status: number, body: unknown, extra: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), {
    status,
    headers: {
      ...CORS,
      'Content-Type': 'application/json',
      'Cache-Control': 'no-store',
      ...extra,
    },
  });

/** Compares in time that doesn't depend on where the strings differ, so the key can't be guessed byte by byte. */
export const sameSecret = (given: string, expected: string) => {
  const a = new TextEncoder().encode(given);
  const b = new TextEncoder().encode(expected);
  let difference = a.length ^ b.length;
  for (let i = 0; i < b.length; i += 1) difference |= (a[i] ?? 0) ^ b[i]!;
  return difference === 0;
};

const bypasses = (request: Request, secret: string | undefined) => {
  const given = request.headers.get(BYPASS_HEADER);
  // An unset or short secret never matches, so a missing config can't open the endpoint.
  if (!given || !secret || secret.length < 16) return false;
  return sameSecret(given, secret);
};

const LOOKUP_FAILURES: Record<
  Exclude<Lookup, { ok: true }>['reason'],
  { status: number; error: string; message: string }
> = {
  'not-found': {
    status: 404,
    error: 'not_found',
    message: 'No New York City address matched. Give a house number and street, with the borough.',
  },
  timeout: {
    status: 504,
    error: 'timeout',
    message: "The city's geocoder or the map data took too long. Try again.",
  },
  'no-records': {
    status: 404,
    error: 'no_records',
    message: 'Subsola has no records built around this address yet.',
  },
  'data-unavailable': {
    status: 503,
    error: 'data_unavailable',
    message: "The map data couldn't be read just now. Try again in a minute.",
  },
};

const FAILURE_STATUS = { outside_coverage: 422, no_block: 422, no_lots: 404 } as const;

export const handleBlockReport = async (
  request: Request,
  deps: BlockHandlerDeps,
): Promise<Response> => {
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS });
  if (request.method !== 'GET')
    return json(405, { error: 'method_not_allowed', message: 'Use GET.' }, { Allow: 'GET' });

  const params = Object.fromEntries(new URL(request.url).searchParams);
  const query = blockQuerySchema.safeParse(params);
  if (!query.success)
    return json(400, {
      error: 'invalid',
      message: `Give address (a New York City street address) and optionally lots (up to ${MAX_LOTS} lot numbers or BBLs, comma-separated).`,
    });

  if (!bypasses(request, deps.bypassSecret)) {
    const wait = await deps.limit(request);
    if (wait !== null)
      return json(
        429,
        { error: 'rate_limited', message: `Too many block reports. Try again in ${wait} s.` },
        { 'Retry-After': String(wait) },
      );
  }

  const found = await deps.lookup(query.data.address);
  if (!found.ok) {
    const failure = LOOKUP_FAILURES[found.reason];
    return json(failure.status, { error: failure.error, message: failure.message });
  }
  const built = buildBlockReport({
    place: found.place,
    requested: query.data.address,
    lots: query.data.lots,
    now: deps.now(),
  });
  if (!built.ok)
    return json(FAILURE_STATUS[built.error], { error: built.error, message: built.message });
  return json(200, built.report);
};
