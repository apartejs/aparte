/**
 * What a chat's logic is told once, and that asks nothing of a page: the keys, the runner, the
 * history, what goes in a request. `AparteClientOptions` adds what a page's client needs.
 */
import type { StreamApprovalResolver } from '@aparte/engine';
import type { AparteStreamRunner } from '../client/run-events.js';
import type { AparteChatMessage, AparteChatRequest } from '../types/chat.js';
import type { AparteMessage } from '../types/models.js';
import type { AparteToolCall, AparteTurnContext } from '../types/tools.js';

/**
 * Resolves a human-in-the-loop tool approval for a `needsApproval` tool call.
 * Resolves `{ approved, payload? }`; the `signal` aborts a pending decision.
 *
 * It receives the CALL, not just its id. You cannot ask a person "run this?" without
 * naming what — the built-in channel needs the tool's name for its question, and an
 * id alone forced a lookup table filled by one event and read by another, which is the
 * shape that breaks in silence.
 *
 * Engine's `StreamApprovalResolver`, under core's name — the same call and the same result,
 * whose `instruction`, `reason` and `by` are documented there — plus a third argument, the
 * turn the call belongs to (`AparteTurnContext`): the conversation open when the person
 * acted, the reply, the chat. The client knows it at every call site, a call asked again
 * after a reload (`resumeDeferred`) included, so a resolver files the request under its own
 * conversation without reading an app state that may not have caught up yet.
 *
 * @example
 * new AparteClient({
 *   approvalResolver: (call, signal, { conversationId }) => cards.ask(conversationId, call, signal),
 * });
 */
export type AparteToolApprovalResolver = (
    call: Parameters<StreamApprovalResolver>[0],
    signal: AbortSignal,
    turn: AparteTurnContext,
) => ReturnType<StreamApprovalResolver>;

export interface SessionOptions {
    /**
     * Function to resolve API keys for a given provider.
     * Can return a string (key) or a full configuration object.
     */
    keyResolver?: (providerId: string) => string | Record<string, string> | Promise<string | Record<string, string> | undefined | null> | undefined | null;

    /**
     * Custom human-in-the-loop approval resolver for tools marked
     * `needsApproval`. Without one, the gate asks at the composer through
     * `requestUserInput`, like every other request for the user. Inject this to
     * decide from the call itself — it receives `(call, signal)` — or to drive
     * approval from a headless source (CLI / webhook) with no DOM.
     *
     * It owns the WHOLE decision: with one injected, an `AparteApprovalPolicy`
     * registered through `setApprovalPolicy()` — and therefore
     * `@aparte/plugin-approval`'s modes — is not consulted at all, neither for the
     * gate nor for the answer, and the tool's own `needsApproval` decides which
     * calls reach this resolver. Rule on the call here, or drop this option and use
     * a policy; do not expect both.
     *
     * On a refusal it may return an `instruction` (the user's words) or a `reason`
     * (nobody spoke), which the model reads as the tool result.
     *
     * Its third argument is the turn: `{ conversationId, messageId, targetId }`.
     *
     * A question left open by a page that closed is the person's, not this resolver's: it is asked in the
     * panel, or on the list of what the session waits for, and stays open while nobody can be asked. Only
     * a pause of a loop on a server comes back to this resolver, its call as it was.
     */
    approvalResolver?: AparteToolApprovalResolver;

    /**
     * The stream-loop runner. Default: `@aparte/engine`'s `runStreamAgent`, rendered
     * through the core adapter ({@link createStreamAdapter}). Set it to wrap that loop
     * — `(opts) => runStreamAgent({ ...opts, onHistoryAppend })` for a host that owns
     * its transcript — or to replace it with a loop of your own that emits the same
     * events. Same injection pattern as {@link approvalResolver}. See {@link AparteStreamRunner}.
     */
    streamRunner?: AparteStreamRunner;

    /**
     * Optional request interceptor to modify the chat request before sending. Its second
     * argument is the turn the request is for: `{ conversationId, messageId, targetId }`.
     */
    requestInterceptor?: (request: AparteChatRequest, turn: AparteTurnContext) => AparteChatRequest | Promise<AparteChatRequest>;

    /**
     * Conversation history strategy:
     * - 'viewport' (default) — sends every user/assistant turn before the message being
     *                          sent. A reply still in flight ('streaming' / 'pending') is
     *                          held back, and so is a reply that errored; a turn a host
     *                          seeded with NO `status` is history, so a restored or
     *                          server-rendered transcript goes out without inventing a
     *                          status for it. After a failed turn, the message that asked
     *                          goes with the next one, from the next request on, unless
     *                          its error's `code` says the same request fails again
     *                          (`USAGE_CONTEXT_EXCEEDED`, `PROVIDER_POLICY`,
     *                          `USAGE_BAD_REQUEST`) or it carried files: then it is left
     *                          out of every later request (`withoutAbandonedTurns`).
     * - 'none'               — sends only the current message
     * - function             — custom: receives viewport messages, returns AparteChatMessage[]
     *
     * With 'viewport', a checkpoint (`AparteMessage.contextSummary`, written by
     * `@aparte/plugin-compaction`) shortens what goes out: the summary, then the messages
     * from the checkpoint on. A function receives the WHOLE transcript, checkpoint and
     * everything before it — what to send is its call. To honour the checkpoint, pass
     * the messages through `historyFromCheckpoint` and send its `summary` first.
     * Retry and edit rebuild the history themselves and do not call this function.
     */
    history?: 'viewport' | 'none' | ((viewportMessages: AparteMessage[]) => AparteChatMessage[]);

    /**
     * How many steps of tools one reply may take. At the last, the model is asked once more, with
     * no tool, to say where it stands, then a quiet line says the chat paused. The same step three
     * times in a row with the same results ends the same way, sooner.
     * Individual tools can override this via `AparteTool.maxTurns`.
     * @default 25
     */
    maxTurns?: number;

    /**
     * How many more times a model call is made when it fails before it says a word, for a reason that
     * passes: a rate limit (429), a server error (5xx), the network. It waits 1 s, then 4 s, then 16 s
     * each time, and Stop ends the wait. Never a call that had begun to answer. `0`: the reply ends on
     * the first failure.
     * @default 2
     */
    maxRetries?: number;

    /**
     * What the model reads when a tool's handler throws: the reply goes on, and the model can try
     * something else. The calls after it in the same step do not run, unless its tool says `parallel`.
     * Return `undefined` to end the reply on the error instead. A handler that answers `isError: true`
     * says it itself, and is not asked about here.
     * @default "The tool failed: " and the error's message
     */
    onToolError?: (error: unknown, call: AparteToolCall) => string | undefined;

    /**
     * Per-call ceiling (ms) for a tool handler to resolve before its signal is
     * aborted. Defaults to 5 minutes — the same default, and the same option name,
     * as `runStreamAgent`, so the value means one thing whichever loop runs.
     */
    toolTimeoutMs?: number;

    /**
     * Run together the calls of one reply whose tools say `parallel: true`. `false` runs
     * every call one after another, each finished before the next is read, whatever its
     * tool says. A tool that says nothing keeps its place either way. Passed to the loop
     * as its own `parallelTools`, so a `streamRunner` of yours receives it too.
     * @default true
     */
    parallelTools?: boolean;

    /**
     * Whether a send appends the optimistic USER bubble before the reply streams.
     *
     * Default `true` — and opt-OUT on purpose: if the host had to append the bubble,
     * whoever forgot would ship a chat where the person cannot see what they typed.
     * It compiles, it streams, and nothing errors.
     *
     * Pass `false` when the host owns its transcript and appends the user message
     * itself — the four framework wrappers do (their ConversationController is
     * that owner) and pass it. The wire cannot double either way: the history
     * builder already excludes trailing unanswered user messages.
     */
    echoUserMessage?: boolean;

    /**
     * Controls which files attached by the user are injected as raw content
     * parts in the LLM request.
     *
     * - `'all'` (default) — images as base64, text files as code-fenced text
     * - `'images-only'`   — only images are injected; text/binary documents
     *   are left for the application layer (e.g. a RAG pipeline) to handle
     * - `'none'`          — no files are injected as content parts; ALL file
     *   types (including images) are routed to the application layer. Used
     *   when images go through a captioning pipeline before RAG ingest, so
     *   the chat context only ever sees retrieved text — never raw image
     *   bytes. Saves bytes on every turn.
     *
     * Set `'images-only'` when a `requestInterceptor` retrieves relevant
     * document chunks and injects them as a system message instead, to avoid
     * flooding the context window with full file contents.
     */
    rawFileInject?: 'all' | 'images-only' | 'none';

    /**
     * Per-file veto on top of {@link rawFileInject}: called for each file the
     * mode would inject; return `false` to keep that file out of the request.
     * The file still rides on the `aparte-send` event for the application
     * layer (upload, RAG). Use it to block sensitive names while keeping the
     * default inline UX:
     *
     * ```ts
     * fileInjectFilter: (f) => !/(^|\.)env$|\.(pem|key)$/i.test(f.name)
     * ```
     */
    fileInjectFilter?: (file: File) => boolean;
}
