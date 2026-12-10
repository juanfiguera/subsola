import { isNetworkFailure } from '../errors';

/**
 * Fetches the citywide build's files from data.subsola.com, and from the site's own address
 * (subsola.com/data, server/dataProxy.ts) once that host fails to answer at all. Some work
 * networks drop the page's requests to the data host while letting the page itself load. After
 * one such failure every later request in the visit goes to the fallback, so a blocked visitor
 * pays for the failed request once, not once per file.
 */
export const createDataFetch = (
  primary: string,
  fallback: string,
  {
    fetcher = fetch,
    onSwitch,
  }: { fetcher?: typeof fetch; onSwitch?: (error: unknown) => void } = {},
) => {
  let usingFallback = false;
  const viaFallback = (url: string) => fallback + url.slice(primary.length);
  const dataFetch: typeof fetch = async (input, init) => {
    // Only plain URLs are rerouted; the build's loaders never pass a Request.
    if (typeof input !== 'string' || !input.startsWith(primary)) return fetcher(input, init);
    if (usingFallback) return fetcher(viaFallback(input), init);
    try {
      return await fetcher(input, init);
    } catch (error) {
      if (!isNetworkFailure(error) || init?.signal?.aborted) throw error;
      if (!usingFallback) {
        usingFallback = true;
        onSwitch?.(error);
      }
      return fetcher(viaFallback(input), init);
    }
  };
  return {
    fetch: dataFetch,
    /** Where files come from now, for ?debug. */
    base: () => (usingFallback ? fallback : primary),
  };
};
