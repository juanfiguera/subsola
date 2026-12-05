import { initWasm, Resvg } from '@resvg/resvg-wasm';
import resvgWasm from '@resvg/resvg-wasm/index_bg.wasm';

/**
 * Turning an SVG into a PNG in a Pages Function, shared by the street preview (/og/street) and
 * the saved street picture (/og/layers): resvg in wasm with the site's two fonts, an edge-cached
 * PNG response, and the site's own picture whenever drawing fails.
 */

export interface AssetsEnv {
  ASSETS: { fetch: (request: Request | string) => Promise<Response> };
}

// A day: the cells are rebuilt each night, and a street rarely changes between builds.
export const CACHE_SECONDS = 86_400;
// Long enough to stop a burst of retries, short enough that a fixed fault clears soon.
const FALLBACK_SECONDS = 600;

let ready: Promise<void> | null = null;
export const startRenderer = () => {
  ready ??= initWasm(resvgWasm).catch((error: unknown) => {
    ready = null;
    throw error;
  });
  return ready;
};

let fonts: Promise<Uint8Array[]> | null = null;
export const loadFonts = (env: AssetsEnv, origin: string) => {
  fonts ??= Promise.all(
    ['/fonts/Barlow-SemiBold.ttf', '/fonts/BarlowCondensed-ExtraBold.ttf'].map(async (path) => {
      const res = await env.ASSETS.fetch(new Request(new URL(path, origin)));
      if (!res.ok) throw new Error(`${path}: HTTP ${res.status}`);
      return new Uint8Array(await res.arrayBuffer());
    }),
  ).catch((error: unknown) => {
    fonts = null;
    throw error;
  });
  return fonts;
};

export const fallback = async (env: AssetsEnv, origin: string) => {
  const res = await env.ASSETS.fetch(new Request(new URL('/og.png', origin)));
  const headers = new Headers({
    'Content-Type': 'image/png',
    'Cache-Control': `public, max-age=${FALLBACK_SECONDS}`,
  });
  return new Response(res.body, { status: res.ok ? 200 : 502, headers });
};

/** The SVG as a PNG response. Call after startRenderer and loadFonts have resolved. */
export const pngResponse = (svg: string, fontBuffers: Uint8Array[]) => {
  const resvg = new Resvg(svg, {
    font: { fontBuffers, defaultFontFamily: 'Barlow', loadSystemFonts: false },
  });
  const rendered = resvg.render();
  const png = rendered.asPng();
  // Wasm memory isn't collected; an isolate draws many pictures.
  rendered.free();
  resvg.free();
  return {
    bytes: png.byteLength,
    response: new Response(png.slice().buffer, {
      headers: {
        'Content-Type': 'image/png',
        'Cache-Control': `public, max-age=${CACHE_SECONDS}`,
        'X-Content-Type-Options': 'nosniff',
      },
    }),
  };
};
