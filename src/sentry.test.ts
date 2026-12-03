import type { ErrorEvent } from '@sentry/browser';
import { describe, expect, it } from 'vitest';
import { scrubEvent } from './sentry';

describe('scrubEvent', () => {
  it('drops the console arguments, which carry the searched address unscrubbed', () => {
    const event = {
      type: undefined,
      message: 'geocode failed Error: Couldn\'t find "951 S Main St" in Los Angeles.',
      extra: {
        arguments: ['[subsola] geocode failed', { message: 'Couldn\'t find "951 S Main St"' }],
        other: 1,
      },
      request: { url: 'https://subsola.com/?q=951+S+Main+St', query_string: 'q=951+S+Main+St' },
    } as ErrorEvent;
    const scrubbed = scrubEvent(event);
    expect(JSON.stringify(scrubbed)).not.toContain('951');
    expect(scrubbed.extra).toEqual({ other: 1 });
  });
});
