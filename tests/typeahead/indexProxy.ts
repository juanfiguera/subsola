import { access, readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { dirname, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';
import { z } from 'zod';
import { ADDRESS_MANIFEST } from '../../src/sources/addressIndex';
import { readGzipJson } from '../../src/sources/gzipJson';
import { streetListPath } from '../../src/sources/streetList';
import { createCachingFetch } from './cachingFetch';

/**
 * A dev-only stand-in for data.subsola.com, for evaluating index files that aren't published
 * yet: a local build's files are served where they exist, everything else comes from the live
 * host through the eval's disk cache (keyed by the live URL, so nothing already cached is asked
 * for again). The manifest is the live one with the local build's `streets` added, so cities
 * without a local street list behave exactly as they do live.
 *
 *   pnpm exec tsx tests/typeahead/indexProxy.ts --local <build>/addresses/v1 [--port 8799]
 *   TYPEAHEAD_INDEX_URL=http://localhost:8799 pnpm eval:typeahead
 */

const PREFIX = `/${dirname(ADDRESS_MANIFEST)}/`;

export interface ProxyAnswer {
  status: number;
  body: Uint8Array;
  contentType: string;
  /** Where the answer came from, for the proxy's own count. */
  source: 'local' | 'upstream' | 'merged';
}

const exists = (path: string) =>
  access(path).then(
    () => true,
    () => false,
  );

const manifestStreetsSchema = z.object({ streets: z.array(z.string()).optional() }).loose();

export const createIndexHandler = ({
  localDir,
  upstream,
  fetchUpstream,
}: {
  /** The local build's addresses/v1 directory. */
  localDir: string;
  upstream: string;
  fetchUpstream: typeof fetch;
}) => {
  const root = resolve(localDir);
  const fromUpstream = async (path: string): Promise<ProxyAnswer> => {
    const res = await fetchUpstream(`${upstream}${path}`);
    return {
      status: res.status,
      body: new Uint8Array(await res.arrayBuffer()),
      contentType: res.headers.get('content-type') ?? 'application/octet-stream',
      source: 'upstream',
    };
  };

  const manifest = async (): Promise<ProxyAnswer> => {
    const res = await fetchUpstream(`${upstream}/${ADDRESS_MANIFEST}`);
    if (!res.ok) throw new Error(`live manifest answered ${res.status}`);
    const live = z.record(z.string(), z.unknown()).parse(await readGzipJson(res));
    const local = manifestStreetsSchema.parse(
      await readGzipJson(new Response(await readFile(join(root, 'index.json.gz')))),
    );
    // Only lists that are really on disk, so a city never claims one the proxy can't serve.
    const listed = local.streets ?? [];
    const present = await Promise.all(
      listed.map((city) => exists(join(root, '..', '..', streetListPath(city)))),
    );
    const streets = listed.filter((_, i) => present[i]);
    return {
      status: 200,
      body: gzipSync(JSON.stringify({ ...live, streets })),
      contentType: 'application/gzip',
      source: 'merged',
    };
  };

  return async (path: string): Promise<ProxyAnswer> => {
    if (path === `/${ADDRESS_MANIFEST}`) return manifest();
    if (path.startsWith(PREFIX)) {
      const file = resolve(root, decodeURIComponent(path.slice(PREFIX.length)));
      if (file.startsWith(root + sep) && (await exists(file)))
        return {
          status: 200,
          body: new Uint8Array(await readFile(file)),
          contentType: 'application/gzip',
          source: 'local',
        };
    }
    return fromUpstream(path);
  };
};

const main = () => {
  const args = process.argv.slice(2);
  const option = (name: string) => {
    const at = args.indexOf(name);
    return at >= 0 ? args[at + 1] : undefined;
  };
  const localDir = option('--local');
  if (!localDir) throw new Error('--local <build>/addresses/v1 is required');
  const port = Number(option('--port') ?? 8799);
  const here = dirname(fileURLToPath(import.meta.url));
  const cache = createCachingFetch({
    dir: join(here, '../../.typeahead-eval/cache'),
    offline: args.includes('--offline'),
  });
  const handle = createIndexHandler({
    localDir,
    upstream: 'https://data.subsola.com',
    fetchUpstream: cache.fetch,
  });
  const served = { local: 0, upstream: 0, merged: 0 };
  createServer((req, res) => {
    const path = new URL(req.url ?? '/', 'http://localhost').pathname;
    if (path === '/__stats') {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ served, upstream: { ...cache.stats, coldTimings: undefined } }));
      return;
    }
    handle(path).then(
      (answer) => {
        served[answer.source]++;
        res.writeHead(answer.status, { 'content-type': answer.contentType });
        res.end(answer.body);
      },
      (error: unknown) => {
        console.error(`[proxy] ${path}: ${error instanceof Error ? error.message : error}`);
        res.writeHead(502);
        res.end();
      },
    );
  }).listen(port, '127.0.0.1', () => console.log(`[proxy] listening on http://localhost:${port}`));
};

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
