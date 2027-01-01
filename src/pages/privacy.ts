import { KEEP_SECONDS } from '../../server/mcp/limit';
import { CALL_KEEP_SECONDS } from '../../server/mcp/callLog';
import { CONTACT_LINK, OPERATOR, SITE_NAME } from '../site';
import { page } from './shell';

/**
 * subsola.com/privacy: what the site, the feedback form, analytics and the MCP server keep, in
 * plain words. Every claim here is something the code does: src/analytics.ts, src/errors.ts,
 * src/ui/feedback.ts with server/feedback.ts and migrations/0001_feedback.sql, the block PDF and
 * waitlist forms (src/ui/leadForms.ts, handled by the hosted service docs/biz-api.md describes),
 * and server/mcp (calls.ts and migrations/0003_mcp_calls.sql for its stats).
 * Change this page when any of those change.
 */

const days = (seconds: number) => {
  const count = seconds / 86_400;
  return count === 1 ? 'one day' : `${count} days`;
};

const section = (id: string, title: string, items: string[]) => `
      <section class="block" aria-labelledby="${id}">
        <h2 id="${id}">${title}</h2>
        <ul class="plain-list">${items.map((item) => `<li>${item}</li>`).join('')}</ul>
      </section>`;

export const privacyPage = (stylesheet: string) =>
  page({
    head: {
      title: `Privacy | ${SITE_NAME}`,
      description: `What ${SITE_NAME} keeps about you, and what it never stores: the map, the feedback, block PDF and waitlist forms, analytics and the MCP server.`,
      path: '/privacy',
      stylesheet,
    },
    intro: {
      label: 'Privacy',
      title: `What ${SITE_NAME} keeps`,
      lede: `Very little. There are no accounts, and the addresses you look up are never stored by ${SITE_NAME}, unless you send feedback, which includes the page you were on. Here's all of it, part by part.`,
      after: `<p class="intro-note">${SITE_NAME} is run by ${OPERATOR}, which is responsible for what this page describes.</p>`,
    },
    body: `${section('map', 'The map', [
      'As you type a street address, suggestions come from Subsola’s own list of addresses: your browser downloads a small file of addresses that start the same way and matches them on your device. Only the file’s name, the first three characters you typed (like “233”), reaches Subsola’s file server.',
      'Anything else you type, like a landmark or a corner, is sent to that city’s address lookup (the city on the map and New York, or a city you name) so it can suggest matches.',
      'When you pick an address or press Enter, your browser sends it to that city’s own address lookup (the city or county geocoder) to place it on the map. Those services have their own policies.',
      'Use my location asks your browser for your position once, only when you tap it and only if you allow it. Once you’ve allowed it, opening the map asks your browser again, with no prompt, to start on the street you’re on, unless you came from a link or an address; turn location off for subsola.com in your browser’s settings to stop that. Your browser sends the position to that city’s address lookup to find the nearest address, as a spot picked on the city map is. Subsola doesn’t store it, and analytics hear only the city.',
      'To choose which city the map opens in, Subsola’s server reads the rough area Cloudflare estimates from your internet connection, usually your city. Subsola uses it for that one page load and doesn’t store it. It only picks the city; your street needs Use my location.',
      'Map tiles, aerial photos and city open data load from their publishers’ servers, and the street data from Subsola’s own file server. They see the request like any website does.',
      'A shared link carries the address in the link itself (<code>?q=...</code>). Nobody gets it unless you share the link.',
      'Save image copies the 3D view in your browser. The picture is made on your device and isn’t sent to Subsola.',
      'The map sets no cookies. It keeps two small notes in your browser’s storage: whether you have seen the welcome guide, and how far a page load got, so a load that crashed can be reported on your next visit (stages only, never an address).',
    ])}
      ${section('analytics', 'Analytics and error reports', [
        'Product analytics run on PostHog, set up so it can’t tell who anyone is: nothing is stored on your device, there are no profiles or session recordings, and the project discards IP addresses.',
        'Events say what was done and in which city ("address searched", "report opened"), never the address or the spot you looked at. Page addresses are sent without the part that holds the address.',
        'Errors are reported to Sentry with the same care: addresses are cut from page links and messages before a report leaves your browser, and Sentry is told not to keep IPs or cookies.',
        'Cloudflare, which hosts the site, can count page views with its own Web Analytics, which uses no cookies.',
      ])}
      ${section('feedback', 'The feedback form', [
        'A note you send is stored with the email you give (if any), the page you were on (which can include the address you were looking at), your country as Cloudflare reports it, and the time.',
        'To limit how much one sender can post, your IP address is combined with a secret and hashed. Only the hash is kept, never the IP itself.',
        'Cloudflare Turnstile checks that a person is sending the note. It runs only when you open the form.',
        `Notes go to ${OPERATOR}, which runs ${SITE_NAME}, and nowhere else. They are kept until deleted by hand; to have yours removed, say so in a note.`,
      ])}
      ${section('leads', 'The block PDF and waitlist forms', [
        `These two forms are handled by ${SITE_NAME}’s hosted service, a separate part of subsola.com run by ${OPERATOR}. Copies of ${SITE_NAME} that others run don’t have it.`,
        'When you ask for a block PDF, the service stores your work email, your role, the company if you give it, the address of the report with the map link you were on, the city, whether the email is from a free mail provider, your country as Cloudflare reports it, the time, and whether the PDF was sent. It makes the PDF from the same public records the map shows, keeps a copy with the request, and emails it to you.',
        'When you ask to hear when Subsola reaches your city, the service stores your work email, your role, the company if you give it, the place you name, why the search missed (not found, another state, or a place Subsola doesn’t cover), your country and the time.',
        'As with feedback, your IP address is combined with a secret and hashed to limit how many requests one sender can make. Only the hash is kept. Cloudflare Turnstile checks that a person is sending the form.',
        `Your email is used only for that request: the PDF, or one note when your city is added. ${OPERATOR} gets a copy of each request so a person can follow up if something fails. It is never sold or shared. Analytics hear only that a form was sent, with the role or kind of miss, never your email or the address.`,
        'Requests and PDFs are kept until deleted by hand; to have yours removed, say so in a note or by email.',
      ])}
      ${section('mcp', 'The MCP server for AI assistants', [
        'Addresses asked about through <a href="/mcp">subsola.com/mcp</a> are never stored or logged. As on the map, the address goes to the city’s address lookup to be found.',
        `For each call, the server keeps a stats row: which tool was used, which city the answer was for, how it ended (answered, not found, outside the covered cities, an error), how long it took, the name of the app that connected (such as Claude or Cursor) and the protocol version. When an address is outside the covered cities, the row keeps the city or state Subsola recognized in it (such as "Boston, MA"), never the address.`,
        'Each row also keeps an anonymous requester ID, so repeat use can be counted. It is made by scrambling your IP address with a secret key; the IP itself is never stored, and the ID can’t be turned back into it. The row also keeps the name of the network the call came from (a company or an internet provider, such as "Comcast Cable") and the country, as Cloudflare reports them.',
        `Rows are deleted after ${days(CALL_KEEP_SECONDS)}. They never hold the address you asked about, your IP address, your name or any way to reach you.`,
        'Beyond those rows, the server logs counts and error names only.',
        `To enforce its limits, each connection’s IP address is hashed with a secret, and the hash and a count per minute and per day are kept for ${days(KEEP_SECONDS)}, then deleted.`,
      ])}
      ${section('hosting', 'Hosting', [
        'Subsola runs on Cloudflare, which processes every request and keeps its own logs under <a href="https://www.cloudflare.com/privacypolicy/">Cloudflare’s privacy policy</a>.',
        'Fonts load from Google Fonts.',
      ])}
      <section class="block" aria-labelledby="contact">
        <h2 id="contact">Questions</h2>
        <p>Email ${OPERATOR} at ${CONTACT_LINK}, or use the <a href="/?sel=feedback">feedback form</a> on the map.</p>
      </section>`,
  });
