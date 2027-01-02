/**
 * The chat's state, with no page: the message tree, and the one place it is written.
 *
 * Every write names its message. A value it hands out is never changed afterwards: a write puts a
 * new object in the tree, so a view compares references, and a copy somebody kept stays a copy.
 * A view subscribes, and hears each change once, synchronously, after the tree holds it.
 */
import type { AparteLogicConfig } from '../config/logic-config.js';
import type { AparteUsage } from '../types/chat.js';
import { APARTE_DERIVED_SEGMENTS, type AparteMessage } from '../types/models.js';
import type { AparteSegment, AparteToolCallSegment } from '../types/segments.js';
import type { AparteStreamBlock } from '../types/stream-blocks.js';
import { parseMarkdownToSegments } from '../parsers/index.js';
import { AparteMessageRepository, replaceMessage, type ExportedMessageRepository } from '../runtime/message-repository.js';
import { isAwaitingReply } from '../utils/is-awaiting-reply.js';
import { isModelReply } from '../utils/is-model-reply.js';
import {
    adoptMessageSegments,
    isTerminalStatus,
    mergeSegmentUpdate,
    openSegmentIds,
    renumberSegments,
    stampSegmentActivity,
    stampSegmentOnInsert,
    stampSegmentOnUpdate,
} from '../utils/segments.js';
import { ChatQueue, type QueuedMessage } from './chat-queue.js';
import { ChatWaits } from './chat-waits.js';
import type { ChatWrites } from './chat-writes.js';

/** Says an event of the chat (`aparte-message-start`, …) where an app listens for it. */
export type Say = (type: string, detail: Record<string, unknown>) => void;

/** What a view is told, once the tree holds it. */
export type ChatStoreChange =
    /** `quiet`: one of a whole conversation being set. `recorded`: its owner draws it itself. */
    | { type: 'message-added'; message: AparteMessage; historical: boolean; quiet: boolean; recorded?: boolean }
    | { type: 'message-updated'; messageId: string; message: AparteMessage; updates: Partial<AparteMessage> }
    | { type: 'message-completed'; messageId: string; message: AparteMessage }
    | { type: 'text'; messageId: string; chunk: string; replace: boolean }
    | { type: 'segment-added'; messageId: string; segment: AparteSegment }
    | { type: 'segment-text'; messageId: string; segmentId: string; chunk: string }
    | { type: 'segment-updated'; messageId: string; segmentId: string; updates: Partial<AparteSegment> }
    | { type: 'segment-removed'; messageId: string; segmentId: string }
    | { type: 'usage'; messageId: string; usage: AparteUsage }
    | { type: 'step'; messageId: string; name: string | null; detail?: Record<string, unknown> }
    /** Kept in a conversation from now on, or in none. */
    | { type: 'conversation' }
    /** The path is another one: a version was added or chosen, a tree was read. */
    | { type: 'path' }
    | { type: 'removed'; messageIds: string[] }
    | { type: 'cleared' };

/**
 * An assistant reply handed over as a markdown string, split the way the stream would
 * have split it — fences to `code` segments, `<think>` to a reasoning block, the
 * registered stream blocks to theirs. Anything else comes back untouched: a message
 * that already carries segments, a person's message (their fences are their own), an
 * empty or multimodal content, and plain prose with nothing to split, which keeps the
 * cheaper content path.
 *
 * What it derived, it MARKS — see {@link markDerivedSegments}.
 */
function withParsedSegments(message: AparteMessage, blocks: AparteStreamBlock[]): AparteMessage {
    // The model's grammar is the model's: an advisor's message and a notice keep their text.
    if (!isModelReply(message) || message.segments?.length) return message;
    if (typeof message.content !== 'string' || !message.content.trim()) return message;
    const segments = parseMarkdownToSegments(message.content, { blocks });
    const onlyProse = segments.length <= 1 && segments.every((s) => s.type === 'text');
    return onlyProse ? message : markDerivedSegments({ ...message, segments });
}

/**
 * Say that THIS array of segments is core's reading of the message's own `content`,
 * not something the host wrote.
 *
 * Opening a stored conversation runs the parser over every markdown reply, so
 * `getMessages()` can differ from what the store holds. The marker lets the manager's
 * "did anything change?" comparison ignore a derived array, so merely reading a
 * conversation does not bump `updatedAt` or rewrite the stored row.
 *
 * Non-enumerable on purpose: a spread, `JSON.stringify` and a storage adapter never
 * carry it, so nothing of this reaches the wire. Which is also why every place that
 * copies a marked message has to put it back ({@link hasDerivedSegments} asks).
 */
function markDerivedSegments<T extends object>(message: T): T {
    Object.defineProperty(message, APARTE_DERIVED_SEGMENTS, { value: true, enumerable: false, configurable: true });
    return message;
}

const textOf = (s: AparteSegment | undefined): unknown => (s as { content?: unknown } | undefined)?.content;
/** The calls of a message that wait for an answer: a person's, or the page's to a server's pause. */
const waitingIn = (m: AparteMessage): string[] => [
    ...(m.deferredCalls ?? []).map((c) => `${c.agentId ?? ''}:${c.toolCallId}`),
    ...(m.segments ?? []).flatMap((s) => (s.type === 'tool_call' && ((s as AparteToolCallSegment).status === 'awaiting-approval' || (s as AparteToolCallSegment).deferred) ? [s.id] : [])),
];
/** How far a call has come: not asked about, asked, allowed, ended. */
const reached = (s: AparteSegment | undefined): number => {
    const call = s as AparteToolCallSegment | undefined;
    if (call?.type !== 'tool_call') return 0;
    return call.status === 'awaiting-approval' ? 1 : call.status === 'pending' ? (call.approved ? 2 : 0) : 3;
};
/**
 * Whether `given` is `ours` as it stood earlier, while it was being written: the same words and parts, or their
 * beginning. A copy of a reply under way says `isStreaming`: one that says it is not is its owner writing it again,
 * and so is one that says more than is here. One paused on a call reads as finished: it is behind once that call was
 * answered here.
 */
function isBehind(given: AparteMessage, ours: AparteMessage): boolean {
    const waits = waitingIn(ours);
    const theirs = new Map(given.segments?.map((s) => [s.id, s])), mine = new Map(ours.segments?.map((s) => [s.id, s]));
    const answeredHere = waitingIn(given).some((id) => !waits.includes(id)
        && (!mine.has(id) || reached(mine.get(id)) > 1 || (theirs.get(id) as AparteToolCallSegment | undefined)?.deferred !== undefined));
    if (!answeredHere) {
        // That the reply is over, that a call is further on.
        if (isTerminalStatus(given.status) && !isTerminalStatus(ours.status)) return false;
        if (given.segments?.some((s) => reached(s) > reached(mine.get(s.id)))) return false;
        // One that says neither is a row of the app's, which keeps the words alone: older, if the reply goes on here.
        const goesOn = given.isStreaming ?? (given.status === undefined ? ours.isStreaming === true : given.status === 'streaming' || given.status === 'pending');
        if (!goesOn) return false;
    }
    const starts = (now: unknown, then: unknown): boolean => (typeof now === 'string' && typeof then === 'string' ? now.startsWith(then) : (now ?? '') === (then ?? ''));
    return starts(ours.content, given.content)
        && (given.segments ?? []).every((s, i) => ours.segments?.[i]?.id === s.id && starts(textOf(ours.segments[i]), textOf(s)));
}
/** The words of a message: a copy that has the same is no word of its owner's, whatever order its keys come in. */
const wordsOf = (m: AparteMessage): string => JSON.stringify([m.content ?? '', (m.segments ?? []).map((s) => [s.id, textOf(s)])]);

/**
 * `message` without the parts nothing can read: a hole in the list, or a list that came back as an object (what PHP
 * writes of one with a gap). The very object when all of them can be: a framework's list is compared by it.
 */
function readable(message: AparteMessage): AparteMessage {
    const segments = message.segments as unknown;
    if (segments === undefined || segments === null) return message;
    const isPart = (part: unknown): boolean => part !== null && typeof part === 'object';
    if (Array.isArray(segments) && segments.every(isPart)) return message;
    console.error('[aparte] A message has parts nothing can read, and is taken without them:', message.id);
    return { ...message, segments: Object.values(segments as object).filter(isPart) as AparteSegment[] };
}

/**
 * A saved message where no open call goes by the id of one before it. The loop gives each call an id of its own, so
 * two under one id were written by somebody else: a yes is given to an id, and would run both, one of them never
 * shown. The later one takes an id of its own, as the loop would have named it, and is closed as not run; in a reply an
 * app is still writing it stays open, and is asked about by that id.
 */
function oneCallAnId(message: AparteMessage): AparteMessage {
    const ids = new Set<string>();
    const again = new Map<AparteSegment, AparteSegment>();
    for (const segment of message.segments ?? []) {
        const { type, toolCall, status, approved, abortCause } = segment as AparteToolCallSegment;
        if (type !== 'tool_call' || !toolCall) continue;
        let id = String(toolCall.id);
        const open = status === 'pending' || status === 'awaiting-approval' || (approved === true && abortCause === 'page');
        if (ids.has(id) && open) {
            for (let n = 2; ids.has(id); n++) id = `${toolCall.id}_${n}`;
            const { deferred: _ticket, queued: _turn, approved: _yes, mayHaveRun: _ran, ...rest } = segment as AparteToolCallSegment;
            const writing = message.status === 'streaming' || message.status === 'pending';
            again.set(segment, writing ? { ...segment, toolCall: { ...toolCall, id } } as AparteToolCallSegment
                : { ...rest, toolCall: { ...toolCall, id }, status: 'aborted', abortCause: 'stopped' } as AparteToolCallSegment);
        }
        ids.add(id);
    }
    if (again.size === 0) return message;
    console.warn('[aparte] A reply has several calls under one id: each later one was given its own.', message.id);
    return { ...message, segments: message.segments!.map((segment) => again.get(segment) ?? segment) };
}

/** A copy of a message, for a caller whose object must stay its own. */
export function copyOfMessage(message: AparteMessage): AparteMessage {
    const copy = { ...message };
    return hasDerivedSegments(message) ? markDerivedSegments(copy) : copy;
}

/** True when {@link withParsedSegments} is the author of this message's segments. */
function hasDerivedSegments(message: AparteMessage): boolean {
    return (message as unknown as Record<symbol, unknown>)[APARTE_DERIVED_SEGMENTS] === true;
}

export interface Claim { mayHaveRun: boolean; allow: boolean; refused?: (error: unknown) => void }
/** A call under a server's pause. A sub-agent's calls are numbered on their own, and no row holds them. */
export interface PausedCall { toolCallId: string; agentId?: string }
/** What writes a reply on its own, and can be stopped. */
export interface StoreWriter { stop(why: 'user' | 'page'): void }
type SentDraft = Omit<QueuedMessage, 'id'> & { echoed: boolean };

/** Where a chat's conversation is kept, when it is: what must be on the disk before a turn goes on. */
export interface ChatKeeper {
    /** Save what changed, and wait until it is written. */
    save(): Promise<void>;
    /**
     * Take the right to act on a call: `null` when another page has it, or has answered already.
     * `allow`: the store says so in the same step, so no other page can take it too. `mayHaveRun`:
     * this page asked about a call allowed before; else about one nobody had answered. What it
     * returns gives the right back, once the end of the call is written. A store that fails gives the
     * right too, and says so to `refused`: the person did answer.
     */
    claim(messageId: string, toolCallId: string, how: Claim): Promise<(() => void) | null>;
    /**
     * Take a call of the page's own tool, under a server's pause: `null` when another page has it, or began
     * or ended it. What it returns gives it back. `begun`: this one was, and only whoever is at work on it counts.
     */
    reserve(messageId: string, call: PausedCall, begun?: boolean): Promise<(() => void) | null>;
    /** Settles once the page that has a call lets go of it, finished or closed. `false`: this chat keeps something else by then, or nobody can tell. */
    freed?(messageId: string, call: PausedCall): Promise<boolean>;
    /** The yes that {@link claim} wrote is taken back: the reply was stopped before the tool ran. `asks`: by the page, and the question stands. */
    takeBack(messageId: string, toolCallId: string, asks?: boolean): Promise<void>;
    /**
     * Take the right to go on with a reply that failed: `null` when another page is going on with it, or has,
     * or wrote after it. What it returns gives the right back.
     */
    goOn(messageId: string): Promise<(() => void) | null>;
    /** Another page was first: this copy is behind, and nothing more of it is saved until {@link reload}. */
    lost(): void;
    /** Whether the reply was answered and went on in another page, while this one left it unanswered. */
    overtaken(messageId: string): boolean;
    /** Read the conversation again from where it is kept, and show it if `free` says so once it is read. `false`: it is not shown. */
    reload(free: () => boolean): Promise<boolean>;
    /** The page cut the turn, and the chat stays: what stands now is kept, and not what the turn writes as it ends. Call what it returns once it has. */
    cut?(): () => void;
}

/**
 * Replies cut as the chat that wrote them left, as they stood then. The list its parent keeps still says that they are
 * being written, and is not corrected behind its back: an app that changed conversation in the same breath would be
 * handed the messages of the one it left. The first chat given that list takes them from here.
 */
const cutReplies = new Map<string, AparteMessage>();
export function keepCut(message: AparteMessage): void {
    cutReplies.set(message.id, message);
    // As many as a page may leave behind, and no more.
    if (cutReplies.size > 100) cutReplies.delete(cutReplies.keys().next().value!);
}
const isUnderWay = (m: AparteMessage): boolean => m.isStreaming === true || m.status === 'streaming' || m.status === 'pending';

/** A call a loaded conversation left open, before the load closed it (`adoptSegment`). */
export interface LeftOpenCall {
    readonly toolCallId: string;
    /** Nobody answered; allowed, and nobody saw it end; or behind one of these. */
    readonly state: 'waiting' | 'may-have-run' | 'queued';
}

/** The calls of a message as it was saved that no page answered, or that a person allowed and nobody saw end. */
export function leftOpenOf(message: AparteMessage): LeftOpenCall[] {
    const open = (message.segments ?? []).flatMap((segment): LeftOpenCall[] => {
        const call = segment as AparteToolCallSegment;
        // A server's pause is the server's to go on from (`resumeDeferred`).
        if (segment.type !== 'tool_call' || !call.toolCall || call.deferred) return [];
        const toolCallId = call.toolCall.id;
        // One that had started waits for its sub-agent's answer: nobody was asked about the call itself.
        if (call.status === 'awaiting-approval') return call.mayHaveRun ? [] : [{ toolCallId, state: 'waiting' }];
        if (call.status === 'pending' && call.queued) return [{ toolCallId, state: 'queued' }];
        const cut = call.status === 'pending' || (call.status === 'aborted' && call.abortCause === 'page');
        return call.approved && cut ? [{ toolCallId, state: 'may-have-run' }] : [];
    });
    return open.some((c) => c.state !== 'queued') ? open : [];
}

/**
 * Where an element leaves the store it draws. `Symbol.for`, so two copies of core on one page agree;
 * numbered by the major version: an element of a 1.x has no such store, and is written through its
 * public methods.
 */
const CHAT_STORE = Symbol.for('aparte.chatStore.2');

/** Let {@link storeOf} find the store `element` draws. A slot, not a property an app would take as API. */
export function offerStore(element: object, read: () => ChatStore): void {
    Object.defineProperty(element, CHAT_STORE, { get: read, configurable: true });
}

/** The store an element draws, if it is one of aparté's. */
export function storeOf(element: unknown): ChatStore | undefined {
    return (element as { [CHAT_STORE]?: ChatStore } | null | undefined)?.[CHAT_STORE];
}

export class ChatStore implements ChatWrites {
    private readonly _repo = new AparteMessageRepository();
    /** The tree, once the owner of a list this store follows had its say. See {@link follow}. */
    private get _tree(): AparteMessageRepository {
        this._catchUp?.();
        return this._repo;
    }
    private _catchUp: (() => void) | null = null;
    /** What was written during a reply, and waits for it to end. */
    readonly queue = new ChatQueue();
    /** What a person must answer before the reply goes on. */
    readonly waits = new ChatWaits();
    private _turn: { send(draft: SentDraft): unknown; readonly modelRunsElsewhere?: boolean; readonly runningId?: string | null } | null = null;
    drivenBy(turn: NonNullable<ChatStore['_turn']>): void { this._turn = turn; }
    /** Its replies come from a server's loop, or an agent's: the page cannot go on with one that was cut. */
    get repliesFromElsewhere(): boolean { return this._turn?.modelRunsElsewhere === true; }
    /** Send a message as code does: nothing on the page says it. */
    send(draft: Omit<SentDraft, 'echoed'>): void { void this._turn?.send({ ...draft, echoed: false }); }

    private readonly _writers = new Set<StoreWriter>();
    private readonly _rests = new Set<() => void>();
    /** Something writes here on its own: a client's turn, a token stream. An app's own loop is not one: it writes in an element. */
    get busy(): boolean { return this._writers.size > 0; }
    /** `writer` has something under way here, until what this returns is called. */
    atWork(writer: StoreWriter): () => void {
        this._writers.add(writer);
        return () => { if (this._writers.delete(writer) && !this.busy) for (const rest of [...this._rests]) rest(); };
    }
    /** Told when nothing is under way any more. */
    onRest(listener: () => void): () => void { this._rests.add(listener); return () => { this._rests.delete(listener); }; }
    private _givenHead: string | null = null;
    /**
     * The last message shown has a call that waits for a person, whoever runs the loop it came from: to answer
     * again, or to go to another version, would leave a question nobody can see. Not one of a list the app gave
     * an empty chat, saved before a reload: nothing says that anybody still waits for its answer.
     */
    get asks(): boolean {
        if (this.headId === null || this.headId === this._givenHead) return false;
        return this.getMessage(this.headId)?.segments?.some((s) => s.type === 'tool_call' && s.status === 'awaiting-approval') ?? false;
    }
    /** `'page'`: the chat is closed, or left where nothing goes on. The reply is cut, and says that nobody asked for it. */
    stop(why: 'user' | 'page'): void { for (const writer of [...this._writers]) writer.stop(why); }

    private _hidden = false;
    private readonly _seats = new Set<(chat: object | null) => void>();
    /** Made for a chat whose owner empties or fills it right after: that is when it says so, and not when it is given. */
    toFill = false;
    /** Hidden, and kept: its reply goes on, or a message waits for the person to come back. */
    goesOn = false;
    /** No chat of the page shows these messages any more. */
    get hidden(): boolean { return this._hidden; }
    /** `chat` shows these messages from now on. `null`: none does. */
    seat(chat: object | null): void {
        this._hidden = chat === null;
        for (const listener of [...this._seats]) listener(chat);
    }
    onSeat(listener: (chat: object | null) => void): () => void { this._seats.add(listener); return () => { this._seats.delete(listener); }; }

    private readonly _asides = new Set<(away: boolean) => void>();
    /** The chat that shows these messages is out of the page, and held (`utils/held-chats.ts`), or it is back. */
    aside(away: boolean): void { for (const listener of [...this._asides]) listener(away); }
    onAside(listener: (away: boolean) => void): () => void { this._asides.add(listener); return () => { this._asides.delete(listener); }; }

    /** Set by whoever keeps this conversation. */
    keeper: ChatKeeper | null = null;
    /** The messages of its conversation are on their way, and will take the place of what is here: what is sent waits for them. `false`: they did not come. */
    opening: Promise<boolean> | null = null;
    /** By message, the calls the load found open: taken once, by the chat that asks again. */
    readonly leftOpen = new Map<string, readonly LeftOpenCall[]>();
    private _conversationId: string | null = null;
    /** The conversation these messages are kept in. Written by whoever keeps it. */
    get conversationId(): string | null { return this._conversationId; }
    set conversationId(id: string | null) {
        if (id === this._conversationId) return;
        this._conversationId = id;
        this._emit({ type: 'conversation' });
    }
    private readonly _listeners = new Set<(change: ChatStoreChange) => void>();

    /** `config`: asked again at each use, so a chat given another config parses and stamps with it. */
    constructor(private readonly _config: () => Pick<AparteLogicConfig, 'getStreamBlocks' | 'getSegmentDefaults'>) {}

    // ── read ───────────────────────────────────────────────────────────────

    get headId(): string | null { return this._tree.headId; }
    /** The active path, root to head: a new array, the messages themselves. */
    getMessages(): AparteMessage[] { return this._tree.getMessages(); }
    /** Every message of the tree, whatever the branch. */
    getAllMessages(): AparteMessage[] { return this._tree.getAllMessages(); }
    getMessage(id: string): AparteMessage | undefined { return this._tree.getMessageById(id); }
    /** `null` at the root, `undefined` for a message the tree does not hold. */
    getParentId(id: string): string | null | undefined { return this._tree.getMessage(id)?.parentId; }
    getBranches(id: string): string[] { return this._tree.getBranches(id); }
    exportTree(): ExportedMessageRepository { return this._tree.export(); }

    /**
     * The message being written, anywhere in the TREE and not on the active path alone: a retry
     * takes the reply it supersedes off the path, and that one may still be streaming. One that
     * left the path is answered before the head.
     */
    get streamingId(): string | null {
        const head = this._tree.headId;
        let atHead: string | null = null;
        for (const message of this._tree.getAllMessages()) {
            if (!message.isStreaming) continue;
            if (message.id !== head) return message.id;
            atHead = message.id;
        }
        return atHead;
    }

    /** The reply under way, whether the tree still holds it or not: a thread emptied meanwhile has a turn all the same. */
    get runningId(): string | null { return this.streamingId ?? this._turn?.runningId ?? null; }

    /** The reply being written, once it holds something to keep. */
    get writing(): string | null {
        const id = this.streamingId;
        const reply = id === null ? undefined : this.getMessage(id);
        return reply && ((reply.content ?? '').trim() || reply.segments?.length) ? id : null;
    }

    /**
     * Something else holds a list its owner may replace at any time (a framework's state):
     * `catchUp` runs before every read and every write, and calls {@link adopt} when it changed.
     * Returns what ends it.
     */
    follow(catchUp: () => void): () => void {
        let running = false;
        const run = (): void => {
            if (running) return;
            running = true;
            try { catchUp(); } finally { running = false; }
        };
        this._catchUp = run;
        return () => { if (this._catchUp === run) this._catchUp = null; };
    }

    private _voice: Say | null = null;

    /**
     * Say this chat's events through `say` from now on: one voice at a time, so an event goes out
     * once, whoever draws the chat. A transcript speaks for itself; a wrapper's host takes over
     * while it is bound. Returns what gives the voice back.
     */
    speakThrough(say: Say): () => void {
        const before = this._voice;
        this._voice = say;
        return () => { if (this._voice === say) this._voice = before; };
    }
    readonly say: Say = (type, detail) => {
        for (const ear of [...this._ears]) ear(type, detail);
        this._voice?.(type, detail);
    };
    /** To the page alone: not an event of the turn, which goes on. */
    tellThePage(type: string, detail: Record<string, unknown>): void { this._voice?.(type, detail); }
    private readonly _ears = new Set<Say>();
    /** Hear this chat's events without being its voice, and before it: what a listener writes is there when the page hears. */
    hear(ear: Say): () => void {
        this._ears.add(ear);
        return () => { this._ears.delete(ear); };
    }

    private readonly _onSent = new Set<(messageId: string) => void>();
    /** Told of each message the person sends, once the chat holds it. */
    onSent(listener: (messageId: string) => void): () => void {
        this._onSent.add(listener);
        return () => { this._onSent.delete(listener); };
    }
    sent(messageId: string): void { for (const listener of [...this._onSent]) listener(messageId); }

    subscribe(listener: (change: ChatStoreChange) => void): () => void {
        this._listeners.add(listener);
        return () => { this._listeners.delete(listener); };
    }

    /**
     * Each listener on its own: a view that throws (an app's renderer on a result it no longer reads) must
     * stop neither the others nor whoever writes here. A conversation being loaded stopped at that message,
     * and the next save wrote it without the ones after it.
     */
    private _emit(change: ChatStoreChange): void {
        for (const listener of [...this._listeners]) {
            try {
                listener(change);
            } catch (error) {
                console.error('[aparte] A view of the chat threw:', error);
            }
        }
    }

    // ── write: messages ────────────────────────────────────────────────────

    /** The messages whose words were last written here, or read from where they are kept, and not by the parent's list. */
    private readonly _written = new Set<string>();

    /** Every change of a message goes through here: another object takes its place. */
    private _put(before: AparteMessage, updates: Partial<AparteMessage>): void {
        this._written.add(before.id);
        const next = { ...before, ...updates };
        if (hasDerivedSegments(before)) markDerivedSegments(next);
        replaceMessage(this._repo, before.id, next);
    }

    /**
     * A message as the tree keeps it: parsed, its segments stamped, in an array of its own.
     *
     * One grammar, every path. A reply that arrives as a markdown STRING — from a loop of the
     * app's, a store's `setMessages`, an `importTree` — goes through the parser the stream uses,
     * with the same registered blocks. Without it the fence the stream would have made a `code`
     * segment (the card, the filename, the copy button) came out as a bare <pre>, and a `<think>`
     * stayed text.
     *
     * `historical` is a parameter and not a guess. A message may arrive with its segments, and the
     * two reasons are not the same act: an app injecting a prefix, or the client's own error, is
     * producing something NOW, while a conversation handed back already happened — stamped live,
     * one from three weeks ago claimed that each of its segments had started this second.
     */
    private _prepare(given: AparteMessage, how: { historical: boolean }): AparteMessage {
        try {
            return this._read(given, how);
        } catch (error) {
            if (!how.historical) throw error;
            // A stored one that cannot be read is held as it was kept: the next save must find it.
            console.error('[aparte] A stored message could not be read, and is kept as it is:', given.id, error);
            return given;
        }
    }

    private _read(whole: AparteMessage, { historical }: { historical: boolean }): AparteMessage {
        const given = historical ? oneCallAnId(readable(whole)) : readable(whole);
        const open = historical ? leftOpenOf(given) : [];
        if (open.length > 0) this.leftOpen.set(given.id, open);
        const message = withParsedSegments(given, this._config().getStreamBlocks());
        const stored: AparteMessage = historical
            ? adoptMessageSegments(message)
            : message.segments?.length
                ? { ...message, segments: message.segments.reduce<AparteSegment[]>((acc, segment) => {
                    acc.push(stampSegmentOnInsert(acc, segment, message.id, this._config().getSegmentDefaults(segment.type)));
                    return acc;
                }, []) }
                // Nothing to add: the very object it was given, which a framework's list compares.
                : message;
        // A message that ARRIVES waiting for its text (a pending shell, a reply the host is about
        // to write into) is a streaming one from here on, or what is read-only during a reply
        // would not be until its first update. Not a historical one: a conversation saved
        // mid-reply is a record, not a turn.
        const next = !historical && isAwaitingReply(message) ? { ...stored, isStreaming: true } : stored;
        // A copy does not carry the marker.
        if (hasDerivedSegments(message)) markDerivedSegments(next);
        return next;
    }

    /** Add a message after the head. `historical`: it already happened, nothing of it starts now. */
    append(message: AparteMessage, options?: { historical?: boolean }): void {
        this._append(message, { historical: options?.historical === true, quiet: false });
    }

    private _append(message: AparteMessage, how: { historical: boolean; quiet: boolean }): void {
        const stored = this._prepare(message, how);
        this._tree.addOrUpdateMessage(this._tree.headId, stored);
        this._emit({ type: 'message-added', message: stored, ...how });
    }

    /** Record a message its owner holds and draws already: nothing parsed, nothing stamped anew. */
    record(message: AparteMessage): void {
        const stored = adoptMessageSegments({ ...message });
        if (isAwaitingReply(message)) stored.isStreaming = true;
        this._tree.addOrUpdateMessage(this._tree.headId, stored);
        this._emit({ type: 'message-added', message: stored, historical: true, quiet: true, recorded: true });
    }

    /** A hand-written stream needs no shell: the reply it writes into starts here. */
    ensure(messageId: string): void {
        if (this._tree.getMessageById(messageId)) return;
        this._tree.addOrUpdateMessage(this._tree.headId, {
            id: messageId, role: 'assistant', content: '', timestamp: Date.now(), isStreaming: true, status: 'streaming',
        });
    }

    /** An id the tree does not hold is a no-op: the message may have been removed under a turn. */
    update(messageId: string, updates: Partial<AparteMessage>): void {
        const before = this._tree.getMessageById(messageId);
        if (!before) return;
        this._put(before, updates.status
            ? { ...updates, isStreaming: updates.status === 'streaming' || updates.status === 'pending' }
            : updates);
        // The path a completed turn takes: a loop reports its end with a status.
        if (updates.status && isTerminalStatus(updates.status)) this._settle(messageId);
        // Its parts as they ended, not as they were handed over: a view heard the end of each just now.
        const message = this._tree.getMessageById(messageId)!;
        this._emit({ type: 'message-updated', messageId, message, updates: 'segments' in updates ? { ...updates, segments: message.segments } : updates });
    }

    complete(messageId: string): void {
        const before = this._tree.getMessageById(messageId);
        if (!before) return;
        this._put(before, { isStreaming: false, status: 'completed' });
        this._settle(messageId);
        this._emit({ type: 'message-completed', messageId, message: this._tree.getMessageById(messageId)! });
    }

    /**
     * Close a finished message's still-open segments: nothing in the stream says a thinking block
     * is over, the message's end is its end.
     *
     * One `updateSegment` each, not a loop that writes `isStreaming`: a view hears it that way, so
     * a renderer learns that its segment settled, writes its duration and flushes its last text.
     */
    private _settle(messageId: string): void {
        const segments = this._tree.getMessageById(messageId)?.segments;
        if (!segments) return;
        for (const id of openSegmentIds(segments)) this.updateSegment(messageId, id, { isStreaming: false });
    }

    /** Add to the message's `content`. */
    appendText(messageId: string, chunk: string): void {
        const message = this._tree.getMessageById(messageId);
        if (!message) return;
        this._put(message, { content: (message.content || '') + chunk });
        this._emit({ type: 'text', messageId, chunk, replace: false });
    }

    setText(messageId: string, content: string): void {
        const message = this._tree.getMessageById(messageId);
        if (message) this._put(message, { content });
        this._emit({ type: 'text', messageId, chunk: content, replace: true });
    }

    setUsage(messageId: string, usage: AparteUsage): void {
        const message = this._tree.getMessageById(messageId);
        if (message) this._put(message, { usage });
        this._emit({ type: 'usage', messageId, usage });
    }

    /** Live only: said to the views, never kept on the message. */
    setStep(messageId: string, name: string | null, detail?: Record<string, unknown>): void {
        this._emit({ type: 'step', messageId, name, ...(detail ? { detail } : {}) });
    }

    // ── write: segments ────────────────────────────────────────────────────

    /** Stamped here, before anyone sees it, and with THIS chat's defaults: see `utils/segments.ts`. */
    addSegment(messageId: string, segment: AparteSegment): void {
        const message = this._tree.getMessageById(messageId);
        if (!message) return;
        const segments = message.segments ?? [];
        const stamped = stampSegmentOnInsert(segments, segment, messageId, this._config().getSegmentDefaults(segment.type));
        this._put(message, { segments: [...segments, stamped] });
        this._emit({ type: 'segment-added', messageId, segment: stamped });
    }

    appendToSegment(messageId: string, segmentId: string, chunk: string): void {
        const message = this._tree.getMessageById(messageId);
        if (!message) return;
        const at = message.segments?.findIndex((s) => s.id === segmentId) ?? -1;
        const segment = message.segments?.[at];
        if (segment && 'content' in segment) {
            const segments = message.segments!.slice();
            segments[at] = {
                ...segment,
                content: (segment as { content: string }).content + chunk,
                // Content arriving IS the segment's activity, so this is what `endedAt` measures.
                // Without it a thinking block's end would be whenever someone noticed it had
                // stopped (the end of the turn, the next segment), and both fold the waiting that
                // followed into the duration.
                ...stampSegmentActivity(segment),
            } as AparteSegment;
            this._put(message, { segments });
        }
        this._emit({ type: 'segment-text', messageId, segmentId, chunk });
    }

    /** An update that settles the segment carries its `endedAt`, whoever sends it. */
    updateSegment(messageId: string, segmentId: string, updates: Partial<AparteSegment>): void {
        const message = this._tree.getMessageById(messageId);
        const at = message?.segments?.findIndex((s) => s.id === segmentId) ?? -1;
        if (!message || at === -1) return;
        const current = message.segments![at]!;
        const stamped = stampSegmentOnUpdate(current, updates);
        const segments = message.segments!.slice();
        segments[at] = mergeSegmentUpdate(current, stamped);
        this._put(message, { segments });
        this._emit({ type: 'segment-updated', messageId, segmentId, updates: stamped });
    }

    removeSegment(messageId: string, segmentId: string): void {
        const message = this._tree.getMessageById(messageId);
        if (message?.segments?.some((s) => s.id === segmentId)) {
            const segments = message.segments.filter((s) => s.id !== segmentId).map((s) => ({ ...s }));
            // `index` is a position, so a removal has to close the gap it left.
            renumberSegments(segments);
            this._put(message, { segments });
        }
        this._emit({ type: 'segment-removed', messageId, segmentId });
    }

    // ── write: the tree ────────────────────────────────────────────────────

    /** Another answer beside a reply, or an answer under a question; it becomes the path. */
    addSiblingOf(existingId: string, message: AparteMessage): string | null {
        const existing = this._tree.getMessage(existingId);
        if (!existing) return null;
        // A reply added empty is a turn that starts here, before its first update says so.
        this.insert(
            existing.message.role === 'user' ? existingId : existing.parentId,
            isAwaitingReply(message) ? { ...message, isStreaming: true } : { ...message },
        );
        return message.id;
    }

    /** Add under `parentId`, and go there. */
    insert(parentId: string | null, message: AparteMessage): void {
        this._tree.addOrUpdateMessage(parentId, message);
        this._tree.switchToBranch(message.id);
        this._emit({ type: 'path' });
    }

    switchTo(messageId: string): void {
        this._tree.switchToBranch(messageId);
        this._emit({ type: 'path' });
    }

    /** Every answer to a question goes, and the question is the head again. */
    removeAnswersTo(userMessageId: string): void {
        const path = this._tree.getMessages();
        this._tree.clearChildren(userMessageId);
        const at = path.findIndex((m) => m.id === userMessageId);
        this._emit({ type: 'removed', messageIds: at >= 0 ? path.slice(at + 1).map((m) => m.id) : [] });
    }

    /** A message of the path and everything after it go. */
    removeFrom(messageId: string): void {
        const path = this._tree.getMessages();
        const at = path.findIndex((m) => m.id === messageId);
        if (at === -1) return;
        this._tree.resetHead(messageId);
        this._emit({ type: 'removed', messageIds: path.slice(at).map((m) => m.id) });
    }

    /** The list just taken had a reply cut with another chat ({@link keepCut}): its owner does not know, and is told. */
    tookCut = false;
    /** A reply another chat was writing as it left, in the list this one shows too. `false`: it is not, or is over here. */
    takeCut(message: AparteMessage): boolean {
        const here = this.getMessage(message.id);
        if (!here || this.busy || !isUnderWay(here)) return false;
        this.update(message.id, message);
        return true;
    }

    /**
     * Take the path from a list somebody else owns (a framework's state): its messages, its order,
     * and what the list no longer has is removed. Never a merge message by message: that brought
     * back a message the parent had deleted, and sent it to the model.
     *
     * Silent: that owner draws it. A list with nothing in common with the path is another
     * conversation, and nothing of this one stays.
     *
     * Decided message by message, here and nowhere else: a copy older than what this chat wrote takes nothing back,
     * and any other is its owner's word. `true`: more was kept than the list says, and it is this store that is read.
     */
    adopt(list: readonly AparteMessage[]): boolean {
        let refused = false;
        const path = this._repo.getMessages();
        const kept = new Set(list.map((m) => m.id));
        if (path.length === 0) this._givenHead = list.at(-1)?.id ?? null;
        if (path.length > 0 && !path.some((m) => kept.has(m.id))) this._repo.clear();
        let parentId: string | null = null;
        for (const one of list) {
            let given = readable(one);
            const known = this._repo.getMessage(given.id);
            const cut = cutReplies.get(given.id);
            if (cut) {
                cutReplies.delete(given.id);
                // Only the copy this reply was cut from: one that says more was written since, by its owner.
                if (!this.busy && isUnderWay(given) && isBehind(given, cut)) {
                    refused = this.tookCut = true;
                    if (!known || isUnderWay(known.message)) given = cut;
                    // An older copy may still come after this one.
                    this._written.add(given.id);
                }
            }
            if (!known) {
                this._repo.addOrUpdateMessage(parentId, isAwaitingReply(given) ? { ...given, isStreaming: true } : given);
            } else {
                // Whether it streams is the tree's to say: a parent's copy may be a write behind. Not once its
                // owner says that it is over, in a chat where nothing writes.
                const over = isTerminalStatus(given.status) && !this.busy;
                const isStreaming = over ? (given.isStreaming === undefined ? undefined : false) : known.message.isStreaming;
                let message = given;
                const written = this._written.has(given.id);
                if (written && isBehind(given, known.message)) {
                    refused = true;
                    // A copy of the reply as it stood while it was being written: what came since stays, with
                    // what the parent put on it. A parent that has more, or other words, is taken at its word.
                    message = { ...given, ...known.message, ...(given.metadata ? { metadata: given.metadata } : {}) };
                } else if (written && wordsOf(given) !== wordsOf(known.message)) {
                    // The same words back are not its own: an older copy may still come after this one.
                    this._written.delete(given.id);
                }
                if (message.isStreaming !== isStreaming) {
                    message = { ...message };
                    if (isStreaming === undefined) delete message.isStreaming;
                    else message.isStreaming = isStreaming;
                }
                if (known.parentId === parentId) replaceMessage(this._repo, given.id, message);
                else this._repo.addOrUpdateMessage(parentId, message);
            }
            this._repo.chooseBranch(given.id);
            parentId = given.id;
        }
        // The end of the path once, and not at each step: it is walked to.
        if (parentId !== null) this._repo.switchToBranch(parentId);
        for (const gone of path.reverse()) {
            if (kept.has(gone.id)) continue;
            this._written.delete(gone.id);
            this._repo.resetHead(gone.id);
        }
        return refused;
    }

    clear(): void {
        this._tree.clear();
        this.leftOpen.clear();
        this._written.clear();
        this._emit({ type: 'cleared' });
    }

    /** Another conversation, as a list. The caller cleared the store. */
    load(messages: readonly AparteMessage[]): void {
        for (const message of messages) { this._append(message, { historical: true, quiet: true }); this._written.add(message.id); }
    }

    /** Another conversation, as a tree. The caller cleared the store. */
    importTree(tree: ExportedMessageRepository): void {
        for (const { message } of tree.messages) this._written.add(message.id);
        this._tree.import({
            ...tree,
            messages: tree.messages.map((entry) => ({ ...entry, message: this._prepare(entry.message, { historical: true }) })),
        });
        this._emit({ type: 'path' });
    }
}
