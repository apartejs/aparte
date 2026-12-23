/**
 * createN8nRunner — an n8n chat workflow, drawn by aparté.
 *
 * The workflow's agent runs in n8n, with its model, its tools and its memory; n8n keeps
 * the conversation per session. So each turn sends what n8n's own widget sends — the
 * session, the message, the files — and the runner turns n8n's answer into the events
 * `AparteClient`'s adapter draws, the same ones a loop run in the page emits.
 */
import { AparteError, AparteErrorCode, uuid } from '@aparte/core/logic';
import type { AparteChatMessage, AparteStreamRunEvent, AparteStreamRunner, AparteStreamRunOptions } from '@aparte/core';
import { readN8nReply } from './wire.js';
import { httpError, unreachable } from './http.js';
import { N8nChatSocket, chatSocketUrl } from './socket.js';
import type { N8nWebSocketLike } from './socket.js';
import { N8N_BUTTONS_TOOL } from './buttons.js';
import type { N8nButtonsInput, N8nButtonsResult } from './buttons.js';

type Suspended = Extract<AparteStreamRunEvent, { type: 'run-suspended' }>;

export interface N8nRunnerOptions {
    /**
     * The workflow's chat URL: the Chat Trigger's production URL, the one that ends in
     * `/chat` — or a Webhook node's URL, for a workflow that answers through it.
     */
    webhookUrl: string;
    /**
     * The n8n session a turn runs in. n8n keeps the agent's memory per session and the
     * page sends only the new message, so this is what ties a conversation to its memory.
     * Give the id your app keeps for the conversation — the one you loaded its history
     * with ({@link loadN8nHistory}), or a conversation manager's `activeId`. A function
     * is read every turn.
     * @default a new session for each new conversation: a turn with no reply before it
     * starts one, and the turns after it continue it
     */
    sessionId?: string | ((opts: AparteStreamRunOptions) => string);
    /** Sent with every message as `metadata`, which the workflow reads from the trigger's output. */
    metadata?: Record<string, unknown> | ((opts: AparteStreamRunOptions) => Record<string, unknown>);
    /** Sent with every request; a function is called per request (a fresh token each time). */
    headers?: Record<string, string> | (() => Record<string, string> | Promise<Record<string, string>>);
    /** @default the global `fetch` */
    fetch?: typeof fetch;
    /** For a workflow on another origin that authenticates by cookie. */
    credentials?: RequestCredentials;
    /**
     * The body field that carries the session, for a workflow that reads another one.
     * @default 'sessionId', the Chat Trigger's
     */
    chatSessionKey?: string;
    /**
     * The body field that carries the message, for a workflow that reads another one.
     * @default 'chatInput', the Chat Trigger's
     */
    chatInputKey?: string;
    /**
     * Told what the runner could not read in n8n's answer — a frame type it does not
     * know, a stream cut mid-frame. For the developer, not the person chatting.
     * @default `console.warn`
     */
    onWarning?: (message: string) => void;
    /**
     * What a workflow that answers through response nodes is read with: n8n's chat
     * WebSocket. Given for a runtime without a global one, or a test.
     * @default the global `WebSocket`
     */
    WebSocket?: N8nWebSocketLike;
    /**
     * The path n8n serves a waiting execution's links under, for an instance that changed it
     * (`N8N_ENDPOINT_WEBHOOK_WAIT`) or sits behind a base path: `/n8n/webhook-waiting`. A
     * Chat node's button is only shown when its link is `<prefix>/<execution id>/…` on the
     * webhook's origin.
     * @default the webhook URL's own mount (its path before the Chat Trigger's `/webhook/<id>/chat`,
     * nothing for an instance at the root of its origin) followed by n8n's `/webhook-waiting`. A URL
     * not shaped like a Chat Trigger's has no default: give `waitingPrefix`.
     */
    waitingPrefix?: string;
}

/** What a paused turn hands the page, and gets back with the button chosen. */
interface Ticket {
    v: 1;
    sessionId: string;
    executionId: string;
    token?: string;
    toolCallId: string;
    /** The buttons' links, in the order the page was given the buttons. */
    links: string[];
}

function readTicket(token: string | undefined): Ticket | undefined {
    if (!token) return undefined;
    try {
        const ticket = JSON.parse(token) as Partial<Ticket>;
        return ticket.v === 1 && typeof ticket.sessionId === 'string' && typeof ticket.executionId === 'string'
            && typeof ticket.toolCallId === 'string' && Array.isArray(ticket.links)
            && ticket.links.every((link) => typeof link === 'string') ? ticket as Ticket : undefined;
    } catch {
        return undefined;
    }
}

/**
 * How long a message is given to be followed by `continue`. n8n sends it in the same tick
 * as the message when the execution goes on (recorded on 2.44.7: both at +3172 ms); a
 * message with nothing behind it is one the execution waits after, for the person.
 */
const CONTINUE_GRACE_MS = 250;

/** A file as n8n's widget sends it on the socket: a data URL. */
async function dataUrl(file: { blob: Blob; name: string }): Promise<{ name: string; type: string; data: string }> {
    const bytes = new Uint8Array(await file.blob.arrayBuffer());
    let binary = '';
    for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]!);
    const type = file.blob.type || 'application/octet-stream';
    return { name: file.name, type, data: `data:${type};base64,${btoa(binary)}` };
}

/** The workflow streamed nothing: the widget's own diagnosis, said to the developer. */
const EMPTY_STREAM = 'The n8n workflow streamed nothing. When its Chat Trigger streams, the node that answers '
    + 'has to stream too: turn on streaming in the AI Agent\'s options, or set the trigger\'s Response Mode to '
    + '"When Last Node Finishes".';

const EMPTY_WHOLE = 'The n8n workflow finished without an answer: its last node returned no text. End the '
    + 'workflow on the node that answers — an AI Agent, or a node that returns an `output` field.';

const PROXY_TIMEOUT = 'A proxy timed out waiting for n8n\'s answer. The workflow may still be running — '
    + 'its execution list shows the result.';

const DEFERRED = 'This n8n workflow answers through response nodes, over n8n\'s chat WebSocket, and n8n did not say '
    + 'which execution to listen to. Check the Chat Trigger\'s Response Mode.';

const NO_WEBSOCKET = 'This n8n workflow answers through response nodes, over n8n\'s chat WebSocket, and this runtime has '
    + 'no WebSocket. Pass one as the runner\'s `WebSocket` option.';

const unreadable = (fields: string[]) => `The n8n workflow answered with the fields ${fields.map((f) => `"${f}"`).join(', ')} `
    + 'but no "output", "text" or "message" field, which is where a chat reads the answer. End the workflow on an AI Agent, '
    + 'or add a Set node that puts the reply in "output".';

/** The message the turn answers: the last one the person wrote. */
function lastUserIndex(messages: AparteChatMessage[]): number {
    for (let i = messages.length - 1; i >= 0; i--) if (messages[i]?.role === 'user') return i;
    return -1;
}

/** The text of a message, its parts kept apart: a file inlined after the words starts on a line of its own. */
function textOf(content: AparteChatMessage['content'] | undefined): string {
    if (content === undefined) return '';
    if (typeof content === 'string') return content;
    return content.flatMap((part) => (part.type === 'text' && part.text ? [part.text] : [])).join('\n\n');
}

const EXTENSIONS: Record<string, string> = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/gif': 'gif', 'image/webp': 'webp', 'image/svg+xml': 'svg' };

/**
 * An image part — a data URL — as the file the Chat Trigger receives. A `Blob` and a name
 * rather than a `File`, which Node only has from 20 and this package runs from 18.
 */
function imageFile(image: string, mimeType: string | undefined, index: number): { blob: Blob; name: string } | undefined {
    const match = /^data:([^;,]+)?((?:;[^;,]*)*?);base64,(.*)$/s.exec(image);
    if (!match) return undefined;
    const type = mimeType ?? match[1] ?? 'application/octet-stream';
    const binary = atob(match[3] ?? '');
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    return { blob: new Blob([bytes], { type }), name: `image-${index + 1}.${EXTENSIONS[type] ?? 'bin'}` };
}

/**
 * What the Chat Trigger receives as `files`: the files the person picked, whatever their
 * type, when the client hands them over (`files` on a send, a retry or an edit) — else the
 * images inlined in the message, for a caller that only has those.
 */
function filesOf(opts: AparteStreamRunOptions, message: AparteChatMessage | undefined): { blob: Blob; name: string }[] {
    if (opts.files && opts.files.length > 0) return opts.files.map((file) => ({ blob: file, name: file.name }));
    return (Array.isArray(message?.content) ? message.content : [])
        .flatMap((part) => (part.type === 'image' ? [part] : []))
        .map((part, i) => imageFile(part.image, part.mimeType, i))
        .filter((file) => file !== undefined);
}

/**
 * Put aparté on an n8n chat workflow: pass the result as `AparteClient`'s `streamRunner`.
 * n8n runs the agent, its tools and its memory; the page sends the person's message and
 * draws the answer, streamed when the Chat Trigger streams.
 */
export function createN8nRunner(options: N8nRunnerOptions): AparteStreamRunner {
    const warn = options.onWarning ?? ((message: string) => console.warn(`[aparte] n8n: ${message}`));
    const sessionKey = options.chatSessionKey ?? 'sessionId';
    const inputKey = options.chatInputKey ?? 'chatInput';
    let ownSession = `aparte-${uuid()}`;
    // One socket per session while its execution runs: the turns after it — a written
    // reply to a Chat node that waits for one, a button's answer — go on it.
    const sockets = new Map<string, { socket: N8nChatSocket; executionId: string; token?: string }>();

    /**
     * A button's link, resolved once against the webhook URL: the absolute href when it is
     * http(s), on the webhook's origin and is THIS execution's waiting link — else `undefined`. What is
     * stored and fetched is this href, never the string n8n (or a model's text) wrote, which
     * a relative link would have the page resolve against itself.
     */
    /**
     * What n8n is mounted under on its origin: what sits in front of the Chat Trigger's own
     * `/webhook/<id>/chat`, at its END (so a base path that itself holds a `/webhook` segment is
     * read whole). `''` for an instance at the root of its origin. `undefined` when the URL is not
     * shaped like that: no place is guessed, and buttons then need `waitingPrefix`.
     */
    const mount = (() => {
        try {
            const found = /^(.*)\/webhook(?:-test)?\/[^/]+\/chat\/?$/.exec(new URL(options.webhookUrl).pathname);
            return found ? found[1]!.replace(/\/+$/, '') : undefined;
        } catch { return undefined; }
    })();
    const waitingBase = options.waitingPrefix !== undefined
        ? `/${options.waitingPrefix.replace(/^\/+|\/+$/g, '')}`
        : mount === undefined ? undefined : `${mount}/webhook-waiting`;

    const resumeLink = (link: string, executionId: string): string | undefined => {
        try {
            const url = new URL(link, options.webhookUrl);
            if (url.protocol !== 'http:' && url.protocol !== 'https:') return undefined;
            if (url.origin !== new URL(options.webhookUrl).origin) return undefined;
            if (url.username || url.password) return undefined;
            const path = url.pathname;
            if (/%2f|%5c|%2e/i.test(path)) return undefined;
            if (waitingBase === undefined || url.hash) return undefined;
            // n8n's own link, exactly `<mount>/webhook-waiting/<id>/<node id>?approved=true|false&signature=<64 hex>`:
            // the mount is what sits in front of the Chat Trigger's `/webhook/<id>/chat`. Anchored
            // there and shaped whole, not "somewhere in the path": `/rest/x/webhook-waiting/<id>` is
            // another endpoint of the same origin that merely ignores what follows its own path, and
            // a waiting webhook with no signature (a Wait node) is not a button's to press.
            const rest = path.startsWith(`${waitingBase}/`) ? path.slice(waitingBase.length + 1).split('/') : [];
            if (rest.length !== 2 || rest[0] !== encodeURIComponent(executionId) || !/^[A-Za-z0-9_-]+$/.test(rest[1]!)) return undefined;
            const approved = url.searchParams.get('approved');
            if ([...url.searchParams].length !== 2 || (approved !== 'true' && approved !== 'false') || !/^[0-9a-f]{64}$/.test(url.searchParams.get('signature') ?? '')) return undefined;
            // What this still cannot tell: on n8n 2.x a Chat node's message travels as plain text, so a
            // model that knows the execution id (they count up across the instance) can write a frame
            // whose button has this exact shape, and the person is then asked a question the model
            // chose. A click only reaches n8n with a signature n8n made.
            return url.href;
        } catch {
            return undefined;
        }
    };

    const openSocket = (sessionId: string, executionId: string, token?: string) => {
        const Socket = options.WebSocket ?? (globalThis as { WebSocket?: N8nWebSocketLike }).WebSocket;
        if (!Socket) throw new AparteError(NO_WEBSOCKET, AparteErrorCode.PROVIDER_MISCONFIGURED);
        sockets.get(sessionId)?.socket.close();
        const entry = { socket: new N8nChatSocket(chatSocketUrl(options.webhookUrl, sessionId, executionId, token), Socket), executionId, ...(token ? { token } : {}) };
        sockets.set(sessionId, entry);
        return entry;
    };

    /**
     * Read the execution's socket for this turn: each message a block of its own, until the
     * execution stops to wait — for a written reply, or on buttons, which pause the turn for
     * the page — or ends.
     */
    const listen = async (opts: AparteStreamRunOptions, sessionId: string): Promise<void> => {
        const emit = opts.emitter;
        const entry = sockets.get(sessionId)!;
        const { socket } = entry;
        let drawn = false;
        const finish = () => {
            if (drawn) emit({ type: 'text-flush' });
            emit({ type: 'run-done' });
        };
        for (;;) {
            const frame = await socket.next(opts.signal);
            if (frame === undefined) return;
            if (frame === 'timeout' || frame.kind === 'continue') continue;
            switch (frame.kind) {
                case 'text': {
                    if (drawn) emit({ type: 'text-flush' });
                    if (frame.text) {
                        emit({ type: 'text-delta', delta: frame.text });
                        drawn = true;
                    }
                    const after = await socket.next(opts.signal, CONTINUE_GRACE_MS);
                    if (after === undefined) return;
                    if (after === 'timeout') return finish();
                    if (after.kind !== 'continue') socket.unshift(after);
                    break;
                }
                case 'buttons': {
                    if (drawn) emit({ type: 'text-flush' });
                    if (frame.text) {
                        emit({ type: 'text-delta', delta: frame.text });
                        emit({ type: 'text-flush' });
                    }
                    // Buttons are shown only when EVERY link is this execution's waiting link on
                    // this n8n: the frame is text the workflow wrote (a model's answer can look
                    // like one), n8n never mixes good and bad links in one frame, and a link
                    // elsewhere would have the page fetch whatever it said.
                    const links = frame.buttons.map((b) => resumeLink(b.link, entry.executionId));
                    const buttons = links.every((link) => link !== undefined) ? frame.buttons : [];
                    if (buttons.length < frame.buttons.length) {
                        warn('An n8n Chat node sent buttons whose links do not resume this execution on this n8n instance; '
                            + `they were not shown. A link has to be on the webhook's origin, http(s), and be ${waitingBase === undefined
                                ? 'n8n\'s own, but the webhook URL is not a Chat Trigger URL ("…/webhook/<id>/chat") that says where n8n is mounted: set the runner\'s waitingPrefix option'
                                : `"${waitingBase}/<execution id>/<node id>?approved=true|false&signature=<64 hex>"; if your instance serves its waiting links elsewhere, set the runner's waitingPrefix option`}.`);
                    }
                    if (buttons.length === 0) {
                        emit({ type: 'run-done' });
                        return;
                    }
                    const toolCallId = `n8n-buttons-${uuid()}`;
                    const input: N8nButtonsInput = {
                        text: frame.text,
                        buttons: buttons.map((b) => ({ text: b.text, type: b.type })),
                        blockUserInput: frame.blockUserInput,
                    };
                    const ticket: Ticket = {
                        v: 1, sessionId, executionId: entry.executionId, ...(entry.token ? { token: entry.token } : {}),
                        toolCallId, links: links.filter((link): link is string => link !== undefined),
                    };
                    emit({ type: 'tool-start', toolCallId, name: N8N_BUTTONS_TOOL, input });
                    emit({
                        type: 'run-suspended',
                        pending: [{ toolCallId, name: N8N_BUTTONS_TOOL, input, reason: 'external' }],
                        ticket: JSON.stringify(ticket),
                    } as Suspended);
                    return;
                }
                case 'error':
                    if (drawn) emit({ type: 'text-flush' });
                    // What the person reads is ours: the frame's words are the workflow's, or a
                    // model's, and go to the developer.
                    if (frame.message) warn(`n8n sent an error: ${frame.message}`);
                    throw new AparteError('The n8n workflow failed.', AparteErrorCode.PROVIDER_ERROR);
                case 'closed':
                    // The execution ended: the next message starts a new one.
                    sockets.delete(sessionId);
                    return finish();
            }
        }
    };

    /** The page answered a Chat node's buttons: n8n hears it through the button's link. */
    const resume = async (opts: AparteStreamRunOptions, ticket: Ticket, doFetch: typeof fetch): Promise<void> => {
        const emit = opts.emitter;
        emit({ type: 'run-start' });
        emit({ type: 'turn-start' });
        const outcome = opts.deferral?.outcomes?.[ticket.toolCallId];
        const chosen = outcome?.kind === 'result' ? (outcome.structuredContent as N8nButtonsResult | undefined) : undefined;
        // The ticket came back from the page: its link is checked again before it is fetched.
        const stored = chosen ? ticket.links[chosen.index] : undefined;
        const link = stored === undefined ? undefined : resumeLink(stored, ticket.executionId);
        if (stored !== undefined && link === undefined) warn('An n8n button link in the ticket does not resume this execution on this n8n instance; it was not fetched.');
        // Words of the person's own instead of a button: n8n hears them as a chat message,
        // which the waiting Chat node resumes on as not approved.
        if (outcome?.kind === 'result' && chosen?.written) {
            emit({ type: 'tool-resolved', toolCallId: ticket.toolCallId, result: outcome.content, structuredResult: chosen });
            const entry = sockets.get(ticket.sessionId) ?? openSocket(ticket.sessionId, ticket.executionId, ticket.token);
            await entry.socket.send({ sessionId: ticket.sessionId, action: 'sendMessage', chatInput: chosen.text, files: [] });
            await listen(opts, ticket.sessionId);
            return;
        }
        if (!outcome || outcome.kind !== 'result' || !link) {
            // No button: the execution keeps waiting in n8n, and a written message answers it.
            emit({ type: 'tool-aborted', toolCallId: ticket.toolCallId });
            emit({ type: 'run-done' });
            return;
        }
        emit({ type: 'tool-resolved', toolCallId: ticket.toolCallId, result: outcome.content, structuredResult: chosen });
        // The socket the buttons came on, or a new one on the same execution if it closed.
        const entry = sockets.get(ticket.sessionId);
        if (!entry || entry.socket.closed) openSocket(ticket.sessionId, ticket.executionId, ticket.token);
        const response = await doFetch(link, {
            signal: opts.signal,
            ...(options.credentials ? { credentials: options.credentials } : {}),
        }).catch((error: unknown) => { throw unreachable(error, link); });
        if (!response.ok) throw await httpError(response, 'answer');
        await listen(opts, ticket.sessionId);
    };

    return async (opts) => {
        const emit = opts.emitter;
        const doFetch = options.fetch ?? fetch;
        try {
            const ticket = readTicket(opts.deferral?.token);
            if (ticket) {
                await resume(opts, ticket, doFetch);
                return undefined;
            }
            const messages = (opts.baseRequest as { messages: AparteChatMessage[] }).messages;
            const last = lastUserIndex(messages);
            const inHistory = last >= 0 ? messages[last] : undefined;
            // The message the person sent this turn, which n8n is sent alone: its memory holds
            // the rest. The history's last user message can be more than that — a message whose
            // turn failed, joined to it for a model that reads the whole history, which n8n may
            // already have stored. Read from the history for a client that does not name it.
            const message: AparteChatMessage | undefined = opts.userMessage
                ? { role: 'user', content: opts.userMessage.content as AparteChatMessage['content'] }
                : inHistory;
            // Nothing before the message: a new conversation, or one that was cleared. n8n
            // must not answer it from the memory of the one before. A message joined in front
            // of this one is something before it, sent in the session that heard it.
            const joined = message !== inHistory && textOf(inHistory?.content) !== textOf(message?.content);
            if (options.sessionId === undefined && !joined && !messages.slice(0, Math.max(last, 0)).some((m) => m.role === 'assistant')) {
                ownSession = `aparte-${uuid()}`;
            }
            const headers = typeof options.headers === 'function' ? await options.headers() : options.headers ?? {};
            const sessionId = (typeof options.sessionId === 'function' ? options.sessionId(opts) : options.sessionId) ?? ownSession;
            const metadata = typeof options.metadata === 'function' ? options.metadata(opts) : options.metadata;
            const files = filesOf(opts, message);

            // An execution that waits for the person's written reply hears it on its socket.
            const execution = sockets.get(sessionId);
            if (execution && !execution.socket.closed) {
                emit({ type: 'run-start' });
                emit({ type: 'turn-start' });
                await execution.socket.send({
                    sessionId,
                    action: 'sendMessage',
                    chatInput: textOf(message?.content),
                    files: await Promise.all(files.map(dataUrl)),
                });
                await listen(opts, sessionId);
                return undefined;
            }

            // As n8n's widget sends it: JSON, or a form when the message carries files.
            const fields: Record<string, string | Record<string, unknown>> = {
                action: 'sendMessage',
                [sessionKey]: sessionId,
                [inputKey]: textOf(message?.content),
                ...(metadata ? { metadata } : {}),
            };
            let body: string | FormData;
            // The page's headers, without a Content-Type in any case: a form's boundary is
            // the browser's to write, and JSON gets exactly one, ours.
            const requestHeaders: Record<string, string> = { Accept: 'text/plain' };
            for (const [name, value] of Object.entries(headers)) if (name.toLowerCase() !== 'content-type') requestHeaders[name] = value;
            if (files.length > 0) {
                const form = new FormData();
                for (const [key, value] of Object.entries(fields)) form.append(key, typeof value === 'string' ? value : JSON.stringify(value));
                for (const file of files) form.append('files', file.blob, file.name);
                body = form;
            } else {
                body = JSON.stringify(fields);
                requestHeaders['Content-Type'] = 'application/json';
            }

            const response = await doFetch(options.webhookUrl, {
                method: 'POST',
                headers: requestHeaders,
                body,
                signal: opts.signal,
                ...(options.credentials ? { credentials: options.credentials } : {}),
            }).catch((error: unknown) => { throw unreachable(error, options.webhookUrl); });
            if (!response.ok) throw await httpError(response, 'answer');

            emit({ type: 'run-start' });
            emit({ type: 'turn-start' });

            // n8n streams once per node that answers. One is drawn at a time, in the order
            // they began: another node's text waits for the drawn one to end, and starts a
            // block of its own below it.
            let drawn = false;
            let whole = false;
            let textOpen = false;
            let deferred = false;
            let active: string | undefined;
            const waiting = new Map<string, { text: string[]; ended: boolean; node?: string }>();
            const unknown = new Set<string>();

            // An AI Agent Tool — an agent another AI Agent calls as a tool — streams as a node
            // of its own, and n8n says nothing else of it (recorded on 2.47.7): its caller's
            // block ends empty, the model having asked for the tool and written nothing; the
            // sub-agent's blocks follow under its own node; then the caller streams again, under
            // the same node, run and item. So a stream that begins after one that ended empty is
            // that one's sub-agent, until the caller streams again. A caller that wrote text before
            // its call cannot be told from two agents in a row, and is drawn as before: in the reply.
            interface Agent { stream: string; id?: string; parent?: Agent; empty: boolean; text: string }
            // [0] is the agent the reply is drawn from; above it, the sub-agents it waits on.
            const agents: Agent[] = [];
            let owner: Agent | undefined;
            const by = (agent: Agent | undefined) => (agent?.id ? { agentId: agent.id } : {});
            // What was taken for the reply's agent's sub-agents, held until that agent streams
            // again — the one proof n8n gives. Then it goes out as it was, attributed. If the
            // proof never comes, none of it was a sub-agent, and its text is the reply's: drawn
            // there once, rather than on a line first and in the reply after.
            let held: Parameters<typeof emit>[0][] | undefined;
            const send = (event: Parameters<typeof emit>[0]) => {
                if (held) held.push(event);
                else emit(event);
            };
            const release = () => {
                const events = held ?? [];
                held = undefined;
                for (const event of events) emit(event);
            };
            const endAgent = (agent: Agent, status: 'done' | 'failed') => send({
                type: 'agent-end',
                agentId: agent.id!,
                status,
                ...(status === 'failed' ? { error: 'The n8n workflow failed.' } : agent.text ? { result: agent.text } : {}),
                ...(agent.parent?.id ? { parentAgentId: agent.parent.id } : {}),
            });
            const enter = (stream: string, node: string | undefined) => {
                const at = agents.findIndex((agent) => agent.stream === stream);
                if (at >= 0) {
                    // The caller streams again: what it waited on has answered.
                    while (agents.length > at + 1) endAgent(agents.pop()!, 'done');
                    // The reply's agent is back: what it waited on was its sub-agents after all.
                    if (at === 0) release();
                } else {
                    // A sub-agent that answered is done when its caller calls another.
                    while (agents.length > 1 && !agents.at(-1)!.empty) endAgent(agents.pop()!, 'done');
                    const caller = agents.at(-1);
                    if (caller?.empty) {
                        const agent: Agent = { stream, id: `n8n-${uuid()}`, parent: caller, empty: true, text: '' };
                        if (agents.length === 1) held ??= [];
                        send({ type: 'agent-start', agentId: agent.id!, ...(node ? { name: node } : {}), ...(caller.id ? { parentAgentId: caller.id } : {}) });
                        agents.push(agent);
                    } else {
                        agents.length = 0;
                        agents.push({ stream, empty: true, text: '' });
                    }
                }
                owner = agents.at(-1)!;
                owner.empty = true;
            };
            const flush = () => {
                if (textOpen) send({ type: 'text-flush', ...by(owner) });
                textOpen = false;
            };
            const draw = (text: string) => {
                if (!text) return;
                textOpen = true;
                if (owner) {
                    owner.empty = false;
                    owner.text += text;
                }
                if (!owner?.id) drawn = true;
                send({ type: 'text-delta', delta: text, ...by(owner) });
            };
            const open = (stream: string, node?: string) => {
                active = stream;
                flush();
                enter(stream, node);
            };
            const drain = () => {
                active = undefined;
                for (const [stream, queued] of waiting) {
                    waiting.delete(stream);
                    open(stream, queued.node);
                    for (const text of queued.text) draw(text);
                    if (!queued.ended) return;
                    active = undefined;
                }
            };
            const waitFor = (stream: string, node?: string) => {
                let queued = waiting.get(stream);
                if (!queued) waiting.set(stream, queued = { text: [], ended: false });
                if (node) queued.node = node;
                return queued;
            };
            /** The workflow failed: the sub-agents still open failed with it. */
            const fail = () => {
                flush();
                // No proof either way: what was taken for sub-agents goes out as it was, and fails.
                release();
                for (const agent of agents.splice(1).reverse()) endAgent(agent, 'failed');
            };

            if (!response.body) throw new AparteError(EMPTY_STREAM, AparteErrorCode.PROVIDER_MISCONFIGURED);
            for await (const part of readN8nReply(response.body, response.headers.get('content-type') ?? '')) {
                switch (part.kind) {
                    case 'begin':
                        if (active === undefined) open(part.stream, part.node);
                        else if (part.stream !== active) waitFor(part.stream, part.node);
                        break;
                    case 'item':
                        if (part.stream === undefined || part.stream === active) draw(part.text);
                        else if (active === undefined) { open(part.stream, part.node); draw(part.text); }
                        else waitFor(part.stream, part.node).text.push(part.text);
                        break;
                    case 'end':
                        if (part.stream === active) drain();
                        else waitFor(part.stream).ended = true;
                        break;
                    case 'error':
                        fail();
                        // What the person reads is ours, as on the socket: a body that is only text cannot be told
                        // from an error frame (a workflow that answers with a model's text can write one, and a
                        // `begin` before it), so the frame's words go to the developer.
                        if (part.message) warn(`n8n sent an error: ${part.message}`);
                        throw new AparteError('The n8n workflow failed.', AparteErrorCode.PROVIDER_ERROR);
                    case 'reply':
                        whole = true;
                        draw(part.text);
                        break;
                    case 'unreadable':
                        throw new AparteError(unreadable(part.fields), AparteErrorCode.PROVIDER_MISCONFIGURED);
                    case 'deferred':
                        // Response nodes: the answer comes on n8n's chat socket.
                        if (!part.executionId) throw new AparteError(DEFERRED, AparteErrorCode.PROVIDER_MISCONFIGURED);
                        openSocket(sessionId, part.executionId, part.resumeToken);
                        deferred = true;
                        break;
                    case 'html':
                        fail();
                        throw new AparteError(PROXY_TIMEOUT, AparteErrorCode.NET_TIMEOUT);
                    case 'cut':
                        warn('n8n\'s stream stopped in the middle of a frame; the text before it is kept.');
                        break;
                    case 'unknown':
                        if (!unknown.has(part.type)) warn(`n8n sent a "${part.type}" frame, which this runner does not read; it was skipped.`);
                        unknown.add(part.type);
                        break;
                }
            }
            if (deferred) {
                await listen(opts, sessionId);
                return undefined;
            }
            // A stream that was cut before its `end`: what it sent is still the answer — all
            // of it, the streams still waiting included, ended or not.
            drain();
            for (const [stream, queued] of waiting) {
                waiting.delete(stream);
                open(stream, queued.node);
                for (const text of queued.text) draw(text);
            }
            // A reply's agent that never streamed again was not waiting on them — two agents in a
            // row, the first answering nothing: none of what followed was a sub-agent, and what
            // it streamed is the answer, in the order it came. Nothing of it went out yet.
            flush();
            const unproven = held ?? [];
            held = undefined;
            agents.splice(1);
            owner = agents[0];
            for (const event of unproven) {
                if (event.type === 'text-delta') draw(event.delta);
                else if (event.type === 'text-flush') flush();
            }
            if (!drawn) throw new AparteError(whole ? EMPTY_WHOLE : EMPTY_STREAM, AparteErrorCode.PROVIDER_MISCONFIGURED);
            flush();
            emit({ type: 'run-done' });
            return undefined;
        } catch (error) {
            // Stopped by the person: not a failure, nothing to report.
            if (opts.signal.aborted) return undefined;
            throw error;
        }
    };
}
