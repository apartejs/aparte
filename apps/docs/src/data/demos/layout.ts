/**
 * The Layout group's variants: the shell around a chat, its header and sidebar, the list of
 * conversations, the split. See ./types.ts for how a demo is read.
 */
import type { DemoEntry } from './types';

/** The sidebar's four regions, with a list the script fills. */
const SIDEBAR_BODY = `
    <div class="aparte-sidebar__header">
      <span class="aparte-sidebar__brand">aparté</span>
      <button class="aparte-btn aparte-btn--icon aparte-btn--sm" type="button" aria-label="New chat">
        <aparte-icon name="edit"></aparte-icon>
      </button>
    </div>
    <div class="aparte-sidebar__search aparte-field-group">
      <input class="aparte-field aparte-field--sm" type="search" placeholder="Search conversations" data-aparte-sidebar-search>
    </div>
    <div class="aparte-sidebar__body">
      <aparte-conversation-list active-id="c1"></aparte-conversation-list>
    </div>
    <div class="aparte-sidebar__footer">
      <span class="aparte-avatar aparte-avatar--sm">P</span> Paul
    </div>`;

/** Conversations from today back to last month, one pinned. */
const FILL_LIST = `
  const day = 864e5;
  document.querySelector('aparte-conversation-list').conversations = [
    { id: 'c0', title: 'Release checklist', updatedAt: Date.now() - 3 * day, pinnedAt: Date.now() },
    { id: 'c1', title: 'Deploy checklist', updatedAt: Date.now() },
    { id: 'c2', title: 'Rename the segment types', updatedAt: Date.now() - day },
    { id: 'c3', title: 'Tokens, not selectors', updatedAt: Date.now() - 4 * day },
    { id: 'c4', title: 'The first release', updatedAt: Date.now() - 20 * day },
  ];`;

export const LAYOUT_DEMOS: DemoEntry[] = [
    // ── Header ────────────────────────────────────────────────────────────────
    {
        id: 'app-header',
        title: 'The bar above the chat',
        html: `<!-- The toggle opens a sidebar from anywhere on the page; it shows under 48rem, or while the sidebar is closed. -->
<header class="aparte-app-header">
  <button class="aparte-btn aparte-btn--icon aparte-app-header__toggle" type="button" aria-label="Toggle the sidebar" data-aparte-sidebar-toggle><aparte-icon name="menu"></aparte-icon></button>
  <span class="aparte-app-header__title">Deploy checklist</span>
  <div class="aparte-app-header__actions">
    <span class="aparte-tag">Large</span>
    <button class="aparte-btn aparte-btn--sm aparte-btn--ghost" type="button">Share</button>
  </div>
</header>`,
    },

    // ── Sidebar ───────────────────────────────────────────────────────────────
    {
        id: 'sidebar',
        title: 'The column beside the chat',
        html: `<!-- breakpoint="none": a column at any width. Type in the search field to filter the list. -->
<aparte-sidebar breakpoint="none" style="height: 24rem">${SIDEBAR_BODY}
</aparte-sidebar>

<script>${FILL_LIST}
</script>`,
    },
    {
        id: 'sidebar-drawer',
        title: 'The sidebar as a drawer',
        html: `<!-- Under its breakpoint the sidebar slides over the page. A breakpoint wider than this
     frame keeps it a drawer here: press the button, then Escape or the scrim to close it. -->
<div style="height: 24rem">
  <button class="aparte-btn aparte-btn--surface" type="button" data-aparte-sidebar-toggle>
    <aparte-icon name="menu"></aparte-icon> Conversations
  </button>
  <aparte-sidebar breakpoint="200rem" collapsed>${SIDEBAR_BODY}
  </aparte-sidebar>
</div>

<script>${FILL_LIST}
</script>`,
    },

    // ── Conversation list ─────────────────────────────────────────────────────
    {
        id: 'conversation-list',
        title: 'Conversations grouped by date',
        html: `<!-- It stores nothing: you assign the conversations, it renders the rows and tells you what was picked. -->
<aparte-conversation-list active-id="c1" style="max-width: 20rem"></aparte-conversation-list>

<script>${FILL_LIST}
</script>`,
    },
    {
        id: 'conversation-list-status',
        title: 'Conversations that answer, or wait for you',
        html: `<!-- With a conversation controller this is set for you, from the turn's own events. -->
<aparte-conversation-list active-id="c1" style="max-width: 20rem"></aparte-conversation-list>

<script>${FILL_LIST}
  const list = document.querySelector('aparte-conversation-list');
  // An AI is answering in the open conversation: its title shimmers.
  list.setConversationStatus('c1', 'running');
  // A run paused on a question for you, in a conversation you left: a mark beside it.
  list.setConversationStatus('c2', 'waiting');
</script>`,
    },
    {
        id: 'conversation-list-loading',
        title: 'The list while the conversations load',
        html: `<!-- loading until your store answers: a list that is not there yet is not an empty list. -->
<aparte-conversation-list loading style="max-width: 20rem"></aparte-conversation-list>`,
    },

    // ── Views ─────────────────────────────────────────────────────────────────
    {
        id: 'views-beside',
        title: 'Tabs beside a chat: a note, a page and a terminal',
        plugins: ['terminal'],
        html: `<!-- Nothing opens by itself in your app: here a note is open, so there is something to see. -->
<div class="aparte-app-header">
  <span class="aparte-app-header__title">Field notes</span>
  <div class="aparte-app-header__actions">
    <button class="aparte-btn aparte-btn--sm aparte-btn--surface" type="button" data-aparte-views-toggle>Views</button>
  </div>
</div>
<aparte-split position="38" breakpoint="30rem" style="height: 24rem">
  <aparte-chat>
    <aparte-chat-viewport>
      <aparte-chat-bubble message-id="u1" data-role="user" content="Where can I write this down?"></aparte-chat-bubble>
      <aparte-chat-bubble message-id="a1" data-role="assistant" name="Assistant" content="In a note, beside us. Open as many as you like."></aparte-chat-bubble>
    </aparte-chat-viewport>
  </aparte-chat>
  <aparte-views></aparte-views>
</aparte-split>

<script>
  const views = document.querySelector('aparte-views');

  // A kind is a name, an icon, and what fills the box of each one opened.
  views.registerView({
    id: 'note', label: 'Note', icon: 'edit',
    mount(host, view) {
      const field = document.createElement('textarea');
      field.setAttribute('aria-label', view.title);
      field.style.cssText = 'border: 0; padding: 1rem; resize: none; font: inherit; color: inherit; background: none';
      field.value = view.data ?? '';
      host.append(field);
      return { update() {}, destroy: () => field.remove(), focus: () => field.focus() };
    },
  });
  views.registerView({
    id: 'page', label: 'Browser', icon: 'maximize', unique: true,
    mount(host, view) {
      const browser = document.createElement('aparte-browser');
      browser.resolve = () => ({ title: 'Preview', srcdoc: '<!doctype html><style>:root { color-scheme: light dark; font: 16px/1.5 system-ui; padding: 1.5rem }</style><h1>It runs.</h1>' });
      browser.addEventListener('aparte-browser-navigate', (event) => view.update({ label: event.detail.title }));
      host.append(browser);
      browser.url = 'http://localhost:5173/';
      return { update() {}, destroy: () => browser.remove() };
    },
  });
  views.registerView({
    id: 'terminal', label: 'Terminal', icon: 'terminal',
    mount(host) {
      const shell = document.createElement('aparte-shell');
      shell.cwd = '~/notes';
      // Yours sends the line to a real shell.
      shell.run = (line, { write }) => { write(line + ': this page runs no command.'); return { exitCode: 127 }; };
      host.append(shell);
      return { update() {}, destroy: () => shell.remove(), focus: () => shell.focus() };
    },
  });

  views.open('note', { data: 'The ferry leaves at 9:40, not 9:15.' });
</script>`,
    },
    {
        id: 'browser-page',
        title: 'A page of yours, shown beside the chat',
        html: `<aparte-browser style="height: 22rem"></aparte-browser>

<script>
  const browser = document.querySelector('aparte-browser');

  // Yours asks the server that builds the page, or shows the address of one that runs.
  browser.resolve = (url) => new URL(url).port === '5173'
    ? {
        title: 'Tides',
        srcdoc: '<!doctype html><style>:root { color-scheme: light dark; font: 16px/1.5 system-ui; padding: 2rem } button { font: inherit; padding: .4rem .9rem }</style>'
          + '<h1>High water at 14:20</h1><p>Seen <b>0</b> times.</p><button onclick="document.querySelector(\\'b\\').textContent++">Seen</button>',
      }
    : { refused: 'Nothing answers at ' + new URL(url).host + '.' };
  browser.url = 'localhost:5173';
</script>`,
    },

    // ── Split ─────────────────────────────────────────────────────────────────
    {
        id: 'split-vertical',
        title: 'A split stacked top to bottom',
        html: `<!-- orientation="vertical": the chat above, the pane below, the seam dragged up and down. -->
<aparte-split orientation="vertical" position="62" breakpoint="none" style="height: 24rem">
  <aparte-chat>
    <aparte-chat-viewport>
      <aparte-chat-bubble message-id="u1" data-role="user" content="Run the tests."></aparte-chat-bubble>
      <aparte-chat-bubble message-id="a1" data-role="assistant" name="Assistant" content="Running them now; the output is in the pane below."></aparte-chat-bubble>
    </aparte-chat-viewport>
  </aparte-chat>
  <section class="aparte-split__pane">
    <!-- The pane is yours: here, a plain log. -->
    <pre tabindex="0" aria-label="Test output" style="margin: 0; padding: 1.25rem; font: 13px/1.6 var(--aparte-code-font-family)">✓ build
✓ unit tests
✓ browser tests</pre>
  </section>
</aparte-split>`,
    },

    // ── Launcher ──────────────────────────────────────────────────────────────
    {
        id: 'launcher',
        title: 'A chat in a corner of the page',
        html: `<!-- In a page it floats over the window; here, over this frame. Press the button, then ⤢ to enlarge
     the card, and the button, Escape or ✕ to close. The header is the launcher's: who answers, and how fast. -->
<div style="height: 32rem"></div>
<aparte-launcher label="Help" heading="Kilnhouse support" subheading="Usually answers in a minute" maximizable
  breakpoint="none" style="--aparte-launcher-height: 26rem">
  <aparte-chat id="help">
    <aparte-chat-viewport>
      <aparte-chat-bubble message-id="hello" data-role="assistant" name="Assistant"
        content="Hi! I can track an order, change a delivery address or start a return."></aparte-chat-bubble>
    </aparte-chat-viewport>
    <aparte-composer placeholder="Ask about your order…">
      <aparte-suggestions suggestions='["Where is my order?", "Change my address", "Start a return"]'></aparte-suggestions>
      <div class="aparte-composer-shell">
        <div class="aparte-composer-row">
          <aparte-composer-input></aparte-composer-input>
          <aparte-composer-send></aparte-composer-send>
        </div>
      </div>
    </aparte-composer>
  </aparte-chat>
</aparte-launcher>

<script>
  // The chat inside is an ordinary <aparte-chat>: here a script answers it; in a page, AparteClient.
  const chat = document.getElementById('help');
  let n = 0;
  chat.addEventListener('aparte-send', (event) => {
    // The greeting is already a message, so the starters go with the first question.
    chat.querySelector('aparte-suggestions').hidden = true;
    chat.viewport.appendMessage({ id: 'u' + ++n, role: 'user', content: event.detail.content, timestamp: Date.now() });
    chat.viewport.appendMessage({ id: 'a' + ++n, role: 'assistant', content: 'Your order left the warehouse this morning.', timestamp: Date.now() });
  });
</script>`,
    },
    {
        id: 'launcher-sheet',
        title: 'The launcher as a sheet on a phone',
        html: `<!-- Under its breakpoint the open chat fills the window under its header, whose ✕ closes it.
     A breakpoint wider than this frame keeps it a sheet here. -->
<div style="height: 30rem"></div>
<aparte-launcher open breakpoint="200rem">
  <aparte-chat>
    <aparte-chat-viewport>
      <aparte-chat-bubble message-id="u1" data-role="user" content="Can I change my delivery address?"></aparte-chat-bubble>
      <aparte-chat-bubble message-id="a1" data-role="assistant" name="Assistant" content="Yes, until the parcel ships. Which address should it go to?"></aparte-chat-bubble>
    </aparte-chat-viewport>
    <aparte-composer placeholder="Type the new address…">
      <div class="aparte-composer-shell">
        <div class="aparte-composer-row">
          <aparte-composer-input></aparte-composer-input>
          <aparte-composer-send></aparte-composer-send>
        </div>
      </div>
    </aparte-composer>
  </aparte-chat>
</aparte-launcher>`,
    },
];
