/**
 * `createChatSession`: a chat as an object an app holds. The turns are `ChatSession`'s and the
 * messages the store's; what is here is what an app needs around them — a snapshot that holds
 * still, readers told at a pace they choose, a queue that empties itself, a life with an end.
 */
import type { ExportedMessageRepository } from '../runtime/message-repository.js';
import type { AparteMessage, AparteMessageToken } from '../types/models.js';
import type { AparteSegment } from '../types/segments.js';
import type {
    AparteActResult, AparteChatSession, AparteDraft, AparteMessageAbilities, AparteQueuedDraft, AparteSessionEvents,
    AparteSessionOptions, AparteSessionSnapshot,
} from '../types/session.js';
import type { TakeLock } from '../utils/page-lock.js';
import { uuid } from '../utils/uuid.js';
import { ChatSession, type ActEnd } from './chat-session.js';
import { ChatStore, type ChatStoreChange } from './chat-store.js';
import { portsWithoutPage, type SeatedPorts } from './ports-without-page.js';
import type { SessionPorts } from './ports.js';

type Listener = () => void;
type Delta = Parameters<Parameters<AparteChatSession['onDelta']>[0]>[0];

/** What core itself does with a session, and an app never needs. */
export interface SessionInternals {
    readonly store: ChatStore;
    readonly turn: ChatSession;
    readonly lock: TakeLock | undefined;
    /** A page shows this session, or no longer. `sends`: whether the session goes on sending what waits its turn. Nothing to do for one a page made. */
    sit(page: SessionPorts | null, sends?: () => boolean): void;
    /** Every action waits for `ready` from now on: a conversation on its way would take its place. */
    openingUntil(ready: Promise<unknown>): void;
    /** Run once the session is disposed of, before its reply is cut. */
    onDispose(run: Listener): Listener;
}
/** `Symbol.for`, and a slot: found through a framework's wrapping, and by another copy of core. */
const INTERNALS = Symbol.for('aparte.sessionInternals');
export const internalsOf = (session: AparteChatSession): SessionInternals =>
    (session as unknown as Record<symbol, SessionInternals>)[INTERNALS]!;

/** The chat a session is made over, when something else made it already: a page's. */
export interface ChatParts {
    readonly store: ChatStore;
    readonly turn: ChatSession;
    readonly ports: SessionPorts;
    /** Whether this session sends what waits its turn. Absent: yes. Not where a composer does, by the page's own events. */
    sendsItself?(): boolean;
    /** Its chat shows something else, and nothing goes on here: an act would be paid for, seen by nobody and lost. */
    over?(): boolean;
}

const REFUSED: AparteActResult = { outcome: 'refused', messageId: null };

/**
 * A session's prototype, so that it is no plain object: Svelte's `$state` and Vue's `ref` wrap one,
 * and what they give back is then another object (`===`). Vue goes by the tag, Svelte by the prototype.
 */
const SESSION = Object.freeze(Object.defineProperty({}, Symbol.toStringTag, { value: 'AparteChatSession' }));

const callAll = (listeners: Iterable<Listener>): void => {
    for (const listener of [...listeners]) {
        // One reader that throws does not cost the others their news.
        try { listener(); } catch (error) { console.error('[aparte] A listener of a session threw.', error); }
    }
};

const inAMoment = (publish: Listener): Listener => {
    let live = true;
    void Promise.resolve().then(() => { if (live) publish(); });
    return () => { live = false; };
};

const textOf = (segment: AparteSegment | undefined): string | undefined => {
    const content = (segment as { content?: unknown } | undefined)?.content;
    return typeof content === 'string' ? content : undefined;
};

/** Hold a chat with no page under it. Opens nothing: no request leaves before a `send`. */
export function createChatSession(options: AparteSessionOptions): AparteChatSession {
    return sessionOver(options);
}

/** @internal The same over a chat that exists: `parts`, whose store and turn it reads and drives. */
export function sessionOver(options: AparteSessionOptions, given?: ChatParts): AparteChatSession {
    const id = options.id ?? uuid();
    const parts = given ?? made(options, id);
    const { config, ports: { schedule = inAMoment } = {}, whenBusy = 'queue' } = options;
    const { store, turn, ports } = parts;
    const readers = new Set<Listener>(), listReaders = new Set<Listener>();
    const messageReaders = new Map<string, Set<Listener>>();
    const events = new Map<string, Set<(event: never) => void>>();
    const deltas = new Set<(delta: Delta) => void>();
    /** What this session listens to, let go of when it is over. */
    const held: Listener[] = [];
    const ends = new Set<Listener>();
    /** The conversation on its way into the store. In a variable: what every action awaits. */
    let opening: Promise<unknown> | undefined;
    let disposed = false;

    // ── what is published ──────────────────────────────────────────────────
    let snapshot: AparteSessionSnapshot | null = null;
    let messageIds: readonly string[] = [];
    let due = false;
    let cancel: Listener | null = null;
    let everything = false;
    const touched = new Set<string>();

    const publish = (): void => {
        due = false;
        cancel = null;
        const all = everything, ids = [...touched];
        everything = false;
        touched.clear();
        for (const id of ids) callAll(messageReaders.get(id) ?? []);
        callAll(listReaders);
        if (all) callAll(readers);
    };
    /** `messageId`: that message alone changed, and the snapshot holds still. */
    const changed = (messageId?: string): void => {
        if (messageId === undefined) { snapshot = null; everything = true; } else touched.add(messageId);
        if (due || disposed) return;
        due = true;
        const off = schedule(publish);
        // One that publishes at once has nothing left to cancel.
        if (due) cancel = off;
    };

    /** How much of each text was told already: some writers hand the whole of it, each time. */
    const told = new Map<string, number>();
    const tellDelta = (messageId: string, segmentId: string): void => {
        if (deltas.size === 0) return;
        const content = textOf(store.getMessage(messageId)?.segments?.find((s) => s.id === segmentId));
        if (content === undefined) return;
        const append = content.slice(told.get(segmentId) ?? 0);
        told.set(segmentId, content.length);
        if (append) for (const listener of [...deltas]) callAll([() => listener({ messageId, segmentId, append, length: content.length })]);
    };

    held.push(store.subscribe((change: ChatStoreChange) => {
        switch (change.type) {
            case 'message-added':
                touched.add(change.message.id);
                changed();
                return;
            case 'conversation':
                changed();
                return;
            case 'path': case 'removed': case 'cleared':
                for (const id of messageReaders.keys()) touched.add(id);
                changed();
                return;
            case 'segment-added': tellDelta(change.messageId, change.segment.id); break;
            case 'segment-text': tellDelta(change.messageId, change.segmentId); break;
            case 'segment-updated': if ('content' in change.updates) tellDelta(change.messageId, change.segmentId); break;
        }
        changed(change.messageId);
    }));
    held.push(turn.subscribe(() => {
        // What a person may do with a message turns on whether the chat is free.
        for (const id of messageReaders.keys()) touched.add(id);
        changed();
    }), store.waits.subscribe(() => changed()), store.queue.subscribe(() => changed()));

    // ── what is said ───────────────────────────────────────────────────────
    const tell = <K extends keyof AparteSessionEvents>(type: K, event: AparteSessionEvents[K]): void =>
        callAll([...(events.get(type) ?? [])].map((listener) => () => listener(event as never)));
    held.push(store.onSent((messageId) => tell('sent', { messageId })));
    held.push(store.hear((name, detail) => {
        const type = name.replace('aparte-', '');
        if (type === 'message-start') {
            // A reply that goes on (Continue, a pause answered) was told up to here already.
            told.clear();
            for (const s of store.getMessage(String(detail['messageId']))?.segments ?? []) told.set(s.id, textOf(s)?.length ?? 0);
        }
        // Nothing leaves behind the person's back once a reply failed. Nor once it was stopped: the turn holds it then.
        if (type === 'message-error') store.queue.hold(true);
        tell(type as keyof AparteSessionEvents, detail as never);
    }));

    // ── actions ────────────────────────────────────────────────────────────
    const act = async (run: () => Promise<ActEnd>): Promise<AparteActResult> => {
        if (opening) await opening;
        if (disposed) return REFUSED;
        if (parts.over?.()) {
            ports.warn('[aparte] This session is of a conversation its chat has left, and nothing would show or keep what it does. Ask again: sessionOf(chat).');
            return REFUSED;
        }
        const end = await run();
        if (!turn.busy) void Promise.resolve().then(sendNext);
        return end ? { outcome: 'ended', ...end } : REFUSED;
    };
    const post = ({ files, tokens, ...draft }: AparteDraft): Promise<AparteActResult> => act(() => turn.send({
        // No `aparte-send` says it, so an app that shows its own messages from there does not see this one.
        ...draft, echoed: false, ...(files ? { files: [...files] as File[] } : {}), ...(tokens ? { tokens: [...tokens] as AparteMessageToken[] } : {}),
    }));
    /** On a page: whether this session sends what waits, or the composer there does. */
    let seatSends: (() => boolean) | undefined;
    /** The reply ended well: the first message that waited goes. */
    const sendNext = async (): Promise<AparteActResult> => {
        if (disposed || turn.busy || store.queue.held || (seatSends ?? parts.sendsItself)?.() === false) return REFUSED;
        const next = store.queue.next();
        if (!next) return REFUSED;
        const { id: _id, ...draft } = next;
        const result = await post(draft);
        // Refused (the model it needs is not chosen any more): it is still the person's message.
        if (result.outcome === 'refused' && !disposed) store.queue.putBack(next);
        return result;
    };
    const replace = (load: () => void): void => {
        turn.stop();
        store.queue.take();
        store.clear();
        load();
    };

    let users = 0;
    const session: AparteChatSession = Object.setPrototypeOf({
        id, config,
        get disposed() { return disposed; },
        draft: '',

        getSnapshot() {
            if (snapshot) return snapshot;
            const ids = store.getMessages().map((m) => m.id);
            // The same array while the list is the same: a view keyed on it draws nothing again.
            if (ids.length !== messageIds.length || ids.some((one, i) => one !== messageIds[i])) messageIds = ids;
            const waiting = store.waits.list;
            return snapshot = {
                conversationId: ports.conversationId() ?? null, messageIds,
                status: disposed || !turn.busy ? 'idle' : waiting.length > 0 ? 'waiting' : 'running',
                runningId: disposed ? null : turn.runningId, waiting,
                queue: store.queue.items as readonly AparteQueuedDraft[], queueHeld: store.queue.held,
            };
        },
        getMessage: (messageId: string) => store.getMessage(messageId),
        getMessages: () => store.getMessages(),
        can(messageId: string): AparteMessageAbilities {
            const versions = store.getBranches(messageId);
            return { ...turn.can(messageId), versions: { index: Math.max(0, versions.indexOf(messageId)), count: Math.max(1, versions.length) } };
        },
        subscribe(listener: Listener) {
            // Whoever reads the list can answer, and may come back (a phone shows another screen): its questions wait from now on.
            if (!store.waits.watched) store.waits.watchedWhile(() => !disposed);
            readers.add(listener);
            return () => { readers.delete(listener); };
        },
        subscribeMessage(messageId: string, listener: Listener) {
            const set = messageReaders.get(messageId) ?? new Set<Listener>();
            messageReaders.set(messageId, set.add(listener));
            return () => { set.delete(listener); if (set.size === 0 && messageReaders.get(messageId) === set) messageReaders.delete(messageId); };
        },
        subscribeMessages(listener: Listener) { listReaders.add(listener); return () => { listReaders.delete(listener); }; },
        onDelta(listener: (delta: Delta) => void) {
            // From here on: what is written already is read from the messages.
            if (deltas.size === 0) for (const m of store.getMessages()) for (const s of m.segments ?? []) told.set(s.id, textOf(s)?.length ?? 0);
            deltas.add(listener);
            return () => { deltas.delete(listener); };
        },
        on(type: string, listener: (event: never) => void) {
            const set = events.get(type) ?? new Set();
            events.set(type, set.add(listener));
            return () => { set.delete(listener); };
        },

        async send(given: string | AparteDraft) {
            const draft: AparteDraft = typeof given === 'string' ? { content: given } : given;
            if (opening) await opening;
            if (disposed || (!draft.content && !draft.files?.length)) return REFUSED;
            if (turn.busy && whenBusy === 'refuse') return REFUSED;
            if (whenBusy === 'replace' || !(turn.busy || store.queue.held)) return post(draft);
            const { files, tokens, ...rest } = draft;
            // A message more is the person going on: what was held goes, and first.
            const messageId = store.queue.push({ ...rest, ...(files ? { files: [...files] as File[] } : {}), ...(tokens ? { tokens: [...tokens] } : {}) });
            void sendNext();
            return { outcome: 'queued', messageId };
        },
        stop() { turn.stop(); },
        retry: (messageId: string, model?: { providerId?: string; modelId?: string }) => act(async () => (turn.can(messageId).retry ? turn.retry(messageId, model) : null)),
        edit: (messageId: string, content: string, { mode = 'branch' }: { mode?: 'branch' | 'replace' } = {}) =>
            act(async () => (turn.can(messageId).edit ? turn.edit(messageId, content, mode) : null)),
        continue: (messageId: string) => act(() => turn.continue(messageId)),
        switchVersion(messageId: string, to: 'prev' | 'next') {
            if (disposed || turn.busy) return false;
            const versions = store.getBranches(messageId);
            const at = versions.indexOf(messageId);
            const next = at < 0 ? undefined : versions[at + (to === 'next' ? 1 : -1)];
            if (next === undefined) return false;
            store.switchTo(next);
            return true;
        },
        answer: (waitingId, answer) => store.waits.answer(waitingId, answer),
        resume: () => act(() => turn.resume()),
        takeQueued: (messageId?: string) => store.queue.take(messageId) as AparteQueuedDraft[],
        async sendQueued() {
            const [first] = store.queue.items;
            store.queue.hold(false);
            return turn.busy && first ? { outcome: 'queued', messageId: first.id } : sendNext();
        },

        append: (message: AparteMessage) => store.append(message),
        update: (messageId: string, updates: Partial<AparteMessage>) => store.update(messageId, updates),
        addSegment: (messageId: string, segment: AparteSegment) => store.addSegment(messageId, segment),
        updateSegment: (messageId: string, segmentId: string, updates: Partial<AparteSegment>) => store.updateSegment(messageId, segmentId, updates),
        removeSegment: (messageId: string, segmentId: string) => store.removeSegment(messageId, segmentId),
        removeFrom(messageId: string) {
            // The reply being written goes with what it answers.
            const path = store.getMessages();
            const at = path.findIndex((m) => m.id === messageId);
            if (at >= 0 && path.slice(at).some((m) => m.id === turn.runningId)) turn.stop();
            store.removeFrom(messageId);
        },
        setMessages(messages: readonly AparteMessage[]) { replace(() => store.load(messages)); },
        importTree(tree: ExportedMessageRepository) { replace(() => store.importTree(tree)); },
        exportTree: () => store.exportTree(),

        activate() {
            let here = true;
            users += 1;
            return () => {
                if (!here) return;
                here = false;
                users -= 1;
                // A framework that unmounts to mount again (StrictMode) is back within the task.
                setTimeout(() => { if (users === 0) session.dispose(); }, 0);
            };
        },
        dispose() {
            if (disposed) return;
            for (const run of [...ends]) run();
            disposed = true;
            turn.stop('page');
            cancel?.();
            snapshot = null;
            for (const release of held) release();
            for (const listeners of [readers, listReaders, messageReaders, events, deltas, ends]) listeners.clear();
        },
    } satisfies AparteChatSession, SESSION);

    Object.defineProperty(session, INTERNALS, {
        value: {
            store, turn, lock: options.ports?.lock?.bind(options.ports),
            sit(page, sends) {
                (ports as Partial<SeatedPorts>).sit?.(page);
                seatSends = sends;
            },
            openingUntil(ready) {
                const mine: Promise<unknown> = opening = ready.catch(() => { /* whoever opens it says so */ }).then(() => { if (opening === mine) opening = undefined; });
            },
            onDispose(run) { ends.add(run); return () => { ends.delete(run); }; },
        } satisfies SessionInternals,
    });

    if (options.initial) {
        if ('messages' in options.initial) store.importTree(options.initial);
        else store.load(options.initial);
    }
    return session;
}

/** A chat of its own, for a session nothing else holds. */
function made(options: AparteSessionOptions, id: string): ChatParts {
    const store = new ChatStore(() => options.config);
    const ports = portsWithoutPage(store, { ...options, id });
    return { store, ports, turn: new ChatSession(store, options.config, options, ports) };
}
