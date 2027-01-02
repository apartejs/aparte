# @aparte/plugin-approval

## 1.22.1

## 1.22.0

### Patch Changes

- c1cf8f2: With the loop on a server, opening a saved conversation no longer runs the tool that was waiting for a yes. If your own approval policy allows a call nothing should ever stop, a read or a question to the person, answer `{ verdict: 'allow', ungated: true }`.

  A policy that allows everything today (the _Auto_ mode of `@aparte/plugin-approval` for one) answered in the person's place as the conversation opened. They are asked now, about each call that waited. Once they have said yes to one, the policy answers for the calls the model makes next; after a no, the next try is asked about too. An `approvalResolver` of yours still decides.

  A tool of the page that is `ungated` goes on by itself, and so does one with no `needsApproval` that no policy speaks of; a call the server itself paused for an approval is always asked about. A policy that refuses still refuses. `@aparte/plugin-approval` says it of the reads you list, and of the tools you do not list that ask for no approval: a question of `ask_user` comes back as it was.

## 1.21.1

## 1.21.0

## 1.20.0

## 1.19.0

## 1.18.0

## 1.17.2

## 1.17.1

## 1.17.0

### Patch Changes

- 84b6aee: `createApprovalPolicy` is typed as ruling at once, so `policy(call)?.verdict` reads without an await.

  A core approval policy may now answer with a promise (apartejs/aparte#291), and the factory's return type used to be that wider policy type, so reading the mode's ruling by hand stopped typechecking. The policy it builds never was asynchronous; its type now says so, and it is still accepted by `setApprovalPolicy`.

## 1.16.0

## 1.15.1

## 1.15.0

## 1.14.0

## 1.13.1

## 1.13.0

## 1.12.2

## 1.12.1

## 1.12.0

## 1.11.0

## 1.10.1

### Patch Changes

- 3e390fc: `onApprovalModeChange` (and any listener typed from `approvalModeElement`) now receives `ApprovalModeChangeDetail`, whose `mode` and `previousMode` are `ApprovalMode`; drop the guard or cast you used to index a `Record<ApprovalMode, …>`.

  The switch and the `/approval` command only ever send one of the four modes, but the element's spec typed the detail as core's `AparteApprovalModeChangeEventDetail`, where both are `string`, so `createAparteElement(approvalModeElement)` called back with a `string`. `ApprovalModeChangeDetail` is new, exported from the plugin, and extends core's type, so a listener on the DOM event map keeps compiling. Core's type stays `string`, for a host that registers modes of its own.

## 1.10.0

### Minor Changes

- 5f96251: A plugin's element can now be used from React as a typed component: `createAparteElement(approvalModeElement)` from `@aparte/react`. Each plugin exports a spec for its element (`approvalModeElement`, `modelSelectorElement`, `triggersElement`, `diffElement`, `subagentViewElement`, `askUserElement`, and `artifactPanelElement` from `@aparte/plugin-artifacts/panel`), and Vue and Svelte type the tag from it with `AparteVueElement<typeof spec>` and `AparteSvelteElement<typeof spec>`.

  ```tsx
  const ApprovalMode = createAparteElement(approvalModeElement);
  <ApprovalMode
    labels={{ ask: "Ask first" }}
    onApprovalModeChange={(detail) => save(detail.mode)}
  />;
  ```

  The spec is core's new `AparteElementSpec` type — the tag, its attributes, the members it has only as a property, its events with the name each binds under, and what it reads at connect — with phantom generics, so the attribute, property and event types travel with the value (`AparteSpecAttributes`, `AparteSpecProperties`, `AparteSpecEvents` read them back). It is data and defines nothing. A plugin generates its specs from its manifest; a third party writes one literal and every wrapper binds it the same way, since a plugin can depend on core but never on a wrapper. In Angular, a plugin's element takes `CUSTOM_ELEMENTS_SCHEMA`, as any custom element does.

  Deprecated: `@aparte/plugin-model-selector/react`, `/vue`, `/svelte` and `/angular`. They keep working until the next major; use `modelSelectorElement` the same way as any other plugin's spec.

- b4ff550: Events sent from inside a chat now carry `targetId`, the id of that chat — `aparte-card-action`, `aparte-card-change`, `aparte-approval-mode-change`, `aparte-diff-comment` and the others — so a page with several chats can tell them apart. New: `chatIdOf(el)` and `dispatchChatEvent(el, type, detail)`.

  What carries it now: a message's `aparte-action`, `aparte-feedback`, `aparte-feedback-reason`, `aparte-message-info`, `aparte-branch-navigate`, `aparte-link-click` and `aparte-attachment-preview`; the composer's `aparte-composer-change`, `aparte-action-click` and `aparte-attachment-preview`; the viewport's `aparte-path-changed` and `aparte-segment-update`; `aparte-suggestion`; `aparte-model-change`; `aparte-approval-mode-change`; `aparte-trigger-select`; `aparte-card-action` and `aparte-card-change`; `aparte-diff-comment`; `aparte-artifact-open` and `aparte-artifact-version-change`. Their detail types gain `targetId?: string`; nothing is removed. A chat with no `id` names none, and the detail then has no `targetId` key.

  `chatIdOf(el)` is the rule core uses everywhere it needs an element's chat, exported: the `target` of the nearest aparté element that names one, else the id of the nearest `<aparte-chat>` or `[data-aparte-chat]` root that has one, across a shadow root. It replaces the copies the composer, the client, the bubble, the context gauge, the suggestions and the triggers each kept. `dispatchChatEvent(el, type, detail, { cancelable })` dispatches a bubbling, composed event with that `targetId` stamped on the detail (one the detail already has is kept) and returns what `dispatchEvent` returns: a plugin's element, or yours, sends its events the way core's do.

  The plugins that use them need `@aparte/core` 1.10.0.

### Patch Changes

- 81d38ee: An element handed a value it already holds no longer closes, unfocuses or resets what the person was doing in it — re-rendering a framework wrapper with the same props is now harmless.

  - `<aparte-triggers>`: re-setting `triggers` keeps the open list open, on the row the keyboard was on, when the trigger it shows is still declared at the same place; a child list opened from a row stays open, on its own row, while that row is still listed, and closes with it otherwise. The commands-and-mentions recipe re-set it on every React render, so the list opened on `@` and closed at once.
  - `<aparte-approval-mode>`: re-setting `labels` renames the options in place, so an open list stays open.
  - `<aparte-diff>`: re-setting `diff` with the change it shows — the same text or object, or an equal one, such as an inline `{ path, before, after }` — keeps the lines picked, the comment field and its text, the folds and the focus. The same object mutated into another change is drawn and coloured from its new text, and keeps the folds and the lines picked that still exist in it.
  - `<aparte-artifact-panel>`: re-setting `render` with the same function keeps the tab and the preview the reader chose.
  - `<aparte-conversation-list>`: re-setting `conversations` while a row's menu is open or a title is being renamed waits for them to end, instead of closing the menu and dropping what was typed.
  - `<aparte-suggestions>`: re-setting `suggestions` keeps the focused chip and the row's scroll.
  - An attribute written again with the value it has does nothing, on every element of core and the plugins (eleven of them redrew or rewrote their parts).

  `applyElementProps`, which every `AparteUi` and the generated React components use, now writes an attribute or a CSS variable only when it differs from the value it last wrote on that element; an object or a function is still assigned every time, because it may have been mutated in place (a Vue `push` behind a deep watch, a Svelte 5 proxy, Svelte 4's `arr = arr`). An element that changes its own attribute keeps what it did until the prop next changes, as the React components already behaved.

  A test reads every element of core and of the seven plugins with a manifest and holds each to this: an attribute written again makes no mutation under the element, and a property assigned again keeps the focus and what is open, selected or typed.

## 1.9.0

## 1.8.0

## 1.7.0

## 1.6.0

## 1.5.0

## 1.4.0

## 1.3.0

## 1.2.0

## 1.1.2

## 1.1.1

## 1.1.0

### Minor Changes

- 855778c: These plugins now add `/compact`, `/model` and `/approval` to `@aparte/plugin-triggers`' menu when it is on the page.

  They answer an event, so neither side depends on the other, and nothing changes without the menu. Turn one off with `setupCompaction({ commands: false })`, `setupApproval({ commands: false })` or `<aparte-model-selector commands="false">`.

## 1.0.2

## 1.0.1

## 1.0.0

### Patch Changes

- 2e5c5ab: The READMEs of the plugins and the framework packages now show a picture of what they draw. No code changes: nothing to do on your side.

  Each plugin README that draws something (Markdown, maths, diagrams, both chart libraries, the approval modes, the question panel, artifacts, the model selector, code highlighting, compaction) shows its own demo, taken from the live docs (`https://apartejs.dev/shots/<name>.png`). The four framework packages show an assistant reply with a card, a formula and a chart.

- Updated dependencies [26ddd6c]
- Updated dependencies [e97d464]
- Updated dependencies [0a6dd91]
- Updated dependencies [635f69b]
- Updated dependencies [224afde]
- Updated dependencies [2e5c5ab]
- Updated dependencies [67efebe]
- Updated dependencies [99fcc42]
- Updated dependencies [e97d464]
- Updated dependencies [048864d]
- Updated dependencies [99784ad]
  - @aparte/core@1.0.0

## 0.32.1

## 0.32.0

## 0.31.0

## 0.30.1

## 0.30.0

## 0.29.4

## 0.29.3

## 0.29.2

## 0.29.1

## 0.29.0

## 0.28.3

## 0.28.2

### Patch Changes

- 2d108c1: The npm page of each of these packages now links to its docs page; nine of them pointed at `/plugins/…` addresses that only redirect since the docs moved, and `docs-mcp` pointed at the site's home.

## 0.28.1

## 0.28.0

## 0.27.4

## 0.27.3

## 0.27.2

## 0.27.1

## 0.27.0

## 0.26.0

## 0.25.0

### Patch Changes

- 6fed78c: `<aparte-approval-mode>` and `<aparte-model-selector>` now wait for a server-rendered chat to hydrate before they draw.

  Placed in the toolbar of a server-rendered `<AparteChat>`, either tag drew itself as soon as its plugin was imported — before the framework had hydrated the page — so React found children it had not rendered and threw the server's HTML away (error 418). Both now honour `defer-hydration`, like core's own elements, and draw when the wrapper releases the chat. `<aparte-ask-user>` already did, through the `<aparte-elicitation>` it extends. An element of your own that draws itself on connect can do the same: call `deferHydrationOf(YourElement)` before `customElements.define`.

## 0.24.0

## 0.23.0

## 0.22.0

## 0.21.0

## 0.20.0

### Patch Changes

- 2d32326: `<aparte-approval-mode>` no longer warns "found no approval setup" when you follow the documented order: the tag in the page, then `setupApproval()` in the script that imports the plugin.

  Importing the plugin defines the element, so a tag already in the page bound before the `setupApproval()` call on the next line and warned about a setup that was about to arrive. The check now waits for that script to finish; with no setup at all, it still warns once.

- ff458c1: Importing `@aparte/core` (or the approval, artifacts, ask-user or model-selector plugin) from a Cloudflare Worker, a Vercel edge route or a Web Worker that webpack compiles with `target: 'webworker'` now resolves the DOM-free entry instead of the browser one, which failed at import on its first `extends HTMLElement`.

  The DOM-free entry was reachable through the `node` condition only, and those bundlers resolve `workerd`, `edge-light` or `worker` alongside `browser` and `import`. The exports maps now list `worker`, `workerd`, `edge-light`, `deno` and `bun` next to `node`, pointing at the same entry; a browser still gets the elements. A worker started inside a page build is not covered — `new Worker(new URL('./w.js', import.meta.url))` under Vite, or under webpack with its default `target: 'web'`: both resolve it with the browser's conditions, so it gets the browser entry. For core, import the new `@aparte/core/headless` there; the plugins have no such subpath, and how to run a provider or a plugin's tool in that worker is on the [Elements page](https://apartejs.dev/frameworks/elements/#on-the-server). `check:node-import` walks each published map with the conditions of webpack's worker target, wrangler and a Vercel edge route.

## 0.19.3

## 0.19.2

## 0.19.1

## 0.19.0

## 0.18.0

## 0.17.3

## 0.17.2

## 0.17.1

## 0.17.0

## 0.16.11

### Patch Changes

- 21dd3bc: The four plugins that ship a custom element now carry the `web-components` npm keyword; nothing changes in the code you import.

  Each already pointed `customElements` at its manifest, which is what the webcomponents.org catalogue reads, but only core carried the keyword the catalogue and npm search filter on. The five plugins that expose no element (compaction, marked, shiki, streaming-markdown, titler) are untouched: they have nothing to list there.

## 0.16.10

## 0.16.9

## 0.16.8

## 0.16.7

### Patch Changes

- 9df0877: Every package names its documentation page (`homepage`) — nothing in the code changes.

  npm shows the link first on each package page; none of the twenty had one. Each now
  points at its own docs page, verified live before it was written.

## 0.16.6

## 0.16.5

## 0.16.4

## 0.16.3

## 0.16.2

## 0.16.1

## 0.16.0

### Minor Changes

- 4123389: The `node` entry exports the `AparteApprovalMode` element type, so an SSR consumer on `node16`/`nodenext` can name it in a signature.

  `export type` is erased at compile time, so the entry stays DOM-free — `scripts/check-node-import.mjs` asserts it keeps importing without a document. The element itself is deliberately absent from that entry: it needs a `document`, and `import '@aparte/plugin-approval'` on a server registers the policy and nothing else.

- a91ac86: New package: `@aparte/plugin-approval` — approval modes for tool calls. `setupApproval({ classify: { read, write, exec }, mode })` installs a per-call policy from a classification of your tool names; the modes are `plan` (read-only tools run, the rest is refused with a reason the model reads), `ask` (every write or execution asks at the composer), `auto-edit` (writes run, executions ask) and `auto` (never asks). `<aparte-approval-mode>` is the switch, for `<aparte-composer-toolbar>`; `approval.setMode()` / `subscribe()` are the same switch from code. It executes nothing and stores nothing.

  The names are yours because they are wire format: no library can know that `run_command` executes and `search_docs` reads. A tool in no list keeps its own `needsApproval` (and runs under `auto`). Built on core's new `setApprovalPolicy()`.

- b6f4cc9: `setupAskUser` and `setupApproval` now take their options first and the config last, like every other `setup*` — `setupAskUser({ maxOptions: 6 })`, `setupApproval({ classify })`, and `setupAskUser({}, config)` for a scoped chat. `setupAskUser(config, options)` and `setupApproval(config, options)` no longer compile.

  The plugins overview stated the rule ("every `setup*` takes the config instance as its last argument, defaulting to the global") and these two broke it; the leading `undefined` the ask-user page had to write to reach the options was the symptom. Pre-1.0, a rename is a rename.
