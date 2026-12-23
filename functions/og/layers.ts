import { z } from 'zod';
import { useDepthStandards } from '../../src/depth';
import { regionAt } from '../../src/regions';
import { CONTEXT_RADIUS_M, lotReportAt, placeStreet } from '../../src/street';
import { activeWork, todayIn } from '../../src/work';
import { utilitiesOutFront } from '../../server/mcp/answers';
import { cellsUrlFor, indexCacheFor, placeAt } from '../../server/mcp/lookup';
import { layersFromUtilities, recordsDate, streetLayersSvg } from '../../server/og/layers';
import {
  fallback,
  loadFonts,
  pngResponse,
  startRenderer,
  type AssetsEnv,
} from '../../server/og/render';
import { streetLine } from '../../server/share/meta';
import { nearestStreetName, streetIsNear } from '../../server/og/plan';
import { streetName } from '../../src/ui/dom';

// Workers forbid eval; without this zod tries new Function once to find out.
z.config({ jitless: true });

/**
 * /og/layers?at=<lat>,<lng>&q=<address>: the picture the map's Save image button saves, the
 * layers under the address lifted apart with their depths (server/og/layers.ts). Built from the
 * same lot report the MCP server answers from, at the spot the map already found, so no city
 * geocoder is asked. Drawn once per data center per day, then served from the edge cache;
 * anything that goes wrong serves the site's own picture. Nothing about the request is kept.
 */

interface Env extends AssetsEnv {
  /** Where the cells are; unset, the public bucket. */
  CELLS_URL?: string;
}

interface Context {
  request: Request;
  env: Env;
  waitUntil: (promise: Promise<unknown>) => void;
}

const atSchema = z
  .tuple([
    z.coerce.number().finite().min(-90).max(90),
    z.coerce.number().finite().min(-180).max(180),
  ])
  .transform(([lat, lng]): [number, number] => [lng, lat]);

const picture = async ({ request, env, waitUntil }: Context) => {
  const url = new URL(request.url);
  const at = atSchema.safeParse(url.searchParams.get('at')?.split(',') ?? []);
  const typed = streetLine(url.searchParams.get('q') ?? '');
  const lngLat = at.success ? at.data : null;
  const region = lngLat ? regionAt(lngLat) : null;
  if (!lngLat || !region || !typed) return fallback(env, url.origin);

  // Keyed on the parsed values, so stray parameters can't fill the cache with copies.
  const key = new Request(
    `${url.origin}/og/layers?at=${lngLat[1].toFixed(5)},${lngLat[0].toFixed(5)}&q=${encodeURIComponent(typed)}`,
  );
  const cache = caches.default;
  const cached = await cache.match(key);
  if (cached) return cached;

  try {
    const started = Date.now();
    const cellsUrl = cellsUrlFor(env.CELLS_URL, request.url);
    const address = { label: typed, lngLat, street: undefined, borough: '', bbl: undefined };
    const [found, fontBuffers] = await Promise.all([
      placeAt(
        address,
        region,
        { cellsUrl, cellIndex: indexCacheFor(cellsUrl) },
        {
          reachM: CONTEXT_RADIUS_M,
        },
      ),
      loadFonts(env, url.origin),
      startRenderer(),
    ]);
    if (!found.ok) return fallback(env, url.origin);
    const { frame, records, builtAt } = found.place;
    // Synchronous from here: the placement reads the city's depth standards from a shared slot.
    useDepthStandards(region.depths);
    const placed = placeStreet(frame, records, region.id);
    const active = activeWork(records.permitGroups, todayIn(region.timeZone));
    const report = lotReportAt(frame, address, records, placed, active);
    const layers = layersFromUtilities(utilitiesOutFront(report, region));
    if (!layers.length) return fallback(env, url.origin);
    // The typed address only if the city's own streets agree it's here, as the link preview
    // does (functions/og/street.ts); else the street's name, so a crafted link can't put
    // arbitrary words on a picture from subsola.com.
    const typedStreet = typed.replace(/^\d+[A-Za-z]?(-\d+)?\s+/, '');
    const street =
      typedStreet && streetIsNear(typedStreet, records.streets, frame)
        ? typed
        : streetName(nearestStreetName(records.streets, frame) ?? '') || region.name;
    const svg = streetLayersSvg({
      street,
      city: region.name,
      recordsAsOf: recordsDate(builtAt),
      layers,
    });
    const { bytes, response } = pngResponse(svg, fontBuffers);
    console.info(
      `[subsola og] layers ${region.short} ${bytes} bytes in ${Date.now() - started} ms`,
    );
    waitUntil(cache.put(key, response.clone()));
    return response;
  } catch (error) {
    console.error('[subsola og] layers failed', String(error));
    return fallback(env, url.origin);
  }
};

export const onRequest = (context: Context) =>
  context.request.method === 'GET' || context.request.method === 'HEAD'
    ? picture(context)
    : new Response(null, { status: 405, headers: { Allow: 'GET, HEAD' } });
