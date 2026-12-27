/**
 * Which ArcGIS error answers are worth asking again. A busy server answers 200 with a 5xx error in
 * the body ("Wait timeout for the request exceeded"). ArcGIS Online also answers a query that ran
 * out of time with 400 "Cannot perform query. Invalid query parameters." even though nothing is
 * wrong with it: on 2026-12-27 the same deep page of FEMA's structures layer (Dallas buildings)
 * failed that way after 55 s, then returned 2,000 rows twice. Dallas's and Miami's building
 * footprints failed most nights on it. Any other 4xx is a real refusal and isn't retried.
 */
export const isRetryableArcgisError = (error: unknown): boolean => {
  if (!error || typeof error !== 'object') return false;
  const { code, message } = error as { code?: unknown; message?: unknown };
  if (typeof code !== 'number') return false;
  if (code >= 500) return true;
  return code === 400 && typeof message === 'string' && /^Cannot perform query\b/.test(message);
};
