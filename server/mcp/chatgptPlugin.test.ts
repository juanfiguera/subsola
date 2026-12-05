import { existsSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import pluginText from '../../chatgpt-plugin/plugin.json?raw';
import mcpText from '../../chatgpt-plugin/mcp.json?raw';
import { pageFiles } from '../../src/pages/build';
import { TOOLS } from './tools';

/**
 * chatgpt-plugin/ is the package submitted to ChatGPT's plugin directory (docs/mcp.md). OpenAI's
 * scan rejects a package over its limits or pointing at a missing file, so the limits from its
 * submission guide (read 2026-11-28) are checked here, before an upload finds them.
 */
interface Plugin {
  name: string;
  keywords: string[];
  extensions: {
    'com.openai': {
      interface: Record<string, string> & { defaultPrompt: string[]; capabilities: string[] };
      onboardingSkill: string;
      review: {
        test_cases: {
          positive: { prompt: string; tools_triggered: string; expected_behavior: string }[];
          negative: { prompt: string }[];
        };
      };
    };
  };
}

const plugin = JSON.parse(pluginText) as Plugin;
const openai = plugin.extensions['com.openai'];
const listing = openai.interface;
const inPlugin = (path: string) => new URL(`../../chatgpt-plugin/${path}`, import.meta.url);

describe('the ChatGPT plugin package', () => {
  it('stays within the directory limits', () => {
    expect(plugin.name).toMatch(/^[a-z0-9]+(-[a-z0-9]+)*$/);
    expect(listing.displayName!.length).toBeLessThanOrEqual(30);
    expect(listing.shortDescription!.length).toBeLessThanOrEqual(30);
    expect(listing.longDescription!.length).toBeLessThanOrEqual(4000);
    expect(listing.developerName!.length).toBeLessThanOrEqual(80);
    expect(listing.defaultPrompt.length).toBeLessThanOrEqual(3);
    for (const prompt of listing.defaultPrompt) expect(prompt.length).toBeLessThanOrEqual(128);
    expect(plugin.keywords.length).toBeLessThanOrEqual(25);
    expect(pluginText).not.toContain(String.fromCharCode(0x2014));
  });

  it('points at files in the package and pages the site builds', () => {
    for (const path of [listing.composerIcon!, listing.logo!, openai.onboardingSkill])
      expect(existsSync(inPlugin(path))).toBe(true);
    const pages = pageFiles('assets/pages.css', {});
    for (const key of ['supportURL', 'privacyPolicyURL', 'termsOfServiceURL']) {
      const path = new URL(listing[key]!).pathname.slice(1);
      expect(pages[`${path}.html`], key).toBeDefined();
    }
  });

  it('has the review cases the first review asks for, naming real tools', () => {
    const { positive, negative } = openai.review.test_cases;
    expect(positive).toHaveLength(5);
    expect(negative).toHaveLength(3);
    const names = TOOLS.map((tool) => tool.name);
    // The directory's validator takes one tool name as a string, not a list.
    for (const testCase of positive) expect(names).toContain(testCase.tools_triggered);
  });

  // The directory asks every server to declare its auth, even a public one.
  it('connects to the one public server, with no headers or sign-in', () => {
    const servers = Object.values(
      (JSON.parse(mcpText) as { mcpServers: Record<string, Record<string, unknown>> }).mcpServers,
    );
    expect(servers).toEqual([
      {
        type: 'streamable-http',
        url: 'https://subsola.com/mcp',
        extensions: { 'com.openai': { auth: { type: 'none' } } },
      },
    ]);
  });
});
