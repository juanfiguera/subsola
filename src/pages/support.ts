import { CONTACT_LINK, SITE_NAME } from '../site';
import { page } from './shell';

/**
 * subsola.com/support: where to go for help with the map or the MCP server. Directories that list
 * the MCP server (ChatGPT's among them) ask for a support page, and it's a plain index of the
 * ways to reach a person and the pages that answer most questions.
 */

const point = (title: string, text: string) => `<h3 class="faq-q">${title}</h3>
        <p>${text}</p>`;

export const supportPage = (stylesheet: string) =>
  page({
    head: {
      title: `Support | ${SITE_NAME}`,
      description: `How to get help with ${SITE_NAME}: email, the feedback form, the FAQ and the setup guide for AI assistants.`,
      path: '/support',
      stylesheet,
    },
    intro: {
      label: 'Support',
      title: 'Contact and support',
      lede: `Ask a question, report a mistake or get ${SITE_NAME} working with your AI assistant.`,
    },
    body: `
      <section class="block" aria-labelledby="contact">
        <h2 id="contact">Contact</h2>
        ${point('Email', `Write to ${CONTACT_LINK} with a question, a problem, a correction or a data source to add.`)}
        ${point('Feedback form', 'Spotted a wrong line or a missing street? The <a href="/?sel=feedback">feedback form</a> on the map sends the page you were on with your note, so it’s the quickest way to point at a spot.')}
      </section>
      <section class="block" aria-labelledby="answers">
        <h2 id="answers">Find an answer</h2>
        ${point('Common questions', 'The <a href="/faq">FAQ</a> covers how accurate the map is, how up to date it is, which cities are covered and what to do about a mistake.')}
        ${point('AI assistants', 'The <a href="/mcp">MCP page</a> shows how to add Subsola to Claude, ChatGPT and other assistants, what each tool answers and what to do when a connection fails.')}
        ${point('Where the data comes from', 'The <a href="/credits">data credits page</a> lists every source city by city. The <a href="/about">about page</a> explains how the map is built.')}
      </section>
      <section class="block warn" aria-labelledby="digging">
        <h2 id="digging">Before you dig, call 811</h2>
        <p>${SITE_NAME} is research, not a utility locate. Before any digging, call 811 or your local one-call center. It’s free, the law requires it, and the utilities send someone to mark their lines on the ground.</p>
      </section>`,
  });
