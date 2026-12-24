/**
 * Deterministic network mock for the OpenAI-compatible model API.
 *
 * The examples wire a REAL pipeline (`createOpenAICompatProvider` →
 * `AparteDirectTransport` → `AparteClient`). We do NOT touch that wiring — instead we
 * intercept the only two calls that leave the browser and answer them from
 * here, so the E2E is fast, offline, and identical on every machine:
 *
 *   GET  {baseURL}/models            → the model list the selector populates from
 *   POST {baseURL}/chat/completions  → a canned SSE stream the bubbles render
 *
 * The POST body is CAPTURED (see {@link LlmMock.lastChatRequest}) so a test can
 * assert the real request half ran — the auto-selected model id and the typed
 * message actually reached the transport, not just the canned response coming
 * back. The glob matches any host (LM Studio :1234, Ollama :11434, OpenRouter…),
 * so every provider the examples register resolves to the same fixture.
 *
 * **Scenarios.** One canned happy-path reply only ever exercised plain markdown,
 * which is why no segment renderer, no error path and no mid-stream state had any
 * browser coverage. Pass `{ scenario }` to pick the wire behaviour instead — the
 * shapes below mirror what `openai-compat` actually parses (`delta.content`,
 * `delta.reasoning_content`, `delta.tool_calls` + `finish_reason: 'tool_calls'`).
 *
 * Note on pacing: `route.fulfill` delivers a body atomically, so scenarios don't
 * emit tokens progressively. What they DO control is when the response starts —
 * `slow` holds the request open, which is the window where the bubble is pending
 * / streaming, the send button shows stop, and cancel can be exercised.
 */

import type { Page, Route } from '@playwright/test';

/** Substring guaranteed to appear in the rendered assistant reply. */
export const MOCK_REPLY_MARK = 'aparte e2e mock';

/** The model id the selector auto-selects (single canned model). */
export const MOCK_MODEL_ID = 'aparte-e2e-model';

/** Marks in the scenario fixtures, so specs assert on a constant not a literal. */
export const MOCK_THINKING_MARK = 'weighing the options';

/**
 * The reasoning arrives in three deltas, and the block must end up holding their
 * concatenation EXACTLY — no chunk repeated. Exported as one derived string so a
 * spec can assert the whole text instead of a substring: a substring assertion is
 * what let a duplicated-chunk bug ship (every chunk landed twice, and
 * `toContainText(MOCK_THINKING_MARK)` was still true).
 */
const THINKING_CHUNKS = ['Let me start by ', MOCK_THINKING_MARK, '.'];
export const MOCK_THINKING_FULL = THINKING_CHUNKS.join('');

/**
 * A reasoning trace long enough to OVERFLOW the thinking block.
 *
 * `.aparte-thinking-content` is its own scroll container (`max-height: 300px`), and the
 * three chunks above never come close to filling it — which is why nothing ever
 * observed what the box does once it scrolls. It did nothing: `update()` replaced
 * the text without touching `scrollTop`, so the newest reasoning piled up below the
 * fold while the block sat frozen on its first screenful.
 *
 * Numbered so a spec can assert WHICH line is in view rather than that some text is.
 */
const LONG_THINKING_LINES = [
    // Markdown, because a model that formats its answer formats its reasoning too —
    // and the block used to render this as literal asterisks in a pre-wrap box.
    `A **${'bold conclusion'}** first.

`,
    ...Array.from({ length: 30 }, (_, i) => `reasoning step ${i + 1}

`),
];
/** The bold run a spec asserts is real markup rather than literal asterisks. */
export const MOCK_THINKING_BOLD = 'bold conclusion';
export const MOCK_CODE_MARK = 'aparteCodeFixture';
/** The `code-in-a-list` scenario: numbered steps, each with its command four spaces in, as models write them. */
export const MOCK_STEPS = [
    '1.  Install it:', '', '    ```bash', '    npm install \\', '      --save-dev', '    ```', '', '    It takes a minute.',
    '2.  Start it:', '', '    ```bash', '    npm start', '    ```', '', '3.  Open the page.', '', 'That is all.',
].join('\n');
/** How many characters of it each event carries. */
export const MOCK_STEPS_PIECE = 5;
/** The `markdown-mix` scenario: what a second Markdown engine used to correct when a reply ended. */
export const MOCK_MIX = [
    'The first cell is `arr[0]`, so arr[0] holds 2**31 and *.ts stays as typed.', '',
    '1. **Open the file**', '', '   It is in https://example.com/docs.', '', '2. **Change it**', '   - the port', '   - the host', '', '   Then save.', '',
    '| Item | Price |', '| :--- | ---: |', '| Room | 90 € |', '| Meal | 4 € |', '',
    '- one', '  - nested', '', 'A paragraph after the list.', '',
].join('\n');
/** The heading inside the `<artifact>` the `artifact` scenario streams. */
export const MOCK_ARTIFACT_MARK = 'aparte artifact fixture';
/** The title the tag carries — what the card shows in its header. */
export const MOCK_ARTIFACT_TITLE = 'Launch note';
/** The heading of the second version the `artifact-revise` scenario writes. */
export const MOCK_ARTIFACT_REVISED = 'aparte artifact fixture, revised';
/** What `artifact-revise` writes when the history it is sent names no document: the id did not come back. */
export const MOCK_ARTIFACT_NO_ID = 'no document id in the history';
export const MOCK_TOOL_NAME = 'e2e_echo';

/**
 * The `ask-user` scenario calls the REAL tool `@aparte/plugin-ask-user`
 * registers, not a fixture of our own — the point is to drive the actual
 * `requestUserInput` path that `<aparte-elicitation>` answers.
 */
export const MOCK_ASK_TOOL_NAME = 'ask_user';
/** The question text the scenario asks, so a spec asserts a constant. */
export const MOCK_ASK_QUESTION = 'Which engine should the workbench use?';
/** The two options offered, in order. */
export const MOCK_ASK_OPTIONS = ['Chromium', 'WebKit'] as const;

/**
 * Two questions in ONE tool call — the shape that used to stack them in one box.
 *
 * Each carries a short `header`, which is what a chip holds: a chip cannot hold a
 * sentence, and truncating one is worse than numbering it.
 */
export const MOCK_ASK_TWO = [
    { header: 'Engine', question: 'Which engine should it use?', options: ['Chromium', 'WebKit'] },
    { header: 'Theme', question: 'Which theme should it use?', options: ['Light', 'Dark'] },
] as const;

/** What the `cut-off` scenario writes before it stops at the length limit. */
export const MOCK_CUT_FIRST = 'Once upon a time there was';
/** What it writes when asked to continue: the rest of the sentence, then a normal stop. */
export const MOCK_CUT_REST = ' a library that finished its sentences.';
/** A model id carrying characters that break a naive attribute selector. */
export const MOCK_HOSTILE_MODEL_ID = 'a"b]c-model';

export interface MockModel {
    id: string;
    name?: string;
    context_length?: number;
}

const DEFAULT_MODELS: MockModel[] = [{ id: MOCK_MODEL_ID, name: 'Aparte E2E Model', context_length: 8192 }];

/**
 * Wire behaviours a spec can ask for.
 *
 * - `text` — the default markdown reply (bold + a second line for height)
 * - `thinking` — `reasoning_content` deltas, then text: a thinking segment
 * - `code` — a fenced block: the code segment, its header and copy button
 * - `code-in-a-list` — numbered steps with a fenced block in each (`MOCK_STEPS`)
 * - `artifact` — an `<artifact>` tag in the prose, cut across deltas
 * - `artifact-revise` — the same document first, then, on every later request, the
 *   document REWRITTEN under the id the history gave back: what a model does when it
 *   reads `<artifact id="…">` in what it is told it wrote. With no id in the history it
 *   writes `MOCK_ARTIFACT_NO_ID` instead, so a lost id fails a spec by name
 * - `tool-call` — a streamed tool call the app's registered tool answers
 * - `ask-user` — calls the real `ask_user` tool, which SUSPENDS the turn
 *   on `requestUserInput` until a presenter shows a panel and it is answered
 * - `slow` — response held open (see `delayMs`): pending/streaming/stop/cancel
 * - `http-500` — vendor error status: the error segment + recovery
 * - `malformed-sse` — unparseable events: must degrade, not crash
 * - `empty-stream` — 200 with no content at all: an empty completed turn
 * - `cut-off` — every reply stops at the length limit (`finish_reason: 'length'`), except
 *   one asked to continue — a last user message that says "continue" after an assistant
 *   one — which writes the rest and stops normally
 */
export type LlmScenario =
    | 'text'
    | 'thinking'
    | 'long-thinking'
    | 'code'
    | 'code-in-a-list'
    | 'markdown-mix'
    | 'artifact'
    | 'artifact-revise'
    | 'tool-call'
    | 'ask-user'
    | 'ask-two-questions'
    | 'slow'
    | 'http-500'
    | 'malformed-sse'
    | 'empty-stream'
    | 'math'
    | 'rtl-mixed'
    | 'math-hostile'
    | 'diagram'
    | 'diagram-broken'
    | 'citations'
    | 'long-reply'
    | 'cut-off';

export interface LlmMockOptions {
    /** Return an empty model list → nothing auto-selects, the gate stays shut. */
    emptyModels?: boolean;
    /** Wire behaviour for `POST /chat/completions`. Default `'text'`. */
    scenario?: LlmScenario;
    /** The model's text, 200 characters an event, in place of the scenario's reply. Needs `pace`. */
    reply?: string;
    /** Model list to serve (for multi-model / hostile-id coverage). */
    models?: MockModel[];
    /** How long `scenario: 'slow'` holds the response. Default 2000ms. */
    delayMs?: number;
    /**
     * Milliseconds between SSE events — REAL progressive delivery.
     *
     * Without this, `route.fulfill` hands the whole body over at once, so nothing
     * in the browser ever observed a reply arriving over time: incremental markdown
     * re-parse, mid-stream re-highlight, scroll-follow under mutation pressure and
     * "Stop keeps the text already on screen" had no coverage at all, in the one
     * suite that runs a real engine.
     *
     * When set, the response is delivered by a `fetch` shim inside the page instead
     * of by Playwright's router, because a fulfil cannot be streamed. Everything
     * above `fetch` — provider, transport, client, renderers — is still the real
     * pipeline, which is what these tests are about. The trade-off, stated: the
     * route interceptor proves a request LEFT the browser; the shim proves the same
     * body reached the shim. Request capture works either way.
     */
    pace?: number;
}

// A markdown-flavored reply: the `**bold**` proves the marked plugin runs, and
// the trailing line adds height so a handful of turns overflows the viewport.
// Split into small events — the parser reassembles them from one buffered body
// (this is not inter-token pacing; it exercises multi-event SSE parsing + append
// ORDER, not progressive/streamed rendering timing).
const REPLY_CHUNKS = [
    'Hello', ' from', ' the', ' **aparte', ' e2e', ' mock**.',
    ' This', ' is', ' a', ' second', ' line', ' that', ' adds', ' vertical', ' height.',
];

/** The `long-reply` scenario: 145 small chunks of ordinary Markdown. */
export const LONG_REPLY_MARK = 'That is the end of the long reply.';
const LONG_REPLY_CHUNKS = [
    ...Array.from({ length: 6 }, (_, p) => [
        `${p ? '\n\n' : ''}Paragraph ${p + 1}:`, ' the', ' chat', ' writes', ' each', ' **chunk**', ' as', ' it', ' arrives,',
        ' with', ' `inline code`', ' and', ' a', ' little', ' more', ' prose', ' to', ' wrap.',
        '\n\n- one', ' item', '\n- another', ' item', '\n- a third', ' item',
    ]).flat(),
    `\n\n${LONG_REPLY_MARK}`,
];

const sse = (payload: unknown): string => `data: ${JSON.stringify(payload)}\n\n`;
const contentEvent = (content: string): string => sse({ choices: [{ index: 0, delta: { content } }] });
const thinkingEvent = (reasoning_content: string): string =>
    sse({ choices: [{ index: 0, delta: { reasoning_content } }] });
const finishEvent = (reason = 'stop'): string =>
    sse({ choices: [{ index: 0, delta: {}, finish_reason: reason }] });
// usage-only chunk — a real compat server emits this under stream_options.include_usage.
const usageEvent = (): string =>
    sse({ choices: [], usage: { prompt_tokens: 12, completion_tokens: 20, total_tokens: 32 } });
const DONE = 'data: [DONE]\n\n';

/**
 * The same body `bodyForScenario` serves, split back into individual SSE frames.
 *
 * Derived from the joined string rather than rebuilt per scenario on purpose: a
 * paced run and a buffered run then differ ONLY in timing, which is the variable
 * under test. Every frame the builders emit already ends in a blank line.
 */
function eventsForScenario(scenario: LlmScenario): string[] {
    const body = bodyForScenario(scenario);
    const TERM = '\n\n';
    return body.split(TERM).filter(Boolean).map(frame => frame + TERM);
}

/**
 * A tail of prose after a formula or a diagram: under `pace`, the reply is still
 * streaming for a while once the formula has closed, so a spec can read the drawing
 * BEFORE the turn ends — the promise is that maths is drawn while it arrives.
 */
const TAIL_CHUNKS = Array.from({ length: 24 }, (_, i) => (i === 0 ? '\n\nSome prose' : ` follows, part ${i}`));

/**
 * A searched answer, as OpenAI and OpenRouter stream one: the text first, then a delta
 * carrying `annotations` — `url_citation`s with offsets into the whole message.
 */
export const CITED_FIRST = 'The sky is blue because of **Rayleigh scattering**.';
export const CITED_SECOND = 'Sunsets are red for the same reason.';
const CITED_TEXT = `${CITED_FIRST}\n\n${CITED_SECOND}`;
export const CITED_SOURCES = [
    { url: 'https://en.wikipedia.org/wiki/Rayleigh_scattering', title: 'Rayleigh scattering — Wikipedia', content: 'Scattering of light by particles much smaller than its wavelength.' },
    { url: 'https://www.nasa.gov/why-is-the-sky-blue', title: 'Why is the sky blue?' },
    { url: 'https://www.britannica.com/science/sunset', title: 'Sunset | Britannica' },
] as const;
const citation = (source: (typeof CITED_SOURCES)[number], start: number, end: number) =>
    ({ type: 'url_citation', url_citation: { start_index: start, end_index: end, url: source.url, title: source.title, ...('content' in source ? { content: source.content } : {}) } });

function bodyForScenario(scenario: LlmScenario): string {
    switch (scenario) {
        case 'citations':
            return [
                ...CITED_TEXT.match(/.{1,12}/gs)!.map(contentEvent),
                sse({ choices: [{ index: 0, delta: { annotations: [
                    citation(CITED_SOURCES[0], 0, CITED_FIRST.length),
                    citation(CITED_SOURCES[1], 0, CITED_FIRST.length),
                    citation(CITED_SOURCES[2], CITED_TEXT.length - CITED_SECOND.length, CITED_TEXT.length),
                ] } }] }),
                ...TAIL_CHUNKS.map(contentEvent),
                finishEvent(), usageEvent(), DONE,
            ].join('');

        case 'math':
            return [
                contentEvent('The area under '), contentEvent('$x^2$'), contentEvent(' from 0 to 1 is:\n\n'),
                contentEvent('$$\n'), contentEvent('\\int_0^1 x^2'), contentEvent('\\,dx = \\frac{1}{3}\n'), contentEvent('$$\n\n'),
                contentEvent('And a price stays a price: it costs $5 and $10.'),
                ...TAIL_CHUNKS.map(contentEvent),
                finishEvent(), usageEvent(), DONE,
            ].join('');

        // An Arabic reply that opens with a formula and with inline code: a `dir="auto"` that
        // read their Latin letters (KaTeX's hidden annotation, the hidden source, `npm`) laid
        // the whole message out left to right.
        case 'rtl-mixed':
            return [
                contentEvent('$x^2$ هي مساحة المربع.\n\n'), contentEvent('`npm install` ثم شغّل الأمر.\n\n'),
                contentEvent('$$\n'), contentEvent('\\int_0^1 x^2\\,dx = \\frac{1}{3}\n'), contentEvent('$$\n\n'),
                contentEvent('هذا كل شيء.'),
                finishEvent(), usageEvent(), DONE,
            ].join('');

        case 'math-hostile':
            return [
                contentEvent('A link $\\href{javascript:alert(1)}{click}$, a class $\\htmlClass{aparte-btn}{x}$, '),
                contentEvent('a cover $\\smash{\\rlap{\\raisebox{-3em}{\\colorbox{red}{\\text{COVER}}}}}$ '),
                contentEvent('and a tall line $\\raisebox{-10000em}{x}$. End.'),
                finishEvent(), usageEvent(), DONE,
            ].join('');

        case 'diagram':
            return [
                contentEvent('Here is the flow:\n\n'), contentEvent('```mermaid\n'), contentEvent('flowchart TD\n'),
                contentEvent('  accTitle: How a reply reaches the screen\n'), contentEvent('  A[Token] --> B[Parser]\n'),
                contentEvent('  B --> C[Engine]\n'), contentEvent('  C --> D[Drawing]\n'), contentEvent('```\n'),
                ...TAIL_CHUNKS.map(contentEvent),
                finishEvent(), usageEvent(), DONE,
            ].join('');

        case 'diagram-broken':
            return [
                contentEvent('```mermaid\n'), contentEvent('flowchart TD\n  A --> ((( not a node\n'), contentEvent('```\n'),
                contentEvent('That one does not parse.'),
                finishEvent(), usageEvent(), DONE,
            ].join('');

        case 'long-thinking':
            return [
                ...LONG_THINKING_LINES.map(thinkingEvent),
                ...REPLY_CHUNKS.map(contentEvent),
                finishEvent(), usageEvent(), DONE,
            ].join('');

        case 'thinking':
            return [
                ...THINKING_CHUNKS.map(thinkingEvent),
                ...REPLY_CHUNKS.map(contentEvent),
                finishEvent(), usageEvent(), DONE,
            ].join('');

        case 'code':
            return [
                contentEvent('Here is the snippet:\n\n'),
                contentEvent('```ts\n'),
                contentEvent(`export const ${MOCK_CODE_MARK} = 42;\n`),
                contentEvent('```\n'),
                contentEvent('\nThat is all.'),
                finishEvent(), usageEvent(), DONE,
            ].join('');

        case 'code-in-a-list':
            return [
                ...MOCK_STEPS.match(new RegExp(`.{1,${MOCK_STEPS_PIECE}}`, 'gs'))!.map(contentEvent),
                finishEvent(), usageEvent(), DONE,
            ].join('');

        case 'markdown-mix':
            return [
                ...MOCK_MIX.match(/[^]{1,7}/g)!.map(contentEvent),
                finishEvent(), usageEvent(), DONE,
            ].join('');

        /**
         * A tool call the model cannot answer on its own: `ask_user` suspends
         * the turn on `requestUserInput`, which only resolves once a presenter has
         * shown a panel and the user has answered it.
         *
         * That is the whole path the instance-config bug broke — under every
         * wrapper, `<aparte-elicitation>` registered on the global singleton while
         * the tool handler resolved the chat's own config, found no presenter, and
         * answered the model `cancel`. Nothing was ever shown, and nothing in the
         * browser suite could see it, because no example wired the two together.
         */
        case 'ask-two-questions':
            return [
                contentEvent('Two things first.'),
                sse({
                    choices: [{
                        index: 0,
                        delta: {
                            tool_calls: [{
                                index: 0,
                                id: 'call_e2e_ask_2',
                                function: {
                                    name: MOCK_ASK_TOOL_NAME,
                                    arguments: JSON.stringify({
                                        questions: MOCK_ASK_TWO.map((q) => ({
                                            question: q.question,
                                            header: q.header,
                                            options: q.options.map((title) => ({ title })),
                                        })),
                                    }),
                                },
                            }],
                        },
                    }],
                }),
                finishEvent('tool_calls'),
                usageEvent(),
                DONE,
            ].join('');

        case 'ask-user':
            return [
                contentEvent('Let me check with you.'),
                sse({
                    choices: [{
                        index: 0,
                        delta: {
                            tool_calls: [{
                                index: 0,
                                id: 'call_e2e_ask_1',
                                function: { name: MOCK_ASK_TOOL_NAME, arguments: '' },
                            }],
                        },
                    }],
                }),
                sse({
                    choices: [{
                        index: 0,
                        delta: {
                            tool_calls: [{
                                index: 0,
                                function: {
                                    arguments: JSON.stringify({
                                        question: MOCK_ASK_QUESTION,
                                        header: 'Engine',
                                        options: MOCK_ASK_OPTIONS.map((title) => ({ title })),
                                    }),
                                },
                            }],
                        },
                    }],
                }),
                finishEvent('tool_calls'),
                usageEvent(),
                DONE,
            ].join('');

        case 'tool-call':
            return [
                contentEvent('Calling a tool.'),
                sse({
                    choices: [{
                        index: 0,
                        delta: {
                            tool_calls: [{
                                index: 0,
                                id: 'call_e2e_1',
                                function: { name: MOCK_TOOL_NAME, arguments: '' },
                            }],
                        },
                    }],
                }),
                sse({
                    choices: [{
                        index: 0,
                        delta: { tool_calls: [{ index: 0, function: { arguments: '{"value":"ping"}' } }] },
                    }],
                }),
                finishEvent('tool_calls'),
                // Real `include_usage` servers send usage AFTER the finish chunk —
                // including on tool-call turns, which is where the provider used to
                // stop reading and lose it.
                usageEvent(),
                DONE,
            ].join('');

        case 'malformed-sse':
            // Unparseable payloads plus a truncated event: the reader must not throw.
            return ['data: {this is not json}\n\n', 'data: {"choices":\n\n', DONE].join('');

        case 'empty-stream':
            return [finishEvent(), DONE].join('');

        /**
         * A document written IN THE PROSE — the `<artifact>` tag a model with no tools
         * uses. Core knows nothing about it: the examples register the grammar through
         * `@aparte/plugin-artifacts`, and the tag is cut across several deltas (the
         * opening tag split mid-attribute, the closing tag split in two) so the parser's
         * chunk-boundary handling is what this exercises in a browser.
         */
        case 'artifact':
        case 'artifact-revise':
            return [
                contentEvent('Here is a first draft:\n\n'),
                contentEvent(`<artifact type="text/html" ti`),
                contentEvent(`tle="${MOCK_ARTIFACT_TITLE}">`),
                contentEvent(`<h1>${MOCK_ARTIFACT_MARK}</h1>\n`),
                contentEvent('<p>A page the model wrote.</p></arti'),
                contentEvent('fact>\n\nTell me what to change.'),
                finishEvent(), usageEvent(), DONE,
            ].join('');

        // A long Markdown reply in small chunks — paragraphs, bold, inline code, a list — so a
        // paced run gives a timing sample per chunk: the performance spec's stream.
        case 'long-reply':
            return [...LONG_REPLY_CHUNKS.map(contentEvent), finishEvent(), usageEvent(), DONE].join('');

        case 'cut-off':
            return [...MOCK_CUT_FIRST.match(/.{1,6}/gs)!.map(contentEvent), finishEvent('length'), usageEvent(), DONE].join('');

        case 'text':
        case 'slow':
        case 'http-500':
        default:
            return [...REPLY_CHUNKS.map(contentEvent), finishEvent(), usageEvent(), DONE].join('');
    }
}

const CORS_HEADERS: Record<string, string> = {
    'access-control-allow-origin': '*',
    'access-control-allow-methods': 'GET, POST, OPTIONS',
    // Include the concrete headers a keyed provider would send (Authorization),
    // not only `*` — the fetch spec does not let `*` cover Authorization.
    'access-control-allow-headers': 'authorization, content-type, *',
};

/** True when this is the CORS pre-flight, which is answered and consumed here. */
async function handledPreflight(route: Route): Promise<boolean> {
    if (route.request().method() !== 'OPTIONS') return false;
    await route.fulfill({ status: 204, headers: CORS_HEADERS, body: '' });
    return true;
}

async function fulfill(route: Route, body: string, contentType: string, status = 200): Promise<void> {
    if (await handledPreflight(route)) return;
    await route.fulfill({ status, headers: { ...CORS_HEADERS, 'content-type': contentType }, body });
}


/**
 * Deliver `POST **\/chat/completions` from inside the page, one SSE event at a
 * time, `pace` ms apart.
 *
 * `route.fulfill` cannot stream a body, so progressive arrival has to come from
 * somewhere the page can pull from lazily. This shims `window.fetch` for that one
 * URL and returns a `Response` whose body is a `ReadableStream` that enqueues on a
 * timer — real backpressure, real `reader.read()` boundaries in the client loop.
 *
 * Installed as an init script so it is in place before any app code runs.
 *
 * The test can also take the timer out of it (`LlmMock.hold` / `release` / `resume`): while
 * held, a frame is sent only when the test releases one. A spec that needs the stream to be
 * running at a given moment then says so, rather than betting on how fast the machine is.
 */
async function installPacedChatStream(page: Page, events: string[], pace: number): Promise<void> {
    await page.addInitScript(
        ({ events: sse, pace: gap }: { events: string[]; pace: number }) => {
            const captured: unknown[] = [];
            (window as unknown as { __apartePacedRequests: unknown[] }).__apartePacedRequests = captured;

            const gate = { held: false, credits: 0, waiting: [] as Array<() => void> };
            const flush = () => {
                while (gate.waiting.length && (!gate.held || gate.credits > 0)) {
                    if (gate.held) gate.credits--;
                    gate.waiting.shift()!();
                }
            };
            const turn = () => new Promise<void>((resolve) => { gate.waiting.push(resolve); flush(); });
            (window as unknown as { __aparteStream: unknown }).__aparteStream = {
                hold() { gate.held = true; gate.credits = 0; },
                release(n: number) { gate.credits += n; flush(); },
                resume() { gate.held = false; flush(); },
            };

            const real = window.fetch.bind(window);
            window.fetch = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
                const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
                if (!url.includes('/chat/completions')) return real(input as RequestInfo, init);

                const bodyText = typeof init?.body === 'string' ? init.body : null;
                if (bodyText) { try { captured.push(JSON.parse(bodyText)); } catch { /* not JSON */ } }

                const signal = init?.signal ?? null;
                const encoder = new TextEncoder();
                const stream = new ReadableStream<Uint8Array>({
                    async start(controller) {
                        for (const event of sse) {
                            await turn();
                            if (signal?.aborted) {
                                controller.error(Object.assign(new Error('aborted'), { name: 'AbortError' }));
                                return;
                            }
                            controller.enqueue(encoder.encode(event));
                            await new Promise(r => setTimeout(r, gap));
                        }
                        controller.close();
                    },
                });
                return new Response(stream, {
                    status: 200,
                    headers: { 'content-type': 'text/event-stream' },
                });
            };
        },
        { events, pace },
    );
}

/** Handle returned by {@link installLlmMock} for asserting the request half. */
export interface LlmMock {
    /** Chat-completions request bodies captured in order. */
    readonly chatRequests: Record<string, unknown>[];
    /** The most recent chat-completions request body, or null if none yet. */
    lastChatRequest(): Record<string, unknown> | null;
    /**
     * Request bodies captured by the PACED path, read out of the page.
     *
     * A separate accessor rather than folding it into `chatRequests`: the paced
     * path answers inside the page, so reading it is asynchronous, and making the
     * synchronous getter async would touch every existing spec.
     */
    pacedRequests(): Promise<Record<string, unknown>[]>;
    /** Paced only: from now on, a frame is sent only when released. */
    hold(): Promise<void>;
    /** Paced only: send the next `n` frames of a held stream. */
    release(n?: number): Promise<void>;
    /** Paced only: back to the timer. */
    resume(): Promise<void>;
    /** The scenario this mock is serving. */
    readonly scenario: LlmScenario;
}

/**
 * Install the model-API mock on a page. Call BEFORE `page.goto` so the
 * selector's on-connect `GET /models` is already intercepted.
 */
export async function installLlmMock(page: Page, opts: LlmMockOptions = {}): Promise<LlmMock> {
    const scenario: LlmScenario = opts.scenario ?? 'text';
    const chatRequests: Record<string, unknown>[] = [];
    const models = opts.emptyModels ? [] : (opts.models ?? DEFAULT_MODELS);
    const delayMs = opts.delayMs ?? 2000;

    await page.route('**/models', (route) => fulfill(route, JSON.stringify({ data: models }), 'application/json'));

    // The vanilla example answers with its scripted model by default; this mock stands
    // in for a LOCAL server, so the page is told to use one — through the same setting
    // its settings view writes. Other examples ignore the key. Runs before every
    // document of the page, so a spec that navigates twice keeps it.
    await page.addInitScript(() => {
        try {
            const key = 'aparte.example.settings';
            const stored = JSON.parse(localStorage.getItem(key) ?? '{}') as Record<string, unknown>;
            localStorage.setItem(key, JSON.stringify({ ...stored, modelSource: 'local' }));
        } catch { /* storage refused: the page falls back to its scripted model */ }
    });

    // Paced delivery is answered inside the page (a fulfil cannot stream), so the
    // chat route below is not installed for it — the shim owns that URL.
    const paced = opts.pace !== undefined;
    const events = opts.reply === undefined
        ? eventsForScenario(scenario)
        : [...opts.reply.match(/.{1,200}/gs)!.map(contentEvent), finishEvent(), usageEvent(), DONE];
    if (paced) await installPacedChatStream(page, events, opts.pace ?? 40);


    if (!paced) await page.route('**/chat/completions', async (route) => {
        const request = route.request();
        if (request.method() === 'POST') {
            const body = request.postDataJSON() as Record<string, unknown> | null;
            if (body) chatRequests.push(body);
        }

        if (scenario === 'http-500') {
            await fulfill(route, JSON.stringify({ error: { message: 'e2e injected vendor failure' } }), 'application/json', 500);
            return;
        }

        if (scenario === 'slow') {
            if (await handledPreflight(route)) return;
            // Hold the response open: the turn stays in flight, which is the only
            // window where mid-stream UI (streaming flags, stop button, cancel)
            // can be observed. Playwright aborts the route if the test ends first.
            await new Promise((resolve) => setTimeout(resolve, delayMs));
        }

        /**
         * A tool-call turn is not the whole exchange. The client runs the handler,
         * appends the result, and asks again — so a scenario that answers every
         * request with the same tool call loops until `maxTurns`.
         *
         * `ask-user` therefore answers the FIRST request with the call and
         * every later one with plain text. That is what a real model does, and it
         * lets a spec follow the whole path: the panel appears, the user answers,
         * the answer reaches the model, a reply lands. Asserting only that a panel
         * appeared would have left the half that actually resolves the turn
         * untested.
         *
         * `tool-call` keeps its old shape: no spec consumes it today, and changing
         * a fixture nobody reads is churn.
         */
        // Both ask-user scenarios: the SECOND turn answers with text.
        //
        // `ask-two-questions` did not, so it re-asked forever — and the spec asserting
        // "the panel is gone" passed on Chromium only because it looked in the window
        // between the first panel closing and the next one opening. WebKit's timing put
        // the new panel up first and the assertion saw it. A racy fixture, not a racy
        // product: the receipt in that failure showed both answers submitted correctly.
        if ((scenario === 'ask-user' || scenario === 'ask-two-questions') && chatRequests.length > 1) {
            await fulfill(route, bodyForScenario('text'), 'text/event-stream');
            return;
        }

        // `artifact-revise`, from the second request on: rewrite the document the history
        // names. The id is read in what the request carries, as a model reads it, so this
        // only works if the tag came back to the model with the id the plugin gave it.
        if (scenario === 'artifact-revise' && chatRequests.length > 1) {
            const messages = (chatRequests.at(-1)?.['messages'] ?? []) as Array<{ role?: string; content?: unknown }>;
            const said = messages.filter((m) => m.role === 'assistant').map((m) => (typeof m.content === 'string' ? m.content : '')).join('\n');
            const id = /<artifact id="([A-Za-z0-9_-]+)"/.exec(said)?.[1];
            await fulfill(route, [
                contentEvent('Here is the new version:\n\n'),
                contentEvent(id
                    ? `<artifact id="${id}" type="text/html" title="${MOCK_ARTIFACT_TITLE}"><h1>${MOCK_ARTIFACT_REVISED}</h1></artifact>`
                    : `<artifact type="text/html" title="${MOCK_ARTIFACT_NO_ID}"><h1>${MOCK_ARTIFACT_NO_ID}</h1></artifact>`),
                contentEvent('\n\nAnything else?'),
                finishEvent(), usageEvent(), DONE,
            ].join(''), 'text/event-stream');
            return;
        }

        // `cut-off`, asked to continue: the rest of the sentence. Read in the request as a
        // model reads it — the reply so far, then the app's own words asking to go on.
        if (scenario === 'cut-off') {
            const messages = (chatRequests.at(-1)?.['messages'] ?? []) as Array<{ role?: string; content?: unknown }>;
            const asked = messages.at(-2)?.role === 'assistant' && messages.at(-1)?.role === 'user'
                && /continue/i.test(String(messages.at(-1)?.content ?? ''));
            if (asked) {
                await fulfill(route, [...MOCK_CUT_REST.match(/.{1,6}/gs)!.map(contentEvent), finishEvent(), usageEvent(), DONE].join(''), 'text/event-stream');
                return;
            }
        }

        await fulfill(route, bodyForScenario(scenario), 'text/event-stream');
    });

    // Paced runs capture in the page, so the handle reads from there. `async` on
    // both would be a wider change than this earns; the paced getter is separate.
    return {
        chatRequests,
        lastChatRequest: () => chatRequests.at(-1) ?? null,
        pacedRequests: () => page.evaluate(
            () => (window as unknown as { __apartePacedRequests?: unknown[] }).__apartePacedRequests ?? [],
        ) as Promise<Record<string, unknown>[]>,
        hold: () => page.evaluate(() => (window as unknown as { __aparteStream: { hold(): void } }).__aparteStream.hold()),
        release: (n = 1) => page.evaluate((count) => (window as unknown as { __aparteStream: { release(n: number): void } }).__aparteStream.release(count), n),
        resume: () => page.evaluate(() => (window as unknown as { __aparteStream: { resume(): void } }).__aparteStream.resume()),
        scenario,
    };
}
