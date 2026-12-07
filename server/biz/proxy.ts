/**
 * /api/biz/*: subsola.com's hosted-only services (block PDFs, the waitlist), which live in a
 * separate private Worker reached through a service binding named BIZ. A copy of Subsola without
 * that binding (a fork, a self-hosted server, `pnpm dev` without BIZ_DEV_URL) answers 503
 * biz_unavailable, and the page hides those features. Contract: docs/biz-api.md.
 */

/** The one call a service binding offers that this needs. */
export interface ServiceBinding {
  fetch: (request: Request) => Promise<Response>;
}

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
  });

export const UNAVAILABLE = { error: 'biz_unavailable' } as const;

// The Worker only stores and queues, well under a second. Past this the reader is told it's
// unavailable rather than left waiting: wrangler's local stub for a binding with no Worker
// running never answers a POST at all.
export const BIZ_TIMEOUT_MS = 10_000;

/** `task`, or a rejection after `ms`, whichever comes first; the timer is cleared either way. */
const within = async <T>(task: Promise<T>, ms: number): Promise<T> => {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(`no answer in ${ms} ms`)), ms);
  });
  try {
    return await Promise.race([task, late]);
  } finally {
    clearTimeout(timer);
  }
};

export const handleBizProxy = async (
  request: Request,
  binding: ServiceBinding | undefined,
  timeoutMs: number = BIZ_TIMEOUT_MS,
): Promise<Response> => {
  if (!binding) return json(503, UNAVAILABLE);
  let response: Response;
  try {
    // Unchanged: the Worker checks Origin, reads CF-Connecting-IP and parses the body itself.
    // The body is read here first (the Worker caps it at 8 KB) so a binding that never reads it,
    // like wrangler's local stub for a Worker that isn't running, can't stall this answer.
    const body =
      request.method === 'GET' || request.method === 'HEAD' ? null : await request.arrayBuffer();
    response = await within(binding.fetch(new Request(request, { body })), timeoutMs);
  } catch (error) {
    // Logged here, never sent: the message can name the Worker's internals.
    console.error('[subsola biz] the service binding failed', String(error));
    return json(503, UNAVAILABLE);
  }
  // A 4xx carries words meant for the reader; a 5xx body might carry a stack trace.
  if (response.status >= 500) {
    console.error(`[subsola biz] the Worker answered ${response.status}`);
    return json(response.status === 503 ? 503 : 502, {
      error: response.status === 503 ? UNAVAILABLE.error : 'biz_error',
    });
  }
  return response;
};
