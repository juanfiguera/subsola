import { mkdir, mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { gunzipSync, gzipSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { createIndexHandler } from './indexProxy';

const gz = (value: unknown) => gzipSync(JSON.stringify(value));

describe('createIndexHandler', () => {
  it('serves local files, merges local street lists into the live manifest, and asks live for the rest', async () => {
    const build = await mkdtemp(join(tmpdir(), 'index-proxy-'));
    const v1 = join(build, 'addresses', 'v1');
    await mkdir(join(v1, 'nyc', 'streets'), { recursive: true });
    await writeFile(join(v1, 'nyc', 'streets', 'all.json.gz'), gz({ local: true }));
    // dc is listed but its file is missing, so the manifest must not claim it.
    await writeFile(join(v1, 'index.json.gz'), gz({ v: 1, cities: {}, streets: ['nyc', 'dc'] }));
    const asked: string[] = [];
    const fetchUpstream = (async (url: string) => {
      asked.push(url);
      if (url.endsWith('/index.json.gz'))
        return new Response(gz({ v: 1, cities: { nyc: ['233'] }, corners: { nyc: ['BRO'] } }));
      return new Response('live', { status: 200 });
    }) as typeof fetch;
    const handle = createIndexHandler({
      localDir: v1,
      upstream: 'https://data.example',
      fetchUpstream,
    });

    const manifest = await handle('/addresses/v1/index.json.gz');
    expect(JSON.parse(gunzipSync(manifest.body).toString())).toEqual({
      v: 1,
      cities: { nyc: ['233'] },
      corners: { nyc: ['BRO'] },
      streets: ['nyc'],
    });

    const local = await handle('/addresses/v1/nyc/streets/all.json.gz');
    expect(local.source).toBe('local');
    expect(JSON.parse(gunzipSync(local.body).toString())).toEqual({ local: true });

    const live = await handle('/addresses/v1/nyc/233.json.gz');
    expect(live.source).toBe('upstream');
    expect(asked.at(-1)).toBe('https://data.example/addresses/v1/nyc/233.json.gz');

    // A path that climbs out of the build is never read from disk.
    expect((await handle('/addresses/v1/..%2F..%2F..%2Fsecret')).source).toBe('upstream');
  });
});
