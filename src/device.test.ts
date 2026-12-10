import { afterEach, describe, expect, it, vi } from 'vitest';
import { canDrawWebGL2, gpuName, isInAppBrowser } from './device';

const SAFARI =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1';
const CHROME =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/131.0.6778.73 Mobile/15E148 Safari/604.1';
const GOOGLE_APP =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) GSA/350.0.701233025 Mobile/15E148 Safari/604.1';
const INSTAGRAM =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Instagram 357.0.0.25.101 (iPhone15,3; iOS 18_1; en_US)';
const FACEBOOK =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 [FBAN/FBIOS;FBAV/490.0.0.40.107;FBBV/662]';

describe('isInAppBrowser', () => {
  it('spots the Google app and social apps', () => {
    expect(isInAppBrowser(GOOGLE_APP)).toBe(true);
    expect(isInAppBrowser(FACEBOOK)).toBe(true);
  });

  it('leaves Safari and Chrome alone', () => {
    expect(isInAppBrowser(SAFARI)).toBe(false);
    expect(isInAppBrowser(CHROME)).toBe(false);
  });

  it('spots Instagram, which writes its name without a slash', () => {
    expect(isInAppBrowser(INSTAGRAM)).toBe(true);
  });
});

describe('canDrawWebGL2', () => {
  afterEach(() => vi.unstubAllGlobals());

  const withContext = (context: unknown) =>
    vi.stubGlobal('document', { createElement: () => ({ getContext: () => context }) });

  it('says no when the browser gives no WebGL 2 context', () => {
    withContext(null);
    expect(canDrawWebGL2()).toBe(false);
  });

  it('says yes, and lets go of the test context', () => {
    const loseContext = vi.fn();
    withContext({ getExtension: () => ({ loseContext }) });
    expect(canDrawWebGL2()).toBe(true);
    expect(loseContext).toHaveBeenCalled();
  });
});

describe('gpuName', () => {
  afterEach(() => vi.unstubAllGlobals());

  const withContext = (context: unknown) =>
    vi.stubGlobal('document', { createElement: () => ({ getContext: () => context }) });

  it('names the GPU behind the driver mask, so software rendering shows', () => {
    const loseContext = vi.fn();
    withContext({
      RENDERER: 1,
      getExtension: (name: string) =>
        name === 'WEBGL_debug_renderer_info' ? { UNMASKED_RENDERER_WEBGL: 2 } : { loseContext },
      getParameter: (key: number) =>
        key === 2 ? 'ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device))' : 'WebKit WebGL',
    });
    expect(gpuName()).toBe('ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device))');
    expect(loseContext).toHaveBeenCalled();
  });

  it('says so when there is no WebGL 2', () => {
    withContext(null);
    expect(gpuName()).toBe('none (no WebGL 2)');
  });
});
