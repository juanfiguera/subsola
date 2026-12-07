import { z } from 'zod';

/**
 * The two forms that reach subsola.com's hosted service (docs/biz-api.md): "Email me the block
 * PDF" under a New York City lot report, and "Get notified" under a search outside the covered
 * cities. The page checks a request here to point at the field to fix; the hosted service checks
 * again with its own copy of these rules, since nothing from a browser is trusted.
 */

export const LEAD_ROLES = [
  'engineer',
  'sue-survey',
  'contractor',
  'plumber',
  'driller',
  'utility',
  'city-agency',
  'resident',
  'other',
] as const;
export type LeadRole = (typeof LEAD_ROLES)[number];

export const ROLE_LABELS: Record<LeadRole, string> = {
  engineer: 'Engineer',
  'sue-survey': 'SUE or survey',
  contractor: 'Contractor',
  plumber: 'Plumber',
  driller: 'Driller',
  utility: 'Utility',
  'city-agency': 'City agency',
  resident: 'Resident',
  other: 'Other',
};

export const WAITLIST_REASONS = ['not-found', 'other-state', 'unknown-place'] as const;
export type WaitlistReason = (typeof WAITLIST_REASONS)[number];

export const EMAIL_MAX = 200;
export const COMPANY_MAX = 120;
export const PLACE_MAX = 300;
const PAGE_MAX = 500;

// Control characters other than tab and newline; nothing a person types.
// eslint-disable-next-line no-control-regex -- matching control characters is the point
const CONTROL = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g;
const cleaned = (max: number) =>
  z
    .string()
    .transform((value) => value.replace(CONTROL, '').trim())
    .pipe(z.string().max(max));

const email = z
  .string()
  .transform((value) => value.replace(CONTROL, '').trim())
  .pipe(z.email().max(EMAIL_MAX));

export const pdfRequestSchema = z.object({
  kind: z.literal('pdf'),
  email,
  role: z.enum(LEAD_ROLES),
  company: cleaned(COMPANY_MAX).optional(),
  /** The address on the report, as the city's geocoder labels it; the block is found from it. */
  place: cleaned(PLACE_MAX).pipe(z.string().min(1)),
  /** Block PDFs cover New York City only for now. */
  city: z.literal('nyc'),
  /** The map link at the time, so the PDF's link opens the same view. */
  page: cleaned(PAGE_MAX).optional(),
});

export const waitlistSchema = z.object({
  kind: z.literal('waitlist'),
  email,
  role: z.enum(LEAD_ROLES),
  company: cleaned(COMPANY_MAX).optional(),
  /** The place they searched, as they typed it or corrected it. */
  place: cleaned(PLACE_MAX).pipe(z.string().min(1)),
  reason: z.enum(WAITLIST_REASONS),
});

export const leadSchema = z.discriminatedUnion('kind', [pdfRequestSchema, waitlistSchema]);
export type Lead = z.infer<typeof leadSchema>;

/** What to tell the reader about each field that doesn't pass, keyed by the field's name. */
export type LeadProblems = Partial<Record<'email' | 'role' | 'place' | 'company', string>>;

const PROBLEM_TEXT: Required<LeadProblems> = {
  email: 'Enter a work email, like name@company.com.',
  role: 'Pick the role closest to yours.',
  place: 'Say which place you mean.',
  company: `Keep the company name under ${COMPANY_MAX} characters.`,
};

export const checkLead = (
  input: unknown,
): { ok: true; lead: Lead } | { ok: false; problems: LeadProblems } => {
  const parsed = leadSchema.safeParse(input);
  if (parsed.success) return { ok: true, lead: parsed.data };
  const problems: LeadProblems = {};
  for (const issue of parsed.error.issues) {
    const field = issue.path[0];
    if (typeof field === 'string' && field in PROBLEM_TEXT)
      problems[field as keyof LeadProblems] = PROBLEM_TEXT[field as keyof LeadProblems];
  }
  return { ok: false, problems };
};

export const LEAD_ENDPOINTS: Record<Lead['kind'], string> = {
  pdf: '/api/biz/v1/pdf-requests',
  waitlist: '/api/biz/v1/waitlist',
};

/** The hosted service isn't there: a copy of Subsola without it, or it's down. */
export class BizUnavailableError extends Error {
  constructor() {
    super('This is not available right now.');
    this.name = 'BizUnavailableError';
  }
}

/**
 * Sends a checked request with its Turnstile token, and throws with the service's own words when
 * it isn't taken. The forms are given one of these rather than calling fetch, so tests can stand
 * in for the network.
 */
export type LeadSender = (lead: Lead, turnstile: string) => Promise<void>;

export const createLeadSender =
  (send: typeof fetch): LeadSender =>
  async (lead, turnstile) => {
    // The kind picks the endpoint; the body is the contract's, without it.
    const { kind, ...body } = lead;
    const res = await send(LEAD_ENDPOINTS[kind], {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...body, turnstile }),
    });
    if (res.ok) return;
    const answer = (await res.json().catch(() => ({}))) as { error?: unknown; message?: unknown };
    // 404: no function at all (a plain static host, or `pnpm dev` without BIZ_DEV_URL).
    if (res.status === 404 || answer.error === 'biz_unavailable') throw new BizUnavailableError();
    throw new Error(
      typeof answer.message === 'string'
        ? answer.message
        : `Couldn't send it (the server answered ${res.status}). Try again in a moment.`,
    );
  };
