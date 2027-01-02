import { defineConfig, devices } from '@playwright/test';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
import { canRunAngular22 } from './helpers/angular22';

/**
 * Browser smoke E2E across every example.
 *
 * One Playwright config boots every example app and drives them through the
 * SAME set of framework-boundary assertions (mount without runtime errors, the
 * model selector populates + ungates the composer, a message streams a reply in
 * the right order, and the transcript scrolls once it overflows). Everything the
 * jsdom unit tests couldn't see — and every M6 bug lived exactly here.
 *
 * The model API is network-mocked (see helpers/mock-llm.ts), so no key, no LM
 * Studio, and no network are required — the run is identical everywhere.
 */

const rootDir = resolve(dirname(fileURLToPath(import.meta.url)), '..');

/** Two checkouts tested at once on one machine: `E2E_PORT_SHIFT=100` moves the ports of one of them. */
const SHIFT = Number(process.env.E2E_PORT_SHIFT ?? 0);

// One fixed port per app (clear of Vite's 5173-5177 defaults used by manual dev).
const PORTS = {
    react: 5301 + SHIFT,
    vue: 5302 + SHIFT,
    angular: 5304 + SHIFT,
    vanilla: 5305 + SHIFT,
    'vanilla-dist': 5306 + SHIFT,
    svelte5: 5307 + SHIFT,
    // The same app as `angular`, its very sources, on Angular 22 — see apps/examples/angular22/README.
    angular22: 5309 + SHIFT,
    // A chat that wears a UI kit, and the kit conformance page — see apps/examples/kit-vanilla.
    'kit-vanilla': 5310 + SHIFT,
    'kit-shadcn': 5311 + SHIFT,
    'kit-shadcn-radix': 5312 + SHIFT,
    'kit-material': 5313 + SHIFT,
    'kit-shadcn-vue': 5320 + SHIFT,
    'kit-shadcn-svelte': 5321 + SHIFT,
    // The kits to copy for the popular libraries — see guides/kits.
    'kit-bootstrap': 5314 + SHIFT,
    'kit-daisyui': 5315 + SHIFT,
    'kit-mui': 5316 + SHIFT,
    'kit-vuetify': 5317 + SHIFT,
    'kit-antd': 5318 + SHIFT,
    'kit-mantine': 5319 + SHIFT,
    'kit-tailwind': 5322 + SHIFT,
} as const;

type AppKey = keyof typeof PORTS;

const url = (app: AppKey) => `http://localhost:${PORTS[app]}`;

/** Where each dev server runs. Its own `node_modules/.bin` content is what we invoke. */
const APP_DIRS: Record<AppKey, string> = {
    react: 'apps/examples/react',
    vue: 'apps/examples/vue',
    svelte5: 'apps/examples/svelte5',
    vanilla: 'apps/examples/vanilla',
    'vanilla-dist': 'apps/examples/vanilla-dist',
    angular: 'apps/examples/angular',
    angular22: 'apps/examples/angular22',
    'kit-vanilla': 'apps/examples/kit-vanilla',
    'kit-shadcn': 'apps/examples/kit-shadcn',
    'kit-shadcn-radix': 'apps/examples/kit-shadcn-radix',
    'kit-material': 'apps/examples/kit-material',
    'kit-shadcn-vue': 'apps/examples/kit-shadcn-vue',
    'kit-shadcn-svelte': 'apps/examples/kit-shadcn-svelte',
    'kit-bootstrap': 'apps/examples/kit-bootstrap',
    'kit-daisyui': 'apps/examples/kit-daisyui',
    'kit-mui': 'apps/examples/kit-mui',
    'kit-vuetify': 'apps/examples/kit-vuetify',
    'kit-antd': 'apps/examples/kit-antd',
    'kit-mantine': 'apps/examples/kit-mantine',
    'kit-tailwind': 'apps/examples/kit-tailwind',
};

// Vite dev server for `app`, forcing the port.
//
// Invoked as `node <vite entry>` from the app's own directory rather than through
// `pnpm --filter … exec vite`. Same server, one process instead of a chain of Windows
// `.cmd` shims (pnpm, then vite) — each of which can flash a console window, six times
// over, for every run. It also drops the reason the old form existed (`exec` was there to
// stop pnpm swallowing the `--` separator): there is no pnpm left to swallow anything.
/**
 * Reuse an already-running dev server? OPT-IN, not the default.
 *
 * `reuseExistingServer: !process.env.CI` — the old value — meant that in local runs
 * ANY dev server already listening on a example's port was silently adopted,
 * whatever code it was serving. It cost real time in this repo: a leftover Vite on
 * 5307 (the Svelte 5 example) served a build from before a packaging change, so
 * the suite reported green on code that was not under test, and nothing said so.
 *
 * CI was never affected. That is exactly what makes it dangerous: the check is
 * weakest in the one place a human runs it by hand and trusts the result.
 *
 * So the default now matches CI — always boot our own servers — and reuse is a
 * deliberate `E2E_REUSE_SERVERS=1`, the same shape as the `E2E_NO_FIREFOX` hatch
 * below. When it is off and a port is taken, `--strictPort` fails loudly, which is
 * the outcome we want over a quiet stale pass. When it is on, the run says so up
 * front, so a green result is never silently about someone else's build.
 */
const reuseServers = !process.env.CI && process.env.E2E_REUSE_SERVERS === '1';
if (reuseServers) {
    console.warn(
        '\n[e2e] E2E_REUSE_SERVERS=1 — a dev server already listening on a example'
        + '\n      port will be adopted AS IS. If it is serving an older build, this run'
        + '\n      passes on code that is not under test. Unset it before trusting a green.\n',
    );
}

function viteServer(app: AppKey) {
    return {
        command: `node node_modules/vite/bin/vite.js --port ${PORTS[app]} --strictPort`,
        url: url(app),
        cwd: resolve(rootDir, APP_DIRS[app]),
        reuseExistingServer: reuseServers,
        timeout: 120_000,
        stdout: 'pipe' as const,
        stderr: 'pipe' as const,
    };
}

// SvelteKit's dev server stalls when eight pages ask it for five hundred files each: its app is built,
// from the packages' sources as the others are (`--mode development`, see its vite.config.ts), then served.
function svelteKitServer(app: 'kit-shadcn-svelte') {
    const vite = 'node node_modules/vite/bin/vite.js';
    return { ...viteServer(app), command: `${vite} build --mode development && ${vite} preview --mode development --port ${PORTS[app]} --strictPort`, timeout: 180_000 };
}

// Angular uses its own CLI dev server (no Vite command to run). Same reasoning as viteServer: the
// CLI's own JS entry, no shim.
function angularServer(app: 'angular' | 'angular22' | 'kit-material') {
    return {
        command: `node node_modules/@angular/cli/bin/ng.js serve --port ${PORTS[app]}`,
        url: url(app),
        cwd: resolve(rootDir, APP_DIRS[app]),
        reuseExistingServer: reuseServers,
        timeout: 180_000,
        stdout: 'pipe' as const,
        stderr: 'pipe' as const,
    };
}

// The apps under test. `E2E_ONLY=react,vanilla` narrows the boot set (and the
// started servers) during local iteration; unset → all of them.
/** The loop on a server, for `agent-loop.spec.ts`: `apps/examples/_shared/agent-server.mjs`. */
const AGENT_PORT = 5399 + SHIFT;
const AGENT_SERVER = {
    command: 'node agent-server.mjs',
    cwd: resolve(rootDir, 'apps/examples/_shared'),
    // Any 2xx answers this: the server says hello to a GET.
    url: `http://localhost:${AGENT_PORT}/api/agent`,
    env: { AGENT_PORT: String(AGENT_PORT) },
    reuseExistingServer: reuseServers,
    timeout: 60_000,
    stdout: 'pipe' as const,
    stderr: 'pipe' as const,
};

const APPS: Record<AppKey, { server: ReturnType<typeof viteServer> }> = {
    react: { server: viteServer('react') },
    vue: { server: viteServer('vue') },
    svelte5: { server: viteServer('svelte5') },
    vanilla: { server: viteServer('vanilla') },
    'vanilla-dist': { server: viteServer('vanilla-dist') },
    angular: { server: angularServer('angular') },
    angular22: { server: angularServer('angular22') },
    'kit-vanilla': { server: viteServer('kit-vanilla') },
    'kit-shadcn': { server: viteServer('kit-shadcn') },
    'kit-shadcn-radix': { server: viteServer('kit-shadcn-radix') },
    'kit-material': { server: angularServer('kit-material') },
    'kit-shadcn-vue': { server: viteServer('kit-shadcn-vue') },
    'kit-shadcn-svelte': { server: svelteKitServer('kit-shadcn-svelte') },
    'kit-bootstrap': { server: viteServer('kit-bootstrap') },
    'kit-daisyui': { server: viteServer('kit-daisyui') },
    'kit-mui': { server: viteServer('kit-mui') },
    'kit-vuetify': { server: viteServer('kit-vuetify') },
    'kit-antd': { server: viteServer('kit-antd') },
    'kit-mantine': { server: viteServer('kit-mantine') },
    'kit-tailwind': { server: viteServer('kit-tailwind') },
};

// The apps that carry a UI kit run the kit's specs only: they are no chat site.
type KitApp = Extract<AppKey, `kit-${string}`>;
const isKitApp = (k: AppKey): k is KitApp => k.startsWith('kit-');

const only = process.env.E2E_ONLY?.split(',').map((s) => s.trim()).filter(Boolean) as AppKey[] | undefined;
const selected = (Object.keys(APPS) as AppKey[])
    .filter((k) => !only || only.includes(k))
    .filter((k) => k !== 'angular22' || canRunAngular22());

/**
 * The Agent Builder article's demo: an OpenAI Agents SDK agent served over AG-UI by
 * `apps/examples/agents-sdk`, page and agent in one Vite process, on the SDK's scripted
 * model — no key. Not one of the framework apps, so it runs only its three specs, in
 * Chromium; `E2E_ONLY=agents-sdk` picks it alone. The words come 120 ms apart so Stop
 * lands mid-reply.
 */
const AGENTS_SDK_PORT = 5308 + SHIFT;
const runAgentsSdk = !only || (only as string[]).includes('agents-sdk');
const AGENTS_SDK_SERVER = {
    command: `node node_modules/vite/bin/vite.js --port ${AGENTS_SDK_PORT} --strictPort`,
    url: `http://localhost:${AGENTS_SDK_PORT}`,
    cwd: resolve(rootDir, 'apps/examples/agents-sdk'),
    // The scripted model, whatever the shell exports: a real key would bill and answer
    // differently, and MODEL_BASE_URL without MODEL makes the server throw at load.
    env: { DEMO_DELAY_MS: '120', OPENAI_API_KEY: '', MODEL_BASE_URL: '', MODEL: '' },
    reuseExistingServer: reuseServers,
    timeout: 120_000,
    stdout: 'pipe' as const,
    stderr: 'pipe' as const,
};

const SMOKE = /framework-smoke\.spec\.ts/;
// The testing contract (`guides/testing.mdx` shows this file): type, send, wait, read, stop and a
// failed turn, reached through the contract's hooks and nothing else. On every example, because the
// whole claim is that the same lines drive all of them.
const TESTING_GUIDE = /testing-guide\.spec\.ts/;
const REAL = /real-model\.spec\.ts/;
const DEMO = /vanilla-dist\.spec\.ts/;
// The chat with no kit at all, from the published files (`no-kit.html`).
const NO_KIT = /[\\/]no-kit\.spec\.ts$/;
// A 1.x from npm and this build on one page, and the published n8n widget: the files as published too.
const TWO_VERSIONS = /[\\/]two-versions\.spec\.ts$/;
const AXE = /a11y\.spec\.ts/;
const LAYOUT = /bubble-layout\.spec\.ts/;
const STREAMING = /streaming-lifecycle\.spec\.ts/;
// Progressive arrival: the only suite that watches a reply COME IN rather than
// read it once it is complete. Needs the paced mock, so it belongs with the
// deep suites that exercise core's own streaming behaviour.
const PROGRESSIVE = /streaming-progressive\.spec\.ts/;
const ERRORS = /errors\.spec\.ts/;
const ACTIONS = /bubble-actions\.spec\.ts/;
const MULTICHAT = /multi-chat\.spec\.ts/;
const SEGMENTS = /segments\.spec\.ts/;
// The artifact card is a plugin's (`@aparte/plugin-artifacts`), installed by the vanilla
// and React examples — the two that run the deep suites — so its first browser spec
// runs where the plugin is set up.
const ARTIFACTS = /artifacts\.spec\.ts/;
const ATTACH = /attachments\.spec\.ts/;
const SELECTOR = /model-selector\.spec\.ts/;
const TOOLBAR = /composer-toolbar\.spec\.ts/;
// A key typed in the chat returns to the input. On all five, like TOOLBAR: the composer has
// to find "the chat" around it, which is `<aparte-chat>` in raw core and under Angular and a
// `[data-aparte-chat]` div under React, Vue and Svelte.
const TYPE_TO_FOCUS = /type-to-focus\.spec\.ts/;
const ARROW_UP_EDIT = /arrow-up-edit\.spec\.ts/;
const QUOTE = /quote-selection\.spec\.ts/;
const REGENERATE_WITH = /regenerate-with\.spec\.ts/;
const CONTINUE = /continue\.spec\.ts/;
const REASONING = /reasoning-level\.spec\.ts/;
// The scroll button's rendered geometry (sticky vs the spacer). Both transcript
// modes matter: vanilla is core mode (absolute button), react is framework-managed
// (sticky inside the scrolling host) - where it floated `padding + spacer` too high.
const SCROLL_BTN = /scroll-button\.spec\.ts/;
// #105 — opening a tool row (a <details>) gives the spacer back the room it takes. Both
// transcript modes, like SCROLL_BTN: core mode (vanilla) and framework-managed (react).
const TOOL_ROW_SPACER = /tool-row-spacer\.spec\.ts/;
// The scroll rail, on the one example that mounts it. Its unit suite runs in jsdom, where
// nothing is laid out and the observers are stubs, which is how a rail that rebuilt itself
// every frame and clipped past sixteen ticks stayed green for a release. Geometry, focus
// survival and where a jump lands need an engine — three of them, since the loop measured
// 61/s in Chromium and 146/s in Firefox.
const SCROLL_RAIL = /scroll-rail\.spec\.ts/;
// The chat SITE around the vanilla chat: the conversation list, the header title, the
// new-chat button, the drawer, the theme toggle — the example's own glue.
const CHAT_SITE = /chat-site\.spec\.ts/;
// overlay-composer geometry: the full-column scroll surface, the floating stack's
// clearance, and the pinned reader surviving a composer that grows.
const OVERLAY = /overlay\.spec\.ts/;
// #57 — the send glides to the top of the view and nothing cuts it: the writes and the
// per-frame curve, against a real layout.
const SEND_GLIDE = /send-glide\.spec\.ts/;
// The loop on a SERVER: the site under `?agent=` sends its turns to the agent server
// below, and an approval travels across the network — pause, panel, resume, reload.
const AGENT_LOOP = /agent-loop\.spec\.ts/;
// #56 — an older message's action bar hangs under its text, in the gap, and reserves no row.
const ACTION_BAR_BELOW = /action-bar-below\.spec\.ts/;
const RESPONSIVE = /responsive\.spec\.ts/;
// The waiting-state contract (was `fixme` until the built-in indicator landed).
const PENDING = /pending-state\.spec\.ts/;
// Two chats, two configs, and a tool that must ask the user.
// `react` ONLY — because only the react example has the workbench view. It has to
// be a WRAPPER (raw core has no `bind()`, so `vanilla` cannot reproduce the bug),
// and porting the view to the other three was dropped: the components that will
// plug into it do not exist yet, so the copies would be rewritten before they were
// read. The cost is stated rather than hidden: Vue, Svelte and Angular's `bind()`
// timing is covered by unit tests only. Wire this in for an app the moment it
// gains the view.
const INSTANCE_CONFIG = /instance-config\.spec\.ts/;
// The settings a consumer changes first — system prompt, endpoint, token.
// Runs on the two examples that HAVE the view, and is not ported to the other
// three: this is app chrome, not a wrapper-boundary claim, so proving it once was
// enough — the remaining examples would be four more copies of a form. Contrast
// INSTANCE_CONFIG above, which HAS to run on a wrapper, because the bug it covers
// is produced by `bind()` firing post-mount and raw core has no equivalent.
const SETTINGS = /settings\.spec\.ts/;
// The elicitation panel: a tool that has to ASK the user. `vanilla` only, and
// deliberately — raw core, hand-written markup, an attachment picker really in the
// DOM, and the app the first real test session used. Nothing exercised this surface
// in a browser before, because no tool ever reached the model, so nothing could
// make the panel appear.
const ELICITATION = /elicitation\.spec\.ts/;
// A segment's own identity and span, plus the app-side line built from it.
// `vanilla` only, same reasoning as LAYOUT: the "Thought for 1.4s" wrapper is APP
// code that lives in the vanilla example, so porting it to the other four would be
// four more copies of a `toFixed` proving nothing about the wrapper boundary. The
// DATA half is covered on both segment-array owners by the unit suite; this is the
// only place the whole chain — provider mock, parser, owner, bubble — runs.
const SEGMENT_META = /segment-metadata\.spec\.ts/;
// The derived CSS-variable layer. `vanilla` only, same reasoning as LAYOUT: it is
// core's own stylesheet, identical under every wrapper. It is deliberately NOT
// wrapper-parity work — but it IS in vanilla's list precisely so it also runs under
// WebKit, the engine this config already calls out as the likeliest to diverge on
// custom-property behaviour. jsdom cannot host it at all: it does not substitute
// `var()`, so every assertion in that spec passes there on a broken stylesheet.
const THEMING = /theming\.spec\.ts/;
// `hidden` on a kit element, whatever whitespace separates its classes. `vanilla-dist`
// only: it has core's stylesheet as published and minified, which is where an escape in a
// selector string could be rewritten into another character, and a page with no skin. The
// `vanilla` example's shared stylesheet carries a bare `[hidden] { display: none }` of its
// own, under which everything this spec hides is hidden whatever core's rule says, so there
// the spec would pass on any stylesheet. Source-shape tests were green while a tab and a
// newline did not work; only an engine can say.
const HIDDEN_ATTRIBUTE = /hidden-attribute\.spec\.ts/;
// The one stylesheet of `@aparte/kit`, and core's beside it. `vanilla-dist`: the sheets as published.
const KIT_SHEET = /[\\/]kit-sheet\.spec\.ts$/;
// `data-aparte-skin` in the cascade: what a browser makes of it on a dark machine.
const SKINS = /[\\/]skins\.spec\.ts$/;
// The look a chat has when nobody asks for one, and the public settings that change it. The sheets as published.
const LOOK = /[\\/](default-look|public-knobs|composer-composition|look-\w+)\.spec\.ts$/;
// The shell layouts: <aparte-split> dragged, arrowed and stacked, and the application
// shell's drawer. `vanilla` only, because it is the app that HAS the layouts
// (`?layout=split`, `?layout=shell`) — and it is the whole point of them: a pointer
// drag has no jsdom equivalent (no layout, no PointerEvent, no pointer capture), and
// the case the drag scrim exists for is a pointer crossing an <iframe>, which only a
// real engine can produce. Anchored on the separator so it does not also match
// `bubble-layout.spec.ts`.
const SHELL_LAYOUT = /[\\/]layout\.spec\.ts$/;
// The launcher: a chat floating in a corner of the window, a card that becomes a sheet on
// a phone. `vanilla` only, for SHELL_LAYOUT's reason — it is the app with `?layout=launcher` —
// and because what can be wrong is geometry (fixed in a corner, the sheet filling the window)
// and the focus moving in and out, neither of which jsdom has.
const LAUNCHER = /launcher\.spec\.ts/;
// The transcript as a keyboard surface. `vanilla` only, and for the same reason
// THEMING is: it is core's own DOM and stylesheet, identical under every wrapper —
// but vanilla is in WEBKIT_APPS, and WebKit is the entire point here. Chromium and
// Firefox give an unfocusable overflow box a keyboard scroll of their own, so the
// defect this covers is invisible in two of the three engines, and jsdom — which has
// no layout and no scrolling at all — cannot host it in any of them.
const TRANSCRIPT_KEYS = /transcript-keyboard\.spec\.ts/;
// The approval gate: a tool that must be approved, the four modes, and what the model is
// told when a call does not run. A DEEP suite rather than a per-app one — the mechanism is
// core's and the panel is core's DOM — but it runs on the two apps that mount the switch
// through DIFFERENT mechanisms (vanilla writes the tag, react passes `<AparteUi>` through
// the toolbar prop), which is the half a unit test cannot reach.
const APPROVAL = /approval\.spec\.ts/;
// A real double click, on the controls that become something else under the pointer. On Firefox too:
// each engine counts the clicks of a series by itself.
const DOUBLE_CLICK = /[\\/]a-double-click-is-one-act\.spec\.ts$/;
// A tool call drawn by a component of the page's framework (`?framework-card`): the wrapper's
// declaration, its context, and the unmount. Every framework app.
const FRAMEWORK_TOOL_UI = /framework-tool-ui\.spec\.ts/;
// A live card of `@aparte/plugin-cards` (`?plugin-card=stock`): what its `onChange` returned must
// outlive what each framework does to a message on screen — a save, a follow-up turn, the
// conversation reopened. On every example: the framework is the variable.
const PLUGIN_CARDS = /plugin-cards\.spec\.ts/;
// Sub-agents (`@aparte/plugin-subagents`, the scripted model's `delegate`): one line per sub-agent,
// written into a segment of the message the framework mirrors, and kept out of the reply. On every
// example, PLUGIN_CARDS' reason: what each framework does to a message on screen is the variable.
// Anchored, so it does not also match `agents-sdk-subagents.spec.ts`.
const SUBAGENTS = /[\\/]subagents\.spec\.ts$/;
// A sub-agent's conversation UNDER its line: tool rows inside a tool row, and its reasoning
// written slowly. Core's cascade and the viewport, the same under every wrapper: vanilla (core
// raw, WebKit too) and react, the wrapper the desktop agent that found #270 and #271 runs.
const SUBAGENT_TRANSCRIPT = /[\\/]subagent-transcript\.spec\.ts$/;
// Every way a line and the calls under it can be, drawn straight into the transcript by the
// vanilla example's harness (`?harness=nested-rows`): core's cascade, the same under every
// wrapper, so vanilla carries it, WebKit too.
const NESTED_ROWS = /[\\/]nested-rows\.spec\.ts$/;
// What a reply being written must not do to somebody reading it: move the thread (#270), or close
// what they opened (#313, #314). The space under the reply and the rows of the message are core's
// in raw core, and kept by each framework's render under a wrapper, so every example.
const THREAD_STILL = /[\\/](?:thread-holds-still|what-the-reader-opened|what-is-read-holds-still)\.spec\.ts$/;
// The last of them in every engine, under a wrapper too: what holds what is read is ours in the three, and under a
// wrapper the element itself scrolls.
const READ_STILL = /[\\/]what-is-read-holds-still\.spec\.ts$/;
// A conversation moved between the app's groups (`moveTargets`), by a real drag and by the menu
// with the keyboard (`?harness=conversation-move`): core's list, the same under every wrapper,
// so vanilla carries it, WebKit too, where drag and drop is the browser's own.
const CONVERSATION_MOVE = /[\\/]conversation-move\.spec\.ts$/;
// A toast shown from an action in a kit dialog (`?harness=toast-in-dialog`): a modal dialog makes
// everything outside it inert, which jsdom does not model. Core's, the same everywhere: vanilla
// carries it, WebKit too.
const TOAST = /[\\/]toast\.spec\.ts$/;
// What only a computed style or a box can say: `display-defects.spec.ts`.
const DISPLAY = /[\\/]display-defects\.spec\.ts$/;
// Escape closes one thing, and an arrow stays in its group: `one-key-one-thing.spec.ts`.
const ONE_KEY = /[\\/]one-key-one-thing\.spec\.ts$/;
// An agent's activity drawn by the renderer the site registers for its type, updated in place.
// Core's own drawing, the same everywhere: vanilla carries it.
const ACTIVITY = /[\\/]activity\.spec\.ts$/;
// The links a reply holds (#205): a new tab by default, same-site ones included, and the app's
// handler routing a same-site one under `?links=route`. On every example: the handler is each
// framework's own spelling of `aparte-link-click`, which is the variable. Anchored, so it does
// not also match a spec that merely ends in `links`.
const LINKS = /[\\/]links\.spec\.ts$/;
// An edit drawn by `@aparte/plugin-diff` under its tool's line, and a comment on a line sent back
// as a review. On vanilla and React: the reply is core's in one and mirrored by a framework in
// the other, and the element holds the reader's comment across what each does to a message.
const PLUGIN_DIFF = /plugin-diff\.spec\.ts/;
// The commands an agent runs, drawn by `@aparte/plugin-terminal` under their line and in a pane
// beside the chat (`?terminal`). On vanilla in the three engines, and on React, which mirrors a reply.
const PLUGIN_TERMINAL = /plugin-terminal\.spec\.ts/;
const PLUGIN_A2UI = /plugin-a2ui\.spec\.ts/;
// Dictation (`@aparte/plugin-speech`): words written in a field the browser edits, with the
// recogniser scripted. On vanilla, in the three engines: the caret, the focus and the text of a
// contenteditable are what differs between them. `-recorded` is a real recorder on Chromium's
// fake microphone, and skips elsewhere.
const PLUGIN_SPEECH = /plugin-speech(-recorded)?\.spec\.ts/;
// The same button in a wrapper's `toolbar` slot: on the five, since who creates the element and
// renders around it is the variable.
const PLUGIN_SPEECH_TOOLBAR = /plugin-speech-toolbar\.spec\.ts/;
// A compaction end to end: the plugin every example sets up, a small window, the separator
// drawn by the bubble, the request read off the mock. A DEEP suite — the plugin and the
// separator are the same everywhere — on the two apps where the bubble is drawn by core and
// by a framework, which is the boundary a separator inside the bubble has to cross.
const COMPACTION = /compaction\.spec\.ts/;
// Maths and diagrams drawn while the reply streams: core's engine, real KaTeX and real
// Mermaid, and each Markdown provider a site can pick. A DEEP suite — the drawing is
// core's DOM — and Firefox's on vanilla, the third engine to lay a formula out.
const MATH = /math-diagrams\.spec\.ts/;
// One Markdown plugin draws the reply, streaming and finished: nothing moves when it ends. DEEP.
const ONE_MARKDOWN = /one-markdown-engine\.spec\.ts$/;
// Citations: a provider's annotations read by the real provider, placed by core in the
// rendered text, the card mounted beside the transcript. DEEP, and Firefox's on vanilla.
const CITATIONS = /citations\.spec\.ts/;
const TRIGGERS = /triggers\.spec\.ts/;
const TURN_SUMMARY = /turn-summary\.spec\.ts/;
// Right-to-left, measured in a browser (the unit test reads the sheets). Vanilla carries it, so
// it runs in Chromium and WebKit; the frameworks mount the same elements and the same CSS.
const RTL = /right-to-left\.spec\.ts/;
// The performance budget: chunk to paint, and 500 messages. Not in any app's suite: it runs as its
// own project (`performance`, Chromium, on vanilla's page — the frameworks mount the same
// elements), alone, with one worker — see the spec's header for why a time cannot share the box.
const PERF = /performance\.spec\.ts/;
// The conversation persistence guide's recipe (`?controlled-conversation`): the created conversation
// handed back to the chat while its first reply streams. Each wrapper forwards the prop its own
// way, so it runs on the five framework examples; vanilla has no prop to hand back.
const CONTROLLED = /controlled-conversation\.spec\.ts/;
// A person takes the conversation over from the AI and hands it back (`?handoff`): a notice, an
// advisor's messages under their name and picture, a note on the person's message, all written
// by the app through the chat's own API while the AI is off. On every example: each wrapper
// mirrors a message it did not write, which is the variable.
const HANDOFF = /[\\/]handoff\.spec\.ts$/;
// A reply being written survives a reload (`?persist`, `?idb`): saved as it streams and as the
// page hides, it comes back as it stood under the interrupted note. Vanilla only: the save is the
// controller's, which every wrapper uses as it is; the variable is the browser's unload.
const REPLY_RELOAD = /[\\/]reply-survives-reload\.spec\.ts$/;
/** A reply that goes on when another conversation is opened: what a wrapper does with the store it is handed. */
const BACKGROUND_REPLY = /[\\/]background-reply\.spec\.ts$/;

// The two Angular benches are the same sources: this one checks that each runs its own major.
const ANGULAR_MAJOR = /angular-major\.spec\.ts/;

// Which specs a given app runs.
//
// - Every framework app runs the boundary smoke + the a11y scan: those are about
//   the wrapper boundary, so they must run five times.
// - The deep behaviour suites (turn lifecycle, failure paths) exercise core's own
//   DOM/CSS, which is identical everywhere. Running them on `vanilla` (core raw)
//   and `react` (the reference wrapper, and what the first real consumer uses)
//   proves them without paying five times the wall clock.
// - `bubble-layout` stays vanilla-only: it injects a message straight into the
//   viewport to assert core's CSS geometry, and in framework-managed mode the
//   framework owns the DOM, so such an injection renders no bubble by design.
// - vanilla-dist owns the human-in-the-loop suite and consumes core's built dist.
const DEEP: RegExp[] = [TRIGGERS, TURN_SUMMARY, STREAMING, PROGRESSIVE, ERRORS, ACTIONS, SEGMENTS, ARTIFACTS, ATTACH, SELECTOR, RESPONSIVE, SCROLL_BTN, TOOL_ROW_SPACER, OVERLAY, SEND_GLIDE, ACTION_BAR_BELOW, APPROVAL, DOUBLE_CLICK, COMPACTION, MATH, ONE_MARKDOWN, CITATIONS];
const suiteFor = (k: AppKey): RegExp[] =>
    // vanilla-dist also runs THEMING: its page has no skin at all (a bare
    // `<aparte-chat>`, core's own default composition), which is exactly where the
    // dark-derivation assertion can go back to being exact (`toBe`, not `toContain`)
    // — see theming.spec.ts's own per-project branch (RA-14).
    k === 'vanilla-dist' ? [DEMO, NO_KIT, TWO_VERSIONS, THEMING, HIDDEN_ATTRIBUTE, KIT_SHEET, SKINS, LOOK] :
    k === 'vanilla' ? [SMOKE, BACKGROUND_REPLY, TESTING_GUIDE, REAL, AXE, RTL, LAYOUT, SHELL_LAYOUT, LAUNCHER, TRANSCRIPT_KEYS, MULTICHAT, PENDING, TOOLBAR, TYPE_TO_FOCUS, ARROW_UP_EDIT, QUOTE, REGENERATE_WITH, CONTINUE, REASONING, SETTINGS, ELICITATION, SEGMENT_META, THEMING, SCROLL_RAIL, CHAT_SITE, AGENT_LOOP, PLUGIN_CARDS, SUBAGENTS, THREAD_STILL, SUBAGENT_TRANSCRIPT, NESTED_ROWS, CONVERSATION_MOVE, TOAST, ONE_KEY, DISPLAY, ACTIVITY, PLUGIN_DIFF, PLUGIN_TERMINAL, PLUGIN_A2UI, PLUGIN_SPEECH, LINKS, HANDOFF, REPLY_RELOAD, ...DEEP] :
    k === 'react' ? [SMOKE, BACKGROUND_REPLY, TESTING_GUIDE, REAL, AXE, CONTROLLED, TOOLBAR, TYPE_TO_FOCUS, ARROW_UP_EDIT, QUOTE, REGENERATE_WITH, CONTINUE, REASONING, INSTANCE_CONFIG, SETTINGS, CHAT_SITE, AGENT_LOOP, FRAMEWORK_TOOL_UI, PLUGIN_CARDS, SUBAGENTS, THREAD_STILL, SUBAGENT_TRANSCRIPT, PLUGIN_DIFF, PLUGIN_TERMINAL, PLUGIN_A2UI, PLUGIN_SPEECH_TOOLBAR, LINKS, HANDOFF, ...DEEP] :
    // svelte5: besides the boundary, the three deep suites whose path goes through what the
    // component itself owns, since its messages are bindable state: the turn's lifecycle
    // (the messages it mirrors), the segments it hands to core, and the approval switch
    // mounted through its `toolbar` snippet. Not ELICITATION: that suite drives
    // vanilla's own page.
    k === 'svelte5' ? [SMOKE, BACKGROUND_REPLY, TESTING_GUIDE, REAL, AXE, CONTROLLED, TOOLBAR, TYPE_TO_FOCUS, ARROW_UP_EDIT, CHAT_SITE, AGENT_LOOP, STREAMING, SEGMENTS, APPROVAL, FRAMEWORK_TOOL_UI, PLUGIN_CARDS, SUBAGENTS, THREAD_STILL, PLUGIN_SPEECH_TOOLBAR, LINKS, HANDOFF] :
    // TOOLBAR runs on all five: it measures the same row rendered by five different
    // mechanisms (hand-written markup, a React prop, a Vue named slot, a Svelte snippet,
    // Angular content projection). Parity is exactly what it is for, so it does not get the
    // "prove it twice and trust the rest" treatment the deep suites get.
    // Angular, on both its majors, also runs OVERLAY: its wrapper binds `overlay-composer` in the
    // update pass, after the viewport has connected — the one binding that reaches core late.
    // React, Vue and Svelte set it before the element is inserted, so only Angular proves the
    // viewport follows it.
    [SMOKE, BACKGROUND_REPLY, TESTING_GUIDE, REAL, AXE, CONTROLLED, TOOLBAR, TYPE_TO_FOCUS, ARROW_UP_EDIT, CHAT_SITE, AGENT_LOOP, FRAMEWORK_TOOL_UI, PLUGIN_CARDS, SUBAGENTS, THREAD_STILL, PLUGIN_SPEECH_TOOLBAR, LINKS, HANDOFF, ...(k === 'angular' || k === 'angular22' ? [OVERLAY, ANGULAR_MAJOR] : [])];

// Also run under WebKit (Safari engine) — the browser where custom-element
// upgrade, Shadow DOM and CSS-variable behaviour is most likely to diverge from
// Chromium. The framework wrappers are included: "they only mount the same
// elements" is exactly the assumption that keeps being wrong at the framework
// boundary, which is where every browser-only bug in this project has lived.
// Angular stays Chromium-only (its dev server is slow enough to dominate the run).
const WEBKIT_APPS: AppKey[] = ['vanilla', 'vanilla-dist', 'react', 'vue', 'svelte5'];

// Under WebKit a framework example runs its SMOKE suite, and READ_STILL — mounting, a send, a reply, the
// rendering — which is where the framework boundary lives. The deep suites (cards, tools,
// the chat site, accessibility) run under WebKit once, on vanilla, and on every framework in
// Chromium: running them again per framework in WebKit was most of a CI run (~300 tests,
// 2026-11-01) for an engine whose behaviour they do not change.
const WEBKIT_SMOKE_ONLY: AppKey[] = ['react', 'vue', 'svelte5'];

// Local escape hatch: `E2E_NO_WEBKIT=1 pnpm e2e` drops the WebKit projects. Playwright's
// WebKit build on Windows creates a real OS window even headless, so a full run pops
// several of them and steals focus from whatever is fullscreen. Ignored under CI, which
// must keep both engines: every browser-only bug in this project has been a WebKit one.
const skipWebkit = !process.env.CI && process.env.E2E_NO_WEBKIT === '1';

// And Firefox — the third engine, and the one that was missing entirely.
//
// Gecko differs from BOTH of the others where this library lives: custom-element
// upgrade timing, `adoptedStyleSheets`, and `::part` / `:host` resolution. Shipping
// a browser-compat promise on a vanilla-web-components library while never loading
// it in a third of the desktop engine landscape is a claim, not a result.
//
// A reduced set on purpose: the boundary smoke and the a11y scan on the two apps
// that matter most (core raw, and the reference wrapper the first real consumer
// uses). The deep behaviour suites already run twice per engine; adding a third
// full pass buys correlation, not coverage, and wall clock is the budget that
// decides whether anyone runs this locally.
const FIREFOX_APPS: AppKey[] = ['vanilla', 'react'];
const FIREFOX_SUITE: RegExp[] = [SMOKE, AXE, READ_STILL];
// Plus the shell layouts on `vanilla`, the one app that has them — and the one suite
// where a third engine buys coverage rather than correlation: the split is this
// library's first drag interaction, and Gecko is the engine whose `pointermove`
// reports 0 for a button that is still down (the reason the release check is in
// `pointermove` and never on `pointerleave`).
const firefoxSuiteFor = (k: AppKey): RegExp[] =>
    k === 'vanilla' ? [...FIREFOX_SUITE, SHELL_LAYOUT, SCROLL_RAIL, MATH, CITATIONS, REPLY_RELOAD, ARROW_UP_EDIT, QUOTE, REGENERATE_WITH, CONTINUE, ONE_KEY, DOUBLE_CLICK, PLUGIN_TERMINAL, PLUGIN_SPEECH] : FIREFOX_SUITE;
const skipFirefox = !process.env.CI && process.env.E2E_NO_FIREFOX === '1';

// What a UI kit must do (`e2e/kit/`), and which of the spec's titles each kit app runs: the
// prefix is the kit. A kit of yours is `[app]`. The faults prove the suite, and `[start]` is the file a
// reader starts from (one for React, in the Base UI app): one engine is enough for them.
const KIT_SUITE: RegExp[] = [/[\\/](kit-(conformance|gestures|places|look|theme|check)|layouts)\.spec\.ts$/];
const KIT_APPS: Record<KitApp, { chromium: RegExp; others: RegExp }> = {
    'kit-vanilla': { chromium: /\[(native|aparte|vanilla|mixed|fault|start)\] /, others: /\[(native|aparte|vanilla|mixed)\] / },
    'kit-shadcn': { chromium: /\[(app|start)\] /, others: /\[app\] / },
    'kit-shadcn-radix': { chromium: /\[app\] /, others: /\[app\] / },
    'kit-material': { chromium: /\[(app|start)\] /, others: /\[app\] / },
    'kit-shadcn-vue': { chromium: /\[(app|start)\] /, others: /\[app\] / },
    'kit-shadcn-svelte': { chromium: /\[(app|start)\] /, others: /\[app\] / },
    'kit-bootstrap': { chromium: /\[app\] /, others: /\[app\] / },
    'kit-daisyui': { chromium: /\[app\] /, others: /\[app\] / },
    'kit-mui': { chromium: /\[app\] /, others: /\[app\] / },
    'kit-vuetify': { chromium: /\[app\] /, others: /\[app\] / },
    'kit-antd': { chromium: /\[app\] /, others: /\[app\] / },
    'kit-mantine': { chromium: /\[app\] /, others: /\[app\] / },
    'kit-tailwind': { chromium: /\[app\] /, others: /\[app\] / },
};

/** The sheet of a kit to copy: the app's colours, and nothing of the machine's. */
const KITS_TO_COPY = /[\\/]kits-to-copy\.spec\.ts$/;
/** Files a reader copies, and no package of ours: Chromium judges them on a pull request, and Firefox with it here. */
const COPIED_KITS: readonly KitApp[] = ['kit-bootstrap', 'kit-daisyui', 'kit-mui', 'kit-vuetify', 'kit-antd', 'kit-mantine', 'kit-tailwind'];
/** Core draws a kit of classes, so on a pull request Bootstrap's plays the gestures for these two. */
const SAME_GESTURES: readonly KitApp[] = process.env.CI ? ['kit-daisyui', 'kit-tailwind'] : [];

export default defineConfig({
    testDir: './tests',
    fullyParallel: true,
    forbidOnly: !!process.env.CI,
    retries: process.env.CI ? 1 : 0,
    // A retry that passes still reported the whole run as GREEN, so four flakes rode
    // into main looking like a success — and one of them was a real defect (an
    // options refresh threw away the keyboard highlight, fixed in `aparte-select`).
    // Keep the retry, because the second run and its trace are what make a flake
    // diagnosable; fail the job anyway, because "sometimes red" is a result, not
    // noise. Locally retries are 0, so this changes nothing there.
    failOnFlakyTests: !!process.env.CI,
    // Locally: 8, not the default half-the-machine. Each worker is a browser, and
    // they all share the six dev servers this config boots (five Vite + the Angular
    // CLI), so the default 16 saturates a 32-thread box for the whole run.
    // Measured: 16 workers 77s -> 6 workers 87s. A tenth of the wall clock buys
    // back half the machine. CI: 4, its runners' core count — with 2, a shard of 179 tests
    // took 6-7 minutes, most of it waiting on one browser while the other sat idle.
    workers: process.env.CI ? 4 : 8,
    reporter: process.env.CI ? [['list'], ['html', { open: 'never' }]] : [['list']],
    timeout: 45_000,
    expect: { timeout: 10_000 },

    use: {
        viewport: { width: 1000, height: 720 },
        // Kept for every attempt that fails, the first included: with `on-first-retry` a
        // flake left only the trace of the retry that PASSED, never the run that broke.
        trace: 'retain-on-failure',
        screenshot: 'only-on-failure',
    },

    // Boot only the selected apps' servers.
    // The sites, and the agent server the `?agent` spec talks to (one for all of them).
    webServer: [...selected.map((k) => APPS[k].server), ...(selected.some((k) => !k.startsWith('kit-')) ? [AGENT_SERVER] : []), ...(runAgentsSdk ? [AGENTS_SDK_SERVER] : [])],

    // One project per app; the five framework apps share the smoke suite,
    // vanilla-dist runs its human-in-the-loop suite.
    projects: [
        ...selected.filter((k) => !isKitApp(k)).map((k) => ({
            name: k,
            use: { ...devices['Desktop Chrome'], baseURL: url(k) },
            // Framework apps run the smoke suite + the opt-in real-model smoke (which
            // self-skips unless E2E_REAL_MODEL=1); vanilla-dist runs its HITL suite.
            testMatch: suiteFor(k),
        })),
        // Under WebKit: the full suite on vanilla and vanilla-dist, the smoke on the frameworks.
        ...(skipWebkit ? [] : selected.filter((k) => WEBKIT_APPS.includes(k))).map((k) => ({
            name: `${k}-webkit`,
            use: { ...devices['Desktop Safari'], baseURL: url(k) },
            testMatch: WEBKIT_SMOKE_ONLY.includes(k) ? [SMOKE, READ_STILL] : suiteFor(k),
            // WebKit is the slow engine here, and it runs alongside five other dev
            // servers. Three different specs have been seen failing ONCE each on
            // whichever webkit project was scheduled last, then passing on re-run —
            // always a locator waiting on a UI that arrived late, never a wrong
            // assertion. A suite that fails by scheduling order teaches you to
            // ignore it, so WebKit gets a longer wait rather than Chromium getting
            // a weaker one.
            expect: { timeout: 20_000 },
        })),
        // Firefox: the reduced set described at FIREFOX_APPS.
        ...(skipFirefox ? [] : selected.filter((k) => FIREFOX_APPS.includes(k))).map((k) => ({
            name: `${k}-firefox`,
            use: { ...devices['Desktop Firefox'], baseURL: url(k) },
            testMatch: firefoxSuiteFor(k),
            expect: { timeout: 20_000 },
        })),
        // The UI kits, in the three engines (their own specs, so none of the projects above).
        ...selected.filter(isKitApp).flatMap((k) => [
            { name: k, device: 'Desktop Chrome', grep: KIT_APPS[k].chromium },
            ...(skipWebkit || COPIED_KITS.includes(k) ? [] : [{ name: `${k}-webkit`, device: 'Desktop Safari', grep: KIT_APPS[k].others }]),
            ...(skipFirefox || (process.env.CI && COPIED_KITS.includes(k)) ? [] : [{ name: `${k}-firefox`, device: 'Desktop Firefox', grep: KIT_APPS[k].others }]),
        ].map(({ name, device, grep }) => ({
            name,
            use: { ...devices[device], baseURL: url(k) },
            testMatch: COPIED_KITS.includes(k) ? [...KIT_SUITE, KITS_TO_COPY] : KIT_SUITE,
            testIgnore: [
                ...(SAME_GESTURES.includes(k) ? [/[\\/]kit-gestures\.spec\.ts$/] : []),
                // The slowest engine plays the plugins' places on the four drawings of one app.
                ...(name.endsWith('-webkit') && k !== 'kit-vanilla' ? [/[\\/]kit-places\.spec\.ts$/] : []),
            ],
            grep,
            expect: { timeout: 20_000 },
            // Playwright's WebKit draws on the processor, and a check here may be a hundred keys at a person's pace: 25 to
            // 36 seconds of the 45, and 48 once, every step of it done. One that hangs still fails.
            ...(name.endsWith('-webkit') && { timeout: 90_000 }),
        }))),
        // The performance budget, on vanilla's page, measured alone: CI runs it in a step of its
        // own with `--workers=1`, after the vanilla suite; with more workers the spec skips.
        ...(selected.includes('vanilla') ? [{
            name: 'performance',
            use: { ...devices['Desktop Chrome'], baseURL: url('vanilla') },
            testMatch: PERF,
        }] : []),
        ...(runAgentsSdk ? [{
            name: 'agents-sdk',
            use: { ...devices['Desktop Chrome'], baseURL: `http://localhost:${AGENTS_SDK_PORT}` },
            // The agent, the scripted run with two sub-agents beside it (`?subagents`), and a
            // TanStack AI router with two (`?tanstack`).
            testMatch: /agents-sdk(-subagents|-tanstack)?\.spec\.ts/,
        }] : []),
    ],
});
