/**
 * Aparte Chat Request & Stream Types
 */

import type { AparteTool, AparteToolCall } from './tools.js';
import type { AparteSegment, AparteSource, AparteCitation } from './segments.js';
import type { AparteErrorCode } from './errors.js';
import type { AparteMessageToken } from './models.js';

// ─────────────────────────────────────────────────────────────────────────────
// Content Parts — multimodal message content (Vercel AI SDK compatible)
// ─────────────────────────────────────────────────────────────────────────────

/** Plain text content part */
export interface AparteTextPart {
    type: 'text';
    text: string;
}

/**
 * Image content part.
 * `image` must be a base64 data URL: `data:image/png;base64,...`
 * The data URL encodes the MIME type, making it consumable by all providers.
 */
export interface AparteImagePart {
    type: 'image';
    image: string;
    mimeType?: string;
}

/**
 * Discriminated union of all content part types.
 *
 * Only text and image parts exist: the client inlines images and text files and drops
 * other attachments (PDF, audio) with a warning at the point the file is dropped.
 */
export type AparteContentPart = AparteTextPart | AparteImagePart;

/**
 * Extract plain text from a `string | AparteContentPart[]` content value.
 * Use this in providers and app-layer code whenever you need the text-only representation.
 */
export function contentToText(content: string | AparteContentPart[]): string {
    if (typeof content === 'string') return content;
    return content
        .filter((p): p is AparteTextPart => p.type === 'text')
        .map(p => p.text)
        .join('');
}

export interface AparteChatMessage {
    role: 'user' | 'assistant' | 'system' | 'tool';
    /**
     * Message content — either a plain string (backward compatible) or an array
     * of typed content parts: text and images. A binary the model cannot read is
     * not a content part; see the note on {@link AparteContentPart}.
     *
     * Use `contentToText(content)` to extract the text-only representation.
     */
    content: string | AparteContentPart[];
    /**
     * On an `assistant` message: the tool calls the model made this turn, grouped.
     * `content` is what it said before them — `''` when it said nothing.
     */
    toolCalls?: AparteToolCall[];
    /** On a `tool` message: the id of the call, in the preceding assistant message, that it answers. */
    toolCallId?: string;
    /**
     * On a `tool` message: the name of the tool that ran.
     *
     * Optional, and worth setting: a wire format that names the tool on the result
     * (the AI SDK does) otherwise has to scan back for the call that declared the id,
     * which a hand-built history need not contain.
     */
    toolName?: string;
    /**
     * On a `user` or `assistant` message: who wrote it, when the message names its author
     * (`AparteMessage.author.name`) — an advisor who took over, another participant. A
     * provider whose wire has a place for it sends it (AG-UI's `name`; openai-compat with
     * `sendNames`); the others leave it out. Never on a `tool` message.
     */
    name?: string;
}

/**
 * A reasoning setting as a model's API takes it: an effort word (`'low'`, `'xhigh'`, `'max'`,
 * a word a server defines itself) or a token budget (`8192`). Core never reads it: it compares it
 * to the values a model declares (`AparteAIModel.reasoning`) and carries it, so a word it has never
 * heard of passes as it is. The provider writes it where its API wants it.
 */
export type AparteReasoning = string | number;

/**
 * The request one turn sends to a provider.
 *
 * Provider-specific options are not fields of the request: a provider reads its option off
 * `_meta`, the namespaced bag, which reaches it untouched.
 */
export interface AparteChatRequest {
    messages: AparteChatMessage[];
    modelId: string;
    temperature?: number;
    maxTokens?: number;
    stream?: boolean;
    /** Tools the AI is allowed to call */
    tools?: AparteTool[];
    /**
     * Random seed for reproducibility. Passed through verbatim by the providers
     * that support it (OpenAI-compatible endpoints, the AI SDK bridge, the
     * transformers worker); Anthropic exposes none, so it is ignored there.
     *
     * Nothing sets it for you: a retry varies its answer by sampling
     * (`temperature`), not by seeding. Set it from a `requestInterceptor` when you
     * need reproducible runs.
     */
    seed?: number;

    /**
     * The reasoning level of this turn, set by core only when the model of this turn declares
     * that value (`AparteAIModel.reasoning`), so a model that does not take it never receives it:
     * the level picked for a new turn, the one the reply recorded for a reply that goes on
     * (Continue, a resumed pause). A provider sends it only if its own model list declares it too,
     * which is what bounds it on a server (`createAparteChatHandler`), whatever the page sent.
     */
    reasoning?: AparteReasoning;

    /**
     * Controls which tool the model must call — mirrors OpenAI tool_choice / Anthropic tool_choice.
     * - 'auto'        : model decides (default when tools are present)
     * - 'none'        : no tools injected this turn — model answers directly
     * - { name }      : model MUST call this tool (provider injects a strong directive)
     * - { name, input }: synthetic call — the agent loop (`runStreamAgent`,
     *                    or the runner you injected) bypasses the LLM
     *                    entirely and runs the handler directly with the provided
     *                    input, then re-calls the LLM with the tool message in history.
     */
    toolChoice?: 'auto' | 'none' | { name: string; input?: Record<string, unknown> };

    /**
     * Opaque, namespaced metadata bag threaded through the request pipeline (e.g.
     * from a `requestInterceptor` to the loop's post-processing). Core neither
     * filters nor rewrites it, which is what makes it the channel for an option
     * only one provider understands: it reaches that provider verbatim, and
     * `AparteBackendTransport`'s default body serialises it to your endpoint too.
     * So it is not a place to hide a secret. The well-known keys are typed; see
     * {@link AparteRequestMeta}.
     */
    _meta?: AparteRequestMeta;
}

/**
 * The well-known keys of `AparteChatRequest._meta`: `prefixSegments`, read by core's client
 * and not by the loop; `compaction`, which `@aparte/plugin-compaction` sets for a transport
 * to route on; `tokens`, the sent message's; and `historySummary`, which core sets when the
 * history opens with a checkpoint's summary. The rest of the bag is the consumer's (index
 * signature). An artifact is a plugin's convention, so no artifact key is defined here.
 */
export interface AparteRequestMeta {
    /**
     * Segments to show at the top of the assistant's turn before the model has said
     * anything — a "planning" thinking block a host wants visible from the first
     * frame, a status row. Added right after the turn flips to `streaming`, in this
     * order, and never sent to the model.
     */
    prefixSegments?: AparteSegment[];
    /**
     * Set by `@aparte/plugin-compaction` on the summarisation request, and on nothing
     * else. A backend transport can route it — a cheaper model, a shorter timeout —
     * without inspecting the messages to guess what the request is for.
     */
    compaction?: true;
    /** The tokens of the message being sent, with what the app put in their `data`. */
    tokens?: AparteMessageToken[];
    /**
     * Set by core when the history starts at a checkpoint: what it opens with in place of
     * the turns before it, the summary under its preamble, exactly as the first `user`
     * message (its first text part, when its content is parts) begins with it. That
     * message is the summary alone, or the summary then, after a blank line, the person's
     * next message, joined to it because a strict chat template refuses two user turns in
     * a row. A backend that keeps its own history tells the summary from what the person
     * said by it, without recognising the text.
     */
    historySummary?: string;
    /**
     * Set by core on a request that continues a reply cut off (`continueRequest`): the reply
     * it carries on, so a `prepareRequest`, a backend that logs or a runner can tell it from
     * a new turn.
     */
    continuation?: { messageId: string };
    /** Consumer-specific context (open channel). */
    [key: string]: unknown;
}

/**
 * Token usage reported by the AI provider after a completed response.
 */
export interface AparteUsage {
    /** Tokens in the prompt / conversation history sent to the model */
    inputTokens: number;
    /** Tokens generated by the model */
    outputTokens: number;
    /** Total tokens (inputTokens + outputTokens). Populated when the provider reports it. */
    totalTokens?: number;
    /** Tokens read from the provider's prompt cache (Anthropic, OpenAI). */
    cacheReadTokens?: number;
    /** Wall-clock generation time in milliseconds (provider-measured). Used to compute tokens/sec. */
    durationMs?: number;

    // ── Extended timing (offline transformers provider) ──────────────────
    /** Time to first token in ms — the prefill / TTFT phase. */
    ttftMs?: number;
    /** Decode-phase wall time in ms (≈ durationMs − ttftMs). */
    decodeMs?: number;
    /** Tokens emitted during the decode phase (outputTokens minus the first). */
    decodeTokens?: number;
    /** Total turn wall-clock time in ms, measured client-side across all phases. */
    wallMs?: number;
    /** Id of the model that produced this response. */
    modelId?: string;
    /** Compute device used for this response ('webgpu' | 'wasm' | …). */
    device?: string;
    /**
     * Per-call breakdown when a single turn used several provider calls
     * (e.g. a tool-use round-trip or a mid-turn model swap). Absent for a plain
     * single-call turn. Each entry is the AparteUsage of one provider call.
     */
    phases?: AparteUsage[];
}

/**
 * Why the model stopped writing, as the provider reported it. The values are the AI SDK's:
 * `'length'` is the one core acts on — the reply hit the output limit or the context window
 * and is cut off, which a finished reply must not look like. A provider maps its own
 * vocabulary (`finish_reason: "tool_calls"`, `stop_reason: "max_tokens"`…) onto these, and
 * anything it cannot place is `'other'`.
 */
export type AparteFinishReason = 'stop' | 'length' | 'content-filter' | 'tool-calls' | 'error' | 'other';

/**
 * Normalized stream event map — extensible via declaration merging.
 *
 * @example
 * // In a plugin or app:
 * declare module '@aparte/core' {
 *   interface AparteStreamEventMap {
 *     tool_call: { name: string; arguments: string }
 *   }
 * }
 */
export interface AparteStreamEventMap {
    text:     { delta: string }
    thinking: { delta: string }
    /** Emitted when the stream ends. May carry token usage and the finish reason reported by the provider. */
    done:     { usage?: AparteUsage; finishReason?: AparteFinishReason }
    /**
     * A failure mid-stream. `code` names it when the provider can tell (an overflowing prompt
     * is `USAGE_CONTEXT_EXCEEDED`), so the client can act on the code instead of reading prose.
     */
    error:    { message: string; code?: AparteErrorCode }
    tool_use: AparteToolCall
    /**
     * The sources the reply draws on, and where it cites them: offsets into the text this
     * model call has streamed so far (every `text` delta, joined). Sent once, or as they
     * arrive; a later event adds to the earlier ones.
     */
    sources:  { sources: AparteSource[]; citations?: AparteCitation[] }
    /**
     * A named step of the agent's work begins ("Reading the parser"); `step-end` with the same
     * name ends it. Shown while it lasts — the reply's waiting indicator, a sub-agent's line —
     * and never stored. Steps may nest and overlap.
     */
    'step-start': { name: string; /** What the step is about, handed to its label (`registerStepLabel`): data, never words. */ detail?: Record<string, unknown> }
    'step-end':   { name: string }
    /** The latest open step of that name says something new: its `detail` is replaced and its words asked again. */
    'step-update': { name: string; detail?: Record<string, unknown> }
    /**
     * Structured progress the agent reports ("3 of 5 sources read"): `id` names it,
     * `activityType` says what kind it is, and `content` is its WHOLE current value — send it
     * again, whole, with the same `id` to update it. Drawn by the renderer registered for its
     * type (`config.registerActivityRenderer`), kept with the reply, never sent to the model.
     */
    activity: { id: string; activityType: string; content: unknown }
}

/** Discriminated union derived from AparteStreamEventMap — stays in sync automatically. */
export type AparteStreamEvent = {
    [K in keyof AparteStreamEventMap]: { type: K } & AparteStreamEventMap[K]
}[keyof AparteStreamEventMap]

export type AparteChatResponse = ReadableStream<AparteStreamEvent> | string;
