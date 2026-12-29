import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { describe, expect, it } from 'vitest';

const FONTS = readFileSync(new URL('../public/fonts.js', import.meta.url), 'utf8');
const INDEX = readFileSync(new URL('../index.html', import.meta.url), 'utf8');

interface FakeLink {
  rel: string;
  href: string;
  attributes: Map<string, string>;
  setAttribute: (name: string, value: string) => void;
}

/** Runs public/fonts.js against a head holding the given preloads' hrefs. */
const run = (hrefs: (string | null)[]) => {
  const added: FakeLink[] = [];
  let selector = '';
  const document = {
    querySelectorAll: (query: string) => {
      selector = query;
      return hrefs.map((href) => ({ getAttribute: () => href }));
    },
    createElement: (): FakeLink => {
      const attributes = new Map<string, string>();
      return {
        rel: '',
        href: '',
        attributes,
        setAttribute: (name, value) => attributes.set(name, value),
      };
    },
    head: { appendChild: (link: FakeLink) => added.push(link) },
  };
  runInNewContext(FONTS, { document });
  return { added, selector };
};

describe('the font stylesheet', () => {
  it('becomes a stylesheet that holds the first paint but not the scripts', () => {
    const { added, selector } = run(['https://fonts.example/css', null]);
    expect(selector).toBe('link[rel="preload"][as="style"][data-fonts]');
    expect(added).toHaveLength(1);
    expect(added[0]!.rel).toBe('stylesheet');
    expect(added[0]!.href).toBe('https://fonts.example/css');
    expect(added[0]!.attributes.get('blocking')).toBe('render');
  });

  it('is preloaded in index.html, ahead of the script that applies it, with no blocking link', () => {
    const head = INDEX.slice(0, INDEX.indexOf('</head>')).replace(
      /<noscript>[\s\S]*?<\/noscript>/g,
      '',
    );
    const preload = head.search(
      /<link\s+href="https:\/\/fonts\.googleapis\.com\/css2[^>]*rel="preload"[^>]*data-fonts/,
    );
    expect(preload).toBeGreaterThan(-1);
    expect(head.indexOf('<script src="/fonts.js"></script>')).toBeGreaterThan(preload);
    expect(head).not.toMatch(/fonts\.googleapis\.com\/css2[^>]*rel="stylesheet"/);
  });
});
