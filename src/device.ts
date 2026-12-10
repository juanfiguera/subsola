/**
 * In-app browsers: the Google app, Facebook, Instagram, LinkedIn and the like open links in an
 * embedded web view. The Google app on iPhone takes a rewritten URL as a navigation and opens the
 * page again, so the map leaves its URL alone there (src/main.ts, writesUrl).
 */
const IN_APP =
  /\bGSA\/|\bFBAN\/|\bFBAV\/|\bInstagram\b|\bLinkedInApp\b|\bLine\/|\bSnapchat\b|\bPinterest\b|\bmusical_ly\b|\bBytedanceWebview\b/;

export const isInAppBrowser = (userAgent: string) => IN_APP.test(userAgent);

/**
 * Whether this browser can draw the street and city maps, which both need WebGL 2. It can't with
 * hardware acceleration turned off, on some older or locked-down machines, and in most crawlers.
 */
/**
 * The GPU drawing the page, as the browser names it, for ?debug. Remote desktops, virtual
 * machines and locked-down work PCs often draw in software (SwiftShader, llvmpipe, Microsoft Basic
 * Render Driver), which is slow and can look washed out.
 */
export const gpuName = () => {
  const context = document.createElement('canvas').getContext('webgl2');
  if (!context) return 'none (no WebGL 2)';
  const info = context.getExtension('WEBGL_debug_renderer_info');
  const name = String(
    context.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : context.RENDERER) ?? 'unknown',
  );
  context.getExtension('WEBGL_lose_context')?.loseContext();
  return name;
};

export const canDrawWebGL2 = () => {
  const context = document.createElement('canvas').getContext('webgl2');
  // Browsers cap live contexts, and this one was only a question.
  context?.getExtension('WEBGL_lose_context')?.loseContext();
  return Boolean(context);
};
