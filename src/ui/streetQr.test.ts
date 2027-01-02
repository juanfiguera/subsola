import { describe, expect, it } from 'vitest';
import { streetLink, streetQr } from './streetQr';

describe('the report QR code', () => {
  it('links to the street by address alone', () => {
    expect(
      streetLink(
        'https://subsola.com/?q=33%20Union%20Square%20West&cam=40.73,-73.99,18,60,10&sel=utility:gas&since=2020',
      ),
    ).toBe('https://subsola.com/?q=33%20Union%20Square%20West');
  });

  it('draws a code that links to the street', () => {
    const html = streetQr('https://subsola.com/?q=1560%20Broadway&cam=1,2,3,4,5');
    expect(html).toContain('href="https://subsola.com/?q=1560%20Broadway"');
    expect(html).toContain('<svg role="img" aria-label="QR code"');
    expect(html).toContain('Scan to open this street in Subsola.');
  });

  it('draws nothing without an address', () => {
    expect(streetQr('https://subsola.com/')).toBe('');
  });
});
