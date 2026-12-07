import { describe, expect, it, vi } from 'vitest';
import { BizUnavailableError, checkLead, createLeadSender, type Lead } from './leads';

const pdf = {
  kind: 'pdf',
  email: ' pat@acme-pipe.com ',
  role: 'sue-survey',
  company: '',
  place: '25-87 37 STREET, Astoria',
  city: 'nyc',
  page: '/?q=25-87%2037th%20St',
};

const waitlist = {
  kind: 'waitlist',
  email: 'sam@example.org',
  role: 'plumber',
  place: 'Boston, MA',
  reason: 'other-state',
};

describe('checkLead', () => {
  it('takes a block PDF request and tidies what was typed', () => {
    const result = checkLead(pdf);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.lead).toMatchObject({
      kind: 'pdf',
      email: 'pat@acme-pipe.com',
      role: 'sue-survey',
    });
  });

  it('takes a waitlist request', () => {
    expect(checkLead(waitlist).ok).toBe(true);
  });

  it('names each field to fix', () => {
    const result = checkLead({ ...pdf, email: 'not an email', role: '' });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(Object.keys(result.problems).sort()).toEqual(['email', 'role']);
  });

  it('turns away a role, reason or city that is not on the list', () => {
    expect(checkLead({ ...pdf, role: 'admin' }).ok).toBe(false);
    expect(checkLead({ ...pdf, city: 'sf' }).ok).toBe(false);
    expect(checkLead({ ...waitlist, reason: 'no-records' }).ok).toBe(false);
  });

  it('strips control characters', () => {
    const result = checkLead({ ...pdf, company: 'Acme\u0000 Pipe' });
    expect(result.ok && result.lead.company).toBe('Acme Pipe');
  });
});

describe('createLeadSender', () => {
  const lead = (checkLead(pdf) as { ok: true; lead: Lead }).lead;

  it('posts to the endpoint for its kind, without the kind, with the token', async () => {
    const send = vi.fn<typeof fetch>(async () => new Response('{"ok":true}', { status: 202 }));
    await createLeadSender(send)(lead, 'token-1');
    const [url, init] = send.mock.calls[0]!;
    expect(url).toBe('/api/biz/v1/pdf-requests');
    expect(init?.method).toBe('POST');
    expect(JSON.parse(String(init?.body))).toEqual({
      email: 'pat@acme-pipe.com',
      role: 'sue-survey',
      company: '',
      place: '25-87 37 STREET, Astoria',
      city: 'nyc',
      page: '/?q=25-87%2037th%20St',
      turnstile: 'token-1',
    });

    const waitlisted = (checkLead(waitlist) as { ok: true; lead: Lead }).lead;
    await createLeadSender(send)(waitlisted, 't');
    expect(send.mock.calls[1]![0]).toBe('/api/biz/v1/waitlist');
  });

  it("throws with the service's own words when it says no", async () => {
    const send = vi.fn<typeof fetch>(
      async () =>
        new Response('{"error":"rate_limited","message":"Too many requests. Try later."}', {
          status: 429,
        }),
    );
    await expect(createLeadSender(send)(lead, 't')).rejects.toThrow('Too many requests');
  });

  it('tells an absent service apart, so the page can stop offering it', async () => {
    const unavailable = vi.fn<typeof fetch>(
      async () => new Response('{"error":"biz_unavailable"}', { status: 503 }),
    );
    await expect(createLeadSender(unavailable)(lead, 't')).rejects.toBeInstanceOf(
      BizUnavailableError,
    );
    const missing = vi.fn<typeof fetch>(async () => new Response('Not found', { status: 404 }));
    await expect(createLeadSender(missing)(lead, 't')).rejects.toBeInstanceOf(BizUnavailableError);
  });

  it('says what the server answered when the body is not JSON', async () => {
    const send = vi.fn<typeof fetch>(async () => new Response('Bad gateway', { status: 502 }));
    await expect(createLeadSender(send)(lead, 't')).rejects.toThrow('answered 502');
  });
});
