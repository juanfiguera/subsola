import { escapeHtml } from './dom';

/**
 * The notice over the exploded view. Its layers are evenly spaced to pull the lines apart, so the
 * gaps between them look like depths and aren't. The notice says so for as long as the view is
 * open, and, like the rest of the site, that this is public records, not a locate.
 */

/** The one-call center for the street's city, as the region gives it. */
export interface OneCall {
  center: string;
  url: string;
}

/** Shown on wide screens. */
export const EXPLODED_NOTICE_WIDE =
  'Not to scale. Layers are spaced evenly to separate them, not by depth. Built from public records, not a utility locate.';
/** Shown on phones: the two things that must stay are "not to scale" and 811. */
export const EXPLODED_NOTICE_NARROW = 'Not to scale. Public records, not a utility locate.';

/** Only while the exploded view is the one open on a street, not over the city map. */
export const explodedNoticeShown = (view: { preset: string; inCity: boolean }) =>
  view.preset === 'exploded' && !view.inCity;

// Drawn here rather than borrowed from ICONS: that one is hidden from screen readers, and this
// one carries the notice's name.
const WARNING_ICON =
  '<svg class="exploded-notice-icon" viewBox="0 0 24 24" role="img" aria-label="Warning"><path d="M12 3 2 20.5h20Z"/><path d="M12 9.5v5M12 17.5h.01"/></svg>';

/** The notice's contents, with the city's own 811 center behind its link. */
export const explodedNoticeHtml = ({ center, url }: OneCall) =>
  [
    WARNING_ICON,
    '<span class="exploded-notice-text">',
    `<span class="exploded-notice-wide">${escapeHtml(EXPLODED_NOTICE_WIDE)}</span>`,
    `<span class="exploded-notice-narrow">${escapeHtml(EXPLODED_NOTICE_NARROW)}</span> `,
    `<a href="${escapeHtml(url)}" target="_blank" rel="noopener" title="${escapeHtml(`Request a free locate from ${center}`)}">Call 811 before you dig.</a>`,
    '</span>',
  ].join('');
