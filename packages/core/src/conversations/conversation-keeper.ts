/**
 * What writes one chat's conversation, and the only thing that does: for a session (`linkConversation`)
 * and for a chat of the page (the controller). It holds the messages it writes, never the element that
 * shows them: a chat that opens another conversation gets another keeper, and this one goes on writing
 * the conversation that was left.
 */
import type { ExportedMessageRepository } from '../runtime/message-repository.js';
import type { AparteMessage } from '../types/models.js';
import { leftOpenOf, type ChatKeeper, type Claim, type PausedCall } from '../session/chat-store.js';
import type { AparteSegment, AparteToolCallSegment } from '../types/segments.js';
import { ownCopy } from '../utils/own-copy.js';
import { takeLock, type TakeLock } from '../utils/page-lock.js';
import type { AparteConversationManager } from './conversation-manager.js';
import { changedInMessage } from './content.js';
import { mergeTranscripts, treeOf, type Transcript } from './merge.js';
import type { AparteConversation } from './types.js';

/**
 * The copy of a message that is saved: never streaming — a reload must not come back to a turn
 * still running, whose open message would refuse the next reply's writes — and, for the reply
 * of a turn the page cut (`interrupted`), marked so, a call still running closed as cut by the
 * page (`abortCause: 'page'`: the row says why, and the model reads that it may have run). A call
 * waiting for the person's approval, or for its turn behind another, did not run: it is left to
 * the reload, which asks again, or closes it as stopped where nobody can. The live message is never
 * touched.
 */
export function savedCopy(message: AparteMessage, interrupted: boolean): AparteMessage {
    let copy = message;
    // Asked again about a call allowed before: it still may have run, for whoever reads it next.
    if (message.segments?.some(isAskedAgain)) {
        copy = { ...message, segments: message.segments.map((s) => (isAskedAgain(s) ? { ...s, status: 'aborted' as const, abortCause: 'page' as const } : s)) };
    }
    if (message.status === 'streaming' || message.status === 'pending' || message.isStreaming) {
        const { isStreaming: _live, ...rest } = copy;
        copy = { ...rest, ...(message.status === 'streaming' || message.status === 'pending' ? { status: 'completed' as const } : {}) };
    }
    if (!interrupted) return copy;
    if (isPaused(message)) return copy;
    return {
        ...copy,
        interrupted: 'page',
        ...(copy.segments ? {
            segments: copy.segments.map((s) => {
                const call = s as AparteToolCallSegment;
                return s.type === 'tool_call' && call.status === 'pending' && !call.queued
                    ? { ...call, status: 'aborted' as const, abortCause: 'page' as const }
                    : s;
            }),
        } : {}),
    };
}

/** A server's loop waits for the page's answer about one of its calls. */
const isPaused = (m: AparteMessage): boolean =>
    Boolean(m.deferredCalls?.length) || Boolean(m.segments?.some((s) => s.type === 'tool_call' && (s as AparteToolCallSegment).deferred));
/** A reply a chat left with something still to answer, or cut halfway. */
const isLeftOpen = (m: AparteMessage): boolean => m.interrupted === 'page' || isPaused(m) || leftOpenOf(m).length > 0;
/** Allowed before, and asked about again. Not one at work, whose sub-agent asks: nobody is asked about the call itself. */
const isAskedAgain = (s: AparteSegment): s is AparteToolCallSegment =>
    s.type === 'tool_call' && (s as AparteToolCallSegment).status === 'awaiting-approval' && (s as AparteToolCallSegment).approved === true && !(s as AparteToolCallSegment).mayHaveRun;

/** By name, what a chat of this page that went still has: it gives it back once the store has answered it. */
const ofTheGone = new Map<string, Promise<void>>();

/** What a call is taken by, across the pages that share the store. Its id says it within one reply, and within one agent. */
const callLock = (id: string, messageId: string, toolCallId: string, agentId = ''): string => `aparte:call:${id}:${messageId}:${agentId}:${toolCallId}`;

/**
 * The right to act on a call, taken once across the pages that share the store: nobody else holds it,
 * and the store still has the call open. Held until its end is written, so a page that looks meanwhile
 * neither runs it nor asks about it.
 */
async function claimCall(
    manager: AparteConversationManager, id: string, messageId: string, toolCallId: string,
    { mayHaveRun, allow, refused, kept }: Claim & { kept: boolean }, lock: (name: string) => Promise<(() => void) | null>,
): Promise<(() => void) | null> {
    const release = await lock(callLock(id, messageId, toolCallId));
    if (!release) return null;
    let mine = false;
    try {
        await manager.change(id, (stored) => {
            const message = stored && treeOf(stored).messages.find((n) => n.message.id === messageId)?.message;
            const row = message?.segments?.find((s) => isCall(s, toolCallId)) as AparteToolCallSegment | undefined;
            // Not written yet: only this page knows of it. Written, and gone from the conversation since: another
            // page took it away, and may have answered it first. A server's pause: its ticket lets one answer through.
            if (!row || row.deferred) { mine = row !== undefined || !stored || !kept; return null; }
            mine = leftOpenOf(message!).some((c) => c.toolCallId === toolCallId && (c.state === 'may-have-run') === mayHaveRun);
            if (!mine || !allow || mayHaveRun) return null;
            return withCall(stored!, messageId, toolCallId, { status: 'aborted', abortCause: 'page', approved: true });
        });
    } catch (error) {
        // Nobody can tell. The person answered, and the lock keeps the other pages of this browser away meanwhile.
        refused?.(error);
        return release;
    }
    if (mine) return release;
    release();
    return null;
}

/** A call stopped before it ran, whatever was written of its yes. */
const STOPPED = { status: 'aborted', abortCause: 'stopped', approved: undefined, mayHaveRun: undefined } as unknown as Partial<AparteToolCallSegment>;
/** A call nobody has answered, whatever was written of a yes that did nothing. */
const ASKED = { ...STOPPED, status: 'awaiting-approval', abortCause: undefined } as unknown as Partial<AparteToolCallSegment>;
const isCall = (s: AparteSegment, toolCallId: string): boolean => s.type === 'tool_call' && (s as AparteToolCallSegment).toolCall?.id === toolCallId;
/** A conversation with its messages as `put` gives them, on the path and in the tree. */
function withMessages<T extends Transcript>(record: T, put: (message: AparteMessage) => AparteMessage): T {
    const { tree } = record;
    return {
        ...record, messages: record.messages.map(put),
        ...(tree ? { tree: { ...tree, messages: tree.messages.map((n) => ({ ...n, message: put(n.message) })) } } : {}),
    };
}
/** A conversation with one of its calls changed. */
const withCall = <T extends Transcript>(record: T, messageId: string, toolCallId: string, change: Partial<AparteToolCallSegment>): T =>
    withMessages(record, (m) => (m.id !== messageId ? m : { ...m, segments: (m.segments ?? []).map((s) => (isCall(s, toolCallId) ? { ...s, ...change } as AparteSegment : s)) }));

/** Whether a chat holds the messages of a list as they were read, and nothing more. */
const isAsRead = (read: readonly AparteMessage[], { messages, tree }: Transcript): boolean =>
    read.length > 0 && messages.length === read.length && (tree?.messages.length ?? read.length) === read.length
    && read.every((m, i) => m.id === messages[i]!.id && changedInMessage(m, messages[i]!).length === 0);

/** What a keeper writes, read when it writes. */
export interface KeptChat {
    messages(): AparteMessage[];
    /** Every branch. `undefined`: an app's own binding, which has only a list. */
    tree(): ExportedMessageRepository | undefined;
    /** The reply being written, once it holds something to keep. */
    writing(): string | null;
    /** Told which conversation this is, once it is known. */
    named?(id: string | null): void;
    /** The conversation was read again from the store: show it as it stands there. */
    show(id: string): Promise<void> | void;
}

export interface KeeperOptions {
    /** How often a reply being written is saved, in ms. Absent: the manager's. */
    every?: number | false | undefined;
    /** A save the store refused. The manager holds what it held, and its next write carries it. */
    onError?: ((error: unknown) => void) | undefined;
    /** How a name is taken across the pages that share the store (`ApartePorts.lock`). */
    lock?: TakeLock | undefined;
}

export class ConversationKeeper implements ChatKeeper {
    private _id: string | null = null;
    /** The chat let go of it, and nothing goes on in it. */
    over = false;
    /** Its messages are on their way into the chat: what the chat holds meanwhile is not worth writing. */
    loading = false;
    /** The conversation as this chat last read or saved it: a save writes what it changed since. */
    private _base: Transcript = { messages: [] };
    /** The same, once the store said that it has it. */
    private _stored: Transcript = this._base;
    private _timer: ReturnType<typeof setInterval> | undefined;
    /** Another page answered: what this chat holds is behind, and not worth writing. */
    private _behind = false;
    private _creating: Promise<unknown> | null = null;

    constructor(
        private _chat: KeptChat,
        private _manager: () => AparteConversationManager | undefined,
        private readonly _options: KeeperOptions = {},
    ) {}

    /** The same messages are shown by another chat from now on, or by none. */
    follow(chat: KeptChat, manager: () => AparteConversationManager | undefined): void {
        this._chat = chat;
        this._manager = manager;
    }

    /** The conversation it writes. `null`: none yet, and nothing is written. */
    get id(): string | null { return this._id; }
    set id(id: string | null) {
        if (id === this._id) return;
        this._id = id;
        this._chat.named?.(id);
    }

    /** The conversation as it was read: what the next save is compared with. */
    opened(id: string | null, { messages, tree }: Transcript = { messages: [] }): void {
        this.id = id;
        this._base = this._stored = { messages, tree };
        this._behind = false;
    }

    /** From what it holds now, which may be behind what another chat wrote: only what is written here from now on is new. */
    fromHere(id: string): void { this.opened(id, ownCopy(this._mine(null))); }

    /** Let go of, for another: what the chat held is still that conversation, and says so to whoever kept its session. */
    left(): void {
        this.over = true;
        this._id = null;
        this.opened(null);
    }

    /**
     * The chat goes, or what it left is cut: what it holds now is its last word, in `id` even while the store still
     * creates it. Not what its turn closes after that, which the next page asks again. Cut the turn first: what had
     * not left is put back at once, and that is what is kept.
     */
    last(id: string, cut: string | null): Promise<void> {
        this.turnEnded();
        this._gone = true;
        for (const [name, over] of this._names) ofTheGone.set(name, over);
        const manager = this._manager(), { messages, tree } = this._mine(cut);
        this.follow({ ...this._chat, messages: () => messages, tree: () => tree, writing: () => null, show() { /* nobody shows it */ } }, () => manager);
        this.id ??= id;
        return this.write();
    }

    /**
     * The same chat again, after its {@link last} word: it writes what is said there from now on, and what the app
     * wrote there meanwhile. Not what the cut drew since in a reply it left open (a question closed), which is
     * nobody's word: that reply is taken as it stands, and what was kept of it stays.
     */
    back(chat: KeptChat, manager: () => AparteConversationManager | undefined): boolean {
        this._gone = false;
        this.follow(chat, manager);
        if (this._id === null || !treeOf(this._base).messages.some(({ message }) => isLeftOpen(message))) return false;
        const now = new Map(treeOf(this._mine(null)).messages.map(({ message }) => [message.id, message] as const));
        this._base = withMessages(this._base, (m) => (isLeftOpen(m) ? now.get(m.id) ?? m : m));
        return true;
    }

    /** The turn is cut under a chat that stays (its client goes, and another may come): its {@link last} word, until it is {@link back}. */
    cut(): () => void {
        const { _chat: chat, _manager: manager, _id: id } = this;
        if (id === null) return () => { /* kept nowhere */ };
        this.last(id, chat.writing()).catch((error: unknown) => console.warn('[aparte] The conversation could not be saved; the next save tries again.', error));
        const held = this._chat;
        return () => { if (this._chat === held) this.back(chat, manager); };
    }

    /** The store refused a write of it, and waits for the next one. */
    get owed(): boolean { return this._id !== null && this._manager()?.owes(this._id) === true; }
    /** The question of the last message is on its way to the store: what is shown is ahead of what is saved. */
    get arriving(): boolean { return this._creating !== null; }
    /** The first message is on its way, with the conversation it creates: what must be on the disk waits for it. */
    creating(run: Promise<unknown>): void {
        const mine: Promise<unknown> = this._creating = run.catch(() => { /* whoever creates it says so */ }).then(() => { if (this._creating === mine) this._creating = null; });
    }

    /**
     * Save the conversation. `cut`: the reply being written, saved as interrupted
     * (`AparteMessage.interrupted`) — the page is going, or the chat is. `writing`: or it goes on, and
     * is only written down on the way (see `updateMessages`).
     *
     * Everything up to the store's own write is done before this returns: a chat may be emptied, or
     * hand its messages to another conversation, on the very next line.
     */
    async write(cut: string | null = null, writing = false): Promise<void> {
        const { id } = this;
        const manager = this._manager();
        // Not while the messages are on their way: the chat shows an empty transcript then, and a
        // save — an abort landing after a switch, a path change, a send — would write that
        // emptiness over the stored ones. Nor in a conversation the manager does not hold yet (its list is on its
        // way): counted as saved, it would read as removed there at the next write.
        if (!id || !manager || this.loading || this._behind || !manager.isLoaded(id) || !this._record(id)) return;
        const mine = this._mine(cut);
        // A conversation saved as a list (1.x) is not written again for being opened: what a load closed for want
        // of somebody to ask would be closed for the page that can. Not while the store owes a write of it.
        if (!this._base.tree && !manager.owes(id) && isAsRead(this._base.messages, mine)) return;
        const saved = this._with(mine, this._record(id));
        const written = manager.updateMessages(id, saved.messages, saved.tree, { writing });
        const now = this._record(id);
        const base = this._base = saved !== mine || !now ? ownCopy(mine) : { messages: now.messages, tree: now.tree };
        try {
            await written;
            this._stored = base;
        } catch (error) {
            if (!this._options.onError) throw error;
            this._options.onError(error);
        }
    }

    /** What the chat holds now, as it is saved. */
    private _mine(cut: string | null): Transcript {
        const tree = this._chat.tree();
        return {
            messages: this._chat.messages().map((m) => savedCopy(m, m.id === cut)),
            ...(tree ? {
                tree: {
                    headId: tree.headId,
                    messages: tree.messages.map(({ message, parentId }) => ({ message: savedCopy(message, message.id === cut), parentId })),
                },
            } : {}),
        };
    }
    private _record(id: string): AparteConversation | undefined { return this._manager()?.conversations.find((c) => c.id === id); }
    /**
     * `mine`, on the conversation as it stands: somebody else may have written in it since, another
     * chat of the page or another tab the manager heard of. What this chat changed goes on it, never
     * over it. `mine` itself when nobody did.
     */
    private _with(mine: Transcript, stands: AparteConversation | undefined): Transcript {
        return !stands || (stands.messages === this._base.messages && stands.tree === this._base.tree)
            ? mine : mergeTranscripts(this._base, mine, stands);
    }
    /** The conversation with what somebody else wrote in it, taken as read; `null` when nobody did. */
    news(): Transcript | null {
        const stands = this._id === null || this.loading || this._behind || !this._manager()?.isLoaded(this._id) ? undefined : this._record(this._id);
        if (!stands) return null;
        const mine = this._mine(null), all = this._with(mine, stands);
        this._base = { messages: stands.messages, tree: stands.tree };
        return all === mine ? null : all;
    }
    writing(): string | null { return this._chat.writing(); }

    private _every(): number | false { return this._options.every ?? this._manager()?.saveWhileStreaming ?? 5000; }

    /** The reply being written, as it stands — unless `saveWhileStreaming` is `false`. */
    writeNow(): void {
        const cut = this._chat.writing();
        if (cut && this._every() !== false) this.write(cut, true).catch((error: unknown) => console.warn('[aparte] The reply being written could not be saved; the next save tries again.', error));
    }
    turnStarted(): void {
        this.turnEnded();
        const every = this._every();
        if (every !== false && every > 0) this._timer = setInterval(() => this.writeNow(), every);
    }
    turnEnded(): void { clearInterval(this._timer); this._timer = undefined; }

    // ── what a turn asks of it (`ChatKeeper`) ──────────────────────────────
    /** The conversation is on its way: its name is enough, its title may take a while. */
    private async _named(): Promise<void> { if (this._id === null) await this._creating; }
    async save(): Promise<void> {
        await this._named();
        const cut = this._chat.writing();
        await this.write(cut, cut !== null);
        if (this._id) await this._manager()?.written(this._id);
    }
    async claim(messageId: string, toolCallId: string, how: Claim): Promise<(() => void) | null> {
        await this._named();
        const manager = this._manager();
        if (!manager || !this._id) return () => { /* kept nowhere: nobody else has it */ };
        this._claimed = { id: this._id, manager };
        const kept = !manager.owes(this._id) && Boolean(this._storedMessage(messageId)?.segments?.some((s) => isCall(s, toolCallId)));
        return claimCall(manager, this._id, messageId, toolCallId, { ...how, kept }, (name) => this._lock(name));
    }
    /** The names this keeper has, or is taking, each with what is over once it is given back. */
    private readonly _names = new Map<string, Promise<void>>();
    /** Its last word is said: what it takes from here on, it gives back. */
    private _gone = false;
    /** `name`, across the pages that share the store. A chat of this page that went is waited for: what it knows of it is on its way there. */
    private async _lock(name: string): Promise<(() => void) | null> {
        for (let theirs = ofTheGone.get(name); theirs; theirs = ofTheGone.get(name)) await theirs;
        let back!: () => void;
        const over = new Promise<void>((resolve) => { back = resolve; });
        const free = (): void => {
            if (this._names.get(name) === over) this._names.delete(name);
            if (ofTheGone.get(name) === over) ofTheGone.delete(name);
            back();
        };
        this._names.set(name, over);
        if (this._gone) ofTheGone.set(name, over);
        try {
            const release = await (this._options.lock ?? takeLock)(name);
            if (release) return () => { void Promise.resolve(release()).then(free, free); };
        } catch (error) {
            free();
            throw error;
        }
        free();
        return null;
    }
    async freed(messageId: string, { toolCallId, agentId }: PausedCall): Promise<boolean> {
        const id = this._id;
        if (id === null) return false;
        const release = await (this._options.lock ?? takeLock)(callLock(id, messageId, toolCallId, agentId), true);
        await release?.();
        return release !== null && this._id === id;
    }
    /** A message as the store is known to have it. */
    private _storedMessage(messageId: string): AparteMessage | undefined { return treeOf(this._stored).messages.find((n) => n.message.id === messageId)?.message; }
    async reserve(messageId: string, { toolCallId, agentId }: PausedCall, begun = false): Promise<(() => void) | null> {
        await this._named();
        const id = this._id, manager = this._manager();
        if (!manager || !id) return () => { /* kept nowhere: nobody else has it */ };
        const release = await this._lock(callLock(id, messageId, toolCallId, agentId));
        if (!release || begun) return release;
        const paused = (m: AparteMessage | null | undefined) => m?.deferredCalls?.find((c) => c.toolCallId === toolCallId && c.agentId === agentId);
        /** A sub-agent's call the store had, and has no more: another page answered it. */
        const had = agentId !== undefined && !manager.owes(id) && paused(this._storedMessage(messageId)) !== undefined;
        let mine = true;
        try {
            await manager.change(id, (stored) => {
                const message = stored && treeOf(stored).messages.find((n) => n.message.id === messageId)?.message;
                const row = agentId === undefined ? message?.segments?.find((s) => isCall(s, toolCallId)) as AparteToolCallSegment | undefined : undefined;
                const stands = row ? row.deferred : paused(message);
                // A save made before the pause shows it cut by the page: the disk is behind, nobody ended it.
                const over = row && (row.status === 'resolved' || row.status === 'failed' || row.status === 'rejected' || (row.status === 'aborted' && row.abortCause !== 'page'));
                mine = !stands?.begun && !stands?.outcome && !over && !(had && message && !stands);
                return null;
            });
        } catch {
            return release;
        }
        if (mine) return release;
        release();
        return null;
    }
    /** Where the last call was taken: its yes is there, whatever this chat shows by the time it is taken back. */
    private _claimed: { readonly id: string; readonly manager: AparteConversationManager } | null = null;
    async takeBack(messageId: string, toolCallId: string, asks = false): Promise<void> {
        if (!this._claimed) return;
        const { id, manager } = this._claimed;
        // After the save of the stop, which took the yes for another page's: neither page nor disk keeps it.
        await manager.change(id, (stored) => {
            const row = stored && treeOf(stored).messages.find((n) => n.message.id === messageId)?.message.segments?.find((s) => isCall(s, toolCallId)) as AparteToolCallSegment | undefined;
            return row?.approved ? withCall(stored!, messageId, toolCallId, asks ? ASKED : STOPPED) : null;
        });
        await manager.reload(id);
    }
    async goOn(messageId: string): Promise<(() => void) | null> {
        await this._named();
        const id = this._id, manager = this._manager();
        if (!manager || !id) return () => { /* kept nowhere: nobody else has it */ };
        const release = await this._lock(`aparte:reply:${id}:${messageId}`);
        if (!release) return null;
        let mine = false;
        try {
            // The store's own copy, not the one this page read when it opened.
            await manager.change(id, (stored) => {
                const nodes = stored ? treeOf(stored).messages : [];
                const theirs = nodes.find((n) => n.message.id === messageId)?.message.segments?.at(-1);
                const here = this._chat.messages().find((m) => m.id === messageId)?.segments?.at(-1);
                // Behind this page, after a refusal: it has what this page last wrote there, and nobody went on.
                const ours = this._storedMessage(messageId)?.segments?.at(-1);
                mine = !theirs || ((theirs.id === here?.id || theirs.id === ours?.id) && !nodes.some((n) => n.parentId === messageId));
                return null;
            });
        } catch {
            return release;
        }
        if (mine) return release;
        release();
        return null;
    }
    lost(): void { this._behind = true; }
    overtaken(messageId: string): boolean {
        const calls = (tree: ExportedMessageRepository | undefined): string => JSON.stringify((tree?.messages.find((n) => n.message.id === messageId)?.message.segments ?? [])
            .flatMap((s) => (s.type === 'tool_call' ? [[(s as AparteToolCallSegment).toolCall?.id, (s as AparteToolCallSegment).status]] : [])));
        const record = this._id === null ? undefined : this._record(this._id);
        return record !== undefined && calls(treeOf(record)) !== calls(treeOf(this._mine(null)));
    }
    async reload(free: () => boolean): Promise<boolean> {
        const id = this._id;
        try {
            const read = id !== null && await this._manager()?.reload(id);
            if (!read || this._id !== id) return true;
            if (!free()) return false;
            // What was said here since goes on it first: a reply may have begun and ended while it was read.
            this._behind = false;
            await this.write();
            if (this._id !== id) return true;
            if (!free()) return false;
            await this._chat.show(id);
            return true;
        } finally {
            // Read or not, what comes next is saved: on the conversation as it stands, never over an answer given elsewhere.
            this._behind = false;
        }
    }
}
