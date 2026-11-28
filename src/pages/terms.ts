import { LIMITS } from '../../server/mcp/limit';
import { CONTACT_LINK, OPERATOR, REPO_URL, SITE_NAME } from '../site';
import { page } from './shell';

/**
 * subsola.com/terms: the terms of use for the map, the pages and the MCP server, in plain words.
 * The limits quoted come from server/mcp/limit.ts, so they can't drift from what's enforced.
 * Change this page when the service, its limits or its data sources change, and update the date.
 */

const UPDATED = '2026-11-28';

const perVisitor = (name: string) => LIMITS.find((limit) => limit.name === name)!.max;

const section = (id: string, title: string, items: string[]) => `
      <section class="block" aria-labelledby="${id}">
        <h2 id="${id}">${title}</h2>
        <ul class="plain-list">${items.map((item) => `<li>${item}</li>`).join('')}</ul>
      </section>`;

export const termsPage = (stylesheet: string) =>
  page({
    head: {
      title: `Terms | ${SITE_NAME}`,
      description: `The terms for using ${SITE_NAME}: the map, its pages and the MCP server for AI assistants.`,
      path: '/terms',
      stylesheet,
    },
    intro: {
      label: 'Terms',
      title: `Terms of use`,
      lede: `${SITE_NAME} is free to use, with no account. These terms cover the map, its pages and the MCP server for AI assistants. By using any of them, you agree to them.`,
      after: `<p class="intro-note">${SITE_NAME} is run by ${OPERATOR}. Last updated ${UPDATED}.</p>`,
    },
    body: `${section('research', 'Research, not a utility locate', [
      `${SITE_NAME} shows what public records say is under the street. That isn't always what's in the ground: records can be incomplete, out of date or wrong, many utilities don't publish where their lines are, and positions and depths are often estimated from standards rather than measured.`,
      `Don't rely on ${SITE_NAME} to decide where it's safe to dig. Before any digging, call 811 or your local one-call center, which is free and required by law, so the utilities can mark their lines on the ground.`,
      `Answers from the MCP server are the same public-records evidence, and the same limits apply to them, whatever an AI assistant says about them.`,
    ])}
      ${section('as-is', 'No warranty', [
        `${SITE_NAME} is provided as is and as available, without warranties of any kind, including accuracy, completeness, fitness for a particular purpose or uninterrupted service.`,
        `To the extent the law allows, ${OPERATOR} isn't liable for any damage, injury, loss or cost that comes from using ${SITE_NAME} or relying on what it shows, including damage to utility lines or property.`,
      ])}
      ${section('use', 'Using the service', [
        `You can use ${SITE_NAME} for any lawful purpose, including commercial work such as site research and due diligence.`,
        `The MCP server answers up to ${perVisitor('visitor-minute')} questions a minute and ${perVisitor('visitor-day')} a day from each connection. Don't get around these limits, or overload the service or the city services it relies on, for example by scraping the map or looping requests.`,
        `Don't use ${SITE_NAME} to harass anyone or to break the law.`,
      ])}
      ${section('data', 'The data and the code', [
        `The records come from cities, counties and utilities, each under its own license. The <a href="/credits">data credits page</a> lists every source and its terms; reusing the data means following them.`,
        `${SITE_NAME}'s code is open source under the AGPL, on <a href="${REPO_URL}" target="_blank" rel="noopener">GitHub</a>.`,
        `What ${SITE_NAME} keeps about you is described on the <a href="/privacy">privacy page</a>.`,
      ])}
      ${section('changes', 'Changes', [
        `${SITE_NAME} can change, add or remove features, cities and sources, or stop, at any time.`,
        `These terms can change too. The date above says when they last did, and using ${SITE_NAME} after a change means accepting the new terms.`,
      ])}
      <section class="block" aria-labelledby="contact">
        <h2 id="contact">Questions</h2>
        <p>Email ${OPERATOR} at ${CONTACT_LINK}, or see <a href="/support">getting help</a>.</p>
      </section>`,
  });
