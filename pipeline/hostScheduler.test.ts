import { describe, expect, it } from 'vitest';
import { createHostScheduler, hostOf } from './hostScheduler';
import { sharedService } from './hostTurns';

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const LA = 'https://maps.lacity.org/lahub/rest/services';
const SEATTLE = 'https://services.arcgis.com/ZOyb2t4B0UYuYNYH/arcgis/rest/services';
const NYC = 'https://data.cityofnewyork.us/resource';

/**
 * A stand-in for fetch that answers after a short, uneven wait and records the most requests
 * each host and each LA service ever had in flight at once.
 */
const fakeServers = ({ failing = new Set<string>() }: { failing?: Set<string> } = {}) => {
  const inFlight = new Map<string, number>();
  const most = new Map<string, number>();
  const requested: string[] = [];
  const enter = (key: string) => {
    const now = (inFlight.get(key) ?? 0) + 1;
    inFlight.set(key, now);
    most.set(key, Math.max(most.get(key) ?? 0, now));
  };
  const leave = (key: string) => inFlight.set(key, inFlight.get(key)! - 1);
  const fetch = async (url: string): Promise<string> => {
    requested.push(url);
    const keys = [hostOf(url), sharedService(url)].filter((key): key is string => Boolean(key));
    keys.forEach(enter);
    try {
      await sleep(1 + (requested.length % 4));
      if (failing.has(url)) throw new TypeError('fetch failed');
      return `rows from ${url}`;
    } finally {
      keys.forEach(leave);
    }
  };
  return { fetch, most: (key: string) => most.get(key) ?? 0, requested };
};

const pages = (base: string, count: number) =>
  Array.from({ length: count }, (_, page) => `${base}/query?page=${page}`);

describe('createHostScheduler', () => {
  it('never sends one host more than its limit, while hosts run side by side', async () => {
    const servers = fakeServers();
    const scheduler = createHostScheduler({ perHost: 3 });
    const urls = [
      ...pages(`${SEATTLE}/Side_Sewers/FeatureServer/2`, 20),
      ...pages(`${NYC}/permits`, 20),
      ...pages('https://geo.sanjoseca.gov/server/rest/services/Sewer/MapServer/0', 20),
    ];
    let running = 0;
    let mostRunning = 0;
    await Promise.all(
      urls.map((url) =>
        scheduler.run(url, async () => {
          running += 1;
          mostRunning = Math.max(mostRunning, running);
          try {
            return await servers.fetch(url);
          } finally {
            running -= 1;
          }
        }),
      ),
    );
    expect(servers.most('services.arcgis.com')).toBe(3);
    expect(servers.most('data.cityofnewyork.us')).toBe(3);
    expect(servers.most('geo.sanjoseca.gov')).toBe(3);
    // Three hosts at three each: more in flight overall than any one host gets.
    expect(mostRunning).toBe(9);
    expect(servers.requested).toHaveLength(60);
  });

  it("keeps LA's one query per service, and its host limit across services", async () => {
    const servers = fakeServers();
    const scheduler = createHostScheduler({ perHost: 2 });
    const services = ['Sewer_Information', 'Landbase_Information', 'Street_Information'];
    const urls = services.flatMap((service, index) =>
      pages(`${LA}/${service}/MapServer/${index}`, 8),
    );
    await Promise.all(urls.map((url) => scheduler.run(url, () => servers.fetch(url))));
    for (const service of services)
      expect(servers.most(`maps.lacity.org/lahub/rest/services/${service}/MapServer`)).toBe(1);
    expect(servers.most('maps.lacity.org')).toBe(2);
    expect(servers.requested).toHaveLength(24);
  });

  it("lets another LA service go ahead of a busy one's queue", async () => {
    const scheduler = createHostScheduler({ perHost: 6 });
    const order: string[] = [];
    const busy = `${LA}/Landbase_Information/MapServer/2/query`;
    const other = `${LA}/Sewer_Information/MapServer/1/query`;
    const jobs = [busy, busy, busy, other].map((url, index) =>
      scheduler.run(url, async () => {
        order.push(`${index}`);
        await sleep(5);
      }),
    );
    await Promise.all(jobs);
    // The Sewer job starts while the first Landbase job still runs, before the other two.
    expect(order).toEqual(['0', '3', '1', '2']);
  });

  it('passes a failure to its caller and goes on with the rest of the host', async () => {
    const urls = pages(`${SEATTLE}/Side_Sewers/FeatureServer/2`, 6);
    const servers = fakeServers({ failing: new Set([urls[1]!, urls[4]!]) });
    const scheduler = createHostScheduler({ perHost: 1 });
    const results = await Promise.allSettled(
      urls.map((url) => scheduler.run(url, () => servers.fetch(url))),
    );
    expect(results.map((result) => result.status)).toEqual([
      'fulfilled',
      'rejected',
      'fulfilled',
      'fulfilled',
      'rejected',
      'fulfilled',
    ]);
    expect(servers.requested).toEqual(urls);
    expect(servers.most('services.arcgis.com')).toBe(1);
  });

  it('frees a service after a job that throws before it awaits anything', async () => {
    const scheduler = createHostScheduler({ perHost: 1 });
    const url = `${LA}/Street_Information/MapServer/0/query`;
    await expect(
      scheduler.run(url, () => {
        throw new Error('bad query');
      }),
    ).rejects.toThrow('bad query');
    await expect(scheduler.run(url, async () => 'next')).resolves.toBe('next');
  });

  it('counts the jobs still waiting', async () => {
    const scheduler = createHostScheduler({ perHost: 1 });
    const url = `${NYC}/permits.json`;
    let release = () => {};
    const first = scheduler.run(url, () => new Promise<void>((resolve) => (release = resolve)));
    const second = scheduler.run(url, async () => undefined);
    expect(scheduler.waiting()).toBe(1);
    release();
    await Promise.all([first, second]);
    expect(scheduler.waiting()).toBe(0);
  });

  it('refuses a limit below one', () => {
    expect(() => createHostScheduler({ perHost: 0 })).toThrow();
  });
});
