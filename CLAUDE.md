# CLAUDE.md — aparte

> **aparte** — scope `@aparte`, GitHub org `apartejs`, pronounced *"ah-par-té"* (French
> *aparté*: a line spoken aside; a private word taken "in aparte"). Bonus EN reading:
> *a part* = one composable piece.
>
> **What this repo is:** a **framework-agnostic AI-chat library** — vanilla Web
> Components (`@aparte/core`) + framework wrappers + opt-in providers/plugins.
> Publishable, backend-agnostic. It talks to any LLM through a **transport**:
> `AparteDirectTransport` (browser-direct, BYOK/local) or `AparteBackendTransport` (your
> `/api/chat`, key stays server-side).
>
> **What this repo is NOT:** the product. A privacy-first, 100%-in-browser
> assistant that consumes `@aparte/*` from npm **lives in its own separate repo**.
> The local-first / offline promise is the **product's**, never the library's.
> No routing, settings, or persistence here.
>
> Repo type: **NX monorepo + pnpm workspaces**. Default branch: `main`.

---

## 🎯 Karpathy principles — apply to every task

1. **Think before coding.** Plan in 3-4 lines first (problem, approach, what changes,
   what doesn't) before opening files.
2. **Simplicity first.** 30 lines of dumb code over 300 of clever abstraction. Reuse
   existing primitives. New layer **only** when duplication crosses 3 places.
3. **Surgical changes.** One concern per commit. No drive-by refactors.
4. **Goal-driven.** Every change ties to a user-visible behavior or a measurable metric
   (bundle size, latency, test pass). No "beautification" PRs.

---

## 🏗️ The cut — what lives here

```
apartejs/
├── apps/
│   ├── docs/                 Starlight (Astro) — EN-first, docs + live showcase
│   └── examples/             react · vue · svelte5 · angular · angular22 · vanilla (+ vanilla-dist)
│                             + kit-* (one app a kit: shadcn in React Base UI, Radix, Vue, Svelte; Material; a kit by hand)
│                             + agents-sdk (an Agents SDK agent over AG-UI, the article's demo)
│                             + agent (the agent to copy: it really reads, writes and runs, on 127.0.0.1)
│                             + expo (a phone; Expo Go on a device, `e2e/native` in CI)
├── e2e/                      Playwright browser smoke tests — drives the examples
├── packages/
│   ├── core/                 @aparte/core     — vanilla TS web components, ZERO deps
│   ├── engine/               @aparte/engine   — runStreamAgent (the loop, nothing else)
│   ├── locales/              @aparte/locales — nine languages, one entry each (EN = core's built-in)
│   ├── providers/            ai/: @aparte/provider-{openai-compat, ai-sdk, transformers, scenario}
│   │                         agent/: @aparte/runner-ag-ui (AG-UI agents, TanStack AI), runner-n8n (Chat Trigger)
│   ├── plugins/              @aparte/kit (our look: the sheet) + @aparte/plugin-{marked, streaming-markdown, shiki,
│   │                         model-selector (light), ask-user, approval, compaction, a2ui, terminal, speech}
│   ├── tools/                @aparte/docs-mcp — the docs as an MCP server (Node, not in the lib)
│   └── wrappers/             @aparte/{react, vue, svelte, angular} + kit-material (Angular Material draws the eight roles);
│                             @aparte/react-native (Expo, experimental)
└── nx.json
```

**Mental model**
- `@aparte/core` = the *engine surface* (web components, no framework, no deps).
- `@aparte/core/logic` = the same package without a page: `AparteLogicConfig`, a conversation, the
  parser, the transports. The boundary is an import graph, not a folder: `tsconfig.logic.json`
  compiles `src/logic.ts` and all it reaches without the DOM library, inside core's `typecheck`.
  `AparteConfig` extends `AparteLogicConfig` with everything that is drawn. Providers and runners
  import their values from `/logic`, their types from the root.
- `packages/core/src/roles/` = what core and the plugins ask a UI **kit** to draw: eight ROLES (`mountButton`
  … `mountTabs`), never elements. `contract.ts`, `fill.ts` and `filter.ts` know no DOM
  (`tsconfig.roles.json`); `engine.ts`, `opening.ts`, `page.ts`, `focus.ts` are what every role shares (who
  draws, the focus, what opens and closes); one file a role for its native drawing, in `aparte-n-*` classes
  no kit wears. `aparte-kit.ts` is our look, as classes, set by the root on a page that has none. What
  MOUNTS a kit's components is `@aparte/core/kit` (`roles/mounted.ts`), and travels with the kit. Six places of the chat
  ask for a role: a message's actions, Send, a conversation's menu, its name being changed, the question
  before it goes, the model list. A test finds what a role drew by its accessible name or its part
  (`src/__tests__/role-hooks.ts`), never by a class. A choice
  acts in the person's gesture; what the act opens or focuses next waits for the menu to have left. A new
  optional key in the contract is free, a new value of an existing key is a new contract number.
- `packages/core/src/session/` = one chat with no page. `createChatSession` is its public face
  (`AparteChatSession`, in `types/session.ts`), a layer over the two below: `ChatStore` holds the
  message tree and is the one place it is written (a value read never changes: each write puts a new
  object), `ChatSession` runs the turns, one per chat. What only a page can do it asks through
  `SessionPorts`, which `client/page-ports.ts` answers. `AparteClient` turns an event into a call on
  the session of its chat; the viewport and a wrapper's host draw the store. A chat that opens another
  conversation draws another store (`show-store.ts`). ONE file saves: `conversations/conversation-keeper.ts`,
  one keeper per conversation, holding its messages and never the element, for a session (`linkConversation`)
  and for the page (the controller). A reply left by its chat goes on with its store, its turn and its keeper
  in `conversations/live-conversations.ts`, and is handed back when a chat opens that conversation; a chat
  that keeps conversations lets go of its own when it is given a session (`offerKeeps`). Nothing in `session/`
  imports what draws (`the-session-knows-no-page.test.ts`), and it compiles without the DOM library.
- A test of a turn uses `packages/core/src/__tests__/turn-harness.ts`: events in, requests and
  messages out. Never a private method of the client or the session.
- `@aparte/engine` = the agent loop (`runStreamAgent`) that core can drive via a seam.
- `@aparte/plugin-streaming-markdown` = the Markdown a chat installs, on its own: it formats a reply
  while it streams and once it is done. Its parser is our fork (`@paulrichez/streaming-markdown`, its
  own repo). `@aparte/plugin-marked` is the other choice (HTML in a reply, marked extensions, reference
  links, HTML made on a server). `src/__tests__/same-as-marked.test.ts` holds the parser to what marked
  draws, with the differences we chose listed in it: that list only gets shorter. A parser not published
  yet runs under it with `APARTE_SMD=<path to smd.js>`.
- `providers/ai/*` = pluggable LLM adapters (wire-format only; consumer opts in).
- `providers/agent/*` = runners for agents that run their OWN loop elsewhere (AG-UI);
  they plug in as `streamRunner`, one level above a provider, and aparté runs no loop.
- A finished kit is INSTALLED. shadcn's four are files the site hands out as a registry
  (`scripts/gen-kit-registry.mjs`, computed from `apps/examples/kit-shadcn*`, so the file of the example is the file a
  reader gets, and its stylesheet is one file, the same in the four). Material's is `@aparte/kit-material`, on a number of
  its own (`OWN_NUMBERS` in `scripts/publishable.mjs`): it follows Angular Material's majors, not ours. A kit of one's
  own starts from `src/start/` of the examples and from `e2e/kit/check.ts`: the guide prints and serves those very files.
  `node e2e/kits/install.mjs --kit <name>` installs one as a reader does, in a new app, from a registry on this machine,
  and plays the kit suite on it.
- `wrappers/*` = thin framework bridges (React/Vue/Svelte/Angular). Each leaves on its element, under
  `Symbol.for('aparte.<framework>')`, its place in the framework's tree; `/kit`, an entry of its own, draws a
  kit's components there, so they read the app's contexts. A tag written by hand has no place to lend. What the
  four do the same is one test file a wrapper, `the-kit-draws-where-the-app-is`.
- `wrappers/react-native` is not a fifth one: no element, no `<aparte-*>`, but native components over
  `AparteChatSession`, so "a fix lands on all four" does not count it. It imports `react`, `react-native`
  and `@aparte/core/logic`, nothing else: what is native and optional (storage, insets, a better
  keyboard) is given by the app. It has a number of its own, on 0.x (`OWN_NUMBERS` in
  `scripts/publishable.mjs`), and Jest runs its tests (`pnpm test:native`): React Native supports no other
  runner. A reply is several rows of its list, one per Markdown block: the system keeps what is read in
  place by the rows, and one long row would slide under the reader. If a screen needs code of a turn, of
  the tree or of the saving, the session lacks something: it goes in core, with its test in Node.

**Out of scope** (added only on real demand): the consuming product app, the
markdown/highlight micro-packages, an eval harness, spoken conversation (dictation is
`@aparte/plugin-speech`).

**Deferred, with the trigger that would start them** — each was reasoned through and
put down on purpose, so a future session does not re-derive the answer from scratch:

- **Citations — DONE 2026-10-27.** Not a segment, and not markdown either: when a provider
  attaches them (an `url_citation` annotation with character offsets, Perplexity's
  `search_results`, the AI SDK's `source` parts) they are **annotations on a range of a
  text segment**, a shape neither a block nor a link can carry. So they are two typed
  fields on `AparteTextSegment` (`sources`, `citations`), never in the type union, carried
  by one `sources` stream event (offsets into the model call's text, rebased onto the
  segment by the adapter) and, for a non-streamed answer, a format adapter's
  `parseSources`. The trigger came: `openai-compat` (OpenAI, OpenRouter, Perplexity) and
  `ai-sdk` return them. The chip is placed by TEXT in the rendered DOM, not by provider
  (`renderers/citations.ts`), which is why it holds under every Markdown provider; the card
  is mounted beside the transcript because the bubble clips what it paints.
- **A shell plugin — DONE 2026-12-25, as `@aparte/plugin-terminal`, and it runs nothing.** What every
  product calls "a terminal" is a **tool call**: the app's tool runs the command and writes with
  `context.run.output()`, the plugin draws it under the row (a display's `details`) and in
  `<aparte-terminal>`, which reads the chat and keeps no copy. The tool's NAME belongs to the app
  (`bash`, `run_command`), because that is wire-format knowledge. What a command writes is text from
  elsewhere: `screen.ts` turns its escapes into classes of ours and nothing else, a colour into the
  nearest of eight taken from the theme, and `showHidden()` writes out what nobody could see. A
  terminal somebody types in stays the app's (the guide `build-an-agent` has the recipe), and so do a
  file tree and a tabbed pane (the Agent template has both, to copy).
- **Grouping consecutive tool calls — DONE 2026-11-09, as `setTurnSummary()`.** Off by
  default, because the reason to wait still holds for a reply with a few steps. The bubble
  MOVES existing rows into one `<details>` (`_syncTurns`), so what somebody opened stays open;
  what must be read stays out (awaiting approval, failed, a tool renderer); `rowOf()` is the
  one lookup, at two fixed levels, so a `data-segment-id` planted in prose takes no update.
- **Exporting the tool-row builders** so the default becomes a composable kit
  (`buildToolRow` + the Input/Output parts) rather than only a good default. Measured
  against the rule in #7 rather than assumed: the one in-repo consumer of
  `registerToolRenderer` is `@aparte/plugin-ask-user`, and it REPLACES the row with a
  receipt card, so it would not call such a builder. A layer no in-repo caller uses is a
  contract maintained for nobody. The trigger it waited for came (2026-10-24: the Assistant
  template wanted core's line with a list of sources behind it, and the research template had
  copied the whole row to get one) and was answered WITHOUT the builders: a display's
  `details` is either `false` (the line alone) or a function whose output stands in for
  Input/Output under core's line. *Trigger now: a consumer that wants to rearrange the line
  itself, or reuse the Input/Output parts beside its own body.*
- **The artifact rework (D7) — DONE 2026-08-29.** It was a bidirectional app protocol
  living beside the segment system (file-gen events the app dispatched,
  redownload/rehydrate, a preview builder, a binary cache, three ingestion modes, a
  built-in the engine executed outside any policy). It is `@aparte/plugin-artifacts`
  now, end to end: a real `create_artifact` tool, the card as a tool renderer on its
  structured result, the `<artifact>` grammar registered on the parser through
  `registerStreamBlock`, the same card as the segment renderer, and `onBinary` in place
  of the event handshake. Core keeps nothing artifact-shaped — what it gained is
  generic: the block-grammar seam (`registerStreamBlock`, the model conventions
  `<think>`/`<artifact>`/`<file>`/`<cite>` are one shape), `AparteToolRenderer.update`,
  and one rule in the history serializer (an unknown type contributes its `content`,
  else its `fallback`). Paul's second correction set the line — "la reconnaissance doit
  être plugin": not even the tag is core's.
- **The conversation id on the model request — not done, 2026-11-14.** Each turn carries
  `conversationId` on the RUN's options (`StreamRunOptions`, beside `messageId`; the issue's own
  proposal), which every runner receives — `createAgentStreamRunner` routes by it,
  `createAgUiRunner` runs the agent's thread in it — and on a tool's context. `AparteChatRequest`
  does not carry it: `requestInterceptor` and the handler's `prepareRequest` rebuild the request
  (an id there could vanish before a runner's `endpoint(...)` needs it), `AparteBackendTransport`
  serialises it whole to every existing backend, and no provider in this repo reads it — decision
  #7's test. *Trigger: a provider that keys something on the conversation, a prompt-cache key
  for one, which gives the field a consumer; then it goes on the request as well.* The chat
  tells the client through a reader its conversation controller leaves on the host
  (`conversations/open-conversation.ts`), read BEFORE the turn's first await.

---

## 🛠️ Stack

| Layer        | Tool                              | Why                                  |
|--------------|-----------------------------------|--------------------------------------|
| Monorepo     | NX + pnpm workspaces              | Incremental builds, workspace deps   |
| Lang         | TypeScript (strict; → strictest)  | Type safety                          |
| Engine       | Vanilla web components            | Framework-agnostic, zero deps        |
| Bundler      | Vite + tsc emit-decl-only         | ESM-only (browser-first)             |
| Tests        | Vitest                            | Root `vitest.workspace`              |
| Docs         | Starlight (Astro)                 | EN-first, docs + live showcase       |
| Wrappers     | React / Vue / Svelte / Angular    | each **peer + dev only**             |

---

## 🔒 Ratified decisions (revocable until first publish)

1. **Render hooks** return `HTMLElement | string` (generalized AvatarProvider pattern).
2. **Bubble**: both paths — `SyncableBubble` (full replacement, exists) + fine-grained
   hooks (`renderBubbleShell`/`renderAttachment`/`renderSiblingNav`) in V0.1.
3. **One action registry, and it serves the bubble only.** The composer and bubble registries
   were first merged behind a zone parameter; then the composer zone left (`d67148b3`): a
   composer button is an `<aparte-composer-action>` element the consumer writes in markup, not
   a registry entry. `AparteActionZone` is `'bubble'` alone, pinned by
   `the-registry-has-one-zone.test.ts`. A plugin that adds a composer control ships an element
   (as `@aparte/plugin-model-selector` does), never a registry entry.
4. **Wrapper slot parity — reached, then simplified.** `empty-state`, `above-composer` and
   one `toolbar` exist on **all four** wrappers (props in React, named slots elsewhere). Two
   things were learned getting there. (a) The parity had been reached long before this line
   said so — a decision list that describes the code has to be re-measured, not trusted.
   (b) The row used to be three POSITIONAL slots (`footer-left/center/right`) in three
   syntaxes, and they were cited in one clause of one enumeration on a page the first external
   consumer had read: he built a bar of his own under the chat rather than find them, and the
   JSDoc naming his exact case solved it the second he saw it. Hence the rule this line now
   carries: **a capability cited in passing, with no example, is functionally invisible** — it
   ships documented with a code block or it ships undiscovered (see the reachability/weight
   halves in #9). The positional names went with it: no chat library exposes left/right, CSS
   itself moved to logical properties, and a name that a right-to-left locale contradicts is a
   name that will lie. Placement is now the DOM order plus `margin-inline-start: auto`.
5. **Docs EN-first** (FR is a post-launch port). The locale packages (`@aparte/locales`)
   stay — that's data, not docs.
6. **ONE agent loop — revised 2026-08-28 (D1).** This line used to keep `_streamLoop`
   inline in core beside engine's `runStreamAgent`, on the premise "parity proven by the
   engine suite, not duplicated in maintenance". The audit falsified the premise: the
   same `create_artifact`+tool turn corrupted the history in TWO different shapes, one
   per loop, invisible to the parity suite precisely because they differ; ~20 "mirrors
   `_streamLoop`" comments; every loop fix landed twice. Decision: the stream types move
   down into engine (the mirror contract dies), core depends on engine (first-party,
   zero third-party deps — the badge is reworded, the principle is untouched), the
   inline loop is deleted and the adapter path — already proven equivalent — becomes THE
   path. "Core works without engine" survives at the install level (npm resolves it),
   not at the package-graph level. Executed in Lot C (`.claude/audit-2026-08-28.md` §6).
7. **Raw-prompt / prefix-cache serialization = a future `providers/*`, NOT a core or engine
   primitive.** The loop half is done (`StreamRunOptions.onHistoryAppend` lets the caller own
   the history, so a prefix-cache host — llama.cpp slots, vLLM — can drive the engine today).
   What is deliberately NOT in the library is rendering a tool inventory / calls / results into
   a **raw prompt**: that is per-model-family chat-template knowledge, i.e. wire format, and
   wire format lives in a provider (anti-pattern #1). Two apps have written their own
   (monaparte, bonaparte) and both target the same family, so a third duplication would teach
   nothing new — but no provider **in this repo** would consume such a serializer today
   (openai-compat and ai-sdk are message APIs, transformers has its own template), and a layer
   with no in-repo consumer is a contract maintained for nobody. The trigger to build it is
   shipping a raw-completion provider (`provider-llamacpp`), which gives it a consumer, a test
   surface (byte-stable prefix across turns) and a home — not a duplication count.
8. **A visible affordance core cannot honour end-to-end is not enabled by default.** Three
   tiers decide it: (a) honoured by core alone → **on** (the `‹1/2›` picker, the
   waiting indicator, the stop button; the model selector too once an app places it — it is a
   plugin, not part of the default composition). `copy` is the exception the other way: core
   honours it alone, yet it is **off** since 0.27.1 — a help widget or a support chat is read,
   not quoted, and a chat product turns it on in one line; (b) honoured only by an optional
   host — `AparteClient` or an app listening for the event → **off**, with one lever to turn
   it on (`setBubbleActions` for the action bar, `setHostHandlers` for everything else);
   (c) rendered only inside content the app produced (segments) → follows (b): a model
   emitting a terminal segment does not mean the app can run the command. `aparte-send` is
   the deliberate exception — without a host nothing answers a send either, but that is the
   primary function, and the failure is immediate and visible to the *developer*, not a lie
   told to the user. An undeclared affordance is not half-rendered either: no role, no tab
   stop, no pointer. The rule was discovered the hard way — attachments were made opt-in in
   0.4.0 for exactly this reason, and the sweep that followed found six more cases, none of
   which our own examples handled.
9. **A capability is never hostage to `AparteClient`, and never hostage to a bundle.**
   Two halves of the same rule, both learned from the first external consumer:
   (a) *reachability* — every capability ships as a standalone function
   (`setupMarkedProvider`, `setupShikiProvider`, `registerDefaultRenderers`, and the
   built-ins that now install themselves), because the guide that says "bring your own
   loop" cannot then require the object it told you not to construct; the client is one
   caller of a capability, never its gatekeeper. Corollary: make the wiring
   *introspectable* (`renderMarkdown`, `hasHighlightProvider`,
   `createStreamingMarkdownRenderer` returning `null`) so a consumer can test its setup
   in Node, without a DOM. (b) *weight* — a consumer must be able to control what a
   plugin makes their bundler emit. Runtime laziness is not distribution weight: a
   static import of a full grammar bundle costs every consumer 302 chunks whatever the
   options say, so the lever is a **separate entry point**
   (`@aparte/plugin-shiki/core`), not a flag. Measure before claiming either.
10. **The audit-night decisions (2026-08-28, D2–D7)** — taken against three criteria:
    the norm, the greatest number of consumers, agnosticism. Detail and evidence in
    `.claude/audit-2026-08-28.md` §5.
    - **D2** — the `_meta` channel is trimmed: `pipeline`, `artifactRaw`, `artifactXml`
      leave core (orchestration belongs to the product; the parser's native `<artifact>`
      path is the one path); `artifactHint` and `prefixSegments` stay AND get documented.
      `_meta` itself stays an open namespaced bag.
    - **D3** — the storage contract loses `memory`, `gallery` and `settings` (product
      schema; an adapter is the consumer's class and can carry its own methods). It keeps
      conversations and `AparteAttachmentRow`.
    - **D4** — the skeleton JS seam dies (`setSkeletonProvider` / `getSkeleton`, no
      consumer); the `.aparte-skeleton` CSS recipe stays in the display layer.
    - **D5** — `aparte-send` declares `modelId`/`providerId` (per-message model override).
    - **D6** — two legacies drop, as renames: the bubble's `role` attribute as message role
      (`data-role` only) and the viewport's `maxMessages` alias.
    - **D7** — the artifact rework: converge toward the tool/renderer seam (an artifact is a
      tool result rendered richly). Executed 2026-08-29 as `@aparte/plugin-artifacts` — see
      the "Deferred" list above for what core kept (a generic seam) and what left (all of it).

---

## ⚠️ Anti-patterns (don't)

1. **No third-party deps in `@aparte/core`.** The zero-dep promise — `@aparte/engine` is
   the one dependency, first-party (D1). Need markdown/highlight/etc.?
   → a `providers/*` or `plugins/*` the consumer opts into.
2. **No framework at the ROOT.** Angular/React/Vue/Svelte live **only** in their own
   wrapper package (peer + dev) and their example. Root = pnpm + NX + TS + vitest +
   changesets, period. Never let a framework leak into the root.
3. **No product logic here.** Routing, settings, persistence belong to the product.
   Core stays presentational + transport-agnostic.
4. **`workspace:*`** for every cross-package dep in `package.json`.
5. **Don't rebuild what nx caches.** Use `nx run`, not raw scripts, when a target exists.
6. **No product schema in a public contract.** A field whose JSDoc names a feature this
   library does not have ("the memory panel", "the orchestrator", "the gallery") is the
   product's schema wearing a `@aparte` type. Same family as #3, on the TYPES side — it
   is how `AparteMemoryFact` and the `_meta` pipeline got in. Before exporting anything,
   the three review questions: which seam? which in-repo consumer exercises it? honoured
   end to end? (`.claude/philosophie-agnosticite.md` §3.)

---

## 📜 Commands

```bash
pnpm install                 # bootstrap
pnpm build                   # all packages
pnpm test                    # vitest run (root)
pnpm e2e                     # browser smoke E2E (Playwright; run `pnpm e2e:install` once first)

nx build @aparte/core
nx test  @aparte/core        # `vitest run` in the package (a wrapper's server config too); one file: -- src/…
nx affected:test             # when touching shared packages (the e2e is `pnpm e2e`, not an nx target)
nx affected:build

pnpm run docs                # apps/docs (Starlight dev) — `run` required: bare `pnpm docs` hits npm's builtin `docs` command (opens the browser), which shadows the script
```

---

## ✅ Conventions & before you ship

- **On `next` (the 2.0), the full suite runs on the PR, never here.** Locally: the test of the file
  you touch, then the suite of its package, and the `check:*` your change concerns; once per PR, what
  CI cannot do (`e2e/breakage/run.mjs`, `e2e/breakage/tabs.mjs`, the `e2e/perf` benches, a page to
  look at). CI plays every step of the gate in about ten minutes, in every browser, and
  `check:gate-in-ci` holds it to that. One push per group of fixes: reproduce a red with its one
  test, fix, then push. Arm the merge (`gh pr merge <n> --auto --merge`) when the PR opens, unless
  Paul has something to look at; a sentence left to improve goes in the next PR, not in a push after
  a green run. A red with no link to the PR: rerun that job, note the test. `pnpm gate:full` runs
  once, before 2.0 ships.
- **On `main` (1.x), `pnpm gate:full` before the merge**: `pnpm gate` (34 steps, 28 of them
  `check:*`; count them with
  `node -e "const g=require('./package.json').scripts.gate.split('&&'); console.log(g.length, g.filter(s=>/pnpm check/.test(s)).length)"`)
  plus `pnpm e2e`. Once per lot, not per commit.
- The hooks only catch the cheap mistakes early: **pre-commit** lints the staged files and
  typechecks the projects they touch, and the tests when one is staged; **pre-push** refuses a
  direct push to `main` and runs nothing. `--no-verify` is never the answer; feature work goes on a branch + PR.
- **Conventional commits**, one concern per commit, each with the tests of what it touches green.
- **Never commit** `dist/`, `*.tsbuildinfo`, or `.claude/` — gitignored from day 1.
  Stage explicit files; don't `git add -A`.
- **No `Co-Authored-By` trailer.** Commit messages carry no attribution trailer of any
  kind — this line used to require one, which is why it kept coming back.
- Don't add `console.log` in `packages/core/` — now an eslint rule rather than a habit
  (`warn` and `error` stay allowed: core uses them to tell a developer their setup is
  incomplete).
- **A class file defines no element.** Core publishes one file per module and `sideEffects` names
  the root and `all.ts` alone, so a `customElements.define` at the top level of any other file is
  dropped by a consumer's bundler, with no error. Each element's file exports `defineX()`, one
  function and the only place its tag is defined. `src/elements.ts` (`@aparte/core/elements`) hands
  them out and defines nothing; `src/define-all.ts` calls them for the root; `src/all.ts`
  (`@aparte/core/all`, and `./browser`) is the root with every element. A new element goes in
  `elements.ts` and in `elements.node.ts`, whose functions do nothing. Same rule for anything else
  that acts on import. A core test gets the elements from `vitest.elements.ts`.
- **No import cycle in core, by value.** With a file per module the CONSUMER's bundler decides which
  file runs first, and a cycle then reads a constant before it exists: webpack's production build
  once loaded core with no element at all, with every test here green. `check:bundle-entries`
  refuses one; the fix is a file of its own for what both sides need, never a lazy read.
- **Core's private members ship under short names** (`packages/core/scripts/short-names.mjs`): every
  `_name` the sources call `private`, nothing else. So a private name is read on `this` alone: another
  object may come from another copy of core, whose table is not this one. Ask it by a method.
  `scripts/__tests__/short-names.test.ts` holds that, for core and for the packages around it.
- **No `import()` in core, nor in engine.** A bundler that writes one file refuses it: Vite builds a
  worker that way until its version 8, and a widget shipped as a script is one. `check:node-import`
  builds each entry into one file. Core's long warnings were moved to a file of their own once, and
  an app with a worker no longer built.
- **`typeof window` is not "there is a page".** React Native has a `window` with no
  `addEventListener`. Test what you are about to call: `hasPageEvents()` in core.
- **What an app downloads has a ceiling**: `apps/docs/src/data/scenario-budget.json`, in bytes, for
  a whole chat, a chat's elements alone, the logic and one helper. Two numbers each: `first`, what
  loads before anything is drawn, and `later`, what an `import()` brings. A package's own ceiling
  follows `--write`; a scenario's is edited by hand, and rises only in a commit of its own,
  `budget: …`. `node scripts/check-size-budget.mjs --explain chat` says what the first load is made of.
- **A built-in's CSS goes in `packages/core/src/styles/`, never in a
  `getStyles()` template literal.** What a UI kit replaces is in
  `packages/plugins/kit/src/styles/` instead (`button`, `field`, `kbd`, `dialog`, `menu`, `tabs`,
  `tooltip`, `select`, `progress-spinner`), with a `theme.css` of the variables only those read:
  core's sheets may not read one (`check:derived-vars`), since a page may have no kit.
  `@aparte/kit/styles.css` is ONE file, the kit's rules then core's, and that order is the cascade:
  `e2e/tools/sheet-diff.mjs <before.css> <after.css>` says property by property whether a move
  changed anything. Core's own sheets, one family each — count them, don't trust this line:
  `node -e "const s=require('fs').readFileSync('packages/core/src/index.ts','utf8');console.log((s.match(/^import '\.\/styles\//gm)||[]).length)"`.
  `theme.css` holds every token but the kit's (light palette, dark overrides, derived layer);
  `display/` and `surface/` the neutral layer; `segment/` and `components/` what core itself
  renders. You open one to change a value and another to change a look, and
  `aparte.css` no longer exists.

  **The import ORDER in `src/index.ts` is the cascade** — and it is now the SOURCE of
  that order, not a copy of it. Five readers each kept their own list and every one of
  them drifted: `check:derived-vars`, the docs' `gen-css-vars`, the test helper
  `src/__tests__/read-stylesheet.ts`, the landing page's variable count, and
  `styles/bundle.css`. Four now derive the list from the import block via
  `scripts/core-stylesheets.mjs`; `bundle.css` cannot (a bundler reads it as CSS) so
  `check:derived-vars` asserts it matches, import for import. Each also carries a floor,
  because a corpus that silently shrinks is the failure worth catching — the generator
  once reported 6 declared tokens instead of 286, and `bundle.css` had quietly fallen a
  sheet behind with no symptom but the docs site rendering without it. `responsive`
  stays last because it overrides. The `getStyles()` seam exists for a *consumer's*
  renderer, which
  cannot edit any of them and has no other way onto the page. Two measured reasons, not
  three: `check:derived-vars` reads only those sheets, so a derived declaration hidden in
  a renderer is unchecked; and CSS in a template literal is not read as CSS — a backtick
  closes the literal (it happened four times, once in the artifact card long before) and
  a `//` comment is just text, which is how a `safe-text` marker ended up rendered in an
  assistant's bubble. The reason that does *not* hold: reaching the generated CSS
  reference. `gen-css-vars.mjs` walks all of core's source, so a knob read from a `.ts`
  was already listed with its fallback as the default. (I first wrote that the move
  changed the generated file "by zero lines" — measured with `git diff` on a file
  `apps/docs/.gitignore` untracks, so it could not have shown anything. It did change:
  the "Read by" column moves. The claim it supports stands on the generator's own walk
  of `CORE_SRC`, not on that diff.)
- **The default look, and what is only its own.** A value everyone reads is in `theme.css`. What makes
  the default look itself (the parentheses, the serif of the titles) is `signature.css` in the kit, and
  every rule of it stops at a skin (`the-signature-stops-at-a-skin.test.ts`). `skins/classic.css` is the
  1.x by its values: a default that moves is given back there, in the same commit. `:root` reaches a
  chat for a literal, not for a value core works out (the anchored block of `theme.css`).
- **A skin is a shape; its colours are its first blocks, and nothing after them writes one**
  (`any-skin-in-any-colour.test.ts`). Below them every colour is worked out from the public variables, in the
  anchored block, by a formula that gives the skin's own colour back when nobody sets anything. Its second colour
  is `--aparte-skin-accent`. `--aparte-skin-night` (from `--aparte-ink-l`) says whether it is night: a palette may
  bring a skin the light it was not drawn in. A palette (`kit/src/styles/palettes/`) is values alone, the same names
  in each, heavier than a skin by one element. `look-palettes.spec.ts` finds what stays of the first colours, and
  what cannot be read. A colour a skin sets on a row leaks into the menu that row opens: set it on the row's own words.
- **A change of look is looked at.** `node e2e/tools/board.mjs <before> <after> <out> [group …]` draws
  both sides of every group, light and dark, desk and phone, from two builds of the site; `--theme`
  lays an app's sheet on both. Then: `look-*.spec.ts` (the measures), `public-knobs.spec.ts` (no public
  variable gone silent), and the kit's sheet before or after core's, which must draw the same.
- **The colours of series are one list**, `@aparte/core/drawing`: Chart.js, ECharts, Mermaid and the
  cards take theirs there. The code's are `aparteCodeTheme`, in `@aparte/plugin-shiki`.
- **Every class core emits is prefixed `aparte-`.** There was no written policy, which is
  exactly how it drifted: 146 prefixed component classes against 42 bare renderer ones.
  Core is light DOM on purpose, so the bleed goes both ways, and the outward one is the
  serious one — the rules were bare global selectors (`.error-message { }`), so importing
  the package restyled a host's own error messages. Inbound has already bitten us twice: a
  bare `nav` rule on this repo's own docs site moved the artifact card's tabs, and
  `.segment` is Semantic UI's base class. Two deliberate exceptions, both names other tools
  read: `language-*` on a code block, which highlighters look for, and `math-inline` /
  `math-display` on a maths placeholder, remark-math's names, which a Markdown provider writes
  and the code-language engine reads.
- **A component wears the recipe; it does not redraw it.** `aparte-btn`, `aparte-field`,
  `aparte-tag`, `aparte-checkbox`, `aparte-radio`, `aparte-icon` and the rest of the
  neutral layer own shape, spacing, states and focus. What a component adds is only what
  is genuinely its own — where it floats, the scrim it needs over a picture. Three rules
  follow, each learned by breaking it:
  - **Declare the recipe's token, don't out-specify the recipe.** `.aparte-composer-row`
    sets `--aparte-btn-size`; it used to be `.aparte-composer-row button`, a type
    selector, which also hit every button in a panel mounted inside that row. Its
    antidote in `base.css` had the same specificity, so which won came down to two
    imports, and splitting the sheets flipped it — the approval options came back as
    44×44 squares with their labels spilling out. A declaration only the intended reader
    can see needs no antidote and cannot be re-broken by a re-ordering.
  - **A per-component token that resolves to what the recipe already gives is an alias,
    not a knob.** The scroll button declared `--aparte-scroll-btn-bg: var(--aparte-surface-1)`,
    `-color: var(--aparte-text)`, `-border: var(--aparte-border)` and a hover to match:
    four names for exactly what `aparte-btn--surface` is. Core is light DOM, so a
    consumer can always write `.aparte-scroll-btn { … }` — a named knob earns its keep
    only when it parameterises something a selector cannot reach.
  - **A documented `@cssprop` must be read by a stylesheet.** When a component stops
    drawing its own radius and lets the recipe draw it, the component's token loses its
    last reader and stays in the JSDoc — so the generated page keeps offering a knob that
    does nothing. Ten had gone that way in one evening. `check:derived-vars` now refuses
    it; the fix is to feed the recipe (`--aparte-btn-radius: var(--aparte-radius-send-btn)`),
    not to delete the documentation.
- **Every glyph lives in `packages/core/src/icons/`, and carries no size.** Scattering
  SVG did not merely spread the source around, it let it DRIFT: three different ✕, two
  chevrons, `paperclip` and `scrollDown` duplicated byte for byte. A glyph carrying
  `width="14"` cannot also be the glyph a 12px slot needs, which is how that happened —
  size is `--aparte-icon-size` (or `--aparte-btn-icon-size` inside a button, which
  out-specifies it), declared by the container. `glyphs.ts` is the set core draws and
  doubles as the icon-provider keys; `extended.ts` is behind `@aparte/core/icons`,
  because the fallback record is read by a computed key and therefore ships whole.
- **One keyframe per motion, prefixed.** Four did a 360° turn (three identical, plus an
  unprefixed `tool-spin` nothing used and which could shadow a consumer's own rule).
  They live in `base.css` beside their consumers, since distance is how they multiplied.
  `check:derived-vars` refuses a duplicate, a dead one, an unprefixed one, and an
  `animation` naming a keyframe that does not exist — that last one is total silence:
  `aparte-icon-spin` was on the loading glyph and declared nowhere, so it simply sat still.
- **An empty state renders no chrome, and a recipe lives in the display layer.** Three
  lessons of the UI audit (2026-08-28, `.claude/audit-2026-08-28.md` §8): a turn with
  nothing to show paints neither name nor time (a tool-only turn, a turn stopped before
  its first token — both left an orphan header); a markdown table is prose and
  `prose.css` styles it like the rest (the sanitizer allowlisted tables that no sheet
  drew); and a tile recipe (`aparte-thumb…`) belongs in `display/`, never in a
  component's sheet — `composer.css` owned it and the bubble, which emits the same
  classes, rendered its file chips bare.
- A changeset entry for any package with an API/CSS change — and **its first line is the
  change, for the caller, at the top**: plain, imperative, no metaphor, scannable in one
  pass. Everything else (the reasoning, the measurement, the history) goes below it. None
  of it is cut; it is ordered, so a reader who needs only the first line does not pay for
  the rest. A changeset becomes the CHANGELOG entry which becomes the GitHub Release body,
  and that reader has ten seconds and one question: *do I have to touch my code?* The
  failure mode here is not vagueness, it is **elegance** — `A panel says whether the
  composer's button has an act, and a single choice settles on the click` is accurate,
  compact, and has to be read twice, where `Single-choice questions now answer on the
  click; there is no submit button to press` lands on the first. The same care that makes
  the work good is what makes it hard to skim, and only the order fixes it. Full rule in
  `CONTRIBUTING.md` → *How a changeset reads*.
- **A new package or feature lands behind a green gate**: tests + build + publint + a docs page
  (+ browser E2E via `pnpm e2e` for anything touching the framework boundary / rendering).
- Bundle-size-sensitive change? Check the `@aparte/core` size delta (badge must stay honest).

---

## 📚 Reference

- The generated CEM (custom-elements manifest) is the source of truth for the component API, surfaced in the Starlight docs.
- The **customization charter** (106 regions, LAUNCH / V0.1 / on-demand priorities) is the
  design spec; its LAUNCH scope is expressed in-repo via the generated CEM + a public
  "Customization" docs section — not copied wholesale.
- **The current audit and its lots live in `.claude/audit-2026-08-28.md`** (gitignored):
  findings with line references, decisions D1–D7 (§5), the three lots A/B/C (§6), the UI
  audit (§8), the repo-hygiene findings (§9) and the night journal (§11). Its siblings:
  `.claude/marche-2026-08-28.md` (the market), `.claude/roadmap-v1.md` (components,
  plugins, the alpha→beta and beta→v1 gates), `.claude/philosophie-agnosticite.md` (the
  seven agnosticism axes and the doctrine). A session that picks up a lot reads the
  audit file first.
