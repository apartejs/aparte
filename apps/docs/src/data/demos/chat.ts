/**
 * The Chat group's variants: each one a state of a component, as the markup and script an app
 * writes to reach it. See ./types.ts for how a demo is read.
 */
import type { DemoEntry } from './types';

export const CHAT_DEMOS: DemoEntry[] = [
    // ── Composer ──────────────────────────────────────────────────────────────
    {
        id: 'composer',
        title: 'A composer: the field and its send button',
        html: `<!-- The composer renders nothing of its own: this markup IS the component. The shell
     draws the border, the row keeps the button on the text's bottom edge as it grows. -->
<aparte-composer placeholder="Ask anything…">
  <div class="aparte-composer-shell">
    <div class="aparte-composer-row">
      <aparte-composer-input></aparte-composer-input>
      <aparte-composer-send></aparte-composer-send>
    </div>
  </div>
</aparte-composer>
<p class="aparte-field-hint" aria-live="polite">Type something and press Enter.</p>

<script>
  // Sending clears the field and emits aparte-send; your app takes it from there.
  const hint = document.querySelector('.aparte-field-hint');
  document.querySelector('aparte-composer').addEventListener('aparte-send', (event) => {
    hint.textContent = 'Sent: ' + event.detail.content;
  });
</script>`,
    },
    {
        id: 'composer-attachments',
        title: 'A composer with files attached',
        html: `<aparte-composer placeholder="Ask about these files…">
  <div class="aparte-composer-shell">
    <!-- The pending files, above the field. Hidden while there are none. -->
    <aparte-composer-attachments></aparte-composer-attachments>
    <div class="aparte-composer-row">
      <!-- Opens the file picker, and makes the whole composer a drop target. -->
      <aparte-composer-add-attachment accept="image/*,.pdf,.md"></aparte-composer-add-attachment>
      <aparte-composer-input></aparte-composer-input>
      <aparte-composer-send></aparte-composer-send>
    </div>
  </div>
</aparte-composer>

<script>
  // Two files already picked, standing in for what a reader would choose.
  const composer = document.querySelector('aparte-composer');
  const notes = new File(['# Launch notes'], 'launch-notes.md', { type: 'text/markdown' });
  const canvas = Object.assign(document.createElement('canvas'), { width: 120, height: 80 });
  const paint = canvas.getContext('2d');
  paint.fillStyle = '#b07d33';
  paint.fillRect(0, 0, 120, 80);
  canvas.toBlob((blob) => composer.addAttachments([notes, new File([blob], 'cover.png', { type: 'image/png' })]));
</script>`,
    },
    {
        id: 'composer-toolbar',
        title: 'A composer with a toolbar',
        plugins: ['scenario', 'model-selector'],
        html: `<aparte-composer placeholder="Ask anything…">
  <div class="aparte-composer-shell">
    <aparte-composer-input></aparte-composer-input>
    <div class="aparte-composer-row">
      <!-- The bottom row, laid out in DOM order. An action is an icon button that only emits
           aparte-action-click: what it does is yours. -->
      <aparte-composer-toolbar>
        <aparte-composer-action icon="tool" label="Use tools" action-id="tools"></aparte-composer-action>
        <aparte-composer-action icon="image" label="Generate an image" action-id="image"></aparte-composer-action>
        <!-- From @aparte/plugin-model-selector: lists the models your providers declare.
             margin-inline-start: auto pushes it, and whatever follows, to the end of the row. -->
        <aparte-model-selector auto-select persist style="margin-inline-start: auto"></aparte-model-selector>
      </aparte-composer-toolbar>
      <aparte-composer-send></aparte-composer-send>
    </div>
  </div>
</aparte-composer>`,
    },
    {
        id: 'composer-streaming',
        title: 'A composer while a reply streams',
        html: `<aparte-composer placeholder="Ask anything…">
  <div class="aparte-composer-shell">
    <div class="aparte-composer-row">
      <aparte-composer-input></aparte-composer-input>
      <aparte-composer-send></aparte-composer-send>
    </div>
  </div>
</aparte-composer>

<script>
  // AparteClient sets this while a reply streams; set by hand here to show the state.
  // The send button becomes the stop button, and a click on it cancels the turn.
  document.querySelector('aparte-composer').streaming = true;
</script>`,
    },

    // ── Tool ──────────────────────────────────────────────────────────────────
    {
        id: 'tool',
        title: 'A tool call in a reply',
        plugins: ['markdown'],
        html: `<aparte-chat-bubble message-id="a1" data-role="assistant" name="Assistant"></aparte-chat-bubble>

<script>
  // A reply is a list of segments: here a finished tool call, then the answer it led to.
  // Open the row to see what the model sent and what the tool returned.
  document.querySelector('aparte-chat-bubble').setSegments([
    {
      id: 's1',
      type: 'tool_call',
      status: 'resolved',
      toolCall: { id: 't1', name: 'get_weather', input: { city: 'Lille' } },
      result: 'Cloudy, 14 °C, wind from the west at 20 km/h.',
    },
    { id: 's2', type: 'text', content: 'It is **14 °C and cloudy** in Lille, with a westerly wind. Bring a jacket.' },
  ]);
</script>`,
    },
    {
        id: 'tool-statuses',
        title: 'Every status a tool call can be in',
        html: `<!-- In your app: import { aparteGlobalConfig } from '@aparte/core'. -->
<aparte-chat-bubble message-id="a1" data-role="assistant" name="Assistant"></aparte-chat-bubble>

<script>
  const { aparteGlobalConfig } = window.aparte;
  // An agent's row, which names every state; the default, quiet row shows a word only for
  // awaiting-approval, rejected, aborted and failed.
  aparteGlobalConfig.registerToolDisplay('*', { quiet: false });
  const call = (id, name, input) => ({ id, name, input });
  document.querySelector('aparte-chat-bubble').setSegments([
    // Running: the model asked, the handler has not answered yet.
    { id: 's1', type: 'tool_call', status: 'pending', toolCall: call('t1', 'search_docs', { query: 'release checklist' }) },
    // Paused for a person (a tool marked needsApproval): the decision is asked at the composer.
    { id: 's2', type: 'tool_call', status: 'awaiting-approval', toolCall: call('t2', 'run_command', { cmd: 'pnpm publish' }) },
    { id: 's3', type: 'tool_call', status: 'resolved', toolCall: call('t3', 'read_file', { path: 'CHANGELOG.md' }), result: '## 0.19.2' },
    // Refused, and the row says by whom: a person who wrote something instead of choosing
    // (refusal.instruction), a policy (the note says so; the reason went to the model), or the loop, which
    // did not run a call because an earlier one of the same step was refused.
    { id: 's4', type: 'tool_call', status: 'rejected', toolCall: call('t4', 'delete_file', { path: 'src/legacy.ts' }),
      result: 'The user rejected this tool call and said: archive it instead',
      refusal: { by: 'person', instruction: 'archive it instead' } },
    { id: 's5', type: 'tool_call', status: 'rejected', toolCall: call('t5', 'run_command', { cmd: 'rm -rf build' }),
      result: 'Deleting is off in this workspace.',
      refusal: { by: 'policy' } },
    { id: 's6', type: 'tool_call', status: 'rejected', toolCall: call('t6', 'write_file', { path: 'notes.md' }),
      result: 'Tool execution was rejected by the user.',
      refusal: { by: 'earlier-refusal' } },
    // Stopped, and why. A plain Stop (abortCause 'stopped') has no note.
    { id: 's7', type: 'tool_call', status: 'aborted', toolCall: call('t7', 'fetch_page', { url: 'https://example.com' }), abortCause: 'stopped' },
    { id: 's8', type: 'tool_call', status: 'aborted', toolCall: call('t8', 'crawl_site', { url: 'https://example.com' }), abortCause: 'timeout' },
    { id: 's9', type: 'tool_call', status: 'aborted', toolCall: call('t9', 'send_email', { to: 'a@example.com' }), abortCause: 'no-handler' },
    { id: 's10', type: 'tool_call', status: 'failed', toolCall: call('t10', 'write_file', { path: '/etc/hosts' }), result: 'EACCES: permission denied' },
  ]);
</script>`,
    },
    {
        id: 'tool-summary',
        title: 'A tool row that says what it ran on',
        html: `<!-- In your app: import { aparteGlobalConfig } from '@aparte/core'. -->
<aparte-chat-bubble message-id="a1" data-role="assistant" name="Assistant"></aparte-chat-bubble>

<script>
  const { aparteGlobalConfig } = window.aparte;
  // One line after the tool's name: what it targeted. Plain text, never HTML; the row,
  // its states and its disclosure stay the library's.
  aparteGlobalConfig.registerToolSummary('read_file', (segment) => String(segment.toolCall.input.path ?? ''));
  aparteGlobalConfig.registerToolSummary('search_docs', (segment) => \`“\${segment.toolCall.input.query}”\`);

  document.querySelector('aparte-chat-bubble').setSegments([
    { id: 's1', type: 'tool_call', status: 'resolved', toolCall: { id: 't1', name: 'search_docs', input: { query: 'release checklist' } }, result: '3 pages' },
    { id: 's2', type: 'tool_call', status: 'resolved', toolCall: { id: 't2', name: 'read_file', input: { path: 'docs/release.md' } }, result: '## Release' },
  ]);
</script>`,
    },
    {
        id: 'tool-display',
        title: 'Tools named in words, with an icon',
        html: `<!-- In your app: import { aparteGlobalConfig } from '@aparte/core'. -->
<aparte-chat-bubble message-id="a1" data-role="assistant" name="Assistant"></aparte-chat-bubble>

<script>
  const { aparteGlobalConfig } = window.aparte;
  // An icon is a key of the icon provider. 'search' ships in '@aparte/core/icons'; here a
  // glyph of our own stands in for it.
  aparteGlobalConfig.registerIcons({
    search: () => '<svg class="aparte-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="10.5" cy="10.5" r="7"/><path d="m16 16 5.5 5.5"/></svg>',
  });

  // A label replaces the identifier; the identifier stays on the row as data-tool-name.
  aparteGlobalConfig.registerToolDisplay('web_search', {
    label: (segment) => (segment.status === 'resolved' ? 'Searched the web' : 'Search the web'),
    icon: 'search',
    summary: (segment) => \`“\${segment.toolCall.input.query}”\`,
  });
  aparteGlobalConfig.registerToolDisplay('read_file', {
    label: (segment) => (segment.status === 'resolved' ? 'Read a file' : 'Read a file…'),
    icon: 'file',
    summary: (segment) => String(segment.toolCall.input.path ?? ''),
  });
  // A label can read the call: the same tool, said differently once it is done.
  aparteGlobalConfig.registerToolDisplay('delete_file', {
    label: (segment) => (segment.status === 'resolved' ? 'Deleted a file' : 'Delete a file'),
    icon: 'trash',
    summary: (segment) => String(segment.toolCall.input.path ?? ''),
  });

  document.querySelector('aparte-chat-bubble').setSegments([
    { id: 's1', type: 'tool_call', status: 'resolved', toolCall: { id: 't1', name: 'web_search', input: { query: 'release checklist' } }, result: '3 pages' },
    { id: 's2', type: 'tool_call', status: 'resolved', toolCall: { id: 't2', name: 'read_file', input: { path: 'docs/release.md' } }, result: '## Release' },
    { id: 's3', type: 'tool_call', status: 'resolved', toolCall: { id: 't3', name: 'delete_file', input: { path: 'docs/draft.md' } }, result: 'Deleted' },
  ]);
</script>`,
    },
    {
        id: 'tool-details',
        title: 'What is behind the line: nothing, or a detail of your own',
        html: `<!-- In your app: import { aparteGlobalConfig } from '@aparte/core'. -->
<aparte-chat-bubble message-id="a1" data-role="assistant" name="Assistant"></aparte-chat-bubble>

<script>
  const { aparteGlobalConfig } = window.aparte;
  // Nothing behind the line, the default: no raw JSON one click away.
  aparteGlobalConfig.registerToolDisplay('read_file', {
    label: 'Read a file',
    icon: 'file',
    summary: (segment) => String(segment.toolCall.input.path ?? ''),
  });
  // A function: what it returns goes under the same line. An element, so nothing the tool
  // returned goes through innerHTML. (details: true puts the raw input and output there.)
  aparteGlobalConfig.registerToolDisplay('web_search', {
    label: 'Searched the web',
    summary: (segment) => '“' + segment.toolCall.input.query + '”',
    details: (segment) => {
      const list = document.createElement('ul');
      for (const page of JSON.parse(segment.result)) {
        const item = document.createElement('li');
        item.textContent = page.title + ' · ' + page.site;
        list.append(item);
      }
      return list;
    },
    open: true,
  });

  document.querySelector('aparte-chat-bubble').setSegments([
    { id: 's1', type: 'tool_call', status: 'resolved', toolCall: { id: 't1', name: 'read_file', input: { path: 'docs/release.md' } }, result: '## Release' },
    { id: 's2', type: 'tool_call', status: 'resolved', toolCall: { id: 't2', name: 'web_search', input: { query: 'release checklist' } },
      result: JSON.stringify([
        { title: 'Shipping a library release', site: 'example.org' },
        { title: 'Changesets, step by step', site: 'example.com' },
        { title: 'Tagging and publishing', site: 'example.net' },
      ]) },
  ]);
</script>`,
    },
    {
        id: 'tool-quiet',
        title: 'The line a person reads: a shimmer while it runs, no Done',
        html: `<!-- In your app: import { aparteGlobalConfig } from '@aparte/core'. -->
<aparte-chat-bubble message-id="a1" data-role="assistant" name="Assistant"></aparte-chat-bubble>

<script>
  const { aparteGlobalConfig } = window.aparte;
  // Quiet, the default: a shimmer instead of a spinner and "Running", and nothing once it is
  // done — the label's tense says it. A refusal, a failure or a stop still says so.
  aparteGlobalConfig.registerToolDisplay('web_search', {
    label: (segment) => segment.status === 'pending' ? 'Searching the web…' : segment.status === 'resolved' ? 'Searched the web' : 'Search the web',
    summary: (segment) => '“' + segment.toolCall.input.query + '”',
  });

  document.querySelector('aparte-chat-bubble').setSegments([
    { id: 's1', type: 'tool_call', status: 'pending', toolCall: { id: 't1', name: 'web_search', input: { query: 'quiet weekend near a lake' } } },
    { id: 's2', type: 'tool_call', status: 'resolved', toolCall: { id: 't2', name: 'web_search', input: { query: 'release checklist' } }, result: '3 pages' },
    { id: 's3', type: 'tool_call', status: 'failed', toolCall: { id: 't3', name: 'web_search', input: { query: 'ferry timetable' } }, result: 'The search service did not answer.' },
  ]);
</script>`,
    },
    {
        id: 'tool-hidden',
        title: 'A chat where only the reply shows',
        html: `<!-- In your app: import { aparteGlobalConfig } from '@aparte/core'. -->
<aparte-chat-bubble message-id="a1" data-role="assistant" name="Assistant"></aparte-chat-bubble>

<script>
  const { aparteGlobalConfig } = window.aparte;
  // Every tool nothing more specific describes: no row. The calls stay in the message, in
  // storage and in the history the model reads; an approval they need is still asked.
  aparteGlobalConfig.registerToolDisplay('*', { hidden: true });

  document.querySelector('aparte-chat-bubble').setSegments([
    { id: 's1', type: 'tool_call', status: 'resolved', toolCall: { id: 't1', name: 'search_docs', input: { query: 'release checklist' } }, result: '3 pages' },
    { id: 's2', type: 'tool_call', status: 'resolved', toolCall: { id: 't2', name: 'read_file', input: { path: 'docs/release.md' } }, result: '## Release' },
    { id: 's3', type: 'text', content: 'The release needs three steps: bump the version, run the gate, then tag it.' },
  ]);
</script>`,
    },
    {
        id: 'tool-open',
        title: 'Tool rows opened by default',
        html: `<!-- In your app: import { aparteGlobalConfig } from '@aparte/core'. -->
<aparte-chat-bubble message-id="a1" data-role="assistant" name="Assistant"></aparte-chat-bubble>

<script>
  const { aparteGlobalConfig } = window.aparte;
  // Every tool row arrives open: details: true, so Input and Output are on screen, each with a copy button. A display's
  // open is read when the row is drawn; in a chat, setSegmentDefaults('tool_call', { collapsed: false })
  // does the same for every row (a bare bubble like this one never applies a segment default).
  aparteGlobalConfig.registerToolDisplay('*', { open: true, details: true, quiet: false });

  document.querySelector('aparte-chat-bubble').setSegments([
    { id: 's1', type: 'tool_call', status: 'resolved', toolCall: { id: 't1', name: 'search_docs', input: { query: 'release checklist', limit: 3 } }, result: JSON.stringify({ hits: [{ title: 'Release', score: 0.92 }, { title: 'Changelog', score: 0.71 }] }) },
    { id: 's2', type: 'tool_call', status: 'resolved', toolCall: { id: 't2', name: 'run_command', input: { cmd: 'git status' } }, result: 'On branch main\\nnothing to commit, working tree clean' },
  ]);
</script>`,
    },
    {
        id: 'tool-renderer',
        title: 'A tool drawn by a renderer of your own',
        html: `<!-- In your app: import { aparteGlobalConfig } from '@aparte/core'. -->
<aparte-chat-bubble message-id="a1" data-role="assistant" name="Assistant"></aparte-chat-bubble>

<script>
  const { aparteGlobalConfig } = window.aparte;
  // Every get_weather call is drawn by this instead of the default row. Returning an
  // element (not a string) means the model's data never goes through innerHTML.
  aparteGlobalConfig.registerToolRenderer('get_weather', {
    render(segment) {
      const card = document.createElement('div');
      card.className = 'aparte-card';
      const body = document.createElement('div');
      body.className = 'aparte-card__body';
      body.textContent = segment.status === 'resolved'
        ? \`\${segment.toolCall.input.city}: \${segment.result}\`
        : \`Checking the weather in \${segment.toolCall.input.city}…\`;
      card.append(body);
      return card;
    },
  });

  document.querySelector('aparte-chat-bubble').setSegments([
    { id: 's1', type: 'tool_call', status: 'resolved', toolCall: { id: 't1', name: 'get_weather', input: { city: 'Lille' } }, result: 'cloudy, 14 °C' },
  ]);
</script>`,
    },

    // ── Reasoning ─────────────────────────────────────────────────────────────
    {
        id: 'thinking',
        title: 'A reply with its reasoning folded above it',
        plugins: ['markdown'],
        html: `<aparte-chat-bubble message-id="a1" data-role="assistant" name="Assistant"></aparte-chat-bubble>

<script>
  document.querySelector('aparte-chat-bubble').setSegments([
    {
      id: 's1',
      type: 'thinking',
      // Settled: the block folds, and the reader opens it if they want the reasoning. Its
      // label reads "Thought"; showDuration would add how long it took.
      isStreaming: false,
      content: 'The user asks which transport to use. A prototype keeps the key in the browser; production should not. So: direct for the demo, backend for the release.',
    },
    { id: 's2', type: 'text', content: 'Use **AparteDirectTransport** while you prototype, and switch to **AparteBackendTransport** before you ship, so the key stays on your server.' },
  ]);
</script>`,
    },
    {
        id: 'thinking-streaming',
        title: 'Reasoning while it streams',
        html: `<aparte-chat-bubble message-id="a1" data-role="assistant" name="Assistant" streaming></aparte-chat-bubble>

<script>
  document.querySelector('aparte-chat-bubble').setSegments([
    // Still arriving: the client appends tokens to it as the model reasons.
    { id: 's1', type: 'thinking', isStreaming: true, content: 'Comparing the two transports. The direct one sends the key from the browser, which' },
  ]);
</script>`,
    },
    {
        id: 'thinking-timed',
        title: 'What a settled reasoning block calls itself',
        html: `<aparte-chat-bubble message-id="a1" data-role="assistant" name="Assistant"></aparte-chat-bubble>

<script>
  document.querySelector('aparte-chat-bubble').setSegments([
    // showDuration, from the timing a streamed block carries: "Thought for 8s" (under a second reads "1s").
    { id: 's1', type: 'thinking', isStreaming: false, showDuration: true, meta: { aparte: { startedAt: 1_000_000, endedAt: 1_008_000 } }, content: 'Weighing the two transports against the release date.' },
    // showDuration without timing (a history restored without it): just "Thought".
    { id: 's2', type: 'thinking', isStreaming: false, showDuration: true, content: 'Checking the key stays on the server.' },
    // The app's own label wins over both.
    { id: 's3', type: 'thinking', isStreaming: false, label: '8.2s · 1.2k tokens', content: 'Drafting the answer.' },
  ]);
</script>`,
    },
    {
        id: 'thinking-open',
        title: 'Reasoning opened on purpose',
        plugins: ['markdown'],
        html: `<aparte-chat-bubble message-id="a1" data-role="assistant" name="Assistant"></aparte-chat-bubble>

<script>
  document.querySelector('aparte-chat-bubble').setSegments([
    {
      id: 's1',
      type: 'thinking',
      isStreaming: false,
      // Absent means folded. false opens it, for a reply whose reasoning is the point.
      collapsed: false,
      content: 'Three facts decide it: the key must not reach the browser in production, the demo has no server, and both transports stream the same events.',
    },
    { id: 's2', type: 'text', content: 'Direct for the demo, backend for production.' },
  ]);
</script>`,
    },
];
