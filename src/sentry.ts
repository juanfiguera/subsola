import {
  captureConsoleIntegration,
  captureException,
  captureMessage,
  init,
  type ErrorEvent,
} from '@sentry/browser';
import { withoutQuery, withoutQuoted } from './errors';

/**
 * A searched address is personal: page URLs carry it in the query, geocoder requests in theirs,
 * and some messages quote it. All of that is cut before an event leaves. The console capture also
 * keeps the raw console.error arguments as extras, unscrubbed, so those are dropped: the message
 * already carries their text.
 */
export const scrubEvent = (event: ErrorEvent) => {
  if (event.request?.url) event.request.url = withoutQuery(event.request.url);
  if (event.request) delete event.request.query_string;
  if (event.message) event.message = withoutQuoted(event.message);
  for (const exception of event.exception?.values ?? [])
    if (exception.value) exception.value = withoutQuoted(exception.value);
  if (event.extra) delete event.extra.arguments;
  return event;
};

/**
 * The Sentry setup itself, in its own module so it loads after the app (see errors.ts) and the
 * bundler still drops the parts of the SDK it doesn't use. `early` is what went wrong before it
 * arrived.
 */
export const startSentry = (
  { dsn, release }: { dsn: string; release: string | undefined },
  early: unknown[],
  earlyLogs: string[],
) => {
  init({
    dsn,
    release,
    // Errors only: no performance tracing or session replay. The SDK leaves out IPs and cookies
    // by default.
    tracesSampleRate: 0,
    integrations: [captureConsoleIntegration({ levels: ['error'] })],
    // An aborted request is the user moving on, not a fault. A browser without WebGL 2 is
    // counted in analytics instead (map_unavailable), and the page explains it to the reader.
    ignoreErrors: ['AbortError', 'Failed to create WebGL context', 'WebGL2 is required'],
    beforeSend: scrubEvent,
    beforeBreadcrumb: (breadcrumb) => {
      const data = breadcrumb.data as { url?: unknown; from?: unknown; to?: unknown } | undefined;
      for (const key of ['url', 'from', 'to'] as const)
        if (data && typeof data[key] === 'string') data[key] = withoutQuery(data[key]);
      if (breadcrumb.message) breadcrumb.message = withoutQuoted(breadcrumb.message);
      return breadcrumb;
    },
  });
  for (const error of early) captureException(error);
  for (const message of earlyLogs) captureMessage(message, 'error');
};
