/**
 * The two forms that reach subsola.com's hosted service: "Email me the block PDF" at the foot of
 * a New York City lot report, and "Get notified" under a search outside the covered cities. Both
 * check fields with src/leads.ts, pass Cloudflare Turnstile, and send through a `LeadSender` they
 * are given, so they never call the network themselves. They show only when the build sets
 * VITE_BIZ (src/main.ts); copies of Subsola without the hosted service never draw them.
 */

import {
  BizUnavailableError,
  COMPANY_MAX,
  EMAIL_MAX,
  LEAD_ROLES,
  PLACE_MAX,
  ROLE_LABELS,
  checkLead,
  type Lead,
  type LeadProblems,
  type LeadSender,
} from '../leads';
import { OPERATOR } from '../site';
import { escapeHtml } from './dom';
import { loadTurnstile, type Turnstile } from './turnstile';

const CHECK_ICON = '<svg viewBox="0 0 16 16"><path d="m3.5 8.5 3 3 6-7"/></svg>';
const ALERT_ICON =
  '<svg viewBox="0 0 16 16"><path d="M8 2.5 14 13H2Z"/><path d="M8 6.5v3"/><circle cx="8" cy="11.3" r=".3"/></svg>';

export const NOT_A_LOCATE =
  'Research from public records, not a utility locate. Call 811 before you dig.';

const PRIVACY_NOTE = `<p class="fine">Handled by Subsola's hosted service for ${OPERATOR}. Your email is used only for this request. <a href="/privacy#leads">What we keep</a></p>`;

/** The fields both forms share: work email, role and company. `id` keeps the two forms' labels apart. */
const sharedFields = (id: string) => `
  <label for="${id}-email">Work email</label>
  <input id="${id}-email" name="email" type="email" maxlength="${EMAIL_MAX}" autocomplete="email" required />
  <label for="${id}-role">Your role</label>
  <select id="${id}-role" name="role" required>
    <option value="">Pick one</option>
    ${LEAD_ROLES.map((role) => `<option value="${role}">${ROLE_LABELS[role]}</option>`).join('')}
  </select>
  <label for="${id}-company">Company (optional)</label>
  <input id="${id}-company" name="company" maxlength="${COMPANY_MAX}" autocomplete="organization" />`;

const formEnd = (button: string) => `
  <div class="feedback-check" data-lead-check></div>
  <div class="feedback-status" data-lead-status role="status" tabindex="-1" hidden></div>
  <button class="pill pill-ink" type="submit">${button}</button>`;

/**
 * The box at the foot of a lot report. `block` names the tax block ("Queens tax block 653") when
 * the report knows it, else the address stands in.
 */
export const pdfBox = (place: string, block: string | null) => `
  <section class="report-section lead-box" id="pdf-box" data-place="${escapeHtml(place)}">
    <h2>Email me the block PDF</h2>
    <p>Every lot on ${block ? escapeHtml(block) : 'this block'}: the lines out front with their expected depths, how each was placed, and the permits filed on the block, as one PDF sent to your inbox.</p>
    <form id="pdf-form" class="feedback-form lead-form" data-lead="pdf" novalidate>
      ${sharedFields('pdf')}
      ${formEnd('Email me the PDF')}
    </form>
    <section class="feedback-sent" data-lead-sent tabindex="-1" hidden>
      <span class="feedback-sent-icon" aria-hidden="true">${CHECK_ICON}</span>
      <h3>On its way</h3>
      <p>The PDF for the block around ${escapeHtml(place)} usually arrives within a few minutes.</p>
    </section>
    <p class="fine">${NOT_A_LOCATE}</p>
    ${PRIVACY_NOTE}
  </section>`;

/** The waitlist, under a search that landed outside the covered cities. */
export const waitlistSection = (place: string) => `
  <section class="card-section lead-waitlist">
    <h2>Not in your city yet</h2>
    <p class="hero-line">Get notified when it is.</p>
    <form id="waitlist-form" class="feedback-form lead-form" data-lead="waitlist" novalidate>
      <label for="waitlist-place">City or place</label>
      <input id="waitlist-place" name="place" maxlength="${PLACE_MAX}" value="${escapeHtml(place)}" required />
      ${sharedFields('waitlist')}
      ${formEnd('Get notified')}
    </form>
    <section class="feedback-sent" data-lead-sent tabindex="-1" hidden>
      <span class="feedback-sent-icon" aria-hidden="true">${CHECK_ICON}</span>
      <h3>You're on the list</h3>
      <p>We'll email you when Subsola maps it, and only then.</p>
    </section>
    ${PRIVACY_NOTE}
  </section>`;

type StatusKind = 'sending' | 'error';

const showStatus = (status: HTMLElement, kind: StatusKind, text: string) => {
  status.hidden = false;
  status.dataset.kind = kind;
  status.setAttribute('role', kind === 'error' ? 'alert' : 'status');
  status.innerHTML =
    kind === 'error'
      ? `<span class="feedback-status-icon" aria-hidden="true">${ALERT_ICON}</span><div><strong>Not sent</strong><p>${escapeHtml(text)}</p></div>`
      : `<p>${escapeHtml(text)}</p>`;
};

const markProblems = (form: HTMLFormElement, problems: LeadProblems) => {
  form.querySelectorAll('[name]').forEach((field) => field.removeAttribute('aria-invalid'));
  const named = Object.keys(problems)
    .map((name) => form.querySelector<HTMLElement>(`[name="${name}"]`))
    .filter((field): field is HTMLElement => field !== null);
  for (const field of named) field.setAttribute('aria-invalid', 'true');
  return named[0] ?? null;
};

export interface LeadFormOptions {
  siteKey: string | undefined;
  send: LeadSender;
  /** The parts of the request the reader doesn't type: the address and city, or the kind of miss. */
  context: () => Record<string, string | undefined>;
  onSent: (lead: Lead) => void;
  /** The hosted service said it isn't there; the page stops offering its forms. */
  onUnavailable: () => void;
}

/** Wires up a form `pdfBox` or `waitlistSection` drew inside `root`. */
export const mountLeadForm = (root: HTMLElement, options: LeadFormOptions) => {
  const form = root.querySelector<HTMLFormElement>('form[data-lead]');
  if (!form) return;
  const status = form.querySelector<HTMLElement>('[data-lead-status]')!;
  const check = form.querySelector<HTMLElement>('[data-lead-check]')!;
  const submit = form.querySelector<HTMLButtonElement>('button[type="submit"]')!;
  const sent = root.querySelector<HTMLElement>('[data-lead-sent]')!;
  let token = '';
  let widget: string | null = null;
  let turnstile: Turnstile | null = null;

  if (!options.siteKey) {
    showStatus(status, 'error', 'Requests are not set up on this copy of Subsola.');
    submit.disabled = true;
    return;
  }
  const siteKey = options.siteKey;
  loadTurnstile()
    .then((loaded) => {
      turnstile = loaded;
      widget = loaded.render(check, {
        sitekey: siteKey,
        size: 'flexible',
        callback: (value) => {
          token = value;
        },
        'expired-callback': () => {
          token = '';
        },
        'error-callback': (code) => {
          console.warn('[subsola] lead form check failed', code);
          token = '';
          return true;
        },
      });
    })
    .catch((error: unknown) => {
      console.error('[subsola] lead form check failed to load', error);
      showStatus(
        status,
        'error',
        "The spam check didn't load. Check your connection and try again.",
      );
    });

  form.addEventListener('submit', (event) => {
    event.preventDefault();
    if (submit.disabled) return;
    const typed = Object.fromEntries(
      Array.from(form.querySelectorAll<HTMLInputElement | HTMLSelectElement>('[name]'), (field) => [
        field.name,
        field.value,
      ]),
    );
    const checked = checkLead({ ...typed, ...options.context(), kind: form.dataset.lead });
    if (!checked.ok) {
      const first = markProblems(form, checked.problems);
      showStatus(status, 'error', Object.values(checked.problems).join(' '));
      first?.focus();
      return;
    }
    markProblems(form, {});
    if (!token) {
      showStatus(status, 'error', "The spam check hasn't finished. Try again in a moment.");
      return;
    }
    submit.disabled = true;
    showStatus(status, 'sending', 'Sending…');
    options
      .send(checked.lead, token)
      .then(() => {
        form.reset();
        status.hidden = true;
        form.hidden = true;
        sent.hidden = false;
        sent.focus();
        options.onSent(checked.lead);
      })
      .catch((error: unknown) => {
        if (error instanceof BizUnavailableError) {
          form.hidden = true;
          showStatus(status, 'error', 'This is not available right now. Try again later.');
          form.before(status);
          options.onUnavailable();
          return;
        }
        const reason =
          error instanceof Error ? error.message : "Couldn't send it. Try again in a moment.";
        showStatus(status, 'error', `${reason} What you typed is still here.`);
        status.focus();
        console.info('[subsola] lead not sent', error);
      })
      .finally(() => {
        // A Turnstile token works once; the next send needs a fresh one.
        token = '';
        if (turnstile && widget) turnstile.reset(widget);
        submit.disabled = false;
      });
  });
};

/**
 * The block plan /og/street draws for a shared link (functions/og/street.ts), shown where the map
 * would be when the browser can't draw it. Five decimals, like share links, so it hits the cache.
 */
export const streetPictureUrl = (lngLat: [number, number], addressLine: string) =>
  `/og/street?at=${lngLat[1].toFixed(5)},${lngLat[0].toFixed(5)}&q=${encodeURIComponent(addressLine)}`;
