import { describe, expect, it } from 'vitest';
import { FOOT_LINKS } from '../site';
import { siteLinks } from './siteLinks';

const hrefs = (html: string) => [...html.matchAll(/href="([^"]+)"/g)].map((match) => match[1]);
const footOrder = FOOT_LINKS.map(({ href }) => href);

describe('the map’s site links', () => {
  it('keep the footer’s order on a wide screen and a phone', () => {
    for (const where of ['corner', 'card'] as const) {
      const shared = hrefs(siteLinks(where)).filter((href) => footOrder.includes(href!));
      expect(shared).toEqual(footOrder.filter((href) => shared.includes(href)));
    }
  });

  it('leave the map out, and keep the corner row short', () => {
    expect(hrefs(siteLinks('card'))).not.toContain('/');
    expect(hrefs(siteLinks('corner'))).toEqual([
      '/mcp',
      '/faq',
      '/about',
      '/support',
      '/privacy',
      '/terms',
    ]);
  });

  it('use the same labels as the footer', () => {
    const html = siteLinks('card');
    for (const { href, label } of FOOT_LINKS.filter(({ href }) => href !== '/'))
      expect(html).toMatch(new RegExp(`href="${href}"[^>]*>${label}</a>`));
  });
});
