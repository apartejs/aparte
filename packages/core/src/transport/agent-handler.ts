import { runStreamAgent, unansweredTail } from '@aparte/engine';
import type { StreamChatRequest, StreamDeferredOutcome, StreamRunEvent } from '@aparte/engine';
import type { AparteChatRequest, AparteStreamEvent } from '../types/chat.js';
import type { AparteAIProvider } from '../types/model-provider.js';
import type { AparteApprovalPolicy, AparteApprovalRuling, AparteTool, AparteToolCall, AparteToolHandler, AparteTurnContext } from '../types/tools.js';
import type { AparteTransport } from './types.js';
import { AparteDirectTransport } from './direct-transport.js';
import { AparteError, AparteErrorCode } from '../types/errors.js';
import { readableToAsyncIterable } from '../client/readable.js';
import { tryAgain } from '../client/try-again.js';
import { sameCalls, signTicket, verifyTicket, type AparteTicketCall } from './agent-ticket.js';
import { refuseUnsafeRequest } from './request-guard.js';
import { uuid } from '../utils/uuid.js';

/** A server tool: its definition (what the model sees) and its handler (what runs here). */
export interface AparteAgentTool {
    tool: AparteTool;
    handler: AparteToolHandler;
    /**
     * Accept the `payload` an approval may carry — data merged into the call's input.
     * Off by default: from a browser, a payload rewrites what the model chose to call
     * with, so only a tool whose approval UI edits the arguments on purpose opts in.
     */
    acceptsApprovalPayload?: boolean;
}

export interface AparteAgentHandlerOptions {
    /**
     * Your server-side format adapters, keyed by the `providerId` the client sends. A page
     * that registers no provider sends none, and the handler runs its only one; with
     * several, the page names one.
     */
    providers: Record<string, AparteAIProvider>;
    /**
     * The model a turn runs on when the page selected none, which is the case when the
     * page registers no provider of its own. A model the page selects wins.
     */
    defaultModel?: string;
    /**
     * Gate run on EVERY request before any work. **Required**, for the reason
     * `createAparteChatHandler` gives: this endpoint spends your key and runs your
     * tools. Return `false` for 401, a `Response` to answer yourself, `true` to proceed.
     */
    authorize: (req: Request) => boolean | Response | Promise<boolean | Response>;
    /**
     * Signs the pending calls of a suspended run, so a resume runs only calls this
     * server emitted. **Required**, at least 32 characters. An array rotates: the first
     * signs, all verify.
     */
    secret: string | readonly string[];
    /** The tools that run here. `tool.needsApproval` is the gate. */
    tools?: readonly AparteAgentTool[];
    /** The vendor key for a providerId, from env or a secret store. */
    resolveKey?: (providerId: string) => string | undefined | Promise<string | undefined>;
    /**
     * Server-side rules, per call: `allow`, `ask`, `deny` (refused without asking). Its third
     * argument is the turn: `{ messageId, conversationId }`, as the page sent them.
     */
    approvalPolicy?: AparteApprovalPolicy;
    /**
     * Accept tools the browser declares and runs itself (`ask_user`). `true` by default;
     * `false` refuses them; a list allows those names only. A browser tool named like a
     * server tool is always refused.
     */
    clientTools?: boolean | readonly string[];
    /**
     * Rewrite the request before the run — impose your system prompt, drop messages. The
     * resume checks read what it returns: the loop runs on that, not on what the browser sent.
     * So do the tools: one you remove from `request.tools` does not run, even if the model
     * names it. The third argument is the turn — `{ messageId, conversationId }`, as the page
     * sent them: the conversation names one, it proves nothing about who owns it.
     */
    prepareRequest?: (request: AparteChatRequest, req: Request, turn: AparteTurnContext) => AparteChatRequest | Promise<AparteChatRequest>;
    /**
     * How many steps of tools one run may take. At the last, the model is asked once more, without
     * tools, to say where it stands: `maxTurns: 25` is 26 calls you pay for. Set it on a route open to
     * anyone. @default 25
     */
    maxTurns?: number;
    /**
     * How many more times a model call is made when it fails before it says a word, for a reason that
     * passes: a rate limit, a server error, the network. It waits 1 s, then 4 s, then 16 s each time.
     * @default 2
     */
    maxRetries?: number;
    /**
     * How long one tool call may run, in milliseconds, unless its tool sets its own (`tool.timeoutMs`).
     * When it fires, the call is abandoned and the run stops: the model reads nothing for that
     * call, since a handler that ignores its signal may still be running. `Infinity` means no limit.
     * @default 300000 (5 minutes)
     */
    toolTimeoutMs?: number;
    /**
     * What the model reads when a tool's handler throws, and the page with it: it may repeat it to the
     * person, so never a path, a host or a key. Return `undefined` to end the run on the error. The
     * error itself goes to this server's console. A handler that answers `isError: true` speaks for
     * itself: its `content` goes out as it is.
     * @default "The tool failed."
     */
    onToolError?: (error: unknown, call: AparteToolCall) => string | undefined;
    /**
     * Run together the calls of one reply whose tools say `parallel: true` (`tool.parallel`).
     * `false` runs every call one after another, whatever its tool says. A tool that says
     * nothing keeps its place either way: `edit_file` then `run_command` runs the command on
     * the edited file. @default true
     */
    parallelTools?: boolean;
    /** How long a suspended run can wait for its answer. @default 7 days */
    ticketMaxAgeMs?: number;
    /**
     * Called with a ticket's id before a resume. Return `false` to refuse it (409) — the
     * hook for a host that can remember used tickets and make them single-use. A server
     * that stores nothing cannot tell a replay from a first use.
     */
    onTicket?: (ticketId: string) => boolean | Promise<boolean>;
    /** How the vendor is called. @default an `AparteDirectTransport` (the key is on this server by design). */
    transport?: AparteTransport;
    /** Web Crypto. @default `globalThis.crypto.subtle`; on Node 18, pass `(await import('node:crypto')).webcrypto.subtle`. */
    crypto?: SubtleCrypto;
    /**
     * The origins whose pages may call this endpoint, as the browser writes them
     * (`'https://app.example.com'`). A request carrying any other `Origin` — a form on
     * another site posting with your visitor's cookie — is refused with 403 before
     * `authorize`. A request with no `Origin` (a server, curl) is left to `authorize`.
     * Off by default; the `application/json` requirement is always on.
     */
    allowedOrigins?: readonly string[];
}

/** What `createAgentStreamRunner` POSTs. */
export interface AparteAgentRequestBody {
    v: 1;
    /** Absent when the page registered no provider: the handler runs its only one. */
    providerId?: string;
    messageId: string;
    /**
     * The conversation the turn belongs to, as the page says it. Absent when the chat has
     * none open. It comes from the browser: it names a conversation and proves nothing about
     * who owns it, so check it against who is calling before opening anything by it.
     */
    conversationId?: string;
    request: AparteChatRequest;
    /** Definitions of the tools the browser runs; the server marks them external. */
    clientTools?: AparteTool[];
    resume?: { ticket: string; outcomes: Record<string, StreamDeferredOutcome> };
}

const DEFAULT_TICKET_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;

/**
 * Build a framework-free handler that runs the agent loop on your server — next to your
 * tools — and streams it to `createAgentStreamRunner` in the browser.
 *
 * The browser's `AparteClient` keeps doing what it does: rows, Stop, the approval panel
 * and your approval policy. A call that needs a person, or a tool that runs in the
 * browser, SUSPENDS the run: the stream ends on `run-suspended` with a signed ticket, the
 * page asks, and a second request carries the ticket and the answer. Nothing is stored
 * here — the paused call lives in the conversation the app saves — so the person can
 * leave and answer days later.
 *
 * The wire is NDJSON: one `StreamRunEvent` per line, the suspension line with its
 * `ticket`, and a `run-error` line (sanitised) when the run fails after the stream began.
 *
 * ```ts
 * // app/api/agent/route.ts (Next.js)
 * import { createAparteAgentHandler } from '@aparte/core';
 * export const POST = createAparteAgentHandler({
 *   providers: { openai: createOpenAICompatProvider(presets.OPENAI) },
 *   resolveKey: () => process.env.OPENAI_KEY,
 *   authorize: (req) => isSignedIn(req),
 *   secret: process.env.AGENT_SECRET!,
 *   tools: [{ tool: readFile, handler: readFileHandler }],
 * });
 * ```
 */
export function createAparteAgentHandler(options: AparteAgentHandlerOptions): (req: Request) => Promise<Response> {
    const secrets = typeof options.secret === 'string' ? [options.secret] : [...options.secret];
    if (secrets.length === 0 || secrets.some((s) => typeof s !== 'string' || s.length < 32)) {
        throw new Error('createAparteAgentHandler: `secret` must be at least 32 characters — it signs the pending tool calls of a suspended run.');
    }
    const tools = new Map((options.tools ?? []).map((t) => [t.tool.name, t]));
    // A server holds the vendor key by design, so the browser-key warning does not apply.
    const transport = options.transport ?? new AparteDirectTransport({ byok: true });
    const maxAge = options.ticketMaxAgeMs ?? DEFAULT_TICKET_MAX_AGE_MS;

    return async function handler(req: Request): Promise<Response> {
        // Not JSON, or from an origin the host did not list: 415 / 403, before anything
        // runs with the visitor's rights (a cross-site form cannot send application/json).
        const unsafe = refuseUnsafeRequest(req, options.allowedOrigins);
        if (unsafe) return unsafe;

        const verdict = await options.authorize(req);
        if (verdict instanceof Response) return verdict;
        if (!verdict) return jsonError(401, 'Unauthorized.');

        const subtle = options.crypto ?? globalThis.crypto?.subtle;
        if (!subtle) {
            return jsonError(500, 'No Web Crypto here: pass `crypto` (on Node 18, the `webcrypto.subtle` of the built-in crypto module).');
        }

        let body: AparteAgentRequestBody;
        try {
            body = (await req.json()) as AparteAgentRequestBody;
        } catch {
            return jsonError(400, 'Invalid JSON body.');
        }
        if (body?.v !== 1) return jsonError(400, 'Unsupported agent wire version: expected v 1.');
        if (
            (body.providerId !== undefined && typeof body.providerId !== 'string')
            || (body.conversationId !== undefined && typeof body.conversationId !== 'string')
            || typeof body.messageId !== 'string'
            || !Array.isArray(body.request?.messages)
        ) {
            return jsonError(400, 'Body must be { v: 1, providerId?, messageId, conversationId?, request: { messages } }.');
        }
        // An empty id names no conversation: the same as none.
        const conversationId = body.conversationId || undefined;
        // A forced call (`toolChoice: { name, input }`) runs its handler before the model
        // speaks, with no gate and no policy — from a browser, that is a direct call to a
        // server tool. The string forms (`auto`, `none`, `required`) stay allowed.
        if (body.request.toolChoice && typeof body.request.toolChoice === 'object') {
            return jsonError(400, 'A forced tool call cannot come from the browser.');
        }
        // A page with no provider of its own names none: the handler's only one runs.
        const names = Object.keys(options.providers);
        const providerId = body.providerId || (names.length === 1 ? names[0]! : undefined);
        if (!providerId) {
            return jsonError(400, `Name the providerId: this handler has ${names.length ? names.join(', ') : 'no provider'}.`);
        }
        const provider = Object.hasOwn(options.providers, providerId) ? options.providers[providerId] : undefined;
        if (!provider) {
            return jsonError(400, `Unknown providerId "${providerId}". Register it in the handler's providers map.`);
        }

        const clientTools = Array.isArray(body.clientTools) ? body.clientTools : [];
        for (const t of clientTools) {
            if (typeof t?.name !== 'string') return jsonError(400, 'A browser tool needs a name.');
            if (options.clientTools === false) return jsonError(400, 'This endpoint accepts no browser tools.');
            if (tools.has(t.name)) return jsonError(400, `Browser tool "${t.name}" has the name of a server tool.`);
            if (Array.isArray(options.clientTools) && !options.clientTools.includes(t.name)) {
                return jsonError(400, `Browser tool "${t.name}" is not allowed here.`);
            }
        }

        let request: AparteChatRequest = {
            ...body.request,
            ...(!body.request.modelId && options.defaultModel ? { modelId: options.defaultModel } : {}),
            tools: [...[...tools.values()].map((t) => t.tool), ...clientTools],
        };
        // The turn, as the page names it: its reply, and its conversation when one is open.
        const turn: AparteTurnContext = { messageId: body.messageId, ...(conversationId ? { conversationId } : {}) };
        if (options.prepareRequest) request = await options.prepareRequest(request, req, turn);
        // A tool runs only if the request the model was given still lists it. A host that
        // hides `admin_wipe` from a user in `prepareRequest` means it: a local or compatible
        // model can name any tool, and the static map would have run it.
        const offered = new Set((request.tools ?? []).map((t) => t.name));

        // The calls the loop will resume, read from what it will RUN ON — after
        // `prepareRequest`, which may drop messages: a history ending on a system message
        // passed a check made before it, and ended on a forged call once the host dropped
        // system messages.
        const tail = unansweredTail(request.messages as StreamChatRequest['messages']);
        // A history that ends on unanswered calls is a RESUME: only a ticket this server
        // signed may start one. Without that check a forged envelope ran an ungated call,
        // or came back signed as if the model had made it.
        if (!body.resume && tail.length > 0) {
            return jsonError(400, 'The history ends on unanswered tool calls: a resume needs its ticket.');
        }

        let outcomes: Record<string, StreamDeferredOutcome> = {};
        if (body.resume) {
            const payload = typeof body.resume.ticket === 'string'
                ? await verifyTicket(body.resume.ticket, secrets, subtle, maxAge)
                : null;
            // A ticket answers the message it was signed for, and nothing else.
            if (!payload || payload.messageId !== body.messageId) {
                return jsonError(400, 'Invalid or expired continuation ticket.');
            }
            if (!sameCalls(payload.calls, tail.map((c) => ({ id: c.id, name: c.name, input: c.input })))) {
                return jsonError(400, 'The pending tool calls do not match the ticket.');
            }
            const ids = new Set(payload.calls.map((c) => c.id));
            const given = body.resume.outcomes && typeof body.resume.outcomes === 'object' ? body.resume.outcomes : {};
            for (const id of Object.keys(given)) {
                if (!ids.has(id)) return jsonError(400, `No pending call "${id}" in the ticket.`);
            }
            if (options.onTicket && !(await options.onTicket(body.resume.ticket.split('.')[1]!))) {
                return jsonError(409, 'This continuation ticket was already used.');
            }
            outcomes = withoutUnacceptedPayloads(given, payload.calls, tools);
        }

        const key = await options.resolveKey?.(providerId);
        const external = new Set(clientTools.map((t) => t.name));
        const rule = (call: AparteToolCall) => options.approvalPolicy?.(call, tools.get(call.name)?.tool, turn);
        // The gate's ruling of each call, by id, with the input it was handed (the very object
        // the refusal is handed): the reason a refusal gives comes from the ruling that refused.
        const ruled = new Map<string, { input: unknown; ruling: ReturnType<typeof rule> }>();

        const run = new AbortController();
        if (req.signal.aborted) run.abort();
        else req.signal.addEventListener('abort', () => run.abort(), { once: true });
        const encoder = new TextEncoder();
        // The one asynchronous write — signing a suspension. `run-suspended` is a run's
        // last event, so awaiting this single promise before closing is enough.
        let pendingWrite: Promise<void> | undefined;

        const stream = new ReadableStream<Uint8Array>({
            start(controller) {
                let open = true;
                const write = (line: object): void => {
                    if (!open) return;
                    try { controller.enqueue(encoder.encode(JSON.stringify(line) + '\n')); } catch { open = false; }
                };
                const close = (): void => {
                    if (!open) return;
                    open = false;
                    try { controller.close(); } catch { /* already closed by a cancel */ }
                };
                // The error of the last server tool that crashed: the run ends on that very error,
                // and its own HTTP status (an upload API's 413) is the tool's, not the model call's.
                let toolCrash: string | undefined;
                const emitter = (event: StreamRunEvent): void => {
                    // Said for the model (`onToolError`, `isError`): the page reads the same words.
                    if (event.type === 'tool-failed' && !event.read) {
                        toolCrash = event.error;
                        // A server tool's error can name a path, a host, a connection
                        // string: the page hears that it failed, the log hears why. The
                        // facts sent with it are the error's too (a runner a tool relays, an
                        // AG-UI agent's error parts): they stay with it.
                        console.error(`[aparte] tool call ${event.toolCallId} failed:`, event.error);
                        write({ ...event, error: 'The tool failed.', structuredResult: undefined });
                        return;
                    }
                    if (event.type === 'agent-end' && event.error !== undefined) {
                        // A sub-agent that failed on a server tool's error, or its model's, carries
                        // that error's words: the same path, host or key the line above keeps here.
                        console.error(`[aparte] sub-agent ${event.agentId} failed:`, event.error);
                        write({ ...event, error: 'The sub-agent failed.' });
                        return;
                    }
                    if (event.type !== 'run-suspended') {
                        write(event);
                        return;
                    }
                    const calls: AparteTicketCall[] = event.pending.map((p) => ({ id: p.toolCallId, name: p.name, input: p.input }));
                    pendingWrite = signTicket({ v: 1, iat: Date.now(), messageId: body.messageId, calls }, secrets[0]!, subtle)
                        .then((ticket) => write({ ...event, ticket }));
                };
                void runStreamAgent({
                    messageId: body.messageId,
                    providerId,
                    baseRequest: request as StreamChatRequest,
                    transportCall: (r, stop = run.signal) => tryAgain(async () => {
                        const response = await transport.chat(provider, r as AparteChatRequest, key, { providerId, signal: stop });
                        return typeof response === 'string'
                            ? response
                            : readableToAsyncIterable(response as ReadableStream<AparteStreamEvent>, stop);
                    }, stop, options.maxRetries),
                    toolLookup: (name) => {
                        const t = offered.has(name) ? tools.get(name) : undefined;
                        // The request rides along: a tool checks the caller's rights itself,
                        // since the model — not the caller — chose the arguments. So does the
                        // conversation the page says the turn is in: it is the page's word, not
                        // proof, and the request is what to check it against. The run too,
                        // for a tool that opens a sub-agent; its events go out on this stream
                        // like the run's own.
                        return t
                            ? (call, signal, run) => t.handler(call as AparteToolCall, signal, {
                                request: req,
                                ...(conversationId ? { conversationId } : {}),
                                ...(run ? { run } : {}),
                            })
                            : undefined;
                    },
                    toolConfigLookup: (name) => {
                        if (!offered.has(name)) return undefined;
                        if (external.has(name)) return { external: true };
                        const t = tools.get(name);
                        if (!t) return undefined;
                        return {
                            ...(t.tool.maxTurns !== undefined ? { maxTurns: t.tool.maxTurns } : {}),
                            ...(t.tool.parallel !== undefined ? { parallel: t.tool.parallel } : {}),
                            ...(t.tool.timeoutMs !== undefined ? { timeoutMs: t.tool.timeoutMs } : {}),
                            needsApproval: (call) => {
                                const gate = (ruling: AparteApprovalRuling | undefined) => {
                                    if (ruling?.verdict === 'allow') return false;
                                    if (ruling?.verdict) return ruling.verdict;
                                    return Boolean(t.tool.needsApproval);
                                };
                                const ruling = rule(call as AparteToolCall);
                                // Kept for the refusal's reason: the policy is asked once per call.
                                ruled.set(call.id, { input: call.input, ruling });
                                // A policy that rules asynchronously: the loop waits for it, holding the
                                // calls after this one. One that fails asks the page, never runs the call.
                                return typeof (ruling as { then?: unknown } | undefined)?.then === 'function'
                                    ? Promise.resolve(ruling).then(gate, () => 'ask' as const)
                                    : gate(ruling as AparteApprovalRuling | undefined);
                            },
                        };
                    },
                    // Reached only for a server `deny`: an `ask` is deferred to the page.
                    approvalResolver: async (call) => {
                        const known = ruled.get(call.id);
                        const ruling = known !== undefined && known.input === call.input ? known.ruling : rule(call as AparteToolCall);
                        ruled.delete(call.id);
                        return {
                            approved: false,
                            reason: (await Promise.resolve(ruling).catch(() => undefined))?.reason?.trim() || 'Tool execution was refused by the server policy.',
                            by: 'policy',
                        };
                    },
                    deferral: { outcomes },
                    emitter,
                    signal: run.signal,
                    ...(options.maxTurns !== undefined ? { maxTurns: options.maxTurns } : {}),
                    ...(options.toolTimeoutMs !== undefined ? { toolTimeoutMs: options.toolTimeoutMs } : {}),
                    onToolError: (error, call) => {
                        console.error(`[aparte] tool "${call.name}" (${call.id}) failed:`, error);
                        return options.onToolError ? options.onToolError(error, call as AparteToolCall) : 'The tool failed.';
                    },
                    ...(options.parallelTools !== undefined ? { parallelTools: options.parallelTools } : {}),
                    // Ids that cannot repeat from one request to the next, as the browser
                    // client mints them. The engine's default is a counter per run, and every
                    // request is a run: the resume of a paused reply named its first sub-agent
                    // `agent-0` again, and the page took it for the first one resumed.
                    idGen: (prefix) => (prefix === 'synthetic-tool' ? uuid() : `${prefix}-${uuid()}`),
                }).then(async () => {
                    await pendingWrite;
                    close();
                }, async (error: unknown) => {
                    // The vendor's words stay here: they can carry a key, a URL, an account.
                    console.error('[aparte] agent run failed', error);
                    await pendingWrite?.catch(() => {});
                    // The code is the one thing the page acts on (an overflow it can compact and
                    // send again), so it travels. The engine throws a provider error streamed
                    // after a 200 as a plain Error that carries `code`, which `from` reads;
                    // a failure that says nothing about itself keeps the wire value it had.
                    // A tool's crash is labelled for what it is, as the page labels one: the status it
                    // carries says nothing of the person's message or of the model provider.
                    const text = error instanceof Error ? (error.message || error.name) : String(error);
                    const named = toolCrash !== undefined && text === toolCrash ? AparteErrorCode.UNKNOWN_ERROR : AparteError.from(error).code;
                    write({
                        type: 'run-error',
                        message: 'The agent run failed.',
                        code: named === AparteErrorCode.UNKNOWN_ERROR ? 'AGENT_RUN_FAILED' : named,
                    });
                    close();
                });
            },
            cancel() {
                run.abort();
            },
        });

        return new Response(stream, { headers: { 'Content-Type': 'application/x-ndjson' } });
    };
}

/** A decision's `payload` rewrites the tool's input; only a tool that says so accepts one from a browser. */
function withoutUnacceptedPayloads(
    outcomes: Record<string, StreamDeferredOutcome>,
    calls: readonly AparteTicketCall[],
    tools: ReadonlyMap<string, AparteAgentTool>,
): Record<string, StreamDeferredOutcome> {
    const out: Record<string, StreamDeferredOutcome> = {};
    for (const [id, outcome] of Object.entries(outcomes)) {
        const name = calls.find((c) => c.id === id)?.name;
        if (outcome?.kind === 'decision' && outcome.payload !== undefined && !(name && tools.get(name)?.acceptsApprovalPayload)) {
            const { payload: _dropped, ...rest } = outcome;
            out[id] = rest;
        } else {
            out[id] = outcome;
        }
    }
    return out;
}

function jsonError(status: number, message: string): Response {
    return new Response(JSON.stringify({ error: { message } }), {
        status,
        headers: { 'Content-Type': 'application/json' },
    });
}
