/**
 * The Chat group's variants for what an agent adds to a conversation: documents it produces,
 * the questions and approvals it puts to the person, and the controls around the composer.
 * See ./types.ts for how a demo is read.
 */
import type { DemoEntry } from './types';

/** A small page the artifact demos produce. */
const PAGE = `<!doctype html>
<meta charset="utf-8">
<style>
  body { margin: 0; font: 16px/1.6 system-ui, sans-serif; color: #1b1b1f; background: #fbf9f5 }
  main { max-width: 26rem; margin: 0 auto; padding: 2.5rem 1.5rem }
  h1 { font-size: 1.6rem; margin: 0 0 .5rem }
  p { color: #6b6b76; margin: 0 0 1.4rem }
  a { display: inline-block; padding: .55rem 1rem; border-radius: .5rem; background: #1b1b1f; color: #fff; text-decoration: none }
</style>
<main>
  <h1>A chat you can put anywhere</h1>
  <p>Web components, no framework, and the agent loop inside.</p>
  <a href="#">Read the guide</a>
</main>`;

/** Six turns, enough for a transcript to scroll. */
const LONG_THREAD = `
    <aparte-chat-bubble message-id="u1" data-role="user" content="What is a web component?"></aparte-chat-bubble>
    <aparte-chat-bubble message-id="a1" data-role="assistant" name="Assistant" content="A custom element: a tag the browser upgrades to a class you wrote. It carries its own markup and behaviour, and it works in any framework, or none."></aparte-chat-bubble>
    <aparte-chat-bubble message-id="u2" data-role="user" content="And a light-DOM one?"></aparte-chat-bubble>
    <aparte-chat-bubble message-id="a2" data-role="assistant" name="Assistant" content="One that renders its children into the page rather than into a shadow root, so the page's CSS reaches inside it."></aparte-chat-bubble>
    <aparte-chat-bubble message-id="u3" data-role="user" content="Which one is this chat?"></aparte-chat-bubble>
    <aparte-chat-bubble message-id="a3" data-role="assistant" name="Assistant" content="Light DOM, like everything in aparté: a theme is a stylesheet, not an API."></aparte-chat-bubble>`;

export const CHAT_AGENT_DEMOS: DemoEntry[] = [
    // ── Artifact ──────────────────────────────────────────────────────────────
    {
        id: 'artifact',
        title: 'A document the model produced, as a card',
        plugins: ['artifacts'],
        html: `<!-- In your app: import { setupArtifacts, artifactSegment } from '@aparte/plugin-artifacts'. -->
<aparte-chat-bubble message-id="a1" data-role="assistant" name="Assistant"></aparte-chat-bubble>

<script>
  const { setupArtifacts, artifactSegment } = window.apartePlugins.artifacts;
  setupArtifacts();

  const page = \`${PAGE}\`;

  // What the create_artifact tool returns, drawn as a card: Code first, Preview on a click.
  document.querySelector('aparte-chat-bubble').setSegments([
    { id: 's1', type: 'text', content: 'Here is a first draft of the landing page.' },
    artifactSegment('s2', { mimeType: 'text/html', title: 'Landing page', content: page }),
  ]);
</script>`,
    },
    {
        id: 'artifact-not-created',
        title: 'A create_artifact call that has no document to show',
        plugins: ['artifacts'],
        html: `<!-- In your app: import { setupArtifacts } from '@aparte/plugin-artifacts'. -->
<aparte-chat-bubble message-id="a1" data-role="assistant" name="Assistant"></aparte-chat-bubble>

<script>
  const { setupArtifacts } = window.apartePlugins.artifacts;
  setupArtifacts();

  const input = (title) => ({ mimeType: 'text/markdown', title, content: '## Draft' });

  // create_artifact is a tool: while it waits for a decision the block is quiet, and once it
  // is refused, stopped or failed it says "Not created" and offers no Copy or Download.
  document.querySelector('aparte-chat-bubble').setSegments([
    { id: 's1', type: 'tool_call', status: 'awaiting-approval', toolCall: { id: 't1', name: 'create_artifact', input: input('Launch note') } },
    { id: 's2', type: 'tool_call', status: 'rejected', toolCall: { id: 't2', name: 'create_artifact', input: input('Pricing page') }, refusal: { by: 'person' } },
    { id: 's3', type: 'tool_call', status: 'aborted', toolCall: { id: 't3', name: 'create_artifact', input: input('Roadmap') }, abortCause: 'stopped' },
  ]);
</script>`,
    },
    {
        id: 'artifact-markdown',
        title: 'A Markdown note as an artifact',
        plugins: ['artifacts'],
        html: `<aparte-chat-bubble message-id="a1" data-role="assistant" name="Assistant"></aparte-chat-bubble>

<script>
  const { setupArtifacts, artifactSegment } = window.apartePlugins.artifacts;
  setupArtifacts();

  // No Preview tab for a note: the card offers what the kind can do, Copy and Download.
  document.querySelector('aparte-chat-bubble').setSegments([
    artifactSegment('s1', {
      mimeType: 'text/markdown',
      title: 'Release note',
      content: '## 0.19.2\\n\\n- The sidebar drawer is no longer dimmed by its own scrim.\\n- A checked menu item shows its check mark.',
    }),
  ]);
</script>`,
    },
    {
        id: 'artifact-panel',
        title: 'A document beside the chat, with its versions',
        plugins: ['artifacts', 'markdown'],
        html: `<!-- In your app: import { setupArtifacts } from '@aparte/plugin-artifacts';
                  import { connectArtifactPanel } from '@aparte/plugin-artifacts/panel'. -->
<!-- breakpoint: under 24rem the split shows one pane (48rem by default; this frame is narrower). -->
<aparte-split position="38" breakpoint="24rem" single style="height: 26rem">
  <aparte-chat id="chat">
    <aparte-chat-viewport></aparte-chat-viewport>
  </aparte-chat>
  <aparte-artifact-panel for="chat"></aparte-artifact-panel>
</aparte-split>

<script>
  const { setupArtifacts, connectArtifactPanel } = window.apartePlugins.artifacts;
  const split = document.querySelector('aparte-split');
  const panel = document.querySelector('aparte-artifact-panel');

  setupArtifacts();
  // A card's Open button shows its document in the panel and opens the pane; Close folds it.
  connectArtifactPanel({ chat: document.querySelector('aparte-chat'), panel, split });

  // Two replies that wrote the same document: the second call passed the first one's id back.
  const wrote = (id, content) => ({
    id, type: 'tool_call', status: 'resolved', result: 'Artifact created.',
    toolCall: { id, name: 'create_artifact', input: {} },
    structuredResult: { documentId: 'doc_4f2a91c0', mimeType: 'text/markdown', title: 'Launch note', content },
  });
  document.querySelector('aparte-chat-viewport').setMessages([
    { id: 'u1', role: 'user', content: 'Write the launch note.', timestamp: 1 },
    { id: 'a1', role: 'assistant', content: '', timestamp: 2, segments: [
      wrote('s1', '# Launch note\\n\\nDocuments now open beside the chat.'),
    ] },
    { id: 'u2', role: 'user', content: 'Say what a version is.', timestamp: 3 },
    { id: 'a2', role: 'assistant', content: '', timestamp: 4, segments: [
      wrote('s2', '# Launch note\\n\\nDocuments now open beside the chat.\\n\\n## Versions\\n\\nEach time the model rewrites a document, the panel keeps the one before. The arrows walk them.'),
    ] },
  ]);

  // What a press on the last card's Open button does.
  panel.show('doc_4f2a91c0');
  split.single = false;
</script>`,
    },

    // ── Approval ──────────────────────────────────────────────────────────────
    {
        id: 'approval',
        title: 'A tool call waiting for a person',
        html: `<!-- In your app, AparteClient asks this for any tool registered with needsApproval: true.
     Here the request is made by hand: import { requestUserInput } from '@aparte/core'. -->
<aparte-chat style="height: 26rem; --aparte-elic-max-height: 20rem"></aparte-chat>

<script>
  const { requestUserInput } = window.aparte;
  const chat = document.querySelector('aparte-chat');
  chat.viewport.appendMessage({ id: 'u1', role: 'user', content: 'Clean up the old client.', timestamp: Date.now() });
  chat.viewport.appendMessage({
    id: 'a1', role: 'assistant', timestamp: Date.now(),
    segments: [{
      id: 's1', type: 'tool_call', status: 'awaiting-approval',
      toolCall: { id: 't1', name: 'delete_file', input: { path: 'src/legacy/old-client.ts' } },
    }],
  });

  // The decision is asked at the composer, with the arguments it is about. AparteClient
  // runs or refuses the call on the answer; here the answer is played onto the row by hand.
  const row = (updates) => chat.viewport.updateSegment('a1', 's1', updates);
  const reply = (content) => chat.viewport.addSegment('a1', { id: 's2', type: 'text', content });
  requestUserInput({
    kind: 'approval',
    message: 'Allow delete_file?',
    detailLines: [{ name: 'path', value: 'src/legacy/old-client.ts' }],
    options: [
      { value: 'approve', label: 'Allow' },
      { value: 'reject', label: 'Deny', tone: 'deny' },
    ],
  }).then((answer) => {
    const typed = answer.action === 'accept' ? (answer.content.instruction || '').trim() : '';
    if (answer.action === 'accept' && !typed && answer.content.option === 'approve') {
      row({ status: 'pending' });
      setTimeout(() => {
        row({ status: 'resolved', result: 'Deleted src/legacy/old-client.ts.' });
        reply('Done: the old client is gone.');
      }, 900);
    } else {
      // Typing instead of choosing is a refusal that carries the person's words.
      row({
        status: 'rejected',
        result: 'Tool execution was rejected by the user.',
        refusal: typed ? { by: 'person', instruction: typed } : { by: 'person' },
      });
      reply(typed ? 'Understood, I will do that instead.' : 'Understood, I left it in place.');
    }
  }).catch(() => {});
</script>`,
    },
    {
        id: 'approval-scoped',
        title: 'An approval that can be remembered',
        html: `<!-- The panel takes at most --aparte-elic-max-height (half the window by default). -->
<aparte-chat style="height: 26rem; --aparte-elic-max-height: 22rem"></aparte-chat>

<script>
  const { requestUserInput } = window.aparte;
  // Offer "always" only when your app has somewhere to remember it, and say what it reaches.
  requestUserInput({
    kind: 'approval',
    message: 'Allow this command?',
    details: 'git status',
    options: [
      { value: 'approve', label: 'Allow once' },
      { value: 'approve-always', label: 'Always allow', description: 'git status, in this workspace' },
      { value: 'reject', label: 'Deny', tone: 'deny' },
    ],
  }).catch(() => {});
</script>`,
    },

    // ── Question ──────────────────────────────────────────────────────────────
    {
        id: 'question',
        title: 'A question with choices, asked at the composer',
        html: `<!-- import { requestUserInput } from '@aparte/core' in your app; with
     @aparte/plugin-ask-user the MODEL asks it through its ask_user tool. -->
<aparte-chat style="height: 27rem; --aparte-elic-max-height: 23rem"></aparte-chat>

<script>
  const { requestUserInput } = window.aparte;
  const chat = document.querySelector('aparte-chat');
  const options = [
    { value: 'md', label: 'Markdown', description: 'For the repository', recommended: true },
    { value: 'pdf', label: 'PDF', description: 'To send around' },
    { value: 'html', label: 'Web page', description: 'To publish' },
  ];
  requestUserInput({
    message: 'Which format should the report use?',
    schema: { type: 'enum', options },
  }).then((answer) => {
    // The answer is the chosen value (or the words typed under "Other…"). Here it goes
    // into the conversation by hand; with the plugin, a receipt in the reply keeps it.
    if (answer.action !== 'accept') return;
    const chosen = options.find((o) => o.value === answer.content);
    const said = chosen ? chosen.label : String(answer.content);
    chat.viewport.appendMessage({ id: 'u1', role: 'user', content: said, timestamp: Date.now() });
    chat.viewport.appendMessage({
      id: 'a1', role: 'assistant', timestamp: Date.now(),
      content: 'Noted: the report will be written as ' + said + '.',
    });
  }).catch(() => {});
</script>`,
    },
    {
        id: 'question-form',
        title: 'Several questions in one request',
        html: `<aparte-chat style="height: 26rem; --aparte-elic-max-height: 22rem"></aparte-chat>

<script>
  const { requestUserInput } = window.aparte;
  // Each field's header names its tab; the last one makes the composer's button send.
  requestUserInput({
    message: 'Two things before I start:',
    schema: {
      type: 'object',
      properties: {
        audience: {
          type: 'enum', header: 'Audience', title: 'Who will read it?',
          options: [{ value: 'dev', label: 'Developers' }, { value: 'team', label: 'The whole team' }],
        },
        sections: {
          type: 'enum', header: 'Sections', title: 'What should it cover?', multiple: true,
          options: [{ value: 'fixes', label: 'Fixes' }, { value: 'features', label: 'Features' }, { value: 'upgrade', label: 'How to upgrade' }],
        },
      },
    },
  }).catch(() => {});
</script>`,
    },
    {
        id: 'question-receipt',
        title: 'The receipt a question leaves in the transcript',
        plugins: ['ask-user'],
        html: `<!-- setupAskUser() registers the receipt: once answered, the panel goes and this stays. -->
<aparte-chat-bubble message-id="a1" data-role="assistant" name="Assistant"></aparte-chat-bubble>

<script>
  document.querySelector('aparte-chat-bubble').setSegments([{
    id: 's1',
    type: 'tool_call',
    status: 'resolved',
    toolCall: {
      id: 't1',
      name: 'ask_user',
      input: { questions: [{ question: 'Which format should the report use?', header: 'Format', options: [{ title: 'Markdown' }, { title: 'PDF' }] }] },
    },
    result: 'The user chose: Markdown',
    structuredResult: { action: 'accept', answers: [{ question: 'Which format should the report use?', value: 'Markdown' }] },
  }]);
</script>`,
    },

    // ── Suggestions ───────────────────────────────────────────────────────────
    {
        id: 'suggestions',
        title: 'Prompt starters above the input',
        plugins: ['scenario', 'markdown'],
        html: `<!-- empty-only: the row is there while the conversation is empty, gone after the first send. -->
<aparte-chat style="height: 24rem">
  <aparte-chat-viewport></aparte-chat-viewport>
  <aparte-composer placeholder="Or type your own…">
    <aparte-suggestions empty-only
      suggestions='["Write a haiku", "Show me a table", {"label": "What is the weather?", "prompt": "What is the weather in Lille?"}]'>
    </aparte-suggestions>
    <div class="aparte-composer-shell">
      <div class="aparte-composer-row">
        <aparte-composer-input></aparte-composer-input>
        <aparte-composer-send></aparte-composer-send>
      </div>
    </div>
  </aparte-composer>
</aparte-chat>`,
    },
    {
        id: 'suggestions-fill',
        title: 'Starters that fill the input without sending',
        html: `<aparte-composer placeholder="Ask anything">
  <aparte-suggestions mode="fill"
    suggestions='["Summarise this page", "Translate it into French", "List the open questions"]'>
  </aparte-suggestions>
  <div class="aparte-composer-shell">
    <div class="aparte-composer-row">
      <aparte-composer-input></aparte-composer-input>
      <aparte-composer-send></aparte-composer-send>
    </div>
  </div>
</aparte-composer>`,
    },

    // ── Model selector ────────────────────────────────────────────────────────
    {
        id: 'model-selector',
        title: 'A model picker in the composer',
        plugins: ['scenario', 'model-selector'],
        html: `<!-- import '@aparte/plugin-model-selector' registers the element; it lists the providers
     your config knows, one group per provider. -->
<aparte-composer placeholder="Ask anything">
  <div class="aparte-composer-shell">
    <aparte-composer-input></aparte-composer-input>
    <div class="aparte-composer-row">
      <aparte-composer-toolbar>
        <aparte-model-selector persist searchable></aparte-model-selector>
      </aparte-composer-toolbar>
      <aparte-composer-send></aparte-composer-send>
    </div>
  </div>
</aparte-composer>

<script>
  const { aparteGlobalConfig } = window.aparte;
  const { createScenarioProvider } = window.apartePlugins.scenario;
  // Stand-ins for real providers (openai-compat, ai-sdk, transformers): only their model lists matter here.
  aparteGlobalConfig.registerAIProvider(
    createScenarioProvider({ id: 'cloud', name: 'Cloud', models: [{ id: 'large', name: 'Large' }, { id: 'fast', name: 'Fast' }] }),
    createScenarioProvider({ id: 'local', name: 'In the browser', models: [{ id: 'small', name: 'Small, offline' }] }),
  );
  aparteGlobalConfig.setModelConfig({ defaultProvider: 'cloud', defaultModel: 'large' });
</script>`,
    },

    // ── Approval mode ─────────────────────────────────────────────────────────
    {
        id: 'triggers',
        title: 'Commands and mentions, in the composer',
        plugins: ['triggers'],
        html: `<!-- In your app: import '@aparte/plugin-triggers'. The menu opens over the field, so this one leaves room above. -->
<aparte-composer placeholder="Type / for a command, @ for a person" style="margin-block-start: 13rem">
  <aparte-triggers></aparte-triggers>
  <div class="aparte-composer-shell">
    <div class="aparte-composer-row">
      <aparte-composer-input></aparte-composer-input>
      <aparte-composer-send></aparte-composer-send>
    </div>
  </div>
</aparte-composer>

<script>
  document.querySelector('aparte-triggers').triggers = [
    { char: '/', at: 'message', items: [
      { id: 'summarise', label: 'Summarise', description: 'This conversation, in five lines' },
      { id: 'translate', label: 'Translate', description: 'The last answer' },
      { id: 'issue', label: 'Open an issue', description: 'From what was said' },
    ] },
    { char: '@', kind: 'mention', items: [{ id: 'anna', label: 'Anna' }, { id: 'karim', label: 'Karim' }, { id: 'lou', label: 'Lou' }] },
  ];
  // Opened here as if you had just typed it.
  document.querySelector('aparte-composer-input').setValue('/');
  const field = document.querySelector('[role="textbox"]');
  getSelection().collapse(field.firstChild ?? field, 1);
  field.dispatchEvent(new InputEvent('input', { bubbles: true }));
</script>`,
    },

    {
        id: 'approval-mode',
        title: 'The approval mode switch in the composer',
        plugins: ['approval'],
        html: `<!-- In your app: import { setupApproval } from '@aparte/plugin-approval'. -->
<aparte-composer placeholder="Ask the agent">
  <div class="aparte-composer-shell">
    <aparte-composer-input></aparte-composer-input>
    <div class="aparte-composer-row">
      <aparte-composer-toolbar>
        <aparte-approval-mode></aparte-approval-mode>
      </aparte-composer-toolbar>
      <aparte-composer-send></aparte-composer-send>
    </div>
  </div>
</aparte-composer>

<script>
  const { setupApproval } = window.apartePlugins.approval;
  // Your tool names, sorted by what they do. The mode decides which of them ask first.
  setupApproval({
    classify: { read: ['read_file', 'search'], write: ['write_file'], exec: ['run_command'] },
    mode: 'ask',
  });
</script>`,
    },

    // ── Dictation ─────────────────────────────────────────────────────────────
    {
        id: 'dictation',
        title: 'The words go in the field as they are said',
        plugins: ['speech'],
        html: `<!-- In your app: import '@aparte/plugin-speech'. The browser's speech recognition needs nothing more. -->
<aparte-composer placeholder="Press the microphone">
  <div class="aparte-composer-shell">
    <div class="aparte-composer-row">
      <aparte-composer-input></aparte-composer-input>
      <aparte-dictation></aparte-dictation>
      <aparte-composer-send></aparte-composer-send>
    </div>
  </div>
</aparte-composer>

<script>
  // This demo opens no microphone: a stand-in says the sentence.
  const { setupSpeech, scripted } = window.apartePlugins.speech;
  setupSpeech({ engine: scripted('We can meet on Thursday at ten, and I will bring the plans.') });
</script>`,
    },
    {
        id: 'dictation-recorded',
        title: 'The text comes once the person has finished',
        plugins: ['speech'],
        html: `<!-- In your app: import { recordedSpeech, setupSpeech } from '@aparte/plugin-speech'. -->
<aparte-composer placeholder="Press the microphone, then press it again">
  <div class="aparte-composer-shell">
    <div class="aparte-composer-row">
      <aparte-composer-input></aparte-composer-input>
      <aparte-dictation></aparte-dictation>
      <aparte-composer-send></aparte-composer-send>
    </div>
  </div>
</aparte-composer>

<script>
  // In your app, the engine is recordedSpeech(), with a function that calls your server.
  const { setupSpeech, scripted } = window.apartePlugins.speech;
  setupSpeech({ engine: scripted('We can meet on Thursday at ten, and I will bring the plans.', { live: false }) });
</script>`,
    },

    // ── Diff ──────────────────────────────────────────────────────────────────
    {
        id: 'diff',
        title: 'A file change, open to comments on a line',
        plugins: ['markdown', 'diff'],
        html: `<!-- In your app: import '@aparte/plugin-diff'. Click a line number to comment; Shift+click for a range. -->
<aparte-diff commentable></aparte-diff>

<script>
  const view = document.querySelector('aparte-diff');
  view.diff = {
    path: 'src/parse.ts',
    before: [
      'export function parse(input: string): number {',
      '  let total = 0;',
      '  for (const [, amount, unit] of input.matchAll(TOKEN)) {',
      '    total += parseInt(amount, 10) * UNITS[unit];',
      '  }',
      '  return total;',
      '}',
      '',
    ].join('\\n'),
    after: [
      'export function parse(input: string): number {',
      '  let total = 0;',
      '  for (const [, amount, unit] of input.matchAll(TOKEN)) {',
      '    total += Number(amount) * UNITS[unit];',
      '  }',
      "  if (total === 0) throw new RangeError('Nothing to parse');",
      '  return total;',
      '}',
      '',
    ].join('\\n'),
  };

  // The element keeps no comment: your app does, and hands them back to be shown.
  const comments = [
    { path: 'src/parse.ts', side: 'new', startLine: 4, endLine: 4, text: 'Number keeps the fraction: 1.5h is ninety minutes now.', state: 'sent' },
  ];
  view.comments = comments;
  view.addEventListener('aparte-diff-comment', (event) => {
    comments.push({ ...event.detail, state: 'pending' });
    view.comments = comments;
  });
</script>`,
    },
    {
        id: 'diff-tool',
        title: "An edit tool's result, shown as a diff under its line",
        plugins: ['markdown', 'diff'],
        html: `<!-- In your app: import { setupDiff } from '@aparte/plugin-diff'. -->
<aparte-chat-bubble message-id="a1" data-role="assistant"></aparte-chat-bubble>

<script>
  const { aparteGlobalConfig } = window.aparte;
  const { setupDiff } = window.apartePlugins.diff;

  aparteGlobalConfig.registerToolDisplay('edit_file', { summary: (call) => call.toolCall.input.path });
  setupDiff({
    tool: 'edit_file',
    map: (result, input) => ({ path: input.path, before: result.before, after: result.after }),
  });

  const before = ['## Install', '', 'npm install spanwise', '', 'Durations are whole hours.', ''].join('\\n');
  const after = ['## Install', '', 'npm install spanwise', '', 'Durations can be decimal: 1.5h is ninety minutes.', ''].join('\\n');
  document.querySelector('aparte-chat-bubble').setSegments([
    { id: 's1', type: 'text', content: 'The README promised whole hours only. I changed that line.' },
    {
      id: 's2', type: 'tool_call', status: 'resolved',
      toolCall: { id: 't1', name: 'edit_file', input: { path: 'README.md' } },
      result: JSON.stringify({ before, after }),
    },
  ]);
</script>`,
    },

    // ── Commands ──────────────────────────────────────────────────────────────
    {
        id: 'terminal',
        title: 'An agent runs two commands, in the reply and in a pane beside it',
        plugins: ['scenario', 'terminal'],
        html: `<!-- The model here is scripted, and the tool writes canned lines: in your app it runs the command.
     import { setupTerminal } from '@aparte/plugin-terminal'. -->
<aparte-split position="50" breakpoint="30rem" style="height: 28rem">
  <aparte-chat id="chat" placeholder="Ask the agent"></aparte-chat>
  <aparte-terminal for="chat"></aparte-terminal>
</aparte-split>

<script>
  const { aparteGlobalConfig } = window.aparte;
  const { createScenarioProvider } = window.apartePlugins.scenario;
  const { setupTerminal } = window.apartePlugins.terminal;

  const model = createScenarioProvider({
    id: 'tester',
    name: 'Tester',
    models: [{ id: 'tester', name: 'Tester' }],
    turns: [
      [{ text: 'I build it, then I run the tests.' }, { tool: 'bash', input: { command: 'pnpm build' } }, { tool: 'bash', input: { command: 'pnpm test' } }],
      'The build is clean. One test fails: 1.5h is read as an hour.',
    ],
  });
  aparteGlobalConfig.registerAIProvider(model);
  aparteGlobalConfig.setModelConfig({ defaultProvider: 'tester', defaultModel: 'tester' });

  // What each command writes, with the colours a real one sends.
  const written = {
    'pnpm build': ['\\x1b[36mvite v6.4.3 \\x1b[32mbuilding for production...\\x1b[39m', '\\x1b[32m✓\\x1b[39m 312 modules transformed.', '\\x1b[2mdist/\\x1b[22m\\x1b[36mindex.js\\x1b[39m  27.31 kB', '\\x1b[32m✓\\x1b[39m built in 1.24s'],
    'pnpm test': [' \\x1b[32m✓\\x1b[39m src/format.test.ts \\x1b[2m(6 tests)\\x1b[22m', ' \\x1b[31m❯\\x1b[39m src/parse.test.ts \\x1b[2m(5 tests |\\x1b[22m \\x1b[31m1 failed\\x1b[39m\\x1b[2m)\\x1b[22m', '', '\\x1b[30;41m FAIL \\x1b[0m parse > reads decimal hours', '\\x1b[31mAssertionError: expected 60 to be 90\\x1b[39m'],
  };
  aparteGlobalConfig.registerTool(
    { name: 'bash', description: 'Run a command.', inputSchema: { type: 'object', properties: { command: { type: 'string' } }, required: ['command'] } },
    async (call, signal, context) => {
      const lines = written[call.input.command];
      for (const line of lines) {
        await new Promise((done) => setTimeout(done, 350));
        context.run.output(line + '\\n');
      }
      const exitCode = call.input.command === 'pnpm test' ? 1 : 0;
      const output = lines.join('\\n');
      return { toolCallId: call.id, content: output, structuredContent: { output, exitCode }, isError: exitCode !== 0 };
    },
  );
  setupTerminal({ tool: 'bash' });
</script>`,
    },
    {
        id: 'terminal-tool',
        title: 'A command that worked, one that failed and one still running, under their lines',
        plugins: ['markdown', 'terminal'],
        html: `<!-- In your app: import { setupTerminal } from '@aparte/plugin-terminal'. -->
<aparte-chat-viewport></aparte-chat-viewport>

<script>
  const { setupTerminal } = window.apartePlugins.terminal;
  setupTerminal({ tool: 'run_command' });

  const call = (id, command, status, result, exitCode) => ({
    id, type: 'tool_call', status, result,
    toolCall: { id, name: 'run_command', input: { command } },
    ...(exitCode === undefined ? {} : { structuredResult: { output: result, exitCode } }),
  });
  document.querySelector('aparte-chat-viewport').appendMessage({
    id: 'a1', role: 'assistant', content: '', timestamp: Date.now(), status: 'streaming', isStreaming: true,
    segments: [
      call('t1', 'pnpm lint', 'resolved', '\\x1b[32m✓\\x1b[39m 24 files, no problem', 0),
      call('t2', 'pnpm test', 'failed', '\\x1b[30;41m FAIL \\x1b[0m parse > reads decimal hours\\n\\x1b[31mAssertionError: expected 60 to be 90\\x1b[39m', 1),
      { ...call('t3', 'pnpm build', 'pending', '\\x1b[36mvite v6.4.3 \\x1b[32mbuilding for production...\\x1b[39m\\n'), collapsed: false },
    ],
  });
</script>`,
    },

    {
        id: 'shell',
        title: 'A terminal to type in, with three commands',
        plugins: ['terminal'],
        html: `<!-- In your app: import '@aparte/plugin-terminal', and send the line to a real shell. -->
<aparte-shell cwd="~/tides" style="height: 20rem"></aparte-shell>

<script>
  const shell = document.querySelector('aparte-shell');
  const wait = (ms) => new Promise((done) => setTimeout(done, ms));

  shell.write('Type help for what this page can run.\\n');
  shell.run = async (line, { write, signal }) => {
    const [name, ...words] = line.trim().split(/ +/);
    if (name === 'help') { write('help, echo <words>, count\\n'); return; }
    if (name === 'echo') { write(words.join(' ') + '\\n'); return; }
    if (name === 'count') {
      for (let i = 1; !signal.aborted; i++) { write('\\x1b[36m' + i + '\\x1b[39m '); await wait(400); }
      return;
    }
    write(name + ': command not found\\n');
    return { exitCode: 127 };
  };
</script>`,
    },

    // ── Sub-agents ────────────────────────────────────────────────────────────
    {
        id: 'subagents',
        title: 'An agent hands three tasks to sub-agents, one line each',
        plugins: ['scenario', 'subagents'],
        html: `<!-- The model here is scripted: it hands the question to three sub-agents, which run
     through the real loop and call real tools. In your app:
     import { setupSubagents } from '@aparte/plugin-subagents'. -->
<aparte-chat placeholder="Ask the agent" style="height: 26rem"></aparte-chat>

<script>
  const { aparteGlobalConfig } = window.aparte;
  const { createScenarioProvider, scenarioSubagentTool } = window.apartePlugins.scenario;
  const { setupSubagents } = window.apartePlugins.subagents;

  // Each sub-agent has its own task and its own scripted model; read_file, search_docs and
  // run_command are tools the page registered, and they really run.
  const model = createScenarioProvider({
    id: 'delegating',
    name: 'Delegating',
    models: [{ id: 'delegating', name: 'Delegating' }],
    turns: [
      [{ text: 'Three questions, so three sub-agents.' }, { subagents: [
        { name: 'Reader', task: 'Read the parser', turns: [
          [{ wait: 600 }, { tool: 'read_file', input: { path: 'src/parser.ts' } }],
          [{ wait: 1800 }, { text: 'It splits each line on commas and never looks for quotes.' }],
        ] },
        { name: 'Searcher', task: 'Find what calls it', turns: [
          [{ wait: 1200 }, { tool: 'search_docs', input: { query: 'parse(' } }],
          [{ wait: 2400 }, { text: 'Two callers: import.ts and cli.ts.' }],
        ] },
        { name: 'Tester', task: 'Run the tests', turns: [
          [{ wait: 1800 }, { tool: 'run_command', input: { cmd: 'pnpm test' } }],
          [{ wait: 3000 }, { text: '12 pass, 1 fails on a quoted field.' }],
        ] },
      ] }],
      'All three are back: a comma inside quotes splits the field in two. The fix belongs in the parser.',
    ],
  });
  aparteGlobalConfig.registerAIProvider(model);
  aparteGlobalConfig.setModelConfig({ defaultProvider: 'delegating', defaultModel: 'delegating' });

  // The tool the model delegates with, and the plugin that draws its sub-agents.
  const { tool, handler } = scenarioSubagentTool(model);
  aparteGlobalConfig.registerTool(tool, handler);
  setupSubagents();

  // The call that hands the work over reads as a sentence above its sub-agents, with nothing behind it.
  aparteGlobalConfig.registerToolDisplay('delegate', {
    label: (s) => (s.status === 'resolved' ? 'Handed to three sub-agents' : 'Handing off to three sub-agents…'),
    details: false,
  });

  // What each call targets, so a line says what its sub-agent is doing: "read_file src/parser.ts".
  aparteGlobalConfig.registerToolSummary('read_file', (s) => String(s.toolCall.input.path));
  aparteGlobalConfig.registerToolSummary('search_docs', (s) => String(s.toolCall.input.query));
  aparteGlobalConfig.registerToolSummary('run_command', (s) => String(s.toolCall.input.cmd));
</script>`,
    },

    {
        id: 'subagent-view',
        title: "A sub-agent's conversation in a pane beside the chat",
        plugins: ['scenario', 'subagents'],
        html: `<!-- The chat alone until a sub-agent starts; then its conversation opens in the other pane.
     The model here is scripted. In your app: import { setupSubagents } from '@aparte/plugin-subagents'. -->
<aparte-split position="50" breakpoint="30rem" single style="height: 28rem">
  <aparte-chat id="chat" placeholder="Ask the agent"></aparte-chat>
  <aparte-subagent-view for="chat"></aparte-subagent-view>
</aparte-split>

<script>
  const { aparteGlobalConfig } = window.aparte;
  const { createScenarioProvider, scenarioSubagentTool } = window.apartePlugins.scenario;
  const { setupSubagents } = window.apartePlugins.subagents;

  const model = createScenarioProvider({
    id: 'delegating',
    name: 'Delegating',
    models: [{ id: 'delegating', name: 'Delegating' }],
    turns: [
      [{ text: 'A researcher can read it for you.' }, { subagents: [
        { name: 'Researcher', task: 'Find why quoted fields break', turns: [
          [{ thinking: 'Start with the parser itself.' }, { wait: 800 }, { tool: 'read_file', input: { path: 'src/parser.ts' } }],
          [{ text: 'The parser splits each line on commas. ' }, { wait: 900 }, { tool: 'search_docs', input: { query: 'quoted fields' } }],
          [{ wait: 900 }, { text: 'It never looks for quotes, so a comma inside a quoted field splits it in two.' }],
        ] },
      ] }],
      'The researcher found it: a comma inside quotes splits the field. The fix belongs in the parser.',
    ],
  });
  aparteGlobalConfig.registerAIProvider(model);
  aparteGlobalConfig.setModelConfig({ defaultProvider: 'delegating', defaultModel: 'delegating' });
  const { tool, handler } = scenarioSubagentTool(model);
  aparteGlobalConfig.registerTool(tool, handler);
  setupSubagents();

  // The view follows the sub-agent the chat announces, and the pane opens for it.
  const split = document.querySelector('aparte-split');
  const view = document.querySelector('aparte-subagent-view');
  document.getElementById('chat').addEventListener('aparte-subagent-start', (e) => {
    view.setAttribute('message-id', e.detail.messageId);
    view.setAttribute('agent-id', e.detail.agentId);
    split.removeAttribute('single');
  });
</script>`,
    },

    // ── Context gauge ─────────────────────────────────────────────────────────
    {
        id: 'context',
        title: 'How much of the context window a conversation uses',
        html: `<!-- The bar takes the room it is given; the ring takes none. -->
<aparte-composer-toolbar>
  <aparte-context window="128000" style="flex: 1"></aparte-context>
  <aparte-context window="128000" variant="ring"></aparte-context>
</aparte-composer-toolbar>

<script>
  // The gauge reads the usage each turn reports, and draws nothing before the first one.
  window.dispatchEvent(new CustomEvent('aparte-message-done', {
    detail: { usage: { inputTokens: 52000, outputTokens: 800 } },
  }));
</script>`,
    },
    {
        id: 'context-levels',
        title: 'The gauge past its warning and danger thresholds',
        html: `<aparte-composer-toolbar>
  <aparte-context window="128000" style="flex: 1"></aparte-context>
</aparte-composer-toolbar>
<aparte-composer-toolbar>
  <aparte-context window="100000" style="flex: 1"></aparte-context>
</aparte-composer-toolbar>

<script>
  // One reading, two windows: 82% of the first is past warn (75%), 105% of the second past danger (90%).
  window.dispatchEvent(new CustomEvent('aparte-message-done', {
    detail: { usage: { inputTokens: 105000, outputTokens: 400 } },
  }));
</script>`,
    },

    // ── Status line ───────────────────────────────────────────────────────────
    {
        id: 'status-line',
        title: 'A status line for what the app is doing',
        html: `<!-- Yours to turn on and off: core never shows it by itself. -->
<aparte-chat-bubble message-id="u1" data-role="user" content="Find where the transport is configured."></aparte-chat-bubble>
<aparte-chat-status visible text="Searching the docs…"></aparte-chat-status>`,
    },
    {
        id: 'status-line-dots',
        title: 'The status line with no text',
        html: `<aparte-chat-status visible></aparte-chat-status>`,
    },

    // ── Scroll rail ───────────────────────────────────────────────────────────
    {
        id: 'scroll-rail',
        title: 'A tick per question beside a long conversation',
        html: `<!-- A direct child of the chat. Scroll the transcript, or press a tick. -->
<aparte-chat style="height: 20rem">
  <aparte-chat-viewport>${LONG_THREAD}
  </aparte-chat-viewport>
  <aparte-scroll-rail></aparte-scroll-rail>
  <aparte-composer>
    <div class="aparte-composer-shell">
      <div class="aparte-composer-row">
        <aparte-composer-input></aparte-composer-input>
        <aparte-composer-send></aparte-composer-send>
      </div>
    </div>
  </aparte-composer>
</aparte-chat>`,
    },
    {
        id: 'scroll-rail-every',
        title: 'A tick for every message',
        html: `<aparte-chat style="height: 20rem">
  <aparte-chat-viewport>${LONG_THREAD}
  </aparte-chat-viewport>
  <aparte-scroll-rail every="message"></aparte-scroll-rail>
</aparte-chat>`,
    },

    // ── Compaction separator ──────────────────────────────────────────────────
    {
        id: 'compaction-notice',
        title: 'Where the model’s view of a long conversation starts, once the older turns are summarised',
        plugins: ['markdown'],
        html: `<!-- @aparte/plugin-compaction writes contextSummary on the first turn it keeps; the bubble
     draws the separator from it, and the turns above stay on screen. -->
<aparte-chat-viewport style="height: 24rem"></aparte-chat-viewport>

<script>
  document.querySelector('aparte-chat-viewport').setMessages([
    { id: 'u1', role: 'user', content: 'How do I export my data?', timestamp: Date.now() },
    { id: 'a1', role: 'assistant', content: 'Open Settings, then Data, and choose Export. You get a ZIP of your conversations and files.', timestamp: Date.now() },
    {
      id: 'u2', role: 'user', content: 'Can I schedule it every week?', timestamp: Date.now(),
      contextSummary: {
        summary: 'The user asked how to export their data; the assistant explained Settings, then Data, then Export, which produces a ZIP of conversations and files.',
        count: 2,
        createdAt: Date.now(),
      },
    },
    { id: 'a2', role: 'assistant', content: 'Yes: under Export, turn on Weekly export and pick the day.', timestamp: Date.now() },
  ]);
</script>`,
    },
];
