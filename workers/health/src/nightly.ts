import type { Mail } from './email';

/**
 * The nightly build's start time, as a Cloudflare cron. GitHub's own schedule started the build
 * 6 to 11 hours late through December 2026, so this Worker starts it on time instead.
 */
export const NIGHTLY_CRON = '37 8 * * *';

const DISPATCH_URL =
  'https://api.github.com/repos/juanfiguera/subsola/actions/workflows/nightly.yml/dispatches';

export interface NightlyDeps {
  /** A fine-grained token limited to this repository, with Actions read and write only. */
  token: string | undefined;
  fetcher?: typeof fetch;
}

/**
 * Asks GitHub to run the nightly build on main. GitHub answers 204 with no body when it has
 * queued the run; anything else throws with the status and GitHub's message.
 */
export const startNightly = async ({ token, fetcher = fetch }: NightlyDeps): Promise<void> => {
  if (!token) throw new Error('GITHUB_DISPATCH_TOKEN is not set');
  const res = await fetcher(DISPATCH_URL, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28',
      // GitHub refuses API requests without one.
      'User-Agent': 'subsola-health',
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ ref: 'main' }),
  });
  if (res.status === 204) return;
  // GitHub's error message, never the token: the request isn't echoed back.
  const detail = (await res.text()).slice(0, 300);
  throw new Error(`GitHub answered ${res.status}: ${detail}`);
};

export const nightlyNotStartedMail = (reason: string, at: Date): Mail => ({
  subject: 'Subsola nightly build did not start',
  text: `The health Worker asked GitHub to start the nightly build at ${at.toISOString().slice(0, 16).replace('T', ' ')} UTC, and GitHub refused.

Reason: ${reason}

Without it, the map keeps last night's records. To start it by hand, open the "Nightly build" workflow in GitHub Actions and press "Run workflow", or from the repository:

  gh workflow run nightly.yml --ref main

If the reason is 401 or 403, the token has expired or lost its permission. Make a new fine-grained token limited to juanfiguera/subsola with Actions read and write, then from the repository root:

  pnpm exec wrangler secret put GITHUB_DISPATCH_TOKEN -c workers/health/wrangler.toml
`,
});
