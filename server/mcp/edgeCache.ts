/**
 * The bucket serves cells for an hour (max-age=3600), so for up to an hour after a nightly a
 * plain cell URL can still come back from Cloudflare's edge as last night's, and a cold one goes
 * all the way to R2. Naming the build in the URL makes every build its own cache entry: one can
 * be kept for a day, and a new build is never answered from an old one. upload-cells sends
 * index.json last, so a URL naming the new build is only ever asked for once that build's cells
 * are all in the bucket.
 */
const KEEP_SECONDS = 24 * 60 * 60;

/** Cloudflare's own fetch options, which the standard RequestInit type doesn't list. */
type EdgeInit = RequestInit & { cf: { cacheTtlByStatus: Record<string, number> } };

/**
 * `fetcher`, with each plain bucket URL (no query of its own) keyed by `builtAt` and kept at the
 * edge for a day. A URL that already has a query, such as a detail file's retry past the caches,
 * goes as it is.
 */
export const keyedByBuild =
  (fetcher: typeof fetch, builtAt: string): typeof fetch =>
  (input, init) => {
    const url = String(input);
    if (url.includes('?')) return fetcher(input, init);
    const edgeInit: EdgeInit = {
      ...init,
      // Errors aren't kept: a 404 or a 5xx is asked again the next time.
      cf: { cacheTtlByStatus: { '200-299': KEEP_SECONDS, '300-599': 0 } },
    };
    return fetcher(`${url}?built=${encodeURIComponent(builtAt)}`, edgeInit);
  };
