// @ts-check
// Turns the font stylesheet preloads in index.html (marked data-fonts) into stylesheets. A
// stylesheet the parser meets holds back every script after it until it arrives, and Google's
// often came in after the app's own code, so the map waited on it. One added from here doesn't
// hold scripts. Blocking="render" keeps the first paint waiting for it as before, in the browsers
// that know it, so the page still opens in its own faces. A plain blocking script in <head>, like
// theme.js, so it runs before the body is parsed: an inline one would need a hash in the security
// policy.
(() => {
  const preloads = document.querySelectorAll('link[rel="preload"][as="style"][data-fonts]');
  for (const preload of preloads) {
    const href = preload.getAttribute('href');
    if (!href) continue;
    const sheet = document.createElement('link');
    sheet.rel = 'stylesheet';
    sheet.href = href;
    sheet.setAttribute('blocking', 'render');
    document.head.appendChild(sheet);
  }
})();
