import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

/**
 * A fetch for the type-ahead evaluation that keeps every answer on disk, so a second run sends
 * nothing anywhere and gives the same rows. data.subsola.com rate-limits, and the cities' lookups
 * are public services nobody should be hammered for a benchmark, so requests are few at a time
 * and back off on 429.
 */

export interface CachedEntry {
  url: string;
  status: number;
  contentType: string | null;
  /** How long the network took for this answer when it was first fetched. */
  elapsedMs: number;
  fetchedAt: string;
}

export interface FetchStats {
  /** Every fetch the code under test made, however it was answered. */
  calls: number;
  /** Requests that went over the network, counting each retry. */
  network: number;
  /** Answers served from the cache. */
  cached: number;
  retries: number;
  /** Requests that still failed after every retry; not cached, so the next run tries again. */
  failures: number;
  /** Requests sent straight to a passthrough host, uncached. */
  local: number;
  /** Uncached requests answered as empty because of --offline. */
  offlineMisses: number;
  /** The same, by host. */
  offlineHosts: Record<string, number>;
  /** Network time of each fresh answer this run, by host. */
  coldTimings: { host: string; ms: number }[];
}

export interface CachingFetchOptions {
  dir: string;
  /** Hosts allowed two requests at once; every other host shares one slot. */
  fastHosts?: string[];
  offline?: boolean;
  /** Wait as long as the first fetch took before answering from the cache. */
  replayLatency?: boolean;
  baseFetch?: typeof fetch;
  sleep?: (ms: number) => Promise<void>;
  maxAttempts?: number;
  /** Hosts fetched directly, never cached: a local server that keeps its own cache. */
  passthroughHosts?: string[];
}

const defaultSleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/** At most `slots` tasks at a time; the rest wait their turn in order. */
export const createLimiter = (slots: number) => {
  let running = 0;
  const waiting: (() => void)[] = [];
  return async <T>(task: () => Promise<T>): Promise<T> => {
    if (running >= slots) await new Promise<void>((resolve) => waiting.push(resolve));
    running++;
    try {
      return await task();
    } finally {
      running--;
      waiting.shift()?.();
    }
  };
};

// Answers that will be the same next time. A 429 or a 5xx is the server's state, not the answer.
const keepable = (status: number) =>
  (status >= 200 && status < 300) || status === 400 || status === 404 || status === 410;

const RETRYABLE = (status: number) => status === 429 || status >= 500;

export const createCachingFetch = ({
  dir,
  fastHosts = ['data.subsola.com'],
  offline = false,
  replayLatency = false,
  baseFetch = fetch,
  sleep = defaultSleep,
  maxAttempts = 6,
  passthroughHosts = [],
}: CachingFetchOptions) => {
  const stats: FetchStats = {
    calls: 0,
    network: 0,
    cached: 0,
    retries: 0,
    failures: 0,
    local: 0,
    offlineMisses: 0,
    offlineHosts: {},
    coldTimings: [],
  };
  const fast = createLimiter(2);
  const slow = createLimiter(1);
  type Loaded = { entry: CachedEntry; body: Uint8Array; fromNetwork: boolean } | null;
  const memory = new Map<string, Promise<Loaded>>();
  let ready: Promise<unknown> | null = null;

  const pathsFor = (url: string) => {
    const key = createHash('sha256').update(url).digest('hex').slice(0, 32);
    return { meta: join(dir, `${key}.json`), body: join(dir, `${key}.body`) };
  };

  const readCache = async (url: string) => {
    const paths = pathsFor(url);
    try {
      const entry = JSON.parse(await readFile(paths.meta, 'utf8')) as CachedEntry;
      return { entry, body: new Uint8Array(await readFile(paths.body)) };
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null;
      throw error;
    }
  };

  const fetchFresh = async (url: string, host: string) => {
    const limit = fastHosts.includes(host) ? fast : slow;
    return limit(async () => {
      let lastStatus = 0;
      for (let attempt = 0; attempt < maxAttempts; attempt++) {
        if (attempt > 0) stats.retries++;
        stats.network++;
        const started = performance.now();
        let res: Response;
        try {
          res = await baseFetch(url);
        } catch (error) {
          lastStatus = 599;
          console.warn(
            `[eval] ${host} request failed: ${error instanceof Error ? error.message : error}`,
          );
          await sleep(1000 * 2 ** attempt);
          continue;
        }
        const body = new Uint8Array(await res.arrayBuffer());
        const elapsedMs = performance.now() - started;
        if (RETRYABLE(res.status) && attempt < maxAttempts - 1) {
          lastStatus = res.status;
          const after = Number(res.headers.get('retry-after'));
          await sleep(Math.min(30_000, after > 0 ? after * 1000 : 1000 * 2 ** attempt));
          continue;
        }
        const entry: CachedEntry = {
          url,
          status: res.status,
          contentType: res.headers.get('content-type'),
          elapsedMs: Math.round(elapsedMs),
          fetchedAt: new Date().toISOString(),
        };
        if (!keepable(res.status)) {
          stats.failures++;
          console.warn(`[eval] ${host} answered ${res.status} after ${attempt + 1} tries`);
          return { entry, body };
        }
        stats.coldTimings.push({ host, ms: entry.elapsedMs });
        const paths = pathsFor(url);
        await writeFile(paths.body, body);
        await writeFile(paths.meta, JSON.stringify(entry));
        return { entry, body };
      }
      stats.failures++;
      console.warn(`[eval] ${host} gave up after ${maxAttempts} tries (last ${lastStatus})`);
      return null;
    });
  };

  const load = (url: string): Promise<Loaded> => {
    const known = memory.get(url);
    if (known) return known.then((loaded) => loaded && { ...loaded, fromNetwork: false });
    const host = new URL(url).host;
    const pending = (async (): Promise<Loaded> => {
      ready ??= mkdir(dir, { recursive: true });
      await ready;
      const cached = await readCache(url);
      if (cached) return { ...cached, fromNetwork: false };
      if (offline) {
        stats.offlineMisses++;
        stats.offlineHosts[host] = (stats.offlineHosts[host] ?? 0) + 1;
        memory.delete(url);
        return null;
      }
      const fetched = await fetchFresh(url, host);
      // A failure isn't remembered, so a later keystroke can try again, as the browser would.
      if (!fetched || !keepable(fetched.entry.status)) memory.delete(url);
      return fetched && { ...fetched, fromNetwork: true };
    })();
    memory.set(url, pending);
    return pending;
  };

  const cachingFetch = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    if (init?.method && init.method !== 'GET') throw new Error(`[eval] only GET is cached: ${url}`);
    stats.calls++;
    if (passthroughHosts.includes(new URL(url).host)) {
      stats.local++;
      return baseFetch(url, init);
    }
    const loaded = await load(url);
    if (!loaded) return new Response(null, { status: 503, statusText: 'offline or failed' });
    if (!loaded.fromNetwork) {
      stats.cached++;
      // The browser asks the network afresh each visit, so a replayed answer waits as long.
      if (replayLatency) await sleep(loaded.entry.elapsedMs);
    }
    const headers = loaded.entry.contentType
      ? { 'content-type': loaded.entry.contentType }
      : undefined;
    return new Response(loaded.body.slice(), { status: loaded.entry.status, headers });
  };

  return { fetch: cachingFetch as typeof fetch, stats };
};
