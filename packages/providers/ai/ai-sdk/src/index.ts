/**
 * @aparte/provider-ai-sdk — bridge any Vercel AI SDK model into aparté.
 *
 * aparté's own wire concern is deliberately tiny: `@aparte/provider-openai-compat`
 * covers the one de-facto-standard format. EVERYTHING else (Anthropic, Google,
 * Bedrock, 25+ vendors) rides the AI SDK ecosystem through this bridge: you
 * bring your `@ai-sdk/*` package and hand its model to `createAiSdkProvider`;
 * the bridge runs `streamText` (single step — aparté's agent loop owns the
 * multi-turn) and maps `fullStream` parts to aparté's `AparteStreamEvent`s.
 *
 * ```ts
 * import { createAnthropic } from '@ai-sdk/anthropic';
 * import { createAiSdkProvider } from '@aparte/provider-ai-sdk';
 *
 * aparteGlobalConfig.registerAIProvider(createAiSdkProvider({
 *     id: 'anthropic',
 *     name: 'Anthropic',
 *     models: [{ id: 'claude-sonnet-5-5', name: 'Claude Sonnet 5.5' }],
 *     languageModel: (modelId, auth) =>
 *         createAnthropic({
 *             apiKey: typeof auth === 'string' ? auth : auth?.['apiKey'],
 *             headers: { 'anthropic-dangerous-direct-browser-access': 'true' }, // BYOK
 *         })(modelId),
 * }));
 * ```
 *
 * DEPENDENCY POLICY: `ai` is a **peerDependency pinned to the verified major**
 * (`^7`). The AI SDK moves fast (v5→v7 in about a year); this bridge is the
 * ONLY aparté module touching its types, so a breaking major costs one small
 * package bump — widened per-major after verification, never speculatively.
 *
 * The bridge is an `AparteAIProvider` with a `chat()` (it owns its I/O via the
 * SDK — same shape as `@aparte/provider-transformers`), driven by
 * `AparteDirectTransport`'s delegation branch, which forwards `ctx.signal` so a user
 * "stop" aborts the underlying vendor call.
 *
 * NOTE (loop contract): the bridge never sees `toolChoice: { name, input }` —
 * the agent loop (engine `runStreamAgent` / core `_streamLoop`) executes that
 * synthetic call itself and strips `toolChoice` before the transport call.
 * Only `'auto' | 'none' | { name }` reach this module.
 */

import type {
    AparteAIProvider,
    AparteAIModel,
    AparteAIProviderConfigSchema,
    AparteChatRequest,
    AparteChatResponse,
    AparteChatMessage,
    AparteStreamEvent,
    AparteUsage,
    AparteFinishReason,
    AparteReasoning,
} from '@aparte/core';
import { AparteError, AparteErrorCode, contentToText } from '@aparte/core/logic';
import { streamText, jsonSchema, tool } from 'ai';
import type { LanguageModel, ModelMessage, ToolSet, ToolChoice } from 'ai';
import { createSourceCollector, nonStreamedAnswer } from './sources.js';

// ─── Options ─────────────────────────────────────────────────────────────────

export interface AiSdkProviderOptions {
    /** Provider id used across aparté (key resolution, model picker, events). */
    id: string;
    /**
     * Resolve the AI SDK model for a chat call. `auth` is the key/config the
     * aparté key-resolver produced — rebuild the vendor provider per call for
     * UI-driven BYOK, or ignore it if your factory already carries the key.
     */
    languageModel: (modelId: string, auth?: string | Record<string, string>) => LanguageModel;
    /** Display name (defaults to `id`). */
    name?: string;
    /** Brand icon (SVG string / data URI / icon-provider key). */
    icon?: string;
    /** Brand color. */
    color?: string;
    /** Short tag line. */
    description?: string;
    /** Where the user gets a key. */
    helpUrl?: string;
    /** Whether the vendor offers free models. */
    hasFreeModels?: boolean;
    /** Model runs locally (no key expected). */
    isLocal?: boolean;
    /** Model list — **consumer data** (the AI SDK has no model-listing API). */
    models?: AparteAIModel[];
    /** Override the default apiKey settings schema. */
    configSchema?: AparteAIProviderConfigSchema;
    /**
     * How a reasoning level (`request.reasoning`) reaches the call. By default an effort word goes
     * to the SDK's own `reasoning` setting, which each vendor package translates; anything else
     * (a token budget) needs this, usually as `providerOptions`. A level it returns `undefined`
     * for goes the default way. A level is handed over only when `models` declares it for the
     * model (`AparteAIModel.reasoning`).
     */
    reasoning?: (value: AparteReasoning) => AiSdkReasoningSettings | undefined;
}

/** What the `reasoning` option may set on the AI SDK call. */
export type AiSdkReasoningSettings = Pick<Parameters<typeof streamText>[0], 'reasoning' | 'providerOptions'>;

// ─── aparté ⇄ AI SDK shaping ─────────────────────────────────────────────────

/**
 * The two roles a tool turn used to wear. `AparteChatMessage` no longer allows either, so
 * the comparison is on the role as a string: a message carrying one comes from code built
 * against an older aparté, which no type here can catch. Warned once per role, then
 * skipped — the fallthrough below maps anything unrecognised as a `user` turn, so without
 * this the model would read a tool result as something the person typed.
 */
const LEGACY_TOOL_ROLES = new Set(['tool_call', 'tool_result']);
const warnedLegacyRoles = new Set<string>();
function warnLegacyToolRole(role: string): void {
    if (warnedLegacyRoles.has(role)) return;
    warnedLegacyRoles.add(role);
    console.warn(
        `[@aparte/provider-ai-sdk] Skipping a message with the removed role "${role}".`
        + " A tool turn is now an assistant message carrying its calls — { role: 'assistant',"
        + " content: <what it said>, toolCalls } — followed by one { role: 'tool', content:"
        + ' <result>, toolCallId, toolName } per call. This warning is removed in 0.18.',
    );
}

/**
 * AparteChatMessage[] → AI SDK ModelMessage[]. Handles a tool turn (an assistant
 * message carrying `toolCalls`, then the `tool` messages answering them); the tool
 * name for a result is the message's own `toolName`, else the call that declared it.
 */
export function toModelMessages(messages: AparteChatMessage[]): ModelMessage[] {
    // toolCallId → toolName, the FALLBACK for a `tool` message that names no tool of
    // its own. A hand-built history need carry no assistant turn to scan, which is
    // where the name used to become 'unknown'.
    const toolNames = new Map<string, string>();
    for (const msg of messages) {
        if (msg.role === 'assistant') {
            for (const tc of msg.toolCalls ?? []) toolNames.set(tc.id, tc.name);
        }
    }

    const out: ModelMessage[] = [];
    for (const msg of messages) {
        const role: string = msg.role;
        if (LEGACY_TOOL_ROLES.has(role)) {
            warnLegacyToolRole(role);
            continue;
        }
        if (msg.role === 'tool') {
            out.push({
                role: 'tool',
                content: [{
                    type: 'tool-result',
                    toolCallId: msg.toolCallId ?? '',
                    toolName: msg.toolName ?? toolNames.get(msg.toolCallId ?? '') ?? 'unknown',
                    output: { type: 'text', value: contentToText(msg.content) },
                }],
            });
            continue;
        }
        if (msg.role === 'system') {
            out.push({ role: 'system', content: contentToText(msg.content) });
            continue;
        }
        if (msg.role === 'assistant') {
            if (msg.toolCalls?.length) {
                const text = contentToText(msg.content);
                out.push({
                    role: 'assistant',
                    content: [
                        // No empty text part: '' is what an assistant that said nothing
                        // before its calls now carries, and a part saying nothing is a
                        // part the model still reads.
                        ...(text ? [{ type: 'text' as const, text }] : []),
                        ...msg.toolCalls.map(tc => ({
                            type: 'tool-call' as const,
                            toolCallId: tc.id,
                            toolName: tc.name,
                            input: tc.input,
                        })),
                    ],
                });
                continue;
            }
            out.push({ role: 'assistant', content: contentToText(msg.content) });
            continue;
        }
        // user (default) — keep multimodal parts.
        if (typeof msg.content === 'string') {
            out.push({ role: 'user', content: msg.content });
        } else {
            out.push({
                role: 'user',
                // Two arms, exhaustive: a part is text or an image. A third used to answer
                // the removed `AparteFilePart` with an empty text part — a branch nothing
                // could reach, standing in for a file bridge that was never written.
                content: msg.content.map(p => (p.type === 'text'
                    ? { type: 'text' as const, text: p.text }
                    : { type: 'image' as const, image: p.image })),
            });
        }
    }
    return out;
}

/** AparteTool[] → AI SDK ToolSet — declaration only, NO `execute` (aparté's loop runs tools). */
export function toToolSet(tools: NonNullable<AparteChatRequest['tools']>): ToolSet {
    return Object.fromEntries(tools.map(t => [
        t.name,
        tool({
            description: t.description,
            inputSchema: jsonSchema(t.inputSchema as Parameters<typeof jsonSchema>[0]),
        }),
    ]));
}

/** aparté toolChoice → AI SDK toolChoice (the synthetic {name,input} never reaches here). */
export function toToolChoice(choice: AparteChatRequest['toolChoice']): ToolChoice<ToolSet> | undefined {
    if (choice === 'auto' || choice === 'none') return choice;
    if (choice && typeof choice === 'object') return { type: 'tool', toolName: choice.name };
    return undefined;
}

/** fullStream `finish.totalUsage` → AparteUsage. */
function toAparteUsage(u: { inputTokens?: number; outputTokens?: number; totalTokens?: number; inputTokenDetails?: { cacheReadTokens?: number } }): AparteUsage {
    return {
        inputTokens: u.inputTokens ?? 0,
        outputTokens: u.outputTokens ?? 0,
        totalTokens: u.totalTokens,
        cacheReadTokens: u.inputTokenDetails?.cacheReadTokens,
    };
}

/**
 * fullStream `finish.finishReason` → AparteFinishReason. The SDK's own list is the same
 * but for `'unknown'`, which is "the vendor said something we could not classify" — the
 * `'other'` of ours. A value that is neither (a newer SDK) is left off rather than guessed.
 */
function toAparteFinishReason(reason: unknown): AparteFinishReason | undefined {
    switch (reason) {
        case 'stop': case 'length': case 'content-filter': case 'tool-calls': case 'error': case 'other':
            return reason;
        case 'unknown':
            return 'other';
        default:
            return undefined;
    }
}

/**
 * What servers write when the prompt is longer than the model's window (OpenAI's "maximum
 * context length", LM Studio's "Context size has been exceeded", llama.cpp's
 * `exceed_context_size_error`, Anthropic's "prompt is too long"). The SDK hands a failed
 * call over as an `APICallError` whose message — and, for some vendors, response body — is
 * the vendor's own sentence, so the match is the same one `@aparte/provider-openai-compat`
 * makes on a wire body.
 */
const CONTEXT_OVERFLOW = /maximum context length|context length|context size has been exceeded|exceed_context_size_error|exceeds the available context size|prompt is too long|context_length_exceeded/i;

/** What a phone says: `expo/fetch` before the answer, then iOS's `NSURLError` sentences and Android's sockets for a reply cut in the middle. */
const PHONE = /^fetch failed\b|\b(?:network|internet) connection\b|\bconnection (?:reset|abort|closed)|\bsocket (?:is )?closed\b|^unexpected end of stream\b/i;

/** The words of a failure. A vendor's error in the middle of a reply is an object, `{ type, message }`. */
function wordsOf(err: unknown): string {
    const { message } = (err ?? {}) as { message?: unknown };
    return typeof message === 'string' ? message : String(err);
}

/**
 * Why a call failed, as `AparteErrorCode` says it. The chat asks again for a reason that passes, so what
 * is not known is left unnamed.
 *
 * A status is read on the vendor's own refusal, an `APICallError` or the gateway's: an app's middleware,
 * or an image the SDK could not download, can carry one that says nothing of the model. An `APICallError`
 * with no status is a request nobody answered, in Node. Of the rest, only a timeout and what speaks of the
 * network are read. A phone that says it in another language than English stays unnamed.
 */
function codeOf(err: unknown): AparteErrorCode | undefined {
    // After the SDK's own tries, the last one says why.
    const failed = (err as { lastError?: unknown } | null | undefined)?.lastError ?? err;
    const { name, statusCode, responseBody } = (failed ?? {}) as { name?: unknown; statusCode?: unknown; responseBody?: unknown };
    const called = typeof name === 'string' ? name : '';
    if (called === 'AparteError') return AparteError.from(failed).code;
    const words = wordsOf(failed);
    if (CONTEXT_OVERFLOW.test(words) || (typeof responseBody === 'string' && CONTEXT_OVERFLOW.test(responseBody))) return AparteErrorCode.USAGE_CONTEXT_EXCEEDED;
    if (called === 'AI_APICallError' || called.startsWith('Gateway')) {
        if (typeof statusCode === 'number') return AparteError.codeForStatus(statusCode);
        return called === 'AI_APICallError' ? AparteErrorCode.NET_ERROR : undefined;
    }
    if (called === 'TimeoutError') return AparteErrorCode.NET_TIMEOUT;
    if (PHONE.test(words)) return AparteErrorCode.NET_ERROR;
    const { code } = failed instanceof TypeError ? AparteError.from(failed) : {};
    return code === AparteErrorCode.UNKNOWN_ERROR ? undefined : code;
}

/** The error event for a failure the SDK reported. */
function errorEvent(err: unknown): AparteStreamEvent {
    const code = codeOf(err);
    return { type: 'error', message: wordsOf(err), ...(code ? { code } : {}) };
}

/**
 * Map the AI SDK `fullStream` to aparté's event stream:
 * `text-delta`→text · `reasoning-delta`→thinking · `tool-call`→tool_use ·
 * `finish`→done{usage} · `error`→error · `source` (and, from ai 7.0.138, the
 * `citations` of a `text-end`) → one `sources` event just before the `done`.
 * Everything else (step markers, tool-input deltas, files) is dropped — aparté's
 * loop consumes whole tool calls, not input deltas.
 */
export function fullStreamToAparteEvents(
    fullStream: AsyncIterable<{ type: string } & Record<string, unknown>>,
): ReadableStream<AparteStreamEvent> {
    // Held so `cancel()` can signal the AI SDK's iterator to stop (calling
    // `.return()` propagates cancellation the same way breaking a `for await`
    // loop would), instead of leaving `start()` draining `fullStream` to its
    // natural end after the consumer has already walked away.
    let iterator: AsyncIterator<{ type: string } & Record<string, unknown>> | undefined;
    const cited = createSourceCollector();
    let sourcesSent = false;

    return new ReadableStream<AparteStreamEvent>({
        async start(controller) {
            iterator = fullStream[Symbol.asyncIterator]();
            const sendSources = (): void => {
                if (sourcesSent) return;
                sourcesSent = true;
                const sources = cited.finish();
                if (sources) controller.enqueue(sources);
            };
            try {
                while (true) {
                    const { value: part, done } = await iterator.next();
                    if (done) break;

                    switch (part.type) {
                        case 'text-start':
                            cited.textStart(part['id'] as string);
                            break;
                        case 'text-delta':
                            cited.textDelta(part['id'] as string, part['text'] as string);
                            controller.enqueue({ type: 'text', delta: part['text'] as string });
                            break;
                        case 'text-end':
                            cited.textEnd(part['id'] as string, part['citations']);
                            break;
                        case 'source':
                            cited.addSource(part);
                            break;
                        case 'reasoning-delta':
                            controller.enqueue({ type: 'thinking', delta: part['text'] as string });
                            break;
                        case 'tool-call':
                            // The sources first, as at the end: a call the loop refuses, or one
                            // with no handler, ends the turn before the `finish` part is read.
                            sendSources();
                            controller.enqueue({
                                type: 'tool_use',
                                id: part['toolCallId'] as string,
                                name: part['toolName'] as string,
                                input: (part['input'] ?? {}) as Record<string, unknown>,
                            });
                            break;
                        case 'finish':
                            {
                                // The sources first: their offsets are into the text, which is
                                // complete now, and `done` ends the turn.
                                sendSources();
                                const finishReason = toAparteFinishReason(part['finishReason']);
                                controller.enqueue({
                                    type: 'done',
                                    usage: toAparteUsage(part['totalUsage'] as Parameters<typeof toAparteUsage>[0]),
                                    ...(finishReason ? { finishReason } : {}),
                                });
                            }
                            // Terminal: stop reading `fullStream` so a stray second
                            // finish/error part (if the SDK ever emits one) can't
                            // enqueue past the done event.
                            return;
                        case 'error': {
                            const err = part['error'];
                            controller.enqueue(errorEvent(err));
                            return;
                        }
                        // 'abort', step markers, tool-input-* deltas… → dropped.
                    }
                }
            } catch (err: unknown) {
                // AbortError surfaces here when ctx.signal fires mid-stream: the
                // consumer (agent loop) cancelled on purpose — end quietly.
                if ((err as { name?: string })?.name !== 'AbortError') {
                    controller.enqueue(errorEvent(err ?? new Error('Stream error')));
                }
            } finally {
                /*
                 * Told to stop on EVERY exit, not only when the consumer cancels: the
                 * `finish` and `error` branches `return` straight out of the loop, so
                 * they used to reach this `finally` having said nothing to the SDK —
                 * after an error part the vendor call was left to drain on its own,
                 * which is the very thing `cancel()` exists to prevent. Best effort:
                 * an iterator that objects to being settled must not become the
                 * stream's error.
                 */
                try { await iterator?.return?.(undefined); } catch { /* best effort */ }
                controller.close();
            }
        },
        async cancel(reason) {
            await iterator?.return?.(reason);
        },
    });
}

// ─── The provider factory ────────────────────────────────────────────────────

const DEFAULT_CONFIG_SCHEMA = (opts: AiSdkProviderOptions): AparteAIProviderConfigSchema => ({
    fields: opts.isLocal
        ? []
        : [{ id: 'apiKey', type: 'password', label: 'API Key', required: true }],
});

/**
 * Wrap an AI SDK model factory into an `AparteAIProvider`. The returned provider
 * owns its I/O through the SDK (`chat()` shape — `AparteDirectTransport` delegates
 * to it and forwards the abort signal).
 */
export function createAiSdkProvider(opts: AiSdkProviderOptions): AparteAIProvider {
    const displayName = opts.name ?? opts.id;
    let warnedBudget = false;
    /** The call settings of the request's reasoning level: only a level `models` declares for the model. */
    const reasoningSettings = (request: AparteChatRequest): AiSdkReasoningSettings => {
        const level = request.reasoning;
        if (level === undefined) return {};
        const model = opts.models?.find((m) => m.id === request.modelId);
        if (!model?.reasoning?.options.some((option) => option.value === level)) return {};
        const written = opts.reasoning?.(level);
        if (written) return written;
        if (typeof level === 'string') return { reasoning: level as AiSdkReasoningSettings['reasoning'] };
        if (!warnedBudget) {
            warnedBudget = true;
            console.warn(`[${displayName}] A reasoning budget (${level}) is not an effort word the AI SDK takes: give the provider a \`reasoning\` option that writes it, usually as providerOptions.`);
        }
        return {};
    };

    return {
        id: opts.id,

        getMetadata() {
            return {
                id: opts.id,
                name: displayName,
                icon: opts.icon,
                color: opts.color,
                description: opts.description,
                helpUrl: opts.helpUrl,
                hasFreeModels: opts.hasFreeModels,
                isLocal: opts.isLocal,
                configSchema: opts.configSchema ?? DEFAULT_CONFIG_SCHEMA(opts),
            };
        },

        getModels(): AparteAIModel[] {
            return opts.models ?? [];
        },

        async chat(
            request: AparteChatRequest,
            auth?: string | Record<string, string>,
            ctx?: { providerId: string; signal?: AbortSignal },
        ): Promise<AparteChatResponse> {
            const model = opts.languageModel(request.modelId ?? '', auth);

            const result = streamText({
                model,
                // The chat asks again (`maxRetries`, an app's to set), and the SDK's own tries would run under
                // each of those. Nobody else asks again for the summary of a compaction.
                maxRetries: request._meta?.compaction ? 2 : 0,
                messages: toModelMessages(request.messages),
                temperature: request.temperature,
                maxOutputTokens: request.maxTokens,
                seed: request.seed,
                ...reasoningSettings(request),
                abortSignal: ctx?.signal,
                ...(request.tools?.length
                    ? { tools: toToolSet(request.tools), toolChoice: toToolChoice(request.toolChoice) ?? 'auto' }
                    : {}),
            });

            if (request.stream === false) {
                // Read in the stream: the SDK's promises say "No output generated" of a failure, or hold half a reply.
                try {
                    for await (const part of result.fullStream) if (part.type === 'error') throw part.error;
                } catch (error) {
                    throw new AparteError(wordsOf(error), codeOf(error) ?? AparteErrorCode.UNKNOWN_ERROR, undefined, error);
                }
                const [text, sources, content] = await Promise.all([result.text, result.sources, result.content]);
                return nonStreamedAnswer(text, sources, content);
            }
            return fullStreamToAparteEvents(result.fullStream);
        },
    };
}

export type { AparteAIProvider, AparteAIModel } from '@aparte/core';
