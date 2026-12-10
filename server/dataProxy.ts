/**
 * subsola.com/data/<file>: the citywide build's files from the site's own address. Some work
 * networks let a visit to data.subsola.com through but drop the page's own requests there, which
 * left the map loading live without street lamps or excavation locations. The page switches to
 * this address only after data.subsola.com fails (src/sources/dataFallback.ts), so most visits
 * never reach it.
 */
export const DATA_ORIGIN = 'https://data.subsola.com';

// The build's files only: cells, the index, insights and the address index. Never a path that
// climbs out with "..".
const DATA_FILE = /^[\w~%-]+(?:\/[\w~%-]+)*\.json(?:\.gz)?$/;

// How long Cloudflare keeps a copy at the edge; the nightly build replaces files once a day.
const EDGE_CACHE_SECONDS = 300;

// What the bucket says about a file that the browser needs to read it the same way.
const PASSED_HEADERS = ['content-type', 'cache-control', 'last-modified', 'etag'];

type Fetcher = (input: string, init?: RequestInit & { cf?: unknown }) => Promise<Response>;

/** `path` as it arrived, still percent-encoded, so the bucket sees the same name. */
export const handleDataRequest = async (path: string, fetcher: Fetcher): Promise<Response> => {
  if (!DATA_FILE.test(path)) return new Response('Not found', { status: 404 });
  const upstream = await fetcher(`${DATA_ORIGIN}/${path}`, {
    cf: { cacheEverything: true, cacheTtl: EDGE_CACHE_SECONDS },
  });
  const headers = new Headers();
  for (const name of PASSED_HEADERS) {
    const value = upstream.headers.get(name);
    if (value) headers.set(name, value);
  }
  return new Response(upstream.body, { status: upstream.status, headers });
};
