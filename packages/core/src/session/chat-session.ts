/**
 * A chat's turns, with no page: what a person can ask of a chat (send, regenerate, edit, continue,
 * stop), and the run that answers. It writes the chat's messages and says what happens; what only a
 * page can do, it asks of {@link SessionPorts}.
 *
 * One action, one `AbortController`: a Stop reaches every action of this chat, one still reading a
 * key or a file included, and no other chat's. In a chat, a turn that starts cuts the one before.
 */
import { runStreamAgent, toolRefusal, unansweredTail } from '@aparte/engine';
import type { StreamApprovalResolver, StreamDeferral, StreamDeferredCall, StreamDeferredOutcome } from '@aparte/engine';
import { tryAgain } from '../client/try-again.js';
import { readableToAsyncIterable } from '../client/readable.js';
import type { AparteStreamRunEmitter, AparteStreamRunOptions } from '../client/run-events.js';
import { attachedNote, continuationOf, goesOnAfterFailure, historySummaryOf, INTERRUPTED_TOOL_TEXT, isInFlight, isLeftOpen, isOpenDeferred, mergeAdjacentMessages, messageWireText, NOT_AGAIN_TOOL_TEXT, noToolText, ownIds, segmentsToWireText, userContent, wireTurns } from '../client/wire-history.js';
import type { AparteLogicConfig } from '../config/logic-config.js';
import { carriesNonTextParts, estimateRequestTokens } from '../context/measure.js';
import type { AparteChatMessage, AparteChatRequest, AparteContentPart, AparteFinishReason, AparteReasoning, AparteRequestMeta, AparteStreamEvent, AparteUsage } from '../types/chat.js';
import type { HTMLElement } from '../types/dom.js';
import { AparteError, AparteErrorCode, isAparteError } from '../types/errors.js';
import type { AparteAIProvider } from '../types/model-provider.js';
import type { AparteDeferredCall, AparteMessage, AparteMessageToken } from '../types/models.js';
import type { AparteErrorSegment, AparteSegment, AparteToolCallSegment } from '../types/segments.js';
import type { AparteChatSession } from '../types/session.js';
import type { AparteApprovalPolicy, AparteApprovalRuling, AparteToolCall, AparteToolRun, AparteTurnContext } from '../types/tools.js';
import { errorSentence } from '../utils/error-sentence.js';
import { isModelReply } from '../utils/is-model-reply.js';
import { uuid } from '../utils/uuid.js';
import type { LeftOpenCall, PausedCall } from './chat-store.js';
import { type AparteWaitingAnswer, asksThrough, ChatWaits, WaitAbortError } from './chat-waits.js';
import { replyTarget, type ChatWrites } from './chat-writes.js';
import type { SessionOptions } from './options.js';
import type { SessionPorts } from './ports.js';
import { createReplyWriter, type ReplyWriterOptions } from './reply-writer.js';
import { endedCall, givenBy, rowIdOf } from './row-of-a-call.js';
import { TurnPrompt, type Resent } from './turn-prompt.js';

/**
 * A message on its way: the detail of the event that sends it. `echoed` and `messageId` say it is
 * in the transcript already, and where; the session writes them on it, for whoever reads it after.
 */
export interface SessionDraft {
    content: string;
    files?: File[];
    tokens?: AparteMessageToken[];
    meta?: Record<string, unknown>;
    modelId?: string;
    providerId?: string;
    echoed?: boolean;
    messageId?: string;
}

/** An action is over: the reply it wrote, if it wrote one. `null`: it was refused, and nothing moved. */
export type ActEnd = { readonly messageId: string | null } | null;

/** What one run of the loop reports back to its turn: its usage, and whether it paused. */
interface AparteRunResult {
    usage: AparteUsage | undefined;
    /** Why the last model call ended — what `run-done` carried, when the provider said. */
    finishReason?: AparteFinishReason;
    /** A server loop suspended on calls the page must answer, with its signed continuation. */
    suspended?: { pending: StreamDeferredCall[]; ticket?: string };
}

/** How long a store may keep silent about an answer. Past it, it is one that failed: the person did answer. */
const STORE_SILENCE_MS = 10_000;


/** `run`, or nothing after a while, or once the person stopped waiting for it. */
const soon = <T>(run: Promise<T>, signal: AbortSignal): Promise<T | undefined> => new Promise((resolve, reject) => {
    const over = (): void => { clearTimeout(timer); signal.removeEventListener('abort', giveUp); };
    const giveUp = (): void => { over(); resolve(undefined); };
    const timer = setTimeout(giveUp, STORE_SILENCE_MS);
    signal.addEventListener('abort', giveUp);
    run.then((value) => { over(); resolve(value); }, (error: unknown) => { over(); reject(error); });
});

/** Above this a timer fires at once (a 32-bit delay): such a time limit, or `Infinity`, is none. */
const MAX_TIMER_MS = 2 ** 31 - 1;
/** A tool call's time limit when none is declared: the page's own loop's (`runStreamAgent`'s). */
const DEFAULT_TOOL_TIMEOUT_MS = 5 * 60 * 1000;

/**
 * A browser tool run for a paused server run, bounded as the page's own loop bounds one call: by
 * the tool's `timeoutMs`, else the option `toolTimeoutMs`. `'timeout'` once its time is up, its
 * signal aborted (a handler that ignores it is left behind, as in the loop). No bound, or one past
 * a timer's range: the turn's signal alone.
 */
async function withinToolBound<T>(run: (signal: AbortSignal) => Promise<T>, turn: AbortSignal, ms: number | undefined): Promise<{ value: T } | 'timeout' | 'stopped'> {
    const call = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    let onTurn!: () => void;
    const over = new Promise<'timeout' | 'stopped'>((resolve) => {
        const end = (why: 'timeout' | 'stopped'): void => { call.abort(); resolve(why); };
        onTurn = () => end('stopped');
        turn.addEventListener('abort', onTurn, { once: true });
        if (ms !== undefined && ms > 0 && ms <= MAX_TIMER_MS) timer = setTimeout(() => end('timeout'), ms);
    });
    try {
        return await Promise.race([run(call.signal).then((value) => ({ value })), over]);
    } finally {
        clearTimeout(timer);
        turn.removeEventListener('abort', onTurn);
    }
}

/**
 * A ruling on its way, awaited until a Stop. A policy gets no signal, so a lookup that hangs
 * would hold the answer past it: on a Stop this rejects as an abort, which every caller here
 * reads as "nobody answered", and the ruling's late outcome goes unheard.
 */
function ruledUntil<T>(ruling: T | Promise<T>, signal: AbortSignal): Promise<T> {
    return new Promise<T>((resolve, reject) => {
        const onStop = (): void => reject(Object.assign(new Error('The turn was stopped.'), { name: 'AbortError' }));
        if (signal.aborted) onStop();
        else signal.addEventListener('abort', onStop, { once: true });
        Promise.resolve(ruling).then(
            (value) => { signal.removeEventListener('abort', onStop); resolve(value); },
            (error: unknown) => { signal.removeEventListener('abort', onStop); reject(error); },
        );
    });
}

/**
 * A call as an approval remembers it: the call itself, not its id alone, which a later call may reuse, and
 * whose it is: a sub-agent's calls are numbered on their own.
 */
const approvalKey = (call: { id: string; name: string; input: unknown }, agentId: string | undefined): string =>
    JSON.stringify([call.id, call.name, call.input ?? {}, agentId]);

/**
 * Stands in for a provider the page does not have, when the turn's runner calls the model
 * somewhere else (a server loop, an AG-UI agent). It carries the id the page named, if
 * any, and fails clearly if anything still tries to call the model from the page.
 */
function remoteProvider(id: string): AparteAIProvider {
    return {
        id,
        getMetadata: () => ({ id, name: id }),
        getModels: () => [],
        chat: async () => {
            throw new AparteError(
                'This turn has no provider in the page. Register one, or use a runner that calls the model elsewhere (createAgentStreamRunner, an AG-UI runner).',
                AparteErrorCode.CONFIG_NO_PROVIDER,
            );
        },
    } as unknown as AparteAIProvider;
}

/** The tokens an edit left in the text, at their new places. One whose text is gone is gone. */
function tokensStillIn(content: string, tokens: readonly AparteMessageToken[]): AparteMessageToken[] {
    const kept: AparteMessageToken[] = [];
    let from = 0;
    for (const token of [...tokens].sort((a, b) => a.start - b.start)) {
        const start = content.indexOf(token.text, from);
        if (start < 0) continue;
        from = start + token.text.length;
        kept.push({ ...token, start, end: from });
    }
    return kept;
}

/**
 * A reply without what the step that failed had begun to say: from `begun` on, never a call, which ran.
 * `null`: that step had said nothing. Not known (the page was opened since): all that follows the last call.
 */
const stepsDone = (segments: readonly AparteSegment[], begun: number | null | undefined): readonly AparteSegment[] =>
    (begun === null ? segments : segments.slice(0, Math.max(begun ?? 0, segments.map((s) => s.type).lastIndexOf('tool_call') + 1)));

/** A provider's `continueRequest` answered `null`: the reply it was asked to carry on stays as it is. */
class NoContinuation extends Error {}

/**
 * Does a human message (an advisor's, on the assistant's side) or a notice come after this
 * message on the path? Then an edit or a regenerate, which drop what follows it, would drop
 * what the advisor wrote.
 */
function followedByAHuman(path: readonly AparteMessage[], messageId: string): boolean {
    const at = path.findIndex((m) => m.id === messageId);
    return at !== -1 && path.slice(at + 1).some((m) => m.kind !== undefined || (m.role === 'assistant' && !isModelReply(m)));
}

export class ChatSession {
    private readonly _prompt: TurnPrompt;
    /** What this chat waits for from a person: every approval of its turns, every question of its tools. */
    readonly waits: ChatWaits;
    /** What {@link stop} cuts: every action not over yet, the ones still reading a key or a file too, and why it was. */
    private readonly _live = new Map<AbortController, 'user' | 'page' | null>();

    constructor(
        private readonly _store: ChatWrites,
        private readonly _config: AparteLogicConfig,
        private readonly _options: SessionOptions,
        private readonly _ports: SessionPorts,
    ) {
        this._prompt = new TurnPrompt(_config, _options, _ports);
        this.waits = _store.waits ?? new ChatWaits();
        _store.drivenBy?.(this);
        // Somebody can be asked from now on: what a closed page left waiting comes back.
        const seen = (here: boolean): void => {
            const under = this._leftUnder;
            if (here) this._leftUnder = null;
            // Left twice, by a chat that shows a session and then goes: under the first rule still.
            else if (!under) {
                const rule = _config.getApprovalPolicy();
                this._leftUnder = rule?.leave?.() ?? { rule };
            }
            if (here && this.busy) under?.back?.();
        };
        _store.onSeat?.((chat) => seen(chat !== null));
        // Behind a tab, its reply goes on as one of a conversation that was left.
        _store.onAside?.((away) => seen(!away));
        this.waits.onAsker = () => { void Promise.resolve().then(() => this.resume()); };
    }

    /** Out of sight: the approval rule the person left this conversation under, which no switch made elsewhere changes. */
    private _leftUnder: { rule: AparteApprovalPolicy | null; back?(): void } | null = null;
    private get _policy(): AparteApprovalPolicy | null { return this._leftUnder ? this._leftUnder.rule : this._config.getApprovalPolicy(); }

    /**
     * `context`, with the chat it is about: read each time, because the person may open another conversation
     * while a tool runs or a summary is written, and what that one writes or asks then is still this one's.
     * And its public session, absent until somebody holds one.
     */
    private _held<T extends object>(context: T): T & { readonly target: HTMLElement; readonly session?: AparteChatSession } {
        const ports = this._ports, session = ports.session?.();
        return Object.defineProperty(session ? { ...context, session } : context, 'target', { get: () => ports.target, enumerable: true, configurable: true }) as T & { readonly target: HTMLElement };
    }

    get id(): string | undefined { return this._ports.chatId(); }
    /** An action is not over yet, whether it writes already or still reads a key or a file. */
    get busy(): boolean { return this._live.size > 0; }

    // ── what a person asks ─────────────────────────────────────────────────

    send(draft: SessionDraft): Promise<ActEnd> { return this._act((own) => this._send(draft, own)); }
    /** Answer again, beside the reply or under the question `messageId` names. */
    retry(messageId: string, on: { modelId?: string; providerId?: string } = {}): Promise<ActEnd> {
        return this._act((own) => this._retry(messageId, on, own));
    }
    /** `'branch'`: the message as it was, and its answers, stay as another version. `'replace'`: they go. */
    edit(messageId: string, content: string, mode: 'branch' | 'replace' = 'replace'): Promise<ActEnd> {
        return this._act((own) => this._edit(messageId, content, mode, own));
    }
    /** Carry on a reply that was cut off. */
    continue(messageId: string): Promise<ActEnd> { return this._act((own) => this._continueOnce(messageId, own)); }
    /** Answer the turn a server loop paused, or ask again what a closed page of this chat's own loop left waiting. */
    resume(): Promise<ActEnd> { return this._resumeFrom(new Set()); }
    /** `free`: the calls a rule that takes its time said nobody has to be asked about. */
    private _resumeFrom(free: ReadonlySet<string>): Promise<ActEnd> {
        // Another client of the page still holds it: its question is shown here, and it is the one that goes on.
        if (this._store.busy && !this.busy) return Promise.resolve(null);
        const slow: Promise<string | null>[] = [];
        const paused = this._paused(free, slow), left = paused ? null : this._leftOpen();
        if (!paused && !left) {
            if (slow.length === 0) return Promise.resolve(null);
            // Read again once they are said: the person may have opened another conversation meanwhile.
            return Promise.all(slow).then((said) => (said.includes(null) ? null : this._resumeFrom(new Set([...free, ...said as string[]]))));
        }
        return this._goingOn = this._act((own) => (paused ? this._resume(paused, own) : this._goOn(left!, own)));
    }
    /** The last {@link resume}. `null` once it is over: somebody else had what was left. */
    private _goingOn: Promise<ActEnd> | undefined;
    /** The chat that held this reply goes. What it leaves is read first: this copy may be behind it. `here`: this one stays. */
    async takeUp(here: () => boolean): Promise<void> {
        const free = (): boolean => !this.busy && here();
        // It says that it goes before it writes its last word.
        await Promise.resolve();
        // This one was going on with it by itself, and may be about to find that the other still had it.
        if (this.busy && await this._goingOn !== null) return;
        if (free()) await this._readAgain(free).catch(() => { /* the store failed: from what is here */ });
        if (free()) await this.resume();
    }
    /** Whether what it writes is in that store: the chat's own, whichever client asks. */
    isIn(store: unknown): boolean { return this._store === store; }
    /** Whether a turn of this chat runs into that reply, or is about to: a pause it waits on included. */
    runsInto(messageId: string): boolean {
        return this._turnsInFlight.has(messageId) || this._resuming.has(messageId) || this._continuing.has(messageId);
    }
    /** The chat went, and what was under way only ends: the reply is for another chat to go on with. */
    get ending(): boolean { return this._live.size > 0 && [...this._live.values()].every((why) => why === 'page'); }
    /** The reply being written. The last one, when an earlier one is still ending. */
    get runningId(): string | null { return [...this._turnsInFlight].at(-1) ?? [...this._starting.values()].at(-1) ?? null; }
    /**
     * Every action of this chat, and no other chat's. `'user'`: the person said so, the reply is over.
     * `'page'`: nobody did, the chat is left or closed, and the reply can go on later. The first reason
     * given is the one kept. What waits its turn is held from now on, and not once the reply has ended: a
     * message sent in between is the person going on.
     */
    stop(why: 'user' | 'page' = 'user'): void {
        this._store.queue?.hold(true);
        for (const own of [...this._live.keys()]) this._cut(own, why);
        this.waits.stop();
        // Whoever opens the conversation next, in this very breath, may act on its calls.
        if (why !== 'page') return;
        // At once, and not after a save: what they stand for is on the disk since before the tool ran.
        for (const [toolCallId, release] of [...this._claims]) { this._claims.delete(toolCallId); this._reopened.delete(toolCallId); release(); }
        const back = this.busy ? this._store.keeper?.cut?.() : undefined;
        if (back) {
            const off = this.subscribe(() => { if (!this.busy) { off(); back(); } });
        }
        this._changed();
    }
    private _cut(own: AbortController, why: 'user' | 'page'): void {
        if (this._live.get(own) === null) { this._live.set(own, why); if (why === 'page') this._left.add(own); }
        own.abort();
    }

    /** What the person may do with a message now. The actions refuse by the same rules. */
    can(messageId: string): { retry: boolean; edit: boolean; continue: boolean } {
        const path = this._store.getMessages();
        const message = path.find((m) => m.id === messageId);
        if (!message || this.busy || this._store.asks || !this._ports.autoReplies(this._ports.conversationId())) return { retry: false, edit: false, continue: false };
        const ours = message.kind === undefined && !followedByAHuman(path, messageId);
        return {
            retry: ours && (message.role === 'user' || isModelReply(message)),
            // A summary is written as a person's message, and is nobody's words.
            edit: ours && message.role === 'user' && !message.compaction,
            continue: this._continuable(messageId) !== null || this._failedMidWork(messageId) !== null,
        };
    }

    private readonly _listeners = new Set<() => void>();
    /** Told when an action starts or ends, and when a reply starts or ends in it. */
    subscribe(listener: () => void): () => void {
        this._listeners.add(listener);
        return () => { this._listeners.delete(listener); };
    }
    private _changed(): void { for (const listener of [...this._listeners]) listener(); }

    private async _act(action: (own: AbortController) => Promise<ActEnd>): Promise<ActEnd> {
        const own = new AbortController();
        this._live.set(own, null);
        this._rest ??= this._store.atWork?.(this) ?? null;
        this._changed();
        try {
            return await action(own);
        } catch (error: unknown) {
            // The app's own code threw before the reply began: its key resolver, its request interceptor.
            const messageId = this._starting.get(own);
            if (messageId === undefined) {
                this._ports.warn('[aparte] The chat could not do that.', error);
                return null;
            }
            this._fail(messageId, AparteError.from(error, AparteErrorCode.UNKNOWN_ERROR));
            return { messageId };
        } finally {
            // Said once the action is out of the list: a reader told before would read a chat still busy, and hear no more.
            this._live.delete(own);
            this._starting.delete(own);
            this._changed();
            if (!this.busy) {
                const rest = this._rest;
                this._rest = null;
                rest?.();
                // Written first, on what the other page wrote.
                if (this._unseen && !this.busy) void this._store.keeper?.save().then(() => this._readAgain(() => !this.busy)).catch(() => { /* the store failed: what is here stays */ });
            }
        }
    }
    /** Says to the store that nothing of this chat is under way any more. */
    private _rest: (() => void) | null = null;

    /** The actions the page cut, over or not: what the store answers late is still theirs. */
    private readonly _left = new WeakSet<AbortController>();
    /** The reply of each action that still reads a key or a file: it is in the chat, and nothing writes it yet. */
    private readonly _starting = new Map<AbortController, string>();

    /**
     * A NEW turn abandons the previous one, and abandoning means cutting it: left alone, the older
     * stream keeps generating and being billed, with nothing left on the page to render it.
     *
     * Reachable without doing anything unusual: the composer converts submit-while-streaming into
     * a cancel, but the action bar is hidden only on the bubble carrying `data-streaming`, so retry
     * or edit on any EARLIER bubble is clickable mid-stream and starts a second turn. Cutting the
     * old one rather than tracking both, because two simultaneous assistant turns on one chat is
     * not a state this UI has.
     */
    private _takeOver(own: AbortController): void {
        // Every older action, the ones that write nothing yet too: a message whose file was slow to read
        // would answer over the one sent after it.
        for (const other of [...this._live.keys()]) {
            if (other === own) break;
            this._cut(other, 'user');
        }
        this._starting.delete(own);
    }

    /** What writes one reply of this chat, and says what happens to it. */
    private _writer(messageId: string, more: Pick<ReplyWriterOptions, 'conversationId' | 'resumeLast'> = {}): AparteStreamRunEmitter {
        const ports = this._ports;
        return createReplyWriter({
            ...more,
            target: replyTarget(this._store, messageId),
            config: this._config,
            messageId,
            emit: (type, detail) => ports.emitLifecycleEvent(type, detail),
            chatConfig: () => ports.chatConfig(),
            observe: (event) => ports.observe(event, messageId),
            toolStarting: (name) => ports.toolStarting(name),
        });
    }

    // ── the turn ───────────────────────────────────────────────────────────

    /**
     * Replies a turn is running into right now, a pause it waits on included: a second
     * load of their conversation must not start them again (`resumeDeferred`).
     */
    private readonly _turnsInFlight = new Set<string>();

    /**
     * The name of each sub-agent of a turn in flight, by reply then `agentId`, as its
     * `agent-start` gave it: what a paused run's question says about who asks. A pending
     * call carries only an `agentId`. Lives as long as the turn, never on the message.
     */
    private readonly _agentNames = new Map<string, Map<string, string>>();

    /** Replies a continuation is starting or running into ({@link continue}). */
    private readonly _continuing = new Set<string>();

    /** Replies being resumed, so a second load of the same conversation does not ask twice. */
    private readonly _resuming = new Set<string>();

    /** The "no model selected" warning is said once per chat, not once per dropped send. */
    private _warnedNoModel = false;

    private async _send(draft: SessionDraft, own: AbortController): Promise<ActEnd> {
        const { content, modelId, providerId: explicitProviderId } = draft;

        // The model gate is a POLICY, so the thing that runs the turn has to hold
        // it — not only the composer that draws it.
        //
        // `setRequireModelSelection(true)` means "no send before a model is chosen",
        // and `aparte-composer.submit()` honours it. But any other way of sending
        // walked straight past: an app's suggestion chip, a "try this prompt"
        // button, a host dispatching `aparte-send` itself. The turn then ran with
        // `config.defaultModel || ''` — an empty model id on the wire, i.e. a real
        // request to the provider that can only fail. Reported from an example: the
        // chips above the composer are clickable while the composer is still greyed
        // out, waiting for `GET /models`.
        //
        // Refused rather than queued: a send is a user action tied to a moment, and
        // holding it to replay after an async fetch would surprise anyone whose
        // fetch takes ten seconds. `warn` and not silence, because the developer is
        // the one who can fix it — an app that gates SHOULD also disable its own
        // buttons, and this is how it finds out it did not.
        //
        // Decided below, once it is known whether the AI answers: turned off for the conversation
        // (`setAutoReply(false)`), no model is needed and the message is kept.
        const modelMissing = this._config.getRequireModelSelection() && !this._config.hasSelectedModel() && !modelId;

        // The conversation the message is sent in, read NOW and not once the turn starts:
        // it begins with a key to resolve and files to read, and a person who opens another
        // conversation in that time has not moved this message — it was written, and is
        // saved, in this one. Absent when the chat has none.
        let conversationId = this._ports.conversationId();
        // The AI turned off for this conversation: the message is shown and announced below,
        // and no turn starts. Read now, with the conversation, for the same reason.
        const autoReply = this._ports.autoReplies(conversationId);
        if (modelMissing && autoReply) {
            this._ports.warn(
                '[AparteClient] Send refused: requireModelSelection is on, and no model is selected. Disable your own ways '
                + 'to send while `hasSelectedModel()` is false, as the composer does.',
            );
            return null;
        }

        // The optimistic USER bubble, before anything below can fail — a send the
        // person cannot see is a broken chat even when the failure card explains
        // the rest. Opt-out via `echoUserMessage: false` (see the option's JSDoc).
        //
        // Ownership is a HANDSHAKE on the event, not a guess: whoever appends the
        // user message marks `detail.echoed`, and whoever sees the mark yields.
        // The ConversationController appends in the CAPTURE phase — by design it
        // always precedes this window-bubble listener — so a controller-driven
        // chat beside a raw client echoes exactly once, whichever wrapper or none
        // built either of them. The client marks too: a second client resolving
        // the same target cannot double.
        // A reply paused on a question nobody answered: the new message closes it.
        this._closeDeferred();
        if (draft.echoed === false || (this._options.echoUserMessage !== false && draft.echoed !== true)) {
            const echoFiles: File[] = Array.isArray(draft.files) ? draft.files : [];
            const echoedId = uuid();
            this._store.append({
                id: echoedId,
                role: 'user',
                content,
                timestamp: Date.now(),
                ...(echoFiles.length > 0 ? { attachments: this._ports.files.attach(echoFiles) } : {}),
                ...(draft.tokens?.length ? { tokens: draft.tokens } : {}),
                ...(draft.meta ? { metadata: draft.meta } : {}),
            });
            draft.echoed = true;
            draft.messageId = echoedId;
        }
        if (typeof draft.messageId === 'string') this._store.sent?.(draft.messageId);
        // The first message creates its conversation, whose id is known by now.
        conversationId ??= this._ports.conversationId();
        // Nobody to answer from here: whoever does writes into the chat.
        if (!autoReply) return { messageId: null };
        // The message just sent, by the id whoever echoed it wrote on the send: an app may
        // append a message before the request is built, so "the last one" is only the
        // fallback for an echo that wrote no id.
        const shown = this._store.getMessages().at(-1);
        const sentId = typeof draft.messageId === 'string'
            ? draft.messageId
            : shown?.role === 'user' ? shown.id : undefined;

        const messageId = uuid();
        const config = this._config.getModelConfig();
        const providerId = explicitProviderId || config.defaultProvider;

        // 1. Initial checks (sync errors).
        const provider = this._providerOrRefusal(messageId, providerId);
        if (!provider) return { messageId: null };

        // 2. Prepare Atomic Assistant Message
        this._store.append({
            id: messageId,
            role: 'assistant',
            content: '',
            status: 'pending',
            timestamp: Date.now()
        });
        this._starting.set(own, messageId);

        // Resolve auth + build the request (key channel + file injection are
        // send-specific). A failure here routes to the lifecycle error exactly
        // like a stream failure inside `_turn`.
        let authConfig: string | Record<string, string> | undefined;
        let messages: AparteChatMessage[];
        // Read once: the files are not read again when a compaction asks for the request to
        // be built again.
        let fileParts: AparteContentPart[] | undefined;
        // What the model reads of the message: its text, else — files the request does not
        // carry (a PDF, `rawFileInject: 'none'`) — their names, as the history shows it after.
        let said: string = content;
        const rawFiles: File[] = Array.isArray(draft.files) ? draft.files : [];
        try {
            authConfig = providerId ? await this._resolveAuth(providerId) : undefined;

            const filesToInject = this._prompt.inlined(rawFiles);
            const contentParts = filesToInject.length > 0 ? await this._prompt.parts(filesToInject) : [];
            fileParts = contentParts.length > 0 ? contentParts : undefined;
            if (!content && !fileParts && rawFiles.length > 0) said = attachedNote(rawFiles);
            messages = this._prompt.build(said, this._store.getMessages(), fileParts, sentId);
        } catch (error: unknown) {
            this._fail(messageId, AparteError.from(error, AparteErrorCode.UNKNOWN_ERROR));
            return { messageId };
        }

        await this._turn(
            own, messageId, provider,
            messages, modelId || config.defaultModel || '',
            authConfig,
            {
                rebuild: async () => this._prompt.build(said, this._store.getMessages(), fileParts, sentId),
                files: rawFiles,
                ...this._prompt.meta(draft),
                conversationId,
                userMessage: { content: userContent(content, fileParts), ...(sentId ? { messageId: sentId } : {}) },
            },
        );
        return { messageId };
    }

    /** Another answer beside a reply, or an answer to a question that has none, from the history before it. */
    private async _retry(messageId: string, { modelId, providerId: askedProvider }: { modelId?: string; providerId?: string }, own: AbortController): Promise<ActEnd> {
        // Read now, before the first await — see `_send`.
        const conversationId = this._ports.conversationId();
        // A regenerate is a turn: none while the AI is off.
        if (!this._ports.autoReplies(conversationId)) return null;

        // Build history BEFORE calling addSiblingOf (getMessages() returns active path)
        const allMessages: AparteMessage[] = this._store.getMessages();
        const retryIdx = allMessages.findIndex(m => m.id === messageId);
        const retryMsg = retryIdx >= 0 ? allMessages[retryIdx] : undefined;
        // Only the model's words are regenerated: an advisor's message or a notice is not
        // the AI's to rewrite, whoever sent the retry (the bubble, `/retry`, the app). And a
        // regenerate branches off the path what an advisor wrote after it: refused too.
        if (retryMsg && retryMsg.role === 'assistant' && !isModelReply(retryMsg)) return null;
        if (followedByAHuman(allMessages, messageId)) return null;
        // For user messages: include the user message in history (AI needs to see the question).
        // For assistant messages: exclude it (we are regenerating that response).
        const sliceEnd = retryMsg?.role === 'user' ? retryIdx + 1 : retryIdx;
        // `>= 0`, not `> 0`: index 0 is a legitimate retry target (a thread seeded
        // with an assistant greeting), and treating it as "not found" discarded the
        // computed slice and resent the ENTIRE transcript — including the reply
        // being regenerated, so the retry produced a continuation, not a redo.
        const historyMessages = retryIdx >= 0 ? allMessages.slice(0, sliceEnd) : allMessages;

        // Create new sibling message and get its ID for streaming
        const newMsg: AparteMessage = {
            id: uuid(),
            role: 'assistant',
            content: '',
            status: 'pending',
            timestamp: Date.now(),
        };
        const newMessageId = this._store.addSiblingOf(messageId, newMsg) ?? newMsg.id;
        this._starting.set(own, newMessageId);
        const failed = retryMsg?.role === 'assistant' ? [...(this._before.get(retryMsg.id) ?? []), retryMsg] : [];
        this._before.set(newMessageId, failed);

        const config = this._config.getModelConfig();
        // A retry may name the model to answer with ("Retry with…"), for this turn only.
        const providerId = askedProvider || config.defaultProvider;
        const provider = this._providerOrRefusal(newMessageId, providerId);
        if (!provider) return { messageId: newMessageId };

        const authConfig = providerId ? await this._resolveAuth(providerId) : undefined;

        // The message this turn answers: the one retried, or the one the retried reply answered.
        // It goes again as it was sent, its files with it.
        const asked = [...historyMessages].reverse().find((m) => m.role === 'user');
        let resent: Resent;
        try {
            resent = await this._prompt.resend(asked);
        } catch (error: unknown) {
            this._fail(newMessageId, AparteError.from(error, AparteErrorCode.UNKNOWN_ERROR));
            return { messageId: newMessageId };
        }

        const again = this._again(historyMessages, asked, resent, failed);
        const systemMessages = this._prompt.systemMessages();

        // Retry must produce a DIFFERENT answer than a byte-identical re-run. Most
        // models sample by default, and recent ones refuse a `temperature`, so it is
        // sent only by a provider that decodes greedily without one. (`request.seed`
        // stays untouched: it is the caller's reproducibility knob, and writing one
        // here would defeat it.)
        await this._turn(
            own, newMessageId, provider,
            [...systemMessages, ...again.said()], modelId || config.defaultModel || '',
            authConfig, {
                temperature: provider.retryTemperature,
                ...this._prompt.meta(asked),
                conversationId,
                ...again.with,
            },
        );
        return { messageId: newMessageId };
    }

    /**
     * Reword the user message, in place or as another version of it, then stream a fresh
     * assistant response.
     */
    private async _edit(messageId: string, newContent: string, mode: 'branch' | 'replace', own: AbortController): Promise<ActEnd> {
        // Read now, before the first await — see `_send`.
        const conversationId = this._ports.conversationId();
        // An edit is answered anew: none while the AI is off, and the message stays as it was.
        if (!this._ports.autoReplies(conversationId)) return null;
        // An edit drops everything after the message: not what an advisor wrote.
        if (followedByAHuman(this._store.getMessages(), messageId)) return null;

        // Nor when nothing here can answer it: asked before anything is written or dropped.
        const newMessageId = uuid();
        const config = this._config.getModelConfig();
        const providerId = config.defaultProvider;
        const provider = this._providerOrRefusal(newMessageId, providerId);
        if (!provider) return null;

        // 1. Update the user message content, and the tokens it still holds
        const before = this._store.getMessages().find((m) => m.id === messageId);
        const reworded = { content: newContent, ...(before?.tokens ? { tokens: tokensStillIn(newContent, before.tokens) } : {}) };
        const parentId = this._store.getParentId?.(messageId);
        const branch = mode === 'branch' && before !== undefined && parentId !== undefined && this._store.insert !== undefined;
        if (branch) {
            // A version beside the first: that one stays, and so does what answered it.
            messageId = uuid();
            this._store.insert!(parentId, { ...before, ...reworded, id: messageId, timestamp: Date.now() });
        } else {
            this._store.update(messageId, reworded);
        }

        // 2. Collect all messages, find index of edited message
        const allMessages: AparteMessage[] = this._store.getMessages();
        const editIdx = allMessages.findIndex(m => m.id === messageId);

        // 3. Remove ALL previous responses to the edited user message, every sibling branch,
        //    so the new response starts as the only child (sibling count = 1).
        if (!branch) this._store.removeAnswersTo(messageId);

        // 4. Build new history up to and including the edited user message
        const historyMessages = editIdx >= 0 ? allMessages.slice(0, editIdx + 1) : allMessages;
        const edited = editIdx >= 0 ? allMessages[editIdx] : undefined;

        const systemMessages = this._prompt.systemMessages();

        // Before the key is read: while it is, the chat may be given another list, which this reply is not in.
        this._store.append({
            id: newMessageId,
            role: 'assistant',
            content: '',
            status: 'pending',
            timestamp: Date.now()
        });
        this._starting.set(own, newMessageId);

        const authConfig = providerId ? await this._resolveAuth(providerId) : undefined;

        // The edited message goes with the files it still holds: an edit rewords the text.
        let resent: Resent;
        try {
            resent = await this._prompt.resend(edited);
        } catch (error: unknown) {
            this._fail(newMessageId, AparteError.from(error, AparteErrorCode.UNKNOWN_ERROR));
            return { messageId: newMessageId };
        }
        const again = this._again(historyMessages, edited, resent);

        await this._turn(
            own, newMessageId, provider,
            [...systemMessages, ...again.said()], config.defaultModel || '',
            authConfig, {
                ...this._prompt.meta(edited),
                conversationId,
                userMessage: { content: newContent, messageId },
                ...again.with,
            },
        );
        return { messageId: newMessageId };
    }

    /**
     * Carry on a reply cut off at the model's length limit, or by the page closing on it, in
     * place: the reply's provider builds the request (`continueRequest`) and what comes adds
     * to the reply's last segment. Only the last message, only a reply of the model that was
     * cut (one that ended, or that the person stopped, is complete), and only where the model
     * runs here: a runner that keeps its own memory would keep the request for good.
     */
    private async _continueOnce(messageId: string, own: AbortController): Promise<ActEnd> {
        // One at a time, from the click on: until the turn starts nothing marks the reply as in
        // flight, and a second click there would run a second continuation into it.
        if (this._continuing.has(messageId) || this._ports.runsElsewhere(messageId)) return null;
        this._continuing.add(messageId);
        try {
            const on = this._failedMidWork(messageId);
            return on ? await this._goOn(on, own) : await this._continue(messageId, own);
        } finally {
            this._continuing.delete(messageId);
        }
    }

    private async _continue(messageId: string, own: AbortController): Promise<ActEnd> {
        // Read now, before the first await — see `_send`.
        const conversationId = this._ports.conversationId();
        const from = this._continuable(messageId);
        if (!from) return null;
        const { reply, index, allMessages, provider, providerId, partial } = from;
        this._starting.set(own, messageId);
        const config = this._config.getModelConfig();
        const authConfig = providerId ? await this._resolveAuth(providerId) : undefined;

        const historyMessages = allMessages.slice(0, index);
        const asked = [...historyMessages].reverse().find((m) => m.role === 'user');
        let resent: Resent;
        try {
            resent = await this._prompt.resend(asked);
        } catch (error: unknown) {
            this._ports.warn('[AparteClient] aparte-continue — the files of the question could not be read again', error);
            return null;
        }
        const again = this._again(historyMessages, asked, resent);
        // The error a failed Continue left goes: the words add to the reply's last segment.
        const { finishReason, interrupted } = reply;
        const segments = this._store.getMessage(messageId)?.segments ?? [];
        if (segments.some((s) => s.type === 'error')) {
            this._store.update(messageId, { segments: segments.filter((s) => s.type !== 'error') });
        }

        await this._turn(
            own, messageId, provider,
            [...this._prompt.systemMessages(), ...again.said()],
            reply.model?.modelId || config.defaultModel || '',
            authConfig, {
                continued: { partial, finishReason, interrupted },
                reasoning: reply.model?.reasoning,
                meta: { ...this._prompt.meta(asked).meta, continuation: { messageId } },
                conversationId,
                ...again.with,
            },
        );
        return { messageId };
    }

    /**
     * What a turn sends again: `said`, the transcript as the model reads it, and what goes `with` it, the message
     * `asked` with its files, and the way to build it all anew once a compaction made the transcript shorter.
     */
    private _again(history: AparteMessage[], asked: AparteMessage | undefined, { byId, parts, files }: Resent, failed?: AparteMessage[]) {
        const said = (): AparteChatMessage[] => mergeAdjacentMessages(this._prompt.again(this._current(history), byId, failed));
        return {
            said,
            with: {
                ...(asked ? { userMessage: { content: userContent(messageWireText(asked), parts), messageId: asked.id } } : {}),
                files,
                rebuild: async () => [...this._prompt.systemMessages(), ...said()],
            },
        };
    }

    /** What a continuation starts from, or `null` where there is none: the one rule {@link can} and {@link continue} read. */
    private _continuable(messageId: string) {
        if (!this._ports.autoReplies(this._ports.conversationId())) return null;
        const allMessages: AparteMessage[] = this._store.getMessages();
        const index = allMessages.findIndex((m) => m.id === messageId);
        const reply = allMessages[index];
        if (!reply || index !== allMessages.length - 1 || !isModelReply(reply) || isInFlight(reply)) return null;
        if (reply.finishReason !== 'length' && reply.interrupted !== 'page') return null;
        if (this.modelRunsElsewhere) return null;
        const providerId = reply.model?.providerId || this._config.getModelConfig().defaultProvider;
        const provider = this._providerFor(providerId);
        const partial = continuationOf(reply.segments);
        return provider?.continueRequest && partial !== null ? { reply, index, allMessages, provider, providerId, partial } : null;
    }

    /** The pause to answer, or `null`: asked before anything starts, so a chat opened on nothing to resume is free at once. */
    private _paused(free: ReadonlySet<string>, slow: Promise<string | null>[]) {
        // A resumed reply is a turn: none while the AI is off. It waits for the next load.
        if (!this._ports.autoReplies(this._ports.conversationId())) return null;
        const messages = this._store.getMessages();
        // The AI's last reply, past a notice or an advisor's message that followed it.
        const last = [...messages].reverse().find(isModelReply);
        const open = (last?.segments ?? []).filter(isOpenDeferred);
        // A sub-agent's paused calls: no row of the reply holds them, so the reply does.
        const kept = last?.deferredCalls ?? [];
        const ticket = open.find((s) => s.deferred?.ticket)?.deferred?.ticket ?? kept.find((c) => c.ticket)?.ticket;
        // Not a reply a turn is already running into: a live pause waits on its panel, and a
        // second load of the conversation (a click on the one already open) would otherwise
        // start the same reply again and put the same question twice.
        if (!last || open.length + kept.length === 0 || !ticket || this.runsInto(last.id) || this._ports.runsElsewhere(last.id)) return null;
        // As in {@link _leftOpen}: the first of them is a person's to answer. An app that decides itself is asked
        // here, because the server's ticket runs out.
        if (!this._options.approvalResolver && !this._ports.canAsk() && !this.waits.watched
            && [
                ...open.map((s) => this._mayBeAsked(last.id, s.toolCall, s.deferred!.reason, free, slow)),
                ...kept.map((c) => this._mayBeAsked(last.id, {
                    id: c.toolCallId, name: c.name, input: c.input as AparteToolCall['input'],
                    ...(c.agentId === undefined ? {} : { agent: { id: c.agentId, ...(c.agentName ? { name: c.agentName } : {}) } }),
                }, c.reason, free, slow)),
            ].includes(true)) return null;
        return { messages, last, open, kept, ticket };
    }

    /**
     * Whether somebody decides on this call: of the page's tools, one that nothing would ever stop (`ungated`: the rule
     * says so, or there is none and its tool has no gate) waits for nobody. The same answer as once somebody can be asked.
     */
    private _mayBeAsked(messageId: string, call: AparteToolCall, reason: StreamDeferredCall['reason'], free: ReadonlySet<string>, slow: Promise<string | null>[]): boolean {
        const key = JSON.stringify([messageId, call]);
        if (reason !== 'external') return true;
        if (free.has(key)) return false;
        const conversationId = this._ports.conversationId(), targetId = this._ports.chatId();
        const asks = (r: AparteApprovalRuling): boolean => r.verdict !== 'allow' || !r.ungated;
        try {
            const ruling = this._config.ruleOnToolCallNow(call, { messageId, ...(conversationId ? { conversationId } : {}), ...(targetId ? { targetId } : {}) }, this._policy);
            if (!(ruling instanceof Promise)) return asks(ruling);
            slow.push(ruling.then((r) => (asks(r) ? null : key)));
        } catch { /* a rule that breaks says nothing: a person does */ }
        return true;
    }

    private async _resume({ messages, last, open, kept, ticket }: NonNullable<ReturnType<ChatSession['_paused']>>, own: AbortController): Promise<ActEnd> {
        const { providerId, modelId, ran } = this._recorded(last);
        const provider = this._providerFor(providerId);
        if (!provider) {
            this._ports.warn('[AparteClient] Cannot resume the paused turn: no provider is selected.');
            return null;
        }
        // The conversation open now (the one just loaded, when a load started this), read
        // before the first await — see `_send`.
        const conversationId = this._ports.conversationId();
        this._resuming.add(last.id);
        let asked: (() => void) | undefined;
        try {
            // A tool of the page is at work, in another page: it is that page's to go on from.
            const begun = [...open.map((s) => ({ toolCallId: s.toolCall.id, ...s.deferred })), ...kept].filter((c) => c.begun && !c.outcome);
            for (const call of begun) {
                const free = this._store.keeper && await this._right(this._store.keeper.reserve(last.id, call, true), own.signal);
                if (free === null) { this._onceFreed(last.id, call); return null; }
                free?.();
            }
            const authConfig = provider.id ? await this._resolveAuth(provider.id) : undefined;
            const pending: StreamDeferredCall[] = [
                ...open.map((s) => ({
                    toolCallId: s.toolCall.id, name: s.toolCall.name, input: s.toolCall.input, reason: s.deferred!.reason,
                })),
                // Asked under their sub-agent, by the name it was announced with.
                ...kept.map((c) => ({
                    toolCallId: c.toolCallId, name: c.name, input: c.input, reason: c.reason,
                    ...(c.agentId !== undefined ? { agentId: c.agentId } : {}),
                })),
            ];
            const { byId } = await this._filesOfQuestion(messages, last, own.signal);
            const agentNames = new Map(kept.flatMap((c) => (c.agentId !== undefined && c.agentName ? [[c.agentId, c.agentName] as const] : [])));
            const base = async (): Promise<AparteChatMessage[]> => {
                const now = this._store.getMessages();
                const at = now.findIndex((m) => m.id === last.id);
                return at >= 0 ? this._prompt.resumed(now, at, byId) : this._prompt.resumed(messages, messages.indexOf(last), byId);
            };
            const sent = await base();
            asked = this._askAbout(last.id);
            await this._turn(own, last.id, provider, sent, modelId, authConfig, {
                resume: { pending, ticket },
                rebuild: base,
                ...ran,
                conversationId,
                agentNames,
            });
        } finally {
            this._resuming.delete(last.id);
            asked?.();
        }
        return { messageId: last.id };
    }

    /** The last reply, when it failed after its tools had worked and can go on from there: with no call to open again. */
    private _failedMidWork(messageId: string) {
        const messages = this._store.getMessages(), last = messages.at(-1);
        if (last?.id !== messageId || !isModelReply(last) || last.status !== 'error' || !goesOnAfterFailure(last.segments)) return null;
        if (this.modelRunsElsewhere || !this._ports.autoReplies(this._ports.conversationId())) return null;
        return { messages, last, calls: [] };
    }

    /**
     * What a closed page of this chat's own loop left open in the last reply: a question nobody
     * answered, or a call a person allowed and nobody saw end. `null` where there is none, where
     * the person went on since, or where nobody can be asked yet: the disk keeps the question.
     */
    private _leftOpen() {
        const messages = this._store.getMessages();
        const last = [...messages].reverse().find(isModelReply);
        const open = last && this._store.leftOpen?.get(last.id);
        if (!last || !open || messages.at(-1)?.role === 'user' || this.modelRunsElsewhere) return null;
        if (!this._ports.autoReplies(this._ports.conversationId())) return null;
        if (this.runsInto(last.id) || this._ports.runsElsewhere(last.id)) return null;
        // A question a person was asked is theirs, in a page opened since too. The app's own resolver is not
        // asked in their place: one that says yes to all would run, at the opening of an old conversation, what
        // nobody had answered. With nobody to ask, the call stays as the page left it.
        if (!this._ports.canAsk() && !this.waits.watched) return null;
        const calls = open.filter((c) => {
            const row = this._rowOf(last.id, c.toolCallId);
            return row && this._config.getToolHandler(row.toolCall.name);
        });
        // A call this page cannot run would leave the step half answered.
        return calls.length === open.length ? { messages, last, calls } : null;
    }

    /** The run goes on from those calls (`StreamRunOptions.answers`): the model is asked nothing before they are answered. */
    private async _goOn({ messages, last, calls }: { messages: AparteMessage[]; last: AparteMessage; calls: readonly LeftOpenCall[] }, own: AbortController): Promise<ActEnd> {
        const { providerId, modelId, ran } = this._recorded(last);
        const provider = this._providerFor(providerId);
        if (!provider) return null;
        const conversationId = this._ports.conversationId();
        this._resuming.add(last.id);
        const { keeper } = this._store;
        let release: (() => void) | null = null, asked: (() => void) | undefined;
        try {
            const authConfig = provider.id ? await this._resolveAuth(provider.id) : undefined;
            // The next step is somebody's to do once: not where another page is doing it, or has.
            if (calls.length === 0 && keeper) {
                const mine = await this._right(keeper.goOn(last.id), own.signal);
                if (mine === null) {
                    await this._inTime(this._readAgain(() => [...this._live.keys()].every((other) => other === own)), own.signal).catch(() => { /* what is here stays */ });
                    return null;
                }
                // A store that fails, or keeps silent, keeps nobody away.
                release = mine ?? null;
            }
            for (const { toolCallId, state } of calls) {
                if (state !== 'may-have-run' || !keeper) continue;
                // Another page may be running it this very moment: then it is that page's to end.
                const free = await this._right(keeper.claim(last.id, toolCallId, { mayHaveRun: true, allow: false }), own.signal);
                if (free === null) { this._onceFreed(last.id, { toolCallId }); return null; }
                free?.();
            }
            const { byId } = await this._filesOfQuestion(messages, last, own.signal);
            if (own.signal.aborted) return null;
            this._store.leftOpen?.delete(last.id);
            for (const c of calls) if (c.state !== 'queued') this._reopened.set(c.toolCallId, c);
            // The load closed them: the turn opens them again.
            asked = this._askAbout(last.id, calls);
            await this._turn(own, last.id, provider, this._prompt.resumed(messages, messages.indexOf(last), byId), modelId, authConfig, {
                again: new Set(calls.map((c) => c.toolCallId)),
                ...ran,
                conversationId,
            });
        } finally {
            this._resuming.delete(last.id);
            for (const c of calls) this._reopened.delete(c.toolCallId);
            asked?.();
            // Given back once what was done is where another page reads it.
            if (release) void keeper!.save().catch(() => { /* the keeper says it */ }).then(release);
        }
        return { messageId: last.id };
    }

    /**
     * Whatever a saved reply says of a call it left open (that it waits its turn, that a server will run it, nothing
     * at all), the person is asked before this page runs it. Until what this returns is called.
     */
    private _askAbout(messageId: string, closed: readonly LeftOpenCall[] = []): () => void {
        const ids = [...unansweredTail(this._resumeMessages(messageId, [])).map((call) => call.id), ...closed.map((call) => call.toolCallId)]
            .filter((id) => !this._reopened.has(id));
        for (const id of ids) this._behind.add(id);
        return () => { for (const id of ids) this._behind.delete(id); };
    }

    /** The replies another page is at work on, each waited for once. */
    private readonly _elsewhere = new Set<string>();
    /**
     * Another page has a call of this reply: at work on it, or closed a moment ago, and the browser has not let go of
     * what it held. Once it is free, what came of it is read, and what is still open is asked about here.
     */
    private _onceFreed(messageId: string, call: PausedCall): void {
        const { keeper } = this._store;
        if (!keeper?.freed || this._elsewhere.has(messageId)) return;
        this._elsewhere.add(messageId);
        void keeper.freed(messageId, call).catch(() => false).then(async (free) => {
            this._elsewhere.delete(messageId);
            if (free) await this.takeUp(() => this._store.keeper === keeper && this._store.getMessage(messageId) !== undefined);
        });
    }

    /** What a reply goes on with: the model it ran on, when its provider is still here, and what that one was asked; else today's default. */
    private _recorded(reply: AparteMessage) {
        const config = this._config.getModelConfig();
        const model = reply.model && this._config.getAIProvider(reply.model.providerId) ? reply.model : undefined;
        return {
            providerId: model?.providerId ?? config.defaultProvider,
            modelId: model?.modelId ?? config.defaultModel ?? '',
            ran: { temperature: model?.temperature, reasoning: model?.reasoning },
        };
    }

    /** The files of the question a reply answers, to go again with it. One that cannot be read, or not in time, is left out: the reply goes on. */
    private async _filesOfQuestion(messages: readonly AparteMessage[], reply: AparteMessage, signal: AbortSignal): Promise<Pick<Resent, 'byId'>> {
        const asked = messages.slice(0, messages.indexOf(reply)).reverse().find((m) => m.role === 'user');
        try {
            return await soon(this._prompt.resend(asked), signal) ?? {};
        } catch (error: unknown) {
            this._ports.warn('[aparte] The files of the question could not be read again.', error);
            return {};
        }
    }

    /**
     * The runner calls the model somewhere else — a server loop, an AG-UI agent — so the
     * page needs no provider of its own. The engine's loop, passed explicitly, still does.
     */
    get modelRunsElsewhere(): boolean {
        const runner = this._options.streamRunner;
        return Boolean(runner) && runner !== runStreamAgent;
    }

    /**
     * The provider a turn runs on: the registered one, else, when the model runs
     * elsewhere, a stand-in carrying the id the page named (none is fine: the server
     * picks). Undefined when the page must have one and has not.
     */
    private _providerFor(providerId: string | undefined): AparteAIProvider | undefined {
        const registered = providerId ? this._config.getAIProvider(providerId) : undefined;
        if (registered) return registered;
        return this.modelRunsElsewhere ? remoteProvider(providerId ?? '') : undefined;
    }

    /**
     * The provider a send, a retry or an edit runs on, or null once the turn is refused: the
     * error goes on `messageId` and out as `aparte-message-error`. A runner that calls the model
     * elsewhere needs no provider in the page: the server or the agent picks it.
     */
    private _providerOrRefusal(messageId: string, providerId: string | undefined): AparteAIProvider | null {
        const provider = this._providerFor(providerId);
        if (provider) return provider;
        // Said once to the developer, who is the one who can fix it: on a send or an edit the
        // error is for a message that does not exist, so on a page with no listener nothing
        // else would say why the turn never started.
        if (!providerId && !this._warnedNoModel) {
            this._warnedNoModel = true;
            this._ports.warn(
                '[AparteClient] Turn refused: no model is selected. Call aparteGlobalConfig.setModelConfig({ defaultProvider, '
                    + 'defaultModel }), or mount <aparte-model-selector auto-select persist>. A provider alone with one model needs neither.',
            );
        }
        this._fail(messageId, providerId
            ? new AparteError(`Provider '${providerId}' is not registered.`, AparteErrorCode.CONFIG_MISSING_KEY, { providerId })
            : new AparteError('No provider selected. Please configure a provider.', AparteErrorCode.CONFIG_NO_PROVIDER));
        return null;
    }

    private async _resolveAuth(providerId: string): Promise<string | Record<string, string> | undefined> {
        if (this._options.keyResolver) {
            const resolved = await this._options.keyResolver(providerId);
            if (resolved) return resolved;
        }
        const key = await this._config.getKey(providerId);
        return key || undefined;
    }

    /**
     * The shared tail of send / retry / edit: attach the current tools, run the
     * request interceptor, honour `toolChoice: 'none'`,
     * say `aparte-message-start`, run the agentic `_loop`, then say
     * `aparte-message-done` or route the error to the lifecycle handler.
     *
     * Callers own only their turn-specific prep (target resolution, history
     * building, appending the assistant placeholder) and hand the fully-built
     * `messages` here — one place for the provider→interceptor→toolChoice→stream
     * sequence, so it can't drift between the three entry points.
     */
    private async _turn(
        own: AbortController,
        messageId: string,
        provider: AparteAIProvider,
        messages: AparteChatMessage[],
        modelId: string,
        authConfig: string | Record<string, string> | undefined,
        opts?: {
            temperature?: number | undefined;
            /**
             * The level a continuation or a resumed turn goes on at: the one its reply recorded
             * (none if it recorded none). A new turn reads the person's pick from the config.
             */
            reasoning?: AparteReasoning | undefined;
            /** Resume a turn a server loop paused (a reload): skip the first run. */
            resume?: NonNullable<AparteRunResult['suspended']>;
            /** Go on from these calls of the reply, which a closed page left open. */
            again?: ReadonlySet<string>;
            /**
             * Builds the messages of this request again, exactly as the caller built them the
             * first time (a send inlines its files as parts again). Called once the history
             * has become smaller — after a compactor wrote a checkpoint, before the request
             * goes out or after the model refused it as too long. Without it the turn cannot
             * be resent, so it neither waits for a compactor nor retries an overflow.
             */
            rebuild?: () => Promise<AparteChatMessage[]>;
            /** The files picked for this message, for a runner that uploads them itself. */
            files?: readonly File[];
            /** What goes in the request's `_meta` from the message that started this turn. */
            meta?: AparteRequestMeta;
            /**
             * The conversation open in the chat when the person acted, read by the caller
             * before its first await. Handed to the runner on every run of the turn, the
             * resume of a pause included.
             */
            conversationId?: string | undefined;
            /**
             * The person's message this turn answers, as it was sent — for a runner whose agent
             * keeps its own memory (see `StreamRunOptions.userMessage`). Every run of the turn.
             */
            userMessage?: AparteStreamRunOptions['userMessage'];
            /** The sub-agents a resumed pause already named, by `agentId`: its run announces them no more. */
            agentNames?: ReadonlyMap<string, string>;
            /**
             * Carry on the reply `messageId` already holds, which was cut off: `partial` is
             * what it says so far, handed to the provider's `continueRequest`. The reply keeps
             * the model it records, and what comes adds to its last segment.
             */
            continued?: { partial: string; finishReason?: AparteMessage['finishReason']; interrupted?: AparteMessage['interrupted'] };
        },
    ): Promise<void> {
        // The id of the CHAT, read once for the whole turn.
        const chatId = this._ports.chatId();
        // What every callback of this turn is told it is called for.
        const turn: AparteTurnContext = {
            ...(opts?.conversationId ? { conversationId: opts.conversationId } : {}),
            messageId,
            ...(chatId ? { targetId: chatId } : {}),
        };
        const registeredTools = this._prompt.tools();
        // The level the person picked, only for a model of this turn that declares it: a model
        // that does not take it never receives it (a switch, "Retry with…"). Compared,
        // never read, so a word core has never heard of and a token budget pass as they are. A
        // reply that goes on (Continue, a resumed pause) goes on at the level it recorded.
        const reasoning = opts?.resume || opts?.again || opts?.continued ? opts.reasoning : this._config.getModelConfig().reasoning;
        const declared = reasoning !== undefined && provider.id
            && this._config.getModel(provider.id, modelId)?.reasoning?.options.some((option) => option.value === reasoning);
        // One function for the request, because a compaction builds it twice: the messages
        // change, and everything else the turn does to a request (the interceptor, the
        // `toolChoice` rule) must be done again to them.
        const buildRequest = async (requestMessages: AparteChatMessage[]): Promise<AparteChatRequest> => {
            // Read off the messages that go, not the path that built them: a compactor that
            // writes a checkpoint before the request leaves changes them.
            const historySummary = historySummaryOf(requestMessages);
            const meta = historySummary === undefined ? opts?.meta : { ...opts?.meta, historySummary };
            let built: AparteChatRequest = {
                messages: requestMessages,
                modelId,
                stream: true,
                tools: registeredTools.length ? registeredTools : undefined,
                ...(opts?.temperature !== undefined ? { temperature: opts.temperature } : {}),
                ...(declared ? { reasoning } : {}),
                ...(meta ? { _meta: meta } : {}),
            };
            if (opts?.continued) {
                const continued = provider.continueRequest?.(built, opts.continued.partial);
                if (!continued) throw new NoContinuation();
                built = continued;
            }
            if (this._options.requestInterceptor) {
                built = await this._options.requestInterceptor(built, turn);
            }
            // toolChoice: 'none' — strip tools so the model never sees them, and their
            // instructions with them (the system message the prompt added).
            if (built.toolChoice === 'none') {
                const toolPrompts = this._config.resolveToolSystemPrompts(registeredTools);
                built = {
                    ...built,
                    tools: undefined,
                    messages: toolPrompts
                        ? built.messages.filter((m) => !(m.role === 'system' && m.content === toolPrompts))
                        : built.messages,
                };
            }
            return built;
        };
        let baseRequest: AparteChatRequest;
        try {
            baseRequest = await buildRequest(messages);
        } catch (error: unknown) {
            // The provider said it can continue, and then not this reply: it stays as it was.
            if (!(error instanceof NoContinuation)) throw error;
            this._ports.warn(`[AparteClient] aparte-continue — provider '${provider.id}' cannot continue this reply.`);
            return;
        }

        // Stopped while we were resolving auth or reading attachments.
        if (own.signal.aborted) {
            // A continuation had not begun: the reply stays as it was cut. And one that left the chat with
            // the list it was in is nobody's news.
            if (opts?.continued || (this._store.getParentId && this._store.getParentId(messageId) === undefined)) return;
            this._ports.emitLifecycleEvent('aparte-message-aborted', { messageId });
            // FINISHED, like the two abort paths below: the pending shell appended a few
            // lines up is a streaming message in the chat's tree until a terminal
            // status says otherwise, and with nothing saying it the transcript stayed
            // read-only — arrows, retry, edit — for the life of the page after one Stop
            // that landed while auth or an attachment was still being read.
            this._store.update(messageId, { status: 'completed', interrupted: this._live.get(own) ?? 'user' });
            return;
        }
        // The calls a closed page left are open again, and the reply is written again.
        if (opts?.again) {
            const { again } = opts;
            this._store.update(messageId, {
                status: 'pending', interrupted: undefined,
                // The error it had stopped on goes with the note under it. With no call to open, the step
                // that failed is asked again whole: what it had begun to say goes too, or it would be said twice.
                segments: (again.size > 0 ? this._store.getMessage(messageId)?.segments ?? []
                    : stepsDone(this._store.getMessage(messageId)?.segments ?? [], this._begun.get(messageId))).filter((s) => s.type !== 'error').map((segment) => {
                    const call = segment as AparteToolCallSegment;
                    if (segment.type !== 'tool_call' || !again.has(call.toolCall?.id)) return segment;
                    const { abortCause: _closed, ...row } = call;
                    // A question nobody answered stays one, on the disk too, while the call before it is asked about.
                    const state = this._reopened.get(row.toolCall.id)?.state;
                    if (state === 'waiting') return { ...row, status: 'awaiting-approval' as const };
                    return { ...row, status: 'pending' as const, ...(state ? {} : { queued: true as const }) };
                }),
            });
        }
        // A continued reply is no longer cut: its note goes, and the reply is written again.
        if (opts?.continued) {
            this._store.update(messageId, { status: 'pending', finishReason: undefined, interrupted: undefined });
        }
        this._ports.emitLifecycleEvent('aparte-message-start', { messageId, role: 'assistant' });
        // A turn that starts from a saved pause starts PAUSED: it asks before any run, and
        // whoever tracks the turn (the conversation list) must hear that it waits on the
        // page, not that it runs.
        if (opts?.resume) this._ports.emitLifecycleEvent('aparte-message-paused', { messageId });
        // What this turn runs on, on the reply: a pause resumed after a reload takes the
        // same model back. A resume keeps what its reply already says.
        if (!opts?.resume && !opts?.again && !opts?.continued && provider.id) {
            this._store.update(messageId, {
                model: {
                    providerId: provider.id,
                    modelId: baseRequest.modelId,
                    ...(baseRequest.temperature !== undefined ? { temperature: baseRequest.temperature } : {}),
                    ...(baseRequest.reasoning !== undefined ? { reasoning: baseRequest.reasoning } : {}),
                },
            });
        }
        // Now rather than by the first run: a turn that resumes a reload waits on a panel
        // before any run starts.
        this._takeOver(own);
        this._turnsInFlight.add(messageId);
        this._changed();
        this._agentNames.set(messageId, new Map(opts?.agentNames ?? []));
        // The compactor this chat answers to: the one on ITS config first (a chat inside an
        // instance boundary), then this session's. Needs `rebuild` to be of any use — what it
        // does is make the history smaller, and only the caller knows how to send it again.
        const compactor = opts?.rebuild
            ? (this._ports.chatConfig().getCompactor() ?? this._config.getCompactor())
            : null;
        // The turn being prepared, which a compaction must leave alone: its user message
        // and this reply. Read when asked, from the path, because a retry has moved it.
        const turnIds = (): string[] => {
            const path = this._store.getMessages();
            // The question by its id when the send knows it, so a message appended around
            // the turn cannot be taken for it; else the message right before the reply.
            const askedId = opts?.userMessage?.messageId;
            if (askedId && path.some((m) => m.id === askedId)) return [askedId, messageId];
            const at = path.findIndex((m) => m.id === messageId);
            const asked = at > 0 ? path[at - 1] : undefined;
            return asked?.role === 'user' ? [asked.id, messageId] : [messageId];
        };
        // What this request costs, as the measure counts a view: written on the reply before
        // each send so the measure can calibrate the heuristic against the real usage. A
        // resume sends the request it was sent with plus the reply so far.
        const requestMessages = (): AparteChatMessage[] =>
            opts?.resume || opts?.again ? this._resumeMessages(messageId, baseRequest.messages) : baseRequest.messages;
        const requestEstimate = (): number => estimateRequestTokens({ messages: requestMessages(), tools: baseRequest.tools });
        // Recorded on the reply only when the heuristic read the whole request. One that
        // carries an image has a floor for an estimate, and the measure would read the gap
        // to the provider's real count as the heuristic's error and scale everything by it.
        // Written as `undefined` rather than left alone, because a second attempt writes
        // over the first.
        const recordedEstimate = (): number | undefined => carriesNonTextParts(requestMessages()) ? undefined : requestEstimate();
        /** The end of a reply that was cut, and who cut it. */
        const stopped = (): Partial<AparteMessage> => ({ status: 'completed', interrupted: this._live.get(own) ?? 'user' });
        // A turn stopped before it had a run to stop: a Stop during the wait for a summary.
        const endStopped = (): void => {
            this._closeOpenCalls(messageId);
            this._ports.emitLifecycleEvent('aparte-message-aborted', { messageId });
            this._store.update(messageId, stopped());
        };
        const isStopped = (): boolean => own.signal.aborted;
        // The run itself, declared apart so an overflow can run it a second time.
        const runOnce = async (): Promise<void> => {
            let result: AparteRunResult = opts?.resume
                ? { usage: undefined, suspended: opts.resume }
                : await this._loop(own, messageId, provider, opts?.again ? { ...baseRequest, messages: requestMessages() } : baseRequest, authConfig, undefined, opts?.files, opts?.conversationId, opts?.userMessage, opts?.again !== undefined);
            // A server loop paused on calls only the page can answer: ask here — the
            // panel, the policy, a browser tool — then run again with the answers, into
            // the same bubble, under the same controller. The turn's lifecycle events
            // bracket every pause, so the button stays Stop while a panel waits.
            //
            // Capped like the loop's own turns: a server that pauses on every run would
            // otherwise ask forever, and a policy that answers alone would not even pause.
            const maxResumes = this._options.maxTurns ?? 25; // the engine's default
            let resumes = 0;
            // Calls a person approved at the last pause. An agent can pause on the same call
            // twice — approve it, then run it in the browser (TanStack AI does exactly that) —
            // and the second pause must not ask again. Kept for the next pause only, and for the
            // call itself: a vendor that sends no ids has them minted per stream, so a later call
            // can carry an id approved earlier in the turn, and that approval was not for it.
            let approvedAtLastPause = new Set<string>();
            // A turn that goes on from a saved conversation is a person's to answer, not today's rule's: until they
            // have said yes to something here. A no, or a tool that went on by itself, is not one.
            const person = { asked: opts?.resume !== undefined && !this._options.approvalResolver, yes: false };
            const rowEvents = this._writer(messageId, opts?.conversationId ? { conversationId: opts.conversationId } : {});
            while (result.suspended) {
                const stopped = own.signal.aborted;
                if (!stopped && ++resumes > maxResumes) {
                    this._closeOpenCalls(messageId);
                    this._writer(messageId)({ type: 'turn-limit-exceeded', scope: 'global', limit: maxResumes });
                    break;
                }
                const approvedNow = new Set<string>();
                const outcomes = stopped
                    ? undefined
                    : await this._answerDeferred(turn, result.suspended.pending, own.signal, rowEvents, approvedAtLastPause, approvedNow, person);
                approvedAtLastPause = approvedNow;
                if (person.yes) person.asked = false;
                if (!outcomes) {
                    // Nobody will answer them — a Stop, or a channel that gave up: the calls
                    // do not run. And no run is left to say the turn stopped, so say it here.
                    // Not in a copy that is behind: it is read again, and what is closed here would be written there.
                    if (!this._lost.has(messageId)) this._closeOpenCalls(messageId);
                    if (own.signal.aborted) {
                        this._ports.emitLifecycleEvent('aparte-message-aborted', { messageId });
                    }
                    break;
                }
                const deferral: StreamDeferral = {
                    outcomes,
                    ...(result.suspended.ticket ? { token: result.suspended.ticket } : {}),
                };
                const messages = this._resumeMessages(messageId, baseRequest.messages);
                const { segments, deferredCalls } = this._store.getMessage(messageId) ?? {};
                // It has not left: cut before it does, the calls stand as they stood, at once, for whoever saves them then.
                const putBack = (): void => { this._store.update(messageId, { segments, deferredCalls } as Partial<AparteMessage>); };
                own.signal.addEventListener('abort', putBack, { once: true });
                this._spendPause(messageId, outcomes);
                await this._told(own.signal);
                own.signal.removeEventListener('abort', putBack);
                if (own.signal.aborted) {
                    this._closeOpenCalls(messageId);
                    this._ports.emitLifecycleEvent('aparte-message-aborted', { messageId });
                    break;
                }
                // The pause is answered: the turn runs again, and says so — the other half
                // of `aparte-message-paused`, which nothing used to close.
                this._ports.emitLifecycleEvent('aparte-message-resumed', { messageId });
                result = await this._loop(
                    own, messageId, provider,
                    { ...baseRequest, messages },
                    authConfig, deferral,
                    undefined, opts?.conversationId, opts?.userMessage, false, approvedNow,
                );
            }
            const usage = result.usage;
            const finishReason = result.finishReason;
            if (own.signal.aborted) {
                // A stopped turn is FINISHED, and someone has to say so. The inline
                // loop marks the message completed on its way out; the injected
                // runner returns through `run-aborted` and never emits `run-done`,
                // so nothing did — and the bubble stayed flagged as streaming
                // forever. Caught by the browser suite, which is the only place a
                // stuck flag is visible.
                //
                // Not `done`, though: announcing a normal completion on top of an
                // abort is what a provider that ends quietly used to produce.
                this._closeOpenCalls(messageId);
                this._store.update(messageId, stopped());
            } else {
                this._ports.emitLifecycleEvent('aparte-message-done', { messageId, role: 'assistant', usage, ...(finishReason ? { finishReason } : {}) });
                this._ports.turnDone();
            }
        };
        // The model refused the request as too long, before saying a word: make the history
        // smaller and send the turn once more, into the same reply. Not after the reply has
        // text or a call — the turn would answer twice — and not without a compactor that
        // actually compacted: the error then stands, exactly as it did before there was one.
        // No note is written; the separator that appears above the kept turns says it.
        const resendAfterOverflow = async (error: AparteError): Promise<'resend' | 'stopped' | 'stands'> => {
            if (error.code !== AparteErrorCode.USAGE_CONTEXT_EXCEEDED || !compactor || !opts?.rebuild) return 'stands';
            const segments = this._store.getMessage(messageId)?.segments ?? [];
            if (segments.some((s) => s.type === 'text' || s.type === 'tool_call')) return 'stands';
            try {
                const outcome = await compactor.compact(this._held({
                    ...(chatId ? { targetId: chatId } : {}),
                    force: true,
                    reason: 'overflow' as const,
                    exclude: turnIds(),
                    signal: own.signal,
                }));
                // A Stop while the summary was being written is a stop, not a failure to show.
                if (isStopped()) return 'stopped';
                if (!outcome.ok || outcome.skipped) return 'stands';
                baseRequest = await buildRequest(await opts.rebuild());
            } catch {
                // The compactor never rejects; a `rebuild` or an interceptor that throws is
                // no reason to hide the error the person actually had.
                return 'stands';
            }
            // Back to the waiting state the reply started in: nothing has been said yet.
            this._store.update(messageId, { status: 'pending' });
            return 'resend';
        };
        try {
            for (let attempt = 0; ; attempt++) {
                try {
                    if (attempt === 0 && compactor?.beforeSend && opts?.rebuild) {
                        // The turn is announced (Stop is showing, the reply is waiting) and the
                        // request is built — files inlined — so the estimate is of what would go.
                        // A summary being written is awaited HERE rather than raced: a request
                        // sent beside it would carry the history it is about to replace.
                        let compacted = false;
                        try {
                            compacted = await compactor.beforeSend(this._held({
                                ...(chatId ? { targetId: chatId } : {}),
                                exclude: turnIds(),
                                requestTokens: requestEstimate(),
                                signal: own.signal,
                            }));
                        } catch (failure) {
                            // Not a reason to refuse the send: the request goes out as built.
                            this._ports.warn('[AparteClient] The compactor threw before a send; sending the request as built.', failure);
                        }
                        if (isStopped()) {
                            endStopped();
                            return;
                        }
                        if (compacted) baseRequest = await buildRequest(await opts.rebuild());
                    }
                    // Nothing of a reply that goes on has gone out yet: its estimate stands.
                    if (!opts?.again) this._store.update(messageId, { contextEstimate: recordedEstimate() });
                    await runOnce();
                    return;
                } catch (error: unknown) {
                    // A THIRD abort path, and the one the browser suite caught after the
                    // other two were closed: when the user stops before any event has
                    // arrived, the fetch rejection escapes `transportCall` as an exception.
                    // It never reaches the event stream, so neither the guard around
                    // `reader.read()` nor the one on the `error` event can see it — and
                    // `_fail` would add an error to the reply, turning a deliberate stop
                    // into a rendered failure.
                    if (isStopped()) {
                        endStopped();
                        return;
                    }
                    this._closeOpenCalls(messageId);
                    const aparteError = AparteError.from(error, AparteErrorCode.UNKNOWN_ERROR);
                    // Once per turn: a second overflow means the summary was not enough.
                    const next = attempt === 0 ? await resendAfterOverflow(aparteError) : 'stands';
                    if (next === 'resend') continue;
                    if (next === 'stopped') {
                        endStopped();
                        return;
                    }
                    // A continuation that fails leaves the reply as it was, cut: still offered to
                    // continue, still in the history, with the error said under it.
                    this._fail(messageId, aparteError, opts?.continued ? {
                        status: 'completed',
                        finishReason: opts.continued.finishReason,
                        interrupted: opts.continued.interrupted,
                    } : undefined);
                    return;
                }
            }
        } finally {
            this._turnsInFlight.delete(messageId);
            for (const toolCallId of [...this._claims.keys()]) this._settleClaim(toolCallId);
            this._changed();
            this._agentNames.delete(messageId);
            if (this._store.getMessage(messageId)?.status !== 'error') { this._begun.delete(messageId); this._before.delete(messageId); }
            // Not under a message sent meanwhile: its reply would be written nowhere.
            if (this._lost.delete(messageId)) await this._inTime(this._readAgain(() => [...this._live.keys()].every((other) => other === own)), own.signal).catch(() => { /* the store failed: what is here stays */ });
            if (this._unanswered.delete(messageId)) void this._seeWhoAnswered(messageId);
        }
    }

    /**
     * One run of the loop: its usage, and whether it paused (a server loop). Through a stream
     * runner, the engine's by default, its events written by {@link createReplyWriter}. Builds
     * the runner's dependencies from this session's config / provider / transport. The
     * leading writes (status streaming, prefix segments) happen here; the runner's
     * `run-start` re-asserts `streaming` idempotently. The call sequence this
     * produces is pinned by the `stream-parity` suite's snapshots, recorded while
     * the inline loop it replaced still ran beside it.
     */
    private async _loop(
        own: AbortController,
        messageId: string,
        provider: AparteAIProvider,
        baseRequest: AparteChatRequest,
        authConfig: string | Record<string, string> | undefined,
        // A paused server run's answers, when this call resumes it (see `_turn`).
        deferral?: StreamDeferral,
        files?: readonly File[],
        // The conversation the turn belongs to — on a resume as on the first run.
        conversationId?: string,
        // The person's message the turn answers, as it was sent.
        userMessage?: AparteStreamRunOptions['userMessage'],
        // The request ends on calls a closed page left open.
        again = false,
        // The calls this pause's answers said yes to ({@link approvalKey}).
        allowed?: ReadonlySet<string>,
    ): Promise<AparteRunResult> {
        // The loop is the engine's. `streamRunner` lets a host wrap or replace it
        // (`onHistoryAppend`, a prefix-cache transport…); absent, `runStreamAgent`
        // runs, written by the reply writer. Core used to carry a second copy
        // of this loop inline — five hundred lines "kept in sync" with the engine by
        // hand — and the same tool turn corrupted the history in two different
        // shapes, one per copy, invisible to a parity suite precisely because they
        // differed. One loop, one shape.
        const streamRunner = this._options.streamRunner ?? runStreamAgent;
        // Stopping the action cuts the in-flight vendor request, so a "stop" halts
        // server-side generation rather than only the reading of the stream.
        const signal = own.signal;
        const chatId = this._ports.chatId();
        const turn: AparteTurnContext = {
            ...(conversationId ? { conversationId } : {}),
            messageId,
            ...(chatId ? { targetId: chatId } : {}),
        };
        const write = this._writer(messageId, {
            ...(conversationId ? { conversationId } : {}),
            // A continued reply carries on in its last segment (`_continue`): token for
            // token when the request ends on the reply so far (prefilled), else at a word.
            ...(baseRequest._meta?.continuation
                ? { resumeLast: baseRequest.messages.at(-1)?.role === 'assistant' ? true : 'word' as const }
                : {}),
        });
        // `prefixSegments` (`_meta`) land right after the runner's `run-start` — the
        // flip to `status: 'streaming'` — so they sit on a streaming bubble, in the
        // order the loop always used: status first, then the segments the host seeded.
        // The client used to write the status itself before the runner and let
        // `run-start` repeat it: harmless on the page, but one call the recorded
        // sequence never had, which is how the parity suite caught it.
        const prefixSegments = baseRequest._meta?.['prefixSegments'] as AparteSegment[] | undefined;
        // A server loop that paused says so on its last event; the turn picks it up.
        let suspended: AparteRunResult['suspended'];
        let finishReason: AparteFinishReason | undefined;
        // The one-line text of the last handler that crashed: the run ends on that same
        // error, and it is the tool's, not the model's or the network's (below).
        let toolCrash: string | undefined;
        /** The calls that waited their turn and go on: the disk still says that they have not run ({@link _told}). */
        const goingOn = new Set<string>();
        const emitter: AparteStreamRunEmitter = (event) => {
            // Before the writer, which says the turn paused: whoever saves the conversation
            // then must find the calls a reload has to ask again.
            if (event.type === 'run-suspended' && (event as { agentId?: unknown }).agentId == null) {
                this._keepSubAgentCalls(messageId, event.pending, (event as { ticket?: unknown }).ticket);
            }
            // Said once its rule has spoken (`toolConfigLookup`): saved in between, it would read as a call that ran.
            if (event.type === 'tool-running' && this._store.keeper && !this.modelRunsElsewhere && (event as { agentId?: unknown }).agentId == null) {
                goingOn.add(event.toolCallId);
                return;
            }
            write(event);
            // Kept for the question a pause asks about one of its calls.
            if (event.type === 'agent-start' && event.name) this._agentNames.get(messageId)?.set(event.agentId, event.name);
            // A sub-agent's event is never the run's. Its crash is answered inside its call,
            // and a run-level event carrying an `agentId` (a runner of the app's own) neither
            // ends nor pauses the turn, nor seeds the reply a second time.
            if ((event as { agentId?: unknown }).agentId != null) return;
            if (event.type === 'tool-failed' && !event.read) toolCrash = event.error;
            if (event.type === 'tool-running') goingOn.add(event.toolCallId);
            if (event.type === 'turn-start') this._begun.set(messageId, this._store.getMessage(messageId)?.segments?.length ?? 0);
            // After the writer: the end of the call is on the reply, so that is what is saved.
            if (event.type === 'tool-resolved' || event.type === 'tool-failed' || event.type === 'tool-aborted' || event.type === 'tool-rejected') {
                this._settleClaim(event.toolCallId);
                if (goingOn.has(event.toolCallId)) void this._told();
            }
            if (event.type === 'run-done') finishReason = event.finishReason;
            if (event.type === 'run-suspended') {
                const ticket = (event as { ticket?: unknown }).ticket;
                suspended = { pending: event.pending, ...(typeof ticket === 'string' ? { ticket } : {}) };
            }
            // Once per turn: a resume starts a run too, into a reply that has them already.
            if (event.type === 'run-start' && prefixSegments?.length && !deferral) {
                for (const seg of prefixSegments) this._store.addSegment(messageId, seg);
            }
        };

        // `stop`: a sub-agent's own, which its call can end while the reply goes on.
        const transportCall = (request: AparteChatRequest, stop: AbortSignal = signal): Promise<AsyncIterable<AparteStreamEvent> | string> => tryAgain(async () => {
            // The reply's own next step, and not a sub-agent's: the one before ended, and this one said nothing yet.
            if (stop === signal) this._begun.set(messageId, null);
            const response = await this._config.getTransport().chat(provider, request, authConfig, { providerId: provider.id, signal: stop });
            return typeof response === 'string'
                ? response
                : readableToAsyncIterable(response as ReadableStream<AparteStreamEvent>, stop);
        }, stop, this._options.maxRetries);
        // A server's pause goes on here, with a loop of the page's: what the page's tools gave in `_answerDeferred`,
        // by call. The loop reads a result only for a tool that runs elsewhere, and a server's must not read more
        // (a page could answer for a tool of the server). So the call is handed what it gave, once, and runs nothing.
        const given = new Map(unansweredTail(baseRequest.messages).flatMap(({ id }) => {
            const outcome = deferral?.outcomes?.[id];
            return outcome?.kind === 'result' ? [[id, { ...outcome, toolCallId: id }] as const] : [];
        }));
        // Wrapped, so the INJECTED runner hands a handler the same context core's
        // inline loop did. Without this, `streamRunner: runStreamAgent` would be the
        // one configuration where `ask_user` still silently cancelled — a new
        // parity divergence introduced by fixing the old one.
        const toolLookup = (name: string) => {
            const handler = this._config.getToolHandler(name);
            if (!handler) return undefined;
            const context = {
                config: this._config,
                // The same id a server tool is handed (`createAparteAgentHandler`), so a
                // handler behaves the same whichever loop runs it.
                ...(conversationId ? { conversationId } : {}),
            };
            // The engine's third argument, the run, becomes `context.run`: what a handler
            // opens a sub-agent from.
            return (call: AparteToolCall, sig: AbortSignal, run?: AparteToolRun) => {
                const gave = given.get(call.id);
                if (gave) {
                    given.delete(call.id);
                    return Promise.resolve(gave);
                }
                asksThrough(sig, this.waits);
                return handler(call, sig, this._held({ ...context, ...(run ? { run } : {}) }));
            };
        };
        // The gate is decided per CALL, from the arguments, by the same ruling the
        // channel below answers with — read live, not snapshotted, so a policy
        // installed mid-turn governs the gate and the answer alike. With no policy
        // registered `ruleOnToolCall` is exactly the tool's own flag. `'ask'` pauses
        // and is announced; `'deny'` refuses without announcing a pause nobody will
        // answer; `false` runs.
        //
        // A host that injected its own resolver owns the whole decision, so the policy
        // must not decide the gate either — an `allow` would skip that resolver.
        const hostOwnsDecision = Boolean(this._options.approvalResolver);
        // The gate rules once per call, and the channel answers with that same ruling: a lookup
        // asked twice can answer twice differently (the page navigated, a cache expired), and
        // the second answer used to decide, so a call the first one refused could run. Kept
        // with the call's input, the very object the channel is handed for that call.
        const ruled = new Map<string, { input: unknown; ruling: AparteApprovalRuling | Promise<AparteApprovalRuling>; yeses?: number }>();
        const toolConfigLookup = (name: string) => {
            const tool = this._config.getTools().find(t => t.name === name);
            if (!tool) return undefined;
            const config = {
                maxTurns: tool.maxTurns,
                parallel: tool.parallel,
                timeoutMs: tool.timeoutMs,
                // A call a closed page left open is asked about again, whatever a rule or the tool says
                // today: running it, for the first or the second time, is the person's word. Only a
                // rule that refuses it now comes first.
                needsApproval: hostOwnsDecision
                    ? (this._reopened.size > 0 ? (call: AparteToolCall) => this._reopened.has(call.id) || (tool.needsApproval ?? false) : tool.needsApproval)
                    : (call: AparteToolCall) => {
                        // A policy that rules asynchronously hands a promise on: the loop waits for it,
                        // holding the calls after this one. A synchronous one stays synchronous.
                        const today = this._config.ruleOnToolCallNow(call, turn, this._policy);
                        // Any other of a saved reply is asked about too, unless nothing gates its tool.
                        const again = this._reopened.has(call.id), behind = this._behind.has(call.id);
                        const known: { input: unknown; ruling: AparteApprovalRuling | Promise<AparteApprovalRuling>; yeses?: number } = { input: call.input, ruling: today, yeses: this._yeses };
                        const asked = (r: AparteApprovalRuling): AparteApprovalRuling => {
                            if (r.verdict !== 'allow' || (!again && r.ungated)) return r;
                            // The rule allowed it already: no yes to another call answers for this one.
                            delete known.yeses;
                            return { verdict: 'ask' };
                        };
                        const ruling = known.ruling = !again && !behind ? today : today instanceof Promise ? today.then(asked) : asked(today);
                        ruled.set(call.id, known);
                        const gate = (r: AparteApprovalRuling) => (r.verdict === 'allow' ? false : r.verdict);
                        return ruling instanceof Promise ? ruling.then(gate) : gate(ruling);
                    },
            };
            const gate = config.needsApproval;
            // Answers go by id. One that said yes to another call is no yes to this one, which nobody was shown.
            if (deferral) config.needsApproval = (call) => {
                const answer = deferral.outcomes?.[call.id];
                if (answer?.kind === 'decision' && answer.approved && !allowed?.has(approvalKey(call, undefined))) {
                    ruled.set(call.id, { input: call.input, ruling: { verdict: 'deny', reason: 'Another call was answered under the id of this one, so it was not run.' } });
                    return 'deny';
                }
                const gated = typeof gate === 'function' ? gate(call) : gate ?? false;
                return gated === true ? 'ask' : gated;
            };
            const { needsApproval } = config;
            // One that ran already was gated before it did.
            const rule = (call: AparteToolCall) => (given.has(call.id) ? false : typeof needsApproval === 'function' ? needsApproval(call) : needsApproval ?? false);
            if (!this._store.keeper) return given.size > 0 ? { ...config, needsApproval: rule } : config;
            // One that waited its turn says on the disk that it leaves, before the loop counts its time.
            return {
                ...config,
                needsApproval: (call: AparteToolCall) => {
                    const ruling = rule(call);
                    if (!goingOn.has(call.id)) return ruling;
                    // Its row says that it waits its turn until it is known that it leaves, or that a person is asked.
                    const goes = <T,>(ruled: T): T | Promise<T> => {
                        if (!this.modelRunsElsewhere) write({ type: 'tool-running', toolCallId: call.id });
                        if (ruled) return ruled;
                        // Until it is written it has not left: cut before, its row waits its turn again, at once.
                        const putBack = (): void => { if (!this.modelRunsElsewhere) this._store.updateSegment(messageId, rowIdOf(this._store.getMessage(messageId)?.segments, call.id), { queued: true } as Partial<AparteSegment>); };
                        signal.addEventListener('abort', putBack, { once: true });
                        return this._told(signal).then(() => { signal.removeEventListener('abort', putBack); return ruled; });
                    };
                    return ruling instanceof Promise ? ruling.then(goes) : goes(ruling);
                },
            };
        };
        // The SAME channel the inline loop had. It used to be the `document` listener
        // while the inline loop asked at the composer — two loops asking two different
        // ways, which the parity suite cannot see because it supplies its own resolver
        // to both sides.
        //
        // A host's own resolver decides everything and sees no policy: it already
        // chose to own the decision. The default channel consults the policy first — a
        // `deny` refuses with the policy's own reason, never "the user rejected this".
        const approvalResolver = this._approvalResolverFor(turn, false, ruled);

        /*
         * A handler's crash ends the run on the handler's own error. Classified like a
         * transport's, a weather tool's `TypeError: Failed to fetch` read "the assistant
         * can't be reached" and an SDK's `{ status: 401 }` blamed the model provider's
         * key — while the assistant had answered, and the row above said the tool failed.
         * It is labelled for what it is: a failure the reader cannot fix by retrying the
         * connection, its message kept for the console.
         */
        const asToolCrash = (error: unknown): unknown => {
            if (toolCrash === undefined || isAparteError(error)) return error;
            const text = error instanceof Error ? (error.message || error.name) : typeof error === 'string' ? error : String(error);
            return text === toolCrash ? new AparteError(text, AparteErrorCode.UNKNOWN_ERROR, undefined, error) : error;
        };
        const usage = await streamRunner({
            messageId,
            ...(provider.id ? { providerId: provider.id } : {}),
            ...(deferral ? { deferral } : {}),
            ...(again ? { answers: {} } : {}),
            ...(files && files.length > 0 ? { files } : {}),
            ...(conversationId ? { conversationId } : {}),
            ...(userMessage ? { userMessage } : {}),
            baseRequest,
            transportCall,
            toolLookup,
            toolConfigLookup,
            approvalResolver,
            emitter,
            signal,
            maxTurns: this._options.maxTurns,
            // Forwarded, because the option's own JSDoc promises it means one thing
            // whichever loop runs — and the fix that introduced it only wired the
            // inline path, so setting it was silently ignored here. Exactly the
            // asymmetry the option was added to remove.
            toolTimeoutMs: this._options.toolTimeoutMs,
            onToolError: (error: unknown, call: AparteToolCall) => this._sayToolError(error, call),
            ...(this._options.parallelTools !== undefined ? { parallelTools: this._options.parallelTools } : {}),
            // The id conventions the loop always had: prefixed artifact ids, but a
            // BARE uuid for the synthetic tool (the writer renders `tool-<id>`).
            idGen: (prefix) => (prefix === 'synthetic-tool' ? uuid() : `${prefix}-${uuid()}`),
        }).catch((error: unknown) => {
            // A run that fails ends its text too: what the parser holds (the end of an open
            // fence, a lone backtick) is handed over before the error is shown. The runner
            // flushes on the way out of a call it finished, never past a thrown error, so a
            // reply cut by a mid-stream error lost its last characters, or all of it when it
            // ended on inline code.
            write({ type: 'text-flush' });
            throw asToolCrash(error);
        });
        return {
            usage: usage ?? undefined,
            ...(finishReason ? { finishReason } : {}),
            ...(suspended ? { suspended } : {}),
        };
    }

    /** What the model reads of a handler that threw; the developer reads why. `undefined`: the app ends the reply on it. */
    private _sayToolError(error: unknown, call: AparteToolCall): string | undefined {
        this._ports.warn(`[aparte] The tool "${call.name}" failed:`, error);
        const { onToolError } = this._options;
        try {
            if (onToolError) return onToolError(error, call);
        } catch (thrown: unknown) {
            this._ports.warn('[aparte] onToolError threw:', thrown);
        }
        return `The tool failed: ${error instanceof Error ? error.message || error.name : String(error)}`;
    }

    /**
     * The approval channel a run asks through — and the one a paused server run's calls
     * are answered through, so the page asks the same way whichever loop paused.
     *
     * `gatedElsewhere`: a server already decided this call needs a person. The page's
     * policy may still answer it when it has an opinion (`auto` mode allows, a plan
     * refuses), but with none the person is asked. `ruleOnToolCall`'s own fallback —
     * the tool's `needsApproval` — reads a tool the page does not have, and said
     * "allow": the page approved, silently, what the server wanted a person to decide.
     *
     * `theirs`: a rule that allows does not answer for the person.
     */
    private _approvalResolverFor(
        turn: AparteTurnContext,
        gatedElsewhere = false,
        ruled?: Map<string, { input: unknown; ruling: AparteApprovalRuling | Promise<AparteApprovalRuling>; yeses?: number }>,
        theirs = false,
    ): StreamApprovalResolver {
        // The host's own resolver is told the turn; the loop that calls it knows none.
        const host = this._options.approvalResolver;
        if (host) {
            return async (call, sig) => {
                if (this._reopened.has(call.id)) return this._ask(call, sig, turn);
                const decision = await host(call, sig, turn);
                // Said yes in two pages at once, it still runs in one.
                if (decision?.approved && !await this._take(call, turn.messageId ?? '', true, sig)) throw new WaitAbortError('elsewhere');
                return decision;
            };
        }
        return (async (call: Parameters<StreamApprovalResolver>[0], sig: AbortSignal) => {
                // The gate's own ruling of this call, when it made one: never a second lookup.
                const known = ruled?.get(call.id);
                const gateRuled = known !== undefined && known.input === call.input;
                if (gateRuled) ruled!.delete(call.id);
                const ruling: AparteApprovalRuling = gatedElsewhere
                    ? ((await ruledUntil(Promise.resolve(this._policy?.(call, this._config.getTools().find((t) => t.name === call.name), turn)).catch(() => undefined), sig)) ?? { verdict: 'ask' })
                    : await ruledUntil(gateRuled ? known.ruling : this._config.ruleOnToolCallNow(call, turn, this._policy), sig);
                if (ruling.verdict === 'allow') return theirs ? this._ask(call, sig, turn) : { approved: true };
                if (ruling.verdict === 'deny') {
                    // Truthiness, not `??`: an empty reason would otherwise be the whole
                    // `tool` message, or fall through to "the user rejected this" downstream.
                    return { approved: false, reason: ruling.reason?.trim() || 'Tool execution was refused by the approval policy.', by: 'policy' };
                }
                // It waited its turn behind another call, and the person said yes to more than that one: it may
                // be covered by now. Never one a closed page left open, which is theirs to answer.
                if (gateRuled && known.yeses !== undefined && known.yeses !== this._yeses && !this._reopened.has(call.id)
                    && (await ruledUntil(this._config.ruleOnToolCallNow(call, turn, this._policy), sig)).verdict === 'allow') return { approved: true };
                return this._ask(call, sig, turn, ruling);
            });
    }

    /** By reply: those to the same question that a Retry asked again, one after the other, before it. */
    private readonly _before = new Map<string, readonly AparteMessage[]>();
    /** By reply: where the step being written began in its segments. `null`: the last one ended, and none began since. */
    private readonly _begun = new Map<string, number | null>();
    /** How many times a person said yes to more than one call. */
    private _yeses = 0;
    /** By call: those a closed page left open, asked about again here. */
    private readonly _reopened = new Map<string, LeftOpenCall>();
    /** By call: the others a saved reply left open. See {@link _askAbout}. */
    private readonly _behind = new Set<string>();
    /** A right asked of the store. `null`: another page has it. `undefined`: the store failed, or kept silent; the right it gives later is given back. */
    private async _right(asked: Promise<(() => void) | null>, signal: AbortSignal): Promise<(() => void) | null | undefined> {
        const given = await this._inTime(asked, signal).catch(() => undefined);
        if (given === undefined) void asked.then((late) => late?.(), () => { /* it failed: nothing to give back */ });
        return given;
    }
    /** By call: what was taken to act on it, given back once its end is written. */
    private readonly _claims = new Map<string, () => void>();
    /** The calls this page is taking, while the store has not answered. */
    private readonly _taking = new Set<string>();
    /** The store kept silent too long, and has not answered since: nobody waits for it a second time. */
    private _silent = false;
    /** `run`, or nothing once the store has kept silent too long, or the person stopped waiting for it. */
    private _inTime<T>(run: Promise<T>, signal?: AbortSignal): Promise<T | undefined> {
        return new Promise((resolve, reject) => {
            const over = (): void => { clearTimeout(timer); signal?.removeEventListener('abort', giveUp); };
            const giveUp = (): void => { over(); resolve(undefined); };
            const timer = setTimeout(() => { this._silent = true; giveUp(); }, STORE_SILENCE_MS);
            signal?.addEventListener('abort', giveUp, { once: true });
            run.then((value) => { this._silent = false; over(); resolve(value); }, (error: unknown) => { this._silent = false; over(); reject(error); });
            if (this._silent || signal?.aborted) giveUp();
        });
    }
    /** Replies whose question another page answered: this copy is behind, and says no more. */
    private readonly _lost = new Set<string>();
    /** Replies that ended on a question nobody answered here: another page may have. */
    private readonly _unanswered = new Set<string>();
    /** What another page wrote was read, and not shown: a reply was being written. It is shown once none is. */
    private _unseen = false;
    /** Read the conversation again and show it, if `free` still says so once it is read. */
    private async _readAgain(free: () => boolean): Promise<void> {
        const { keeper } = this._store;
        if (!keeper) return;
        this._unseen = !await keeper.reload(free);
    }
    private async _seeWhoAnswered(messageId: string): Promise<void> {
        const { keeper } = this._store;
        try {
            await keeper?.save();
            // Its tool ran there, and its reply went on: this chat says "stopped" over it. Not under a reply being written.
            if (!keeper?.overtaken(messageId)) return;
            if (this.busy) this._unseen = true;
            else await this._readAgain(() => !this.busy);
        } catch { /* the keeper says it */ }
    }

    /**
     * A call waits for the person: on the list, which a panel shows and anyone may answer. A yes
     * counts once this page has the right to act on the call and the disk says it was given: a page
     * closed from there on asks again, it never runs the tool a second time on its own.
     */
    private async _ask(call: Parameters<StreamApprovalResolver>[0], signal: AbortSignal, turn: AparteTurnContext, ruling?: AparteApprovalRuling): Promise<Awaited<ReturnType<StreamApprovalResolver>>> {
        const { id, name, input, agent } = call;
        const scopes = ruling?.scopes ?? [];
        const messageId = turn.messageId ?? '';
        const again = this._reopened.get(id);
        const { keeper } = this._store;
        // On the disk while it waits: another page, or this one opened again, finds the question.
        if (!again) void keeper?.save().catch(() => { /* the keeper says it */ });
        let answer: AparteWaitingAnswer;
        try {
            answer = await this.waits.open({
                kind: 'approval', id, messageId, name, input, ...(agent ? { agent } : {}),
                origin: again ? 'saved' : 'live',
                ...(again?.state === 'may-have-run' ? { mayHaveRun: true as const } : {}),
                ...(scopes.length ? { scopes } : {}),
            }, { signal, request: turn, claim: (given) => this._take(call, messageId, given.action === 'accept', signal) });
        } catch (error: unknown) {
            const { reason } = error as { reason?: unknown };
            if (reason === 'aborted' && keeper) this._unanswered.add(messageId);
            // Asked before in another page, and nobody here can answer: the disk keeps the question.
            if (reason === 'nobody' && again) this._isLost(messageId);
            else if (reason === 'nobody') {
                this._ports.warn(
                    `[aparte] "${name}" needs an approval and nobody can be asked, so the call is stopped. `
                    + 'Answer what the session waits for, or set an approvalResolver.',
                );
            }
            throw error;
        }
        if (answer.action === 'decline') {
            const instruction = answer.reason?.trim();
            return {
                approved: false, by: 'person', ...(instruction ? { instruction } : {}),
                // Refused a second time, it is no call that never ran.
                ...(again?.state === 'may-have-run' ? { reason: instruction ? `${NOT_AGAIN_TOOL_TEXT} They said: ${instruction}` : NOT_AGAIN_TOOL_TEXT } : {}),
            };
        }
        const { scope } = answer, payload = answer.content && typeof answer.content === 'object' ? answer.content : undefined;
        // What was offered was for the call as asked: one the person changed is allowed alone, as is one with a scope nobody offered.
        if (scope !== undefined && scopes.some((s) => s.id === scope) && !(payload && Object.keys(payload).length)) {
            const lost = (error: unknown): void => this._ports.warn(`[aparte] The approval policy failed to keep the yes given to "${name}": it may be asked again.`, error);
            this._yeses++;
            // Not waited for: a store that hangs does not hold the call the person allowed.
            try { void Promise.resolve(ruling?.granted?.(scope)).catch(lost); } catch (error) { lost(error); }
        }
        return { approved: true, ...(payload ? { payload } : {}) };
    }

    private _isLost(messageId: string): void {
        this._store.keeper?.lost();
        this._lost.add(messageId);
    }

    /**
     * The right to act on a call the person answered, and their yes on the disk before the tool
     * runs. `false`: another page was first, and this copy is behind.
     */
    private async _take({ id, name, agent }: Parameters<StreamApprovalResolver>[0], messageId: string, allow: boolean, signal: AbortSignal): Promise<boolean> {
        const { keeper } = this._store;
        if (!keeper) return true;
        if (agent) {
            const call = { toolCallId: id, agentId: agent.id };
            // A sub-agent of this page: its question lives here alone. Under a server's pause the reply holds it, every
            // page that shows the reply asks, and the server's ticket is good twice.
            if (!this._standing(messageId, call as StreamDeferredCall)) return true;
            const release = await this._right(keeper.reserve(messageId, call), signal);
            if (release === null) { this._isLost(messageId); return false; }
            if (release) this._claims.set(`${agent.id}:${id}`, release);
            return true;
        }
        // The store does not answer: the person did, and the chat goes on as with none at all.
        const refused = (error: unknown): void => this._ports.warn(`[aparte] The answer about "${name}" could not be written; a reload may ask again.`, error);
        const mayHaveRun = this._reopened.get(id)?.state === 'may-have-run';
        const own = [...this._live.keys()].at(-1);
        let given = false;
        this._taking.add(id);
        const claimed = async (): Promise<boolean> => {
            const release = await keeper.claim(messageId, id, { mayHaveRun, allow, refused }).finally(() => { this._taking.delete(id); });
            if (!release) return false;
            // Too late to be of use: gone on without the store.
            if (given) { release(); return true; }
            this._claims.set(id, release);
            // A server's call keeps its ticket until the resume leaves.
            const row = this._rowOf(messageId, id);
            if (!signal.aborted && allow && row && !row.deferred) {
                // What it had written before a reload was another run's.
                this._store.updateSegment(messageId, row.id, { status: 'pending', approved: true, result: undefined } as Partial<AparteSegment>);
                await keeper.save();
            }
            // Stopped meanwhile: it has not run, and a yes left on it would say that it may have.
            // The chat may show another conversation by now, or none: the store has the yes all the same.
            if (signal.aborted && !given && allow && !mayHaveRun && !row?.deferred) {
                if (row) this._store.updateSegment(messageId, row.id, { approved: undefined, mayHaveRun: undefined } as unknown as Partial<AparteSegment>);
                // Cut by the page, nobody gave it up: it is a question again, for whoever opens the conversation.
                await keeper.takeBack(messageId, id, own !== undefined && this._left.has(own)).catch(refused);
            }
            if (signal.aborted) {
                this._claims.delete(id);
                release();
            }
            return true;
        };
        try {
            const mine = await this._inTime(claimed());
            if (mine === undefined) throw new Error('the store did not answer');
            // Heard once the reply was stopped: nothing of it is left to end, and what is written since is saved.
            if (!mine && signal.aborted) void this._seeWhoAnswered(messageId);
            else if (!mine) this._isLost(messageId);
            return mine;
        } catch (error) {
            refused(error);
            return true;
        } finally {
            given = true;
        }
    }

    private _rowOf(messageId: string, toolCallId: string): AparteToolCallSegment | undefined {
        return this._store.getMessage(messageId)?.segments
            ?.find((s): s is AparteToolCallSegment => s.type === 'tool_call' && (s as AparteToolCallSegment).toolCall?.id === toolCallId);
    }

    /** A call is over: its end is written, then others may act on it. */
    private _settleClaim(toolCallId: string): void {
        this._reopened.delete(toolCallId);
        const release = this._claims.get(toolCallId);
        if (!release) return;
        this._claims.delete(toolCallId);
        void (this._store.keeper?.save() ?? Promise.resolve()).catch(() => { /* the keeper says it */ }).then(release);
    }

    /**
     * The answers a paused server run waits for, asked HERE because only the page can: an
     * approval through the same channel a run in the page uses (the panel, the policy, a
     * host's own resolver), a browser tool through the handler `registerTool` gave it.
     * A `queued` call needs nothing — the server runs it on resume. `undefined` when
     * nobody answered — the turn was stopped, or the channel gave up — and there is no
     * resume. A channel that CRASHES fails the turn, as it does for a run in the page.
     *
     * `person.asked`: this turn goes on from the disk. Opening a conversation, however old, runs nothing the
     * person has not agreed to: they are asked, even where the rule of today allows, and about each of these
     * calls, since a yes to `ls` is not one to the `rm` that waited beside it. `person.yes` tells the turn that
     * they agreed to one, and the rule answers again from the next pause. An app's own resolver decides as it
     * does in a live run, and a tool nothing gates goes on.
     */
    private async _answerDeferred(
        turn: AparteTurnContext,
        pending: StreamDeferredCall[],
        signal: AbortSignal,
        rowEvents?: AparteStreamRunEmitter,
        approvedBefore: ReadonlySet<string> = new Set(),
        approvedNow: Set<string> = new Set(),
        person: { readonly asked: boolean; yes: boolean } = { asked: false, yes: false },
    ): Promise<Record<string, StreamDeferredOutcome> | undefined> {
        const outcomes: Record<string, StreamDeferredOutcome> = {};
        const settled = new Set<StreamDeferredCall>();
        const { messageId } = turn;
        const resolver = (p: StreamDeferredCall): StreamApprovalResolver => this._approvalResolverFor(turn, true, undefined, person.asked || this._behind.has(p.toolCallId));
        // A tool of the page that ran already, here or in a page that closed since: the server is handed what
        // it gave, or that nobody saw it end. Never a second run nobody asked for, nor "not run".
        const ranBefore = (p: StreamDeferredCall): Extract<StreamDeferredOutcome, { kind: 'result' }> | undefined => {
            const stood = p.reason === 'external' ? this._standing(messageId, p) : undefined;
            if (stood?.outcome) return { kind: 'result', ...stood.outcome };
            return stood?.begun ? { kind: 'result', content: INTERRUPTED_TOOL_TEXT, isError: true } : undefined;
        };
        // A refusal ends the pause's later calls, as it ends the turn's in the page's own
        // loop: nobody is asked about them and none of them runs — but each is ANSWERED, as
        // not run. Left without an answer, a server pauses on it again and an AG-UI agent
        // hands its model a call nothing answers, which providers reject. A failure ends them
        // too, those of the same agent: what they do may count on it.
        const endTheRest = (after: number, by: 'earlier-refusal' | 'earlier-failure'): void => {
            for (const rest of pending.slice(after + 1)) {
                if (by === 'earlier-failure' && rest.agentId !== pending[after]!.agentId) continue;
                settled.add(rest);
                outcomes[rest.toolCallId] = ranBefore(rest) ?? { kind: 'decision', approved: false, reason: toolRefusal({ by }).reason, by };
            }
        };
        for (const [index, p] of pending.entries()) {
            if (signal.aborted) break;
            if (settled.has(p)) continue;
            const twins = pending.filter((other) => other !== p && other.toolCallId === p.toolCallId);
            for (const twin of twins) settled.add(twin);
            // The same one, said twice, is asked about once. Two calls under one id (two sub-agents that number theirs
            // alike) have one answer between them: neither runs, rather than one on the yes given to the other.
            const said = (call: StreamDeferredCall): string => JSON.stringify([call.name, call.input, call.agentId, call.reason]);
            if (twins.some((twin) => said(twin) !== said(p))) {
                this._ports.warn(`[aparte] Two calls wait under the id "${p.toolCallId}": no answer can tell them apart, so neither was run.`);
                outcomes[p.toolCallId] = { kind: 'decision', approved: false, reason: 'Two calls share this id, so neither was run.' };
                continue;
            }
            const call = { id: p.toolCallId, name: p.name, input: (p.input ?? {}) as Record<string, unknown> };
            // A sub-agent's call is asked about as its: by name, when its `agent-start` gave one.
            const agentName = p.agentId === undefined ? undefined : this._agentNames.get(messageId)?.get(p.agentId);
            const asked = p.agentId === undefined ? call : { ...call, agent: { id: p.agentId, ...(agentName ? { name: agentName } : {}) } };
            if (p.reason === 'approval') {
                let decision: Awaited<ReturnType<StreamApprovalResolver>> | undefined;
                try {
                    decision = await resolver(p)(asked, signal);
                } catch (error: unknown) {
                    // Resuming without the answer only paused the same call again. The
                    // turn's error exit closes the calls.
                    if (!signal.aborted && (error as { name?: string } | undefined)?.name !== 'AbortError') throw error;
                }
                if (!decision || signal.aborted) return undefined;
                outcomes[p.toolCallId] = { kind: 'decision', ...decision };
                if (decision.approved) { person.yes = true; approvedNow.add(approvalKey(call, p.agentId)); }
                else { endTheRest(index, 'earlier-refusal'); break; }
            } else if (p.reason === 'external') {
                const tool = this._config.getTools().find((t) => t.name === p.name);
                const already = ranBefore(p);
                if (already) {
                    outcomes[p.toolCallId] = already;
                    if (already.isError && !tool?.parallel) endTheRest(index, 'earlier-failure');
                    continue;
                }
                // The page's gate first, the one its own loop applies: a browser tool asked
                // for by a server or an AG-UI agent used to run without its `needsApproval`
                // or the approval policy ever being consulted.
                let gate: Awaited<ReturnType<StreamApprovalResolver>> | null | undefined = null;
                const key = approvalKey(call, p.agentId);
                if (!approvedBefore.has(key) && !approvedNow.has(key)) {
                    try {
                        gate = await this._gateBrowserTool(asked, signal, turn, rowEvents, person.asked || this._behind.has(p.toolCallId));
                        if (gate?.approved) person.yes = true;
                    } catch (error: unknown) {
                        if (!signal.aborted && (error as { name?: string } | undefined)?.name !== 'AbortError') throw error;
                        gate = undefined;
                    }
                }
                if (gate === undefined || signal.aborted) return undefined;
                if (gate && !gate.approved) {
                    outcomes[p.toolCallId] = { kind: 'decision', ...gate };
                    endTheRest(index, 'earlier-refusal');
                    break;
                }
                // An approval may carry a payload, merged into the input as the page's own
                // loop merges it.
                const payload = gate?.payload;
                const ran = payload && typeof payload === 'object' && !Array.isArray(payload)
                    ? { ...call, input: { ...call.input, ...(payload as Record<string, unknown>) } }
                    : call;
                const handler = this._config.getToolHandler(p.name);
                /** How its row ends when nothing more will: its handler had begun, so it may have acted. */
                const endRow = (end: Partial<AparteToolCallSegment>): void => {
                    if (p.agentId !== undefined) return;
                    this._store.updateSegment(messageId, rowIdOf(this._store.getMessage(messageId)?.segments, p.toolCallId), { ...end, deferred: undefined } as Partial<AparteSegment>);
                };
                if (!handler) {
                    this._ports.warn(`[aparte] A server asked for "${p.name}", and no browser handler is registered for it.`);
                    outcomes[p.toolCallId] = { kind: 'result', content: noToolText(p.name), isError: true };
                    endTheRest(index, 'earlier-failure');
                    continue;
                }
                /** What it gave, on the disk while the other calls wait. */
                const gave = (content: string, isError: boolean, structuredContent?: unknown): void => {
                    const outcome = { content, ...(structuredContent !== undefined ? { structuredContent } : {}), ...(isError ? { isError: true as const } : {}) };
                    outcomes[p.toolCallId] = { kind: 'result', ...outcome };
                    if (!signal.aborted) {
                        this._stand(messageId, p, { outcome });
                        void this._told();
                    }
                    if (isError && !tool?.parallel) endTheRest(index, 'earlier-failure');
                };
                if (!await this._leaves(messageId, p, signal)) {
                    this._isLost(messageId);
                    return undefined;
                }
                if (signal.aborted) {
                    this._stand(messageId, p, {});
                    return undefined;
                }
                // While it asks the person something it waits, and has not acted: opened again, it asks again.
                const heard = this.waits.subscribe(() => {
                    if (signal.aborted) return;
                    this._stand(messageId, p, this.waits.list.length > 0 ? {} : { begun: true });
                    void this._told();
                });
                try {
                    // No `run`: the run that asked is the server's, and it is over. A handler
                    // that opens a sub-agent here gets `runSubAgent`'s clear error. The
                    // conversation, though, is this turn's, as for a tool the page's loop runs.
                    // One call of the tool, bounded as the page's own loop bounds one: past its
                    // time it is abandoned, and the turn ends (it does not resume on a failure
                    // that would invite the model to try again).
                    const bound = tool?.timeoutMs
                        ?? this._options.toolTimeoutMs ?? DEFAULT_TOOL_TIMEOUT_MS;
                    const ranWithin = await withinToolBound((callSignal) => (asksThrough(callSignal, this.waits), handler)(ran, callSignal, this._held({
                        config: this._config,
                        ...(turn.conversationId ? { conversationId: turn.conversationId } : {}),
                    })), signal, bound);
                    if (ranWithin === 'timeout') {
                        endRow({ status: 'aborted', abortCause: 'timeout', mayHaveRun: true });
                        return undefined;
                    }
                    if (ranWithin !== 'stopped') {
                        const { content, isError, structuredContent } = ranWithin.value;
                        gave(content, Boolean(isError), structuredContent);
                    }
                } catch (error: unknown) {
                    if (!signal.aborted) {
                        const said = this._sayToolError(error, call);
                        const text = error instanceof Error ? error.message || error.name : String(error);
                        // The app ends the reply on it, as in the page's own loop.
                        if (said === undefined) {
                            endRow({ status: 'failed', result: text });
                            throw isAparteError(error) ? error : new AparteError(text, AparteErrorCode.UNKNOWN_ERROR, undefined, error);
                        }
                        gave(said, true);
                    }
                } finally {
                    heard();
                }
                if (signal.aborted) endRow({ status: 'aborted', abortCause: 'stopped', mayHaveRun: true });
            }
        }
        return signal.aborted ? undefined : outcomes;
    }

    /**
     * A tool of the page leaves: taken for this page, when several show the pause, and said on the disk.
     * `false`: another page has it. This page has it already when it asked for a yes; a store that fails,
     * or keeps silent, keeps nobody away.
     */
    private async _leaves(messageId: string, p: StreamDeferredCall, signal: AbortSignal): Promise<boolean> {
        const { keeper } = this._store;
        const key = p.agentId === undefined ? p.toolCallId : `${p.agentId}:${p.toolCallId}`;
        let gone = false;
        const taken = async (): Promise<boolean> => {
            if (keeper && !this._claims.has(key) && !this._taking.has(key)) {
                this._taking.add(key);
                const release = await keeper.reserve(messageId, p).catch(() => () => { /* nothing to give back */ }).finally(() => { this._taking.delete(key); });
                if (!release) return false;
                // Too late to be of use: gone on without the store, or stopped.
                if (gone || signal.aborted) { release(); return true; }
                this._claims.set(key, release);
            }
            this._stand(messageId, p, { begun: true });
            await keeper?.save();
            return true;
        };
        // Until it is written the tool has not begun: cut before, it says so at once, for whoever saves the reply then.
        const putBack = (): void => this._stand(messageId, p, {});
        signal.addEventListener('abort', putBack, { once: true });
        const mine = await this._inTime(taken(), signal).catch(() => true);
        signal.removeEventListener('abort', putBack);
        gone = true;
        if (mine === false) return false;
        if (!signal.aborted) this._stand(messageId, p, { begun: true });
        return true;
    }
    /** How far a tool of the page went, under a pause: on its row, or on the reply for a sub-agent's call, which has none. */
    private _standing(messageId: string, { toolCallId, agentId }: StreamDeferredCall): Pick<AparteDeferredCall, 'begun' | 'outcome'> | undefined {
        return agentId === undefined ? this._rowOf(messageId, toolCallId)?.deferred
            : this._store.getMessage(messageId)?.deferredCalls?.find((c) => c.toolCallId === toolCallId && c.agentId === agentId);
    }
    private _stand(messageId: string, { toolCallId, agentId }: StreamDeferredCall, as: Pick<AparteDeferredCall, 'begun' | 'outcome'>): void {
        const stands = <T extends object>(before: T): T => ({ ...before, begun: undefined, outcome: undefined, ...as });
        const row = this._rowOf(messageId, toolCallId);
        if (agentId !== undefined) {
            this._store.update(messageId, { deferredCalls: this._store.getMessage(messageId)?.deferredCalls?.map((c) => (c.toolCallId === toolCallId && c.agentId === agentId ? stands(c) : c)) });
        } else if (row?.deferred) {
            this._store.updateSegment(messageId, row.id, { deferred: stands(row.deferred) } as Partial<AparteSegment>);
        }
    }
    /**
     * One rule for every call the disk says has not run: it says there that it leaves before it leaves,
     * and what it gave as soon as it has ended. A page that dies in between is opened again on what is
     * there, and runs again whatever reads as not run. A call the person allowed says it in {@link _take};
     * one that waited behind it, in the loop; a tool of the page under a server's pause, in {@link _stand};
     * a server's own, when the pause is spent.
     *
     * Settled once the disk has it, or the store kept silent too long: it holds nobody back for good.
     */
    private async _told(signal?: AbortSignal): Promise<void> {
        await this._inTime(this._store.keeper?.save() ?? Promise.resolve(), signal).catch(() => { /* the keeper says it */ });
    }

    /**
     * Whether a browser tool a paused run asked for may run, decided as a run in the page
     * decides it. With a host `approvalResolver`, the tool's own `needsApproval` says whether
     * to ask and the resolver answers; without one, the approval policy and `needsApproval`
     * rule (`ruleOnToolCall`) and the default channel asks. `null` when nothing gates the
     * call, the decision when something did, `undefined` when nobody answered. `theirs`: asked
     * even where the rule allows, unless it says that nothing would ever stop this call (`ungated`).
     */
    private async _gateBrowserTool(
        call: AparteToolCall & Pick<Parameters<StreamApprovalResolver>[0], 'agent'>,
        signal: AbortSignal,
        turn: AparteTurnContext,
        rowEvents?: AparteStreamRunEmitter,
        theirs = false,
    ): Promise<Awaited<ReturnType<StreamApprovalResolver>> | null | undefined> {
        // Ruled once: the channel below answers with this ruling, never a second lookup.
        const today = this._options.approvalResolver ? undefined : await ruledUntil(this._config.ruleOnToolCallNow(call, turn, this._policy), signal);
        const ruled = theirs && today?.verdict === 'allow' && !today.ungated ? { verdict: 'ask' as const } : today;
        const ruling = ruled
            ? ruled.verdict
            : (this._config.getTools().find((t) => t.name === call.name)?.needsApproval ? 'ask' : 'allow');
        if (ruling === 'allow') return null;
        // Someone is about to be asked: the row says so, and `aparte-tool-approval-request`
        // fires, as for a call gated in the page's own loop. A `deny` is decided already.
        // A sub-agent's call says so: its row is not the reply's, and whoever draws it hears this.
        if (ruling === 'ask') {
            rowEvents?.({
                type: 'tool-awaiting-approval', toolCallId: call.id, name: call.name, input: call.input,
                ...(call.agent ? { agentId: call.agent.id } : {}),
            });
        }
        const known = ruled ? new Map([[call.id, { input: call.input as unknown, ruling: ruled }]]) : undefined;
        const decision = (await this._approvalResolverFor(turn, false, known)(call, signal)) ?? undefined;
        // Back to running, and still PAUSED: the resume hands this call back open for its
        // result to answer. The reply's own call not through `rowEvents` — that writer never
        // saw the call start, so it takes any settle for the end of the pause and drops
        // `deferred`, and the history then answered the call "stopped before it ran".
        // A sub-agent's call has no row in the reply (a reply row sharing its id would flip to
        // running): through `rowEvents`, with its `agentId`, the router hands it to whoever
        // draws the sub-agent, and the reply's `deferred` flags are never touched.
        if (decision?.approved && ruling === 'ask') {
            if (call.agent) rowEvents?.({ type: 'tool-approved', toolCallId: call.id, agentId: call.agent.id });
            else this._store.updateSegment(turn.messageId!, rowIdOf(this._store.getMessage(turn.messageId!)?.segments, call.id), { status: 'pending' } as Partial<AparteSegment>);
        }
        return decision;
    }

    /**
     * These messages as the transcript holds them NOW. A retry or an edit slices the path
     * before it streams; a compaction that runs during the turn writes its checkpoint onto
     * one of those messages in the transcript, and the slice still holds the objects as they
     * were. Looked up by id, tree-wide, because a retry has moved the path since.
     */
    private _current(messages: AparteMessage[]): AparteMessage[] {
        return messages.map((m) => this._store.getMessage(m.id) ?? m);
    }

    /**
     * The ticket is spent the moment the resume leaves: the server answers these calls
     * now, so a pause saved from here on — the conversation manager saves before it cuts a
     * switch — would be resumed a second time, against a server that has moved on. The
     * history that resumes them is built first; a new pause marks what still waits.
     *
     * What this page knows of them goes on their rows, or an answer lost on its way would leave the
     * model with less: a tool of the page ends with what it gave, and a call the person allowed is at
     * work from here on.
     */
    private _spendPause(messageId: string, outcomes: Record<string, StreamDeferredOutcome>): void {
        const message = this._store.getMessage(messageId);
        const segments = message?.segments;
        const paused = (segment: AparteSegment): segment is AparteToolCallSegment =>
            segment.type === 'tool_call' && Boolean((segment as AparteToolCallSegment).deferred);
        const rows = Boolean(segments?.some(paused));
        if (!rows && !message?.deferredCalls?.length) return;
        this._store.update(messageId, {
            ...(rows ? {
                segments: segments!.map((segment) => {
                    if (!paused(segment)) return segment;
                    const { deferred: _spent, ...rest } = segment;
                    const answer = outcomes[segment.toolCall.id];
                    if (answer?.kind === 'result') return { ...rest, ...givenBy(answer) };
                    return answer?.kind === 'decision' && answer.approved ? { ...rest, status: 'pending' as const } : rest;
                }),
            } : {}),
            // A sub-agent's paused calls go with the rows': the server answers them now.
            ...(message?.deferredCalls?.length ? { deferredCalls: undefined } : {}),
        });
    }

    /**
     * Keep on the reply the calls a paused run left that no row of the reply holds: a
     * sub-agent's, which its line draws. The rows of the reply carry their own pause
     * (`deferred`); these would otherwise be in nothing the conversation saves, and a reload
     * would find no pause to resume. Each keeps the name its sub-agent was announced with,
     * which a reload has no other way to know.
     */
    private _keepSubAgentCalls(messageId: string, pending: readonly StreamDeferredCall[], ticket: unknown): void {
        const names = this._agentNames.get(messageId);
        const kept: AparteDeferredCall[] = pending.filter((p) => p.agentId != null).map((p) => {
            const agentName = names?.get(p.agentId!);
            return {
                toolCallId: p.toolCallId,
                name: p.name,
                input: (p.input ?? {}) as Record<string, unknown>,
                reason: p.reason,
                agentId: p.agentId!,
                ...(agentName ? { agentName } : {}),
                ...(typeof ticket === 'string' ? { ticket } : {}),
            };
        });
        if (kept.length > 0) this._store.update(messageId, { deferredCalls: kept });
    }

    /**
     * Close the reply's calls that can no longer finish — paused, queued, or running on a
     * server the page stopped listening to: each says it stopped, and forgets the pause.
     * A cut connection carries none of their last events, so nothing else would: the rows
     * would spin, and a queued call would keep its ticket, which a reload would then
     * resume against a server that had moved on. By the reply's id, not the chat's head — a retry during
     * the wait moves the head. A run in the page ends every call itself: nothing to do.
     */
    private _closeOpenCalls(messageId: string): void {
        this._endCalls(this._store.getMessage(messageId), isLeftOpen);
    }

    /** End the calls of `reply` that `open` says, and with them a sub-agent's that wait: no row answers those on the wire. */
    private _endCalls(reply: AparteMessage | undefined, open: (segment: AparteSegment) => segment is AparteToolCallSegment): void {
        const rows = reply?.segments?.some(open), waits = reply?.deferredCalls?.length;
        if (!reply || (!rows && !waits)) return;
        this._store.update(reply.id, {
            ...(rows ? { segments: reply.segments!.map((segment) => (open(segment) ? endedCall(segment) : segment)) } : {}),
            ...(waits ? { deferredCalls: undefined } : {}),
        });
    }

    /**
     * The history a resume sends: the request the turn was sent with — interceptor and
     * `history` option included, not rebuilt from the transcript — then the reply so
     * far, its paused calls left open for the server to answer.
     */
    private _resumeMessages(messageId: string, sent: AparteChatMessage[]): AparteChatMessage[] {
        const reply = this._store.getMessages().find((m) => m.id === messageId);
        const own = reply ? wireTurns(reply, segmentsToWireText, { openDeferred: true, goesOn: true }) : [];
        // Its calls keep the ids of its rows, which a server's ticket names too: an earlier reply's give way.
        return [...ownIds(sent, own.flatMap((m) => (m.toolCalls ?? []).map((call) => call.id))), ...own];
    }

    /**
     * A new message closes a wait nobody answered. The paused calls of the last reply are
     * closed ({@link endedCall}), so the history the new turn sends answers them — a provider rejects
     * a request that declares a call with no answer.
     */
    private _closeDeferred(): void {
        // The AI's last reply, past a notice or an advisor's message that followed it.
        this._endCalls([...this._store.getMessages()].reverse().find(isModelReply), isOpenDeferred);
    }

    /**
     * Gracefully handles errors by updating the current message instead of duplicating it
     */
    private _fail(messageId: string, error: AparteError, settled?: Partial<AparteMessage>) {
        // A valid AparteErrorSegment: the renderer keys off `id` + `content`, so the
        // old `code`/`data` fields were dead here (the full error — including
        // `error.data` — still reaches consumers via the `aparte-message-error` event
        // below). The code rides as `code`, which the alert never draws: `details` is for
        // text an app chooses to show, and the person had no use for `UNKNOWN_ERROR`.
        // A code of the app's own (`engine-died`) reaches here only in `data`: the runner
        // folds it into PROVIDER_ERROR, which the card can say. It rides on the segment as
        // well, so a custom error renderer can tell it apart, and it is saved with the reply.
        const appCode = error.data?.['code'];
        const errorSegment: AparteErrorSegment = {
            id: `error-${uuid()}`,
            type: 'error',
            content: error.message,
            code: error.code,
            ...(typeof appCode === 'string' && appCode !== error.code ? { appCode } : {}),
        };
        // The person reads a sentence the renderer picks by the code; what a developer
        // needs to fix is this message, so it goes to the console, once, when it happens.
        // An error that keeps its own words (the turn limit, a setup error) is on screen
        // already, and a setup error has its own warning.
        if (errorSentence(error.code, (key) => this._config.t(key)) !== undefined) {
            this._ports.warn(`[aparte] A turn failed (${error.code}): ${error.message}`);
        }

        /*
         * APPEND the error, never replace the reply.
         *
         * Replacing with `segments: [errorSegment]` would destroy everything already
         * streamed and rendered — text, the thinking block, artifacts, resolved tool
         * calls — the moment a provider emits a mid-stream `error` event, or a tool
         * handler throws anything that is not an `AbortError`. A partial answer plus
         * an error is the truth; an empty bubble with an error in it is a lie about
         * what the model said.
         *
         * Read from the TREE, not the path: a retry or an edit on an earlier bubble takes a
         * reply still in flight off the path, and it keeps every token already streamed.
         */
        this._store.update(messageId, {
            status: 'error',
            segments: [...(this._store.getMessage(messageId)?.segments ?? []), errorSegment],
            ...settled,
        });

        this._ports.emitLifecycleEvent('aparte-message-error', { messageId, error });
    }
}
