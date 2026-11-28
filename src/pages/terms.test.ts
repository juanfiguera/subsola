import { describe, expect, it } from 'vitest';
import { LIMITS } from '../../server/mcp/limit';
import { CONTACT_EMAIL, OPERATOR } from '../site';
import { pageFiles } from './build';
import { supportPage } from './support';
import { termsPage } from './terms';

describe('terms page', () => {
  const html = termsPage('assets/pages.css');

  it('is built beside the other pages, at /terms', () => {
    expect(pageFiles('assets/pages.css', {})['terms.html']).toBe(html);
    expect(html).toContain('<link rel="canonical" href="https://subsola.com/terms" />');
  });

  it('says it is research, not a locate, and to call before any digging', () => {
    expect(html).toContain('Research, not a utility locate');
    expect(html).toContain('Before any digging, call 811');
    expect(html).toContain(OPERATOR);
  });

  it('quotes the limits the server enforces', () => {
    for (const name of ['visitor-minute', 'visitor-day'])
      expect(html).toContain(`${LIMITS.find((limit) => limit.name === name)!.max}`);
  });

  it('uses no em dashes', () => {
    expect(html).not.toContain(String.fromCharCode(0x2014));
  });
});

describe('support page', () => {
  const html = supportPage('assets/pages.css');

  it('is built at /support and points to a person, the form and the guides', () => {
    expect(pageFiles('assets/pages.css', {})['support.html']).toBe(html);
    expect(html).toContain('<link rel="canonical" href="https://subsola.com/support" />');
    expect(html).toContain(`mailto:${CONTACT_EMAIL}`);
    for (const href of ['/?sel=feedback', '/faq', '/mcp', '/credits'])
      expect(html).toContain(`href="${href}"`);
    expect(html).not.toContain(String.fromCharCode(0x2014));
  });
});
