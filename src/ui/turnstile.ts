/**
 * Cloudflare Turnstile, which tells people from bots without a puzzle for most. Its script loads
 * the first time a form needs it, and every form on the page shares that one load.
 */

const TURNSTILE_SCRIPT = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';

export interface Turnstile {
  render: (
    element: HTMLElement,
    options: {
      sitekey: string;
      callback: (token: string) => void;
      'expired-callback': () => void;
      size?: 'flexible';
    },
  ) => string;
  reset: (id: string) => void;
}

let turnstileLoad: Promise<Turnstile> | null = null;
export const loadTurnstile = () =>
  (turnstileLoad ??= new Promise<Turnstile>((resolve, reject) => {
    const script = document.createElement('script');
    script.src = TURNSTILE_SCRIPT;
    script.async = true;
    script.onload = () => {
      const turnstile = (window as unknown as { turnstile?: Turnstile }).turnstile;
      if (turnstile) resolve(turnstile);
      else reject(new Error('Turnstile did not start'));
    };
    script.onerror = () => {
      turnstileLoad = null;
      reject(new Error('Turnstile failed to load'));
    };
    document.head.append(script);
  }));
