/**
 * What writes one chat's conversation, and the only thing that does: for a session (`linkConversation`)
 * and for a chat of the page (the controller). It holds the messages it writes, never the element that
 * shows them: a chat that opens another conversation gets another keeper, and this one goes on writing
 * the conversation that was left.
 */
import type { ExportedMessageRepository } from '../runtime/message-repository.js';
import type { AparteMessage } from '../types/models.js';
import type { AparteToolCallSegment } from '../types/segments.js';
import { ownCopy } from '../utils/own-copy.js';
import type { AparteConversationManager } from './conversation-manager.js';
import { mergeTranscripts, type Transcript } from './merge.js';
import type { AparteConversation } from './types.js';

/**
 * The copy of a message that is saved: never streaming — a reload must not come back to a turn
 * still running, whose open message would refuse the next reply's writes — and, for the reply
 * of a turn the page cut (`interrupted`), marked so, a call still running closed as cut by the
 * page (`abortCause: 'page'`: the row says why, and the model reads that it may have run). A call
 * waiting for the person's approval, or for its turn behind another, did not run: it is left to
 * the reload, which closes it as stopped. The live message is never touched.
 */
function savedCopy(message: AparteMessage, interrupted: boolean): AparteMessage {
    let copy = message;
    if (message.status === 'streaming' || message.status === 'pending' || message.isStreaming) {
        const { isStreaming: _live, ...rest } = message;
        copy = { ...rest, ...(message.status === 'streaming' || message.status === 'pending' ? { status: 'completed' as const } : {}) };
    }
    if (!interrupted) return copy;
    const paused = Boolean(message.deferredCalls?.length)
        || Boolean(message.segments?.some((s) => s.type === 'tool_call' && (s as AparteToolCallSegment).deferred));
    if (paused) return copy;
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

/** What a keeper writes, read when it writes. */
export interface KeptChat {
    messages(): AparteMessage[];
    /** Every branch. `undefined`: an app's own binding, which has only a list. */
    tree(): ExportedMessageRepository | undefined;
    /** The reply being written, once it holds something to keep. */
    writing(): string | null;
    /** Told which conversation this is, once it is known. */
    named?(id: string | null): void;
}

export interface KeeperOptions {
    /** How often a reply being written is saved, in ms. Absent: the manager's. */
    every?: number | false | undefined;
    /** A save the store refused. The manager holds what it held, and its next write carries it. */
    onError?: ((error: unknown) => void) | undefined;
}

export class ConversationKeeper {
    private _id: string | null = null;
    /** Its messages are on their way into the chat: what the chat holds meanwhile is not worth writing. */
    loading = false;
    /** The conversation as this chat last read or saved it: a save writes what it changed since. */
    private _base: Transcript = { messages: [] };
    private _timer: ReturnType<typeof setInterval> | undefined;

    constructor(
        private readonly _chat: KeptChat,
        private readonly _manager: () => AparteConversationManager | undefined,
        private readonly _options: KeeperOptions = {},
    ) {}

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
        this._base = { messages, tree };
    }

    /**
     * Save the conversation. `cut`: the reply being written, saved as interrupted
     * (`AparteMessage.interrupted`) — the page is going, or the chat is.
     *
     * Everything up to the store's own write is done before this returns: a chat may be emptied, or
     * hand its messages to another conversation, on the very next line.
     */
    async write(cut: string | null = null): Promise<void> {
        const { id } = this;
        const manager = this._manager();
        // Not while the messages are on their way: the chat shows an empty transcript then, and a
        // save — an abort landing after a switch, a path change, a send — would write that
        // emptiness over the stored ones.
        if (!id || !manager || this.loading || !manager.isLoaded(id)) return;
        const mine = this._mine(cut);
        const saved = this._with(mine, this._record(id));
        const written = manager.updateMessages(id, saved.messages, saved.tree);
        const now = this._record(id);
        this._base = saved !== mine || !now ? ownCopy(mine) : { messages: now.messages, tree: now.tree };
        try {
            await written;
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
        const stands = this._id === null || this.loading || !this._manager()?.isLoaded(this._id) ? undefined : this._record(this._id);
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
        if (cut && this._every() !== false) void this.write(cut);
    }
    turnStarted(): void {
        this.turnEnded();
        const every = this._every();
        if (every !== false && every > 0) this._timer = setInterval(() => this.writeNow(), every);
    }
    turnEnded(): void { clearInterval(this._timer); this._timer = undefined; }
}
