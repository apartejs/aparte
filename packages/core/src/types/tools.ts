/**
 * Aparte Tool Types
 * Provider-agnostic tool calling interface
 */

import type { AparteToolCallSegment } from './segments.js';
import type { AparteChatSession } from './session.js';
import type { HTMLElement } from './dom.js';
import type { AparteIconName } from '../config/icon-provider.js';
import type { AparteTurnContext as StreamTurnContext, StreamToolRun } from '@aparte/engine';

/** Definition of a tool the AI can call */
export interface AparteTool {
    name: string;
    description: string;
    /** JSON Schema object describing the tool's input parameters */
    inputSchema: Record<string, unknown>;
    /** System prompt injected automatically when this tool is registered — tells the AI when and why to use it */
    systemPrompt?: string;
    /**
     * Maximum number of agentic loop turns before aborting.
     * Overrides the global `maxTurns` in AparteClientOptions for this specific tool.
     *
     * A tool that has one may also be asked the same thing again and again, for the same answer, until
     * some work ends (`job_status`): without it, three times in a row is a model that repeats itself,
     * and the reply ends there.
     */
    maxTurns?: number;
    /**
     * When true, the agent loop pauses before running this tool's handler and
     * waits for a human decision — "human in the loop".
     *
     * The decision is asked AT THE COMPOSER, through the same `requestUserInput`
     * a tool handler calls: every request for the user is answered in one place.
     * The row in the transcript is the anchor, naming which tool is waiting, and
     * holds nothing clickable. An `approvalResolver` on `AparteClientOptions`
     * answers it programmatically instead.
     *
     * On a refusal the rest of the turn is skipped — no later tool call of the
     * same turn runs — and then the model gets a turn to answer it, so it can
     * say what it will do instead. The refusal may carry the user's own words.
     *
     * While the decision is pending, the calls the model made after this one in the
     * same reply wait for it; the calls made before it go on running.
     */
    needsApproval?: boolean;
    /**
     * Whether a call of this tool may run beside the other calls of the same reply.
     *
     * Left out, the call keeps its place: it starts once every call the model made
     * before it in that reply has finished, and the calls made after it wait for it. So
     * `edit_file` then `run_command` runs the command on the edited file. `true` lets it
     * run together with the calls around it that say `true` too — a read, a search, a
     * lookup: anything whose result does not depend on the order.
     *
     * A tool described by MCP says so with its annotations:
     * `parallel: tool.annotations?.readOnlyHint === true`.
     *
     * `parallelTools: false` on the client (or the server handler) runs every call one
     * after another, whatever this says.
     * @default false
     */
    parallel?: boolean;
    /**
     * How long one call of this tool may run, in milliseconds, instead of the client's (or the
     * server handler's) `toolTimeoutMs`: a tool that runs a whole sub-agent, or a command with a
     * limit of its own, sets a longer one, and the shared bound keeps protecting the other tools.
     * `Infinity` means no limit. When it fires, the call is abandoned and the reply ends, as with
     * the shared bound: a handler that ignores its signal may still be running. A browser tool a
     * paused server run asks the page for is bounded the same way, by the client's `toolTimeoutMs`
     * (5 minutes by default) when the tool declares no limit.
     */
    timeoutMs?: number;
}

/**
 * Detail for `aparte-tool-approval-request` — emitted by the loop when a tool
 * marked `needsApproval` is about to run.
 *
 * Listen for it to present the decision yourself. Core's own gate asks at the COMPOSER
 * (`<aparte-elicitation>` renders the panel there), and the transcript row shows only a
 * state — there is no Allow/Deny control in a bubble.
 *
 * With no presenter and no `approvalResolver`, every `needsApproval` call aborts with
 * nothing clickable on screen.
 *
 * @event aparte-tool-approval-request
 */
export interface AparteToolApprovalRequestDetail {
    toolCallId: string;
    toolName: string;
    input: Record<string, unknown>;
    /** The sub-agent whose call this is; absent for the reply's own. */
    agentId?: string;
    /** The reply the call belongs to. Always set by core; optional so a detail built by hand still compiles. */
    messageId?: string;
    /** The conversation the turn belongs to, as it was when the person acted. Absent when the chat has none. */
    conversationId?: string;
}

/**
 * The turn a callback is called for: `{ conversationId, messageId, targetId }` — the
 * conversation open in the chat when the person acted (absent when it has none), the reply
 * the turn writes into, the chat's id. Handed to `approvalResolver`, an approval policy and
 * `requestInterceptor`, and on the server to `approvalPolicy` and `prepareRequest`
 * (`{ messageId, conversationId }`, as the page sent them). Engine's type, under core's name.
 *
 * @example
 * new AparteClient({
 *   approvalResolver: (call, signal, { conversationId }) => cards.ask(conversationId, call, signal),
 * });
 */
export type AparteTurnContext = StreamTurnContext;

/** A tool call emitted by the AI during streaming */
export interface AparteToolCall {
    id: string;
    name: string;
    input: Record<string, unknown>;
}

/**
 * What an approval policy says about one call.
 *
 * `allow` runs it without asking; `ask` puts it to the person the way a
 * `needsApproval` tool is put to them; `deny` refuses it on the spot, and `reason` is
 * the sentence the model reads about that refusal — verbatim, because nobody said
 * anything ("Plan mode: `write_file` changes files; only read-only tools run.").
 */
export interface AparteApprovalRuling {
    verdict: 'allow' | 'ask' | 'deny';
    reason?: string;
    /**
     * With `allow`: nothing would have stopped this call under any rule of yours (a read, a tool that is itself
     * a question to the person). When a saved conversation is opened on a call a server's loop paused, one that a
     * rule allows today is put to the person first; one that is `ungated` goes on by itself.
     */
    ungated?: true;
    /**
     * With `ask`: what a yes may cover beyond this call, each an answer of its own between yes and no.
     * Offer only what you keep: core remembers none of it, it tells `granted` and asks again next time.
     * For the policy of a page: a server handler's `approvalPolicy` offers none, the page that answers does.
     */
    scopes?: readonly AparteApprovalScope[];
    /**
     * The person took the scope of this id: answer `allow` yourself to the calls it covers, from the moment
     * this is called. What it returns is not waited for. Not called for a yes that changed the call's input.
     */
    granted?(scope: string): void | Promise<void>;
}

/** A yes that covers more than the call it is given on: "for this conversation", "always". */
export interface AparteApprovalScope {
    /** What `granted` and an answer name it by. */
    readonly id: string;
    /** What the person reads on it. A function is read again when the language changes. */
    readonly label: string | (() => string);
    /** What it covers, under the label (`npm test`): two that reach differently must read differently. */
    readonly description?: string | (() => string);
}

/**
 * Decides, per CALL, whether a tool runs, asks, or is refused.
 *
 * A tool's own `needsApproval` is a declaration about the tool; a policy is a decision
 * about the call — the same `run_command` can be a read (`ls`) or an execution, and a
 * mode ("plan": read-only, "auto": never ask) is a policy the host switches, not a
 * flag on twenty definitions. Registered with `setApprovalPolicy()`; the client's
 * default approval channel consults it before asking. Return `undefined` to have no
 * opinion, in which case the tool's `needsApproval` decides as before.
 *
 * Asked once per call, before it runs: that ruling decides whether the call pauses at all (so an
 * allowed call never flashes "awaiting approval") and is the answer. It may answer with a promise, for a ruling that
 * needs a lookup (the page a browser tool acts on, a rules file, a policy service): while it
 * rules, the calls the model made after this one wait, as they wait for a person's answer.
 * A promise that rejects asks a person: a ruling that could not be made never runs the call.
 *
 * The third argument is the turn — `{ conversationId, messageId, targetId }` — for a rule
 * that depends on the conversation (a workspace that allows writes in one project only).
 */
export interface AparteApprovalPolicy {
    /**
     * `turn` is the turn the call belongs to — its conversation, its reply, its chat. Absent when the
     * call is ruled outside a turn (`config.ruleOnToolCall(call)` called by hand).
     */
    (call: AparteToolCall, tool: AparteTool | undefined, turn?: AparteTurnContext):
        AparteApprovalRuling | undefined | Promise<AparteApprovalRuling | undefined>;
    /**
     * For a rule that reads a setting the person can switch. Called when a chat opens another
     * conversation: the one it leaves goes on under the `rule` returned here, whatever is switched on
     * elsewhere. `back` runs when the person opens it again with its reply still going, to put the
     * setting they see back to the one that applies. Only ever to a stricter one: other chats read the
     * same setting, and the person did not touch it.
     *
     * Without it, a conversation out of sight keeps the policy that was registered when it was left:
     * enough for an app that registers another policy at each switch, not for one policy that reads a
     * variable.
     *
     * @example
     * ```ts
     * let mode: 'ask' | 'auto' = 'ask';
     * const ruleOf = (get: () => typeof mode): AparteApprovalPolicy => () => ({ verdict: get() === 'auto' ? 'allow' : 'ask' });
     *
     * config.setApprovalPolicy(Object.assign(ruleOf(() => mode), {
     *   leave() {
     *     const then = mode;
     *     return { rule: ruleOf(() => then), back: () => { if (then === 'ask') mode = then; } };
     *   },
     * }));
     * ```
     */
    leave?(): { rule: AparteApprovalPolicy; back?(): void };
}

/** Result returned after a tool handler resolves */
export interface AparteToolResult {
    toolCallId: string;
    /** What the model reads. */
    content: string;
    /**
     * The same result as a value, for a renderer or the host — MCP's name for exactly
     * this field, beside `content`. Optional and additive: a handler that returns prose
     * alone behaves as before, and the model never sees this. It lands on the
     * transcript's segment as `AparteToolCallSegment.structuredResult`.
     */
    structuredContent?: unknown;
    /** The call failed: its row says so, the model reads `content` and goes on. MCP's name for it. */
    isError?: boolean;
}

/**
 * Handler function for a registered tool.
 * Receives the tool call and an AbortSignal (fires after timeout or on cancellation).
 * Must resolve with a AparteToolResult.
 */
export type AparteToolHandler = (
    call: AparteToolCall,
    signal: AbortSignal,
    context?: AparteToolContext
) => Promise<AparteToolResult>;

/**
 * Which chat a tool handler is running for.
 *
 * Optional and third, so a handler that does not need it ignores it.
 *
 * A handler needs it to reach the right instance: `requestUserInput` resolves its
 * presenter with `resolveConfig(request.target ?? null)`, so without a `target` it
 * resolves against the GLOBAL config, finds no presenter on an instance config, and
 * rejects with an `AparteElicitationAbortError` (`name` `'AbortError'`, reason
 * `'no-presenter'`): nothing is shown. Pass `target` from this context.
 *
 * The loop supplies it — `runStreamAgent`, or the runner you injected — so
 * a handler behaves the same whichever one is running.
 */
export interface AparteToolContext {
    /**
     * On the server (`createAparteAgentHandler`): the request being served — the one that
     * started the run, or, for a call answered after a pause, the one that resumed it — for
     * a tool that checks who is calling. The model chose the arguments, not the caller.
     */
    request?: Request;
    /**
     * The id of the conversation the turn belongs to — in the page, the one open in the chat
     * when the person sent the message; on the server, the one the page said it sent it in
     * (`createAparteAgentHandler` reads it from the request). Absent when the chat has none.
     *
     * On the server it comes from the browser: it names a conversation, it does not prove the
     * caller owns it. Check that against who is calling (`request`) before opening anything by it.
     */
    conversationId?: string;
    /**
     * The chat element this turn belongs to. Pass it as `target` to
     * `requestUserInput` (or to anything else that resolves a config from the DOM)
     * and the right instance answers.
     *
     * Read it when you use it: once the person opened another conversation, it is no element of the
     * page any more, and what you write or ask through it is still this conversation's.
     */
    target?: HTMLElement;
    /**
     * The chat's session, when the app holds one: always in a session of its own (`createChatSession`),
     * and on a page once `sessionOf` was called for this conversation. It stays this conversation's when
     * the chat shows another. A handler that needs one whatever the app does writes
     * `context.session ?? sessionOf(context.target)`, on its first line.
     */
    session?: AparteChatSession;
    /**
     * The resolved config for this chat, for a handler that needs it without going
     * through the DOM — a handler running in a worker, or one reading a provider.
     */
    config?: unknown;
    /**
     * The run this call belongs to, for a handler that opens a sub-agent: pass it to
     * `runSubAgent`. The loop supplies it, in the page and on the server; a browser tool
     * answering a paused server run has none.
     */
    run?: AparteToolRun;
}

/**
 * The run a tool call belongs to — engine's `StreamToolRun`. Handed to a handler as
 * `context.run`; what `runSubAgent` opens a sub-agent from.
 */
export type AparteToolRun = StreamToolRun;

/**
 * What a call targets, in one line: the text the DEFAULT tool row shows after the
 * tool's name — `read_file skills.json` rather than `read_file` alone.
 * Registered via aparteGlobalConfig.registerToolSummary(toolName, summary).
 *
 * The name says which tool ran; this says to what, without opening the disclosure.
 * The row, its states and its disclosure stay core's, so a host that only wants that
 * one line does not re-implement them in an `AparteToolRenderer`.
 *
 * Return plain text: it is written as text, never parsed as HTML. Return `''` to show
 * nothing. `segment.toolCall.input` is whatever the model chose, so read it
 * defensively — a summary that throws shows nothing rather than breaking the row.
 */
export type AparteToolSummary = (segment: AparteToolCallSegment) => string;

/**
 * A tool's arguments as a person reads them: the text the approval panel shows under its
 * question and the default tool row shows behind its disclosure — one formatter for both, so
 * the two cannot disagree. Registered via aparteGlobalConfig.registerToolInputFormatter(toolName, formatter).
 *
 * Without one, both show the arguments as the model sent them, pretty-printed JSON. Return
 * plain text: it is written as text, never parsed as HTML; `''` shows no arguments at all.
 * `input` is whatever the model chose, so read it defensively — a formatter that throws
 * falls back to the JSON.
 */
export type AparteToolInputFormatter = (input: Record<string, unknown>) => string | Record<string, unknown>;

/** One argument of a call, as the approval panel writes it: its name and its value, or a command alone. */
export interface AparteToolInputLine {
    /** What it is called: the argument's key, or your word for it. None on a command. */
    name?: string;
    value: string;
    /** Machine text, set in the code typeface: a command, or a value that is itself an object. */
    code?: boolean;
}

/**
 * Which tools a registration names: one exact name, a RegExp tested against the name
 * (`name.search(re) !== -1`, so a `g` flag is harmless), or `'*'` for every tool nothing
 * more specific describes.
 */
export type AparteToolMatcher = string | RegExp;

/**
 * How a tool's calls are shown — registered with `registerToolDisplay(matcher, display)`.
 *
 * Every field is optional; what is left out keeps core's default row. The tool's NAME is
 * the app's wire format and core never turns it into words on its own: `label` is how an
 * app gives a person something better to read than `web_search`.
 */
export interface AparteToolDisplay {
    /**
     * What the row and the approval question call the tool, in place of its identifier.
     * Plain text, never HTML. A function reads the call (its status, its input); one that
     * throws falls back to the identifier.
     */
    label?: string | ((segment: AparteToolCallSegment) => string);
    /**
     * The row's glyph: an icon-provider key (`file`, `edit`, `terminal`… — or `search`,
     * `globe` from `@aparte/core/icons` once registered). Unknown keys fall back to `tool`.
     */
    icon?: AparteIconName | (string & {});
    /** What the call targets, after the label — see {@link AparteToolSummary}. */
    summary?: AparteToolSummary;
    /**
     * What the call would DO, drawn in the approval question — a diff for an edit, a message
     * for a send — between the question and its buttons. Called with the call (name and
     * input) when the approval is asked; an element is mounted as it is, a string goes through
     * the config's HTML sanitizer (escape the call's values all the same), `null` or `''`
     * draws nothing. Build it from the tool's input, never from text the model wrote to
     * persuade: this is the decision's evidence. One that throws leaves the plain arguments.
     */
    approvalPreview?: (call: AparteToolCall) => HTMLElement | string | null;
    /**
     * A second line under the name: what the call is doing now, and once it is over what it
     * did. Plain text; a function reads the call. Give it for the call's whole life, or
     * never — a line that comes and goes changes the row's height. Wins over a tool-line
     * provider's `activity`; one that throws leaves the provider's.
     */
    activity?: string | ((segment: AparteToolCallSegment) => string);
    /**
     * A short note after the state word ("3 hits"). Plain text; a function reads the call.
     * Wins over a tool-line provider's `note`; one that throws leaves the provider's.
     */
    note?: string | ((segment: AparteToolCallSegment) => string);
    /** The arguments as a person reads them — see {@link AparteToolInputFormatter}. */
    formatInput?: AparteToolInputFormatter;
    /**
     * Draw nothing for these calls. The call stays in the message, in storage and in the
     * model's history; an approval it needs is still asked.
     */
    hidden?: boolean;
    /** Open what `details` puts behind the line by default (a segment's own `collapsed` wins). */
    open?: boolean;
    /**
     * What is behind the line. Left out, or `false`, nothing: the line alone, with no
     * disclosure (`open` and a segment's `collapsed` then have nothing to open). `true`, Input
     * and Output: the arguments and the result, raw, for a developer, unless a plugin puts
     * something of its own there (a sub-agent's conversation). A function: what it returns —
     * see {@link AparteToolDetails}.
     */
    details?: boolean | AparteToolDetails;
    /**
     * The line a person reads in a conversational chat — on unless a display says `false`.
     * While the call runs, the label shimmers (`aparte-shimmer`) instead of a spinner and
     * "Running"; once it is done, nothing marks success — the label's tense says it, so
     * write one that reads the status ("Searching the web…" / "Searched the web" / a plain
     * "Search the web" for the rest). Under reduced motion the shimmer holds still, so that
     * label is what says the call runs. A wait
     * for approval, a refusal, a failure and a stop still show their word and note. The
     * words it does not show are still read by a screen reader. The target is set in the
     * chat's font and the chevron moves to the end of the line; the row carries
     * `data-quiet` for a stylesheet of your own.
     *
     * `false` is an agent's row: a spinner and "Running", then "Done". Like every field it
     * comes from the one entry that applies, so `registerToolDisplay('*', { quiet: false })`
     * reaches the tools with no entry of their own; a tool that has one says `quiet: false`
     * there too.
     */
    quiet?: boolean;
}

/**
 * What a row shows behind its line, in place of Input and Output: a list of sources for a
 * search, a sentence for a write. Called when the row is drawn and on every update of the
 * call, so it can read the status and the result as they land — and on a language switch,
 * whose words are written into the nodes already there when the shape is the same.
 *
 * Return an **HTMLElement** and nothing goes through `innerHTML`. Return a **string** and
 * core inserts it as HTML after the config's HTML sanitizer (`setHtmlSanitizer`, as for
 * Markdown): what it shows comes from a tool's result, so a script or an event handler in
 * it is removed. Escape the call's values all the same (`escapeHtml`): the sanitizer keeps
 * markup that is harmless but can still mislead. Return `''` for nothing behind the
 * line yet: no disclosure, which appears once there is something (a result, say).
 *
 * `held` is the element this row shows behind its line now, when the function returned one
 * the last time it was asked for this row: hand it back to keep it, and what the reader did
 * in it (a fold opened, a field half written). It is absent on a row's first drawing, so an
 * element is never shared by two rows drawing the same call (a reply and a pane beside it),
 * and nothing needs keeping once the row is gone.
 *
 * A function that throws costs the row its detail, never its line, and never falls back
 * to the raw Input and Output. Register the same function rather than a new closure each
 * time: a different `details` redraws the messages on screen.
 */
export type AparteToolDetails = (segment: AparteToolCallSegment, held?: HTMLElement) => HTMLElement | string;

/**
 * What a tool-line provider says about one call — `AparteConfig.setToolLineProvider`. A
 * plugin that knows more about a call than its name (what ran it, what it is doing now)
 * fills the default row with it; every field is plain text, never HTML, and every field is
 * optional.
 *
 * The app's display always wins, field by field: `label`, `icon`, `target`, `activity` and `note`
 * are read only when the display gives none, and `details` when the display gives none or
 * says `true`.
 */
export interface AparteToolLine {
    /** What the call goes by, when the display declares no label. */
    label?: string;
    /** The row's glyph, an icon-provider key, when the display declares none. */
    icon?: AparteIconName | (string & {});
    /** What the call targets, when the display declares no summary. */
    target?: string;
    /**
     * What an approval calls the call, in the words of its question: `'this command'`, for "Allow this
     * command?". Read when the display declares no label, and the arguments are shown under the
     * question: they say which.
     */
    asked?: string;
    /**
     * A second line under the name: what the call is doing now, and once it is over what it
     * did, in every state the provider gives it. Give it for the call's whole life, or never:
     * a line that comes and goes changes the row's height, and every row under it moves.
     */
    activity?: string;
    /** A short trailing text, after the state word, in every state: "3 tools · 12 s". */
    note?: string;
    /** What is behind the line, when the display gives no `details`, or `true`. */
    details?: boolean | AparteToolDetails;
    /**
     * Somewhere else the call can be opened: a pane beside the chat that shows what it stands
     * for. Core draws an Open button at the end of the line and calls `onOpen` when it is
     * pressed (click, Enter, Space). A row with nothing behind it also opens on a click
     * anywhere on its line; a row with a disclosure keeps its line for the disclosure, so one
     * click never means two things. Left out, nothing: no button, no pointer.
     */
    open?: AparteToolLineOpen;
}

/** What a tool line opens elsewhere — {@link AparteToolLine.open}. */
export interface AparteToolLineOpen {
    /** The Open button's accessible name and tooltip, in the reader's language ("Open Researcher"). Plain text. */
    label: string;
    /** Called with the row when the reader opens it. */
    onOpen: (row: HTMLElement) => void;
    /**
     * What the call stands for is the one open elsewhere now: the button carries
     * `aria-current="true"` and the row `data-current`, so a reader sees which one is shown.
     */
    current?: boolean;
}

/**
 * Per-tool segment renderer.
 * Registered via aparteGlobalConfig.registerToolRenderer(toolName, renderer).
 * When the AI calls a tool, this renderer controls what appears in the bubble
 * for that specific tool instead of the generic tool_call renderer.
 *
 * Return an empty string from render() to render nothing (e.g. for UI-only tools like ask_user).
 */
export interface AparteToolRenderer {
    /**
     * Render the tool-call segment, as an HTML string or a ready DOM element.
     *
     * **The segment carries model-chosen data.** `segment.toolCall.input` is
     * whatever the model decided to pass, and `segment.result` is whatever the tool
     * returned, or what it has written so far while it runs — on the SEGMENT, because `AparteToolCall` is `{ id, name, input }`
     * and nothing else (there is no `segment.toolCall.result`).
     * Both values are untrusted.
     *
     * Return an **HTMLElement** and there is no innerHTML surface at all — set
     * `textContent`, attach listeners, insert framework nodes. That is the safe
     * default and the reason this arm exists.
     *
     * Return a **string** and core inserts it with `innerHTML`, so every
     * interpolated value must go through `escapeHtml` (text position) or
     * `escapeAttr` (inside an attribute). The natural first thing to write here is
     * `` `<div>Searching for ${s.toolCall.input.query}</div>` ``, and that is a direct
     * model-to-DOM XSS in the host page's origin.
     *
     * Return an empty string to render nothing (e.g. a UI-only tool like
     * `ask_user`).
     *
     * The root you return is the segment's element in the bubble: core stamps
     * `data-segment-id="<segment.id>"` on it if you did not, so an update to the
     * call (its result landing, an approval decision) is patched into that element
     * rather than rebuilding every segment of the bubble — a rebuild destroys a
     * mounted artifact preview, collapses an opened reasoning block and drops the
     * focus. Keep your markup's root a single element for that reason.
     */
    render: (segment: AparteToolCallSegment) => string | HTMLElement;
    /** Optional DOM setup (event listeners etc.) called after HTML is injected */
    setup?: (element: HTMLElement, segment: AparteToolCallSegment) => void;
    /**
     * Patch the element in place when the call changes — its result landing, an
     * approval decided, a `failed` status. Without it core rebuilds your markup from
     * `render()` on every change, which is right for a receipt and wrong for anything
     * with state: a mounted preview, an opened disclosure, a focused control are all
     * lost in a rebuild. Same contract as `AparteSegmentRenderer.update`: never
     * re-render, never touch what the reader opened.
     */
    update?: (element: HTMLElement, segment: AparteToolCallSegment) => void;
    /**
     * Re-read the locale and the icon provider without touching the DOM shape —
     * called on every config change (`setLocale`, `setIconProvider`, `reset()`), for
     * as long as the element is on the page. Add or remove no child node; replace
     * text and glyphs only.
     */
    relabel?: (element: HTMLElement, segment: AparteToolCallSegment) => void;
    /**
     * The element `render()` returned is gone for good: unmount what you mounted in it.
     *
     * Called once per element, with the element and the call's latest segment, when it
     * leaves the page for good — replaced by a new `render()`, its segment removed, its
     * message redrawn, its message removed, or its renderer replaced (a renderer
     * registered or unregistered for this tool redraws the calls already on screen). Never
     * for `update()` or `relabel()`, and never for a message a framework only MOVED: a
     * bubble taken out and put back before the next microtask keeps its elements. Always called
     * on the renderer that drew the element, even when another one has been registered
     * since.
     *
     * A framework component mounted in `setup()` is unmounted here; without it, it keeps
     * running (and keeps its subscriptions) after its card is gone. The same hook, under
     * the same name, as {@link AparteSegmentRenderer.cleanup}.
     */
    cleanup?: (element: HTMLElement, segment: AparteToolCallSegment) => void;
    /** Optional CSS to inject once into document.head */
    getStyles?: () => string;
}

/**
 * One tool call as a component of yours draws it: the fields a card reads, in one object,
 * the same in every framework. `input` is what the model passed and `result` what the tool
 * answered — both model-chosen, so treat them as untrusted when you render them.
 */
export interface AparteToolCallView<I = unknown, R = unknown> {
    /** The call's id, as the model issued it. */
    readonly id: string;
    /** The tool's name. */
    readonly name: string;
    /** The arguments the model passed. */
    readonly input: I;
    /** Where the call stands: running, waiting for a person, done, refused, stopped or failed. */
    readonly status: AparteToolCallSegment['status'];
    /** The tool's answer as text, once it has one. */
    readonly result?: string;
    /**
     * The tool's answer as data, when it returned some. Read it once `status` is
     * `resolved`: a call that failed may carry the facts of its error here instead.
     */
    readonly structuredResult?: R;
    /** Why the call was left to someone else (an approval, an external runner, a queue). */
    readonly deferred?: AparteToolCallSegment['deferred'];
    /** Who refused the call, and what they said. */
    readonly refusal?: AparteToolCallSegment['refusal'];
    /** Why the call was stopped. */
    readonly abortCause?: AparteToolCallSegment['abortCause'];
    /** The segment itself, for anything the fields above do not carry. */
    readonly segment: AparteToolCallSegment;
}

/**
 * Something mounted in an element core created — a framework component, usually — and the
 * two things core does with it: hand it a newer state, and take it down.
 */
export interface AparteMountedView<V> {
    /** A newer state of what it draws: re-render in place, keep local state. */
    update(view: V): void;
    /** Its element is leaving for good: unmount. */
    destroy(): void;
}

/** Mount your component for one tool call in `host`, and say how to update and destroy it. */
export type AparteToolMount = (host: HTMLElement, view: AparteToolCallView) => AparteMountedView<AparteToolCallView>;
