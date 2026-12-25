/**
 * A session and the conversation it is kept in: opened when it exists, created by the first message
 * when there is none, saved as it goes, and never written over what another chat or another tab wrote
 * in it.
 */
import { internalsOf } from '../session/session-internals.js';
import type { AparteChatSession, AparteUnsubscribe } from '../types/session.js';
import { ownCopy } from '../utils/own-copy.js';
import { onPageLeaves } from '../utils/page-leaves.js';
import { chatsOn, enrol, type ChatOn } from './chats-on.js';
import { ConversationKeeper } from './conversation-keeper.js';
import type { AparteConversationManager } from './conversation-manager.js';
import { treeOf, type Transcript } from './merge.js';

export interface AparteConversationLinkOptions {
    /** The conversation to open. None: the first message creates one. */
    id?: string | null;
    /** How often a reply being written is saved, in ms; `false`: only its end. Default: the manager's. */
    saveWhileStreaming?: number | false;
    /** A save the store refused; the next one carries what it held. Default: a console warning. */
    onSaveError?(error: unknown): void;
    /** The first message created the conversation. */
    onCreated?(id: string): void;
}
export interface AparteConversationLink {
    /** Settles once the conversation is open. `false`: there is no such conversation, or it could not be read, and the first message creates one. */
    readonly ready: Promise<boolean>;
    /** Save now, and wait for the store's answer: for an app about to go to the background. A refusal goes to `onSaveError`. */
    save(): Promise<void>;
    /** Save, and stop following. The session goes on, kept nowhere. */
    dispose(): void;
}

/**
 * Keep a session in a conversation. One conversation per session: to show another, make another session.
 * Disposing of the session disposes of its link.
 */
export function linkConversation(session: AparteChatSession, manager: AparteConversationManager, options: AparteConversationLinkOptions = {}): AparteConversationLink {
    const inside = internalsOf(session);
    const { store, turn } = inside;
    let over = false;
    /** The first message, on its way with the conversation it creates. */
    let creating: Promise<void> | null = null;
    const off: AparteUnsubscribe[] = [];

    const failed = options.onSaveError?.bind(options)
        ?? ((error: unknown): void => console.warn('[aparte] The conversation could not be saved; the next save tries again.', error));
    const keeper = new ConversationKeeper({
        messages: () => store.getMessages(),
        tree: () => store.exportTree(),
        writing() {
            const reply = turn.runningId === null ? undefined : store.getMessage(turn.runningId);
            return reply && ((reply.content ?? '').trim() || reply.segments?.length) ? reply.id : null;
        },
        named: (id) => { store.conversationId = id; },
        show(id) {
            const record = manager.conversations.find((c) => c.id === id);
            if (!record || over) return;
            keeper.opened(id, record);
            show(record);
            void session.resume();
        },
    }, () => manager, { every: options.saveWhileStreaming, onError: failed, lock: inside.lock });
    store.keeper = keeper;
    const seat: ChatOn = { takesUp: (id) => { if (keeper.id === id) void turn.takeUp(() => !over && keeper.id === id); } };
    enrol(manager, seat, true);
    off.push(() => enrol(manager, seat, false));
    let soon = false;
    /** Once the turn wrote its end, which follows the event that says it; and once for all that changes in the same breath: a list set whole is a change a message. */
    const writeSoon = (): void => {
        if (soon) return;
        soon = true;
        void Promise.resolve().then(() => {
            soon = false;
            return over ? undefined : keeper.write();
        });
    };

    const show = (record: Transcript): void => {
        keeper.loading = true;
        try {
            store.clear();
            store.importTree(ownCopy(treeOf(record)));
        } finally { keeper.loading = false; }
    };
    const open = async (id: string): Promise<boolean> => {
        try {
            if (!manager.initialized) await manager.init();
            if (!manager.isLoaded(id)) await manager.ensureFull(id);
        } catch (error) {
            console.warn('[aparte] The conversation could not be read:', id, error);
        }
        const record = manager.isLoaded(id) ? manager.conversations.find((c) => c.id === id) : undefined;
        if (over || !record) return false;
        keeper.opened(id, record);
        show(record);
        // A turn a server paused is answered on: once this settled, as every action.
        void session.resume();
        return true;
    };

    off.push(session.on('sent', ({ messageId }) => {
        const message = store.getMessage(messageId);
        if (!message) return;
        const add = (id: string): Promise<void> => manager.addMessage(id, message);
        if (keeper.id) { void add(keeper.id).catch(failed); return; }
        if (creating) return;
        creating = (async () => {
            const made = manager.createNew((message.content ?? '').toString().trim());
            // The manager names it at once: the reply that begins now is in it, its tools and its runner are told.
            store.conversationId = manager.activeId;
            const { id } = await made;
            keeper.opened(id);
            options.onCreated?.(id);
            await add(id);
            // A reply that ended meanwhile found nowhere to be saved.
            if (!turn.busy) await keeper.write();
        })().catch(failed).finally(() => { creating = null; });
        keeper.creating(creating);
    }));
    off.push(session.on('message-start', () => keeper.turnStarted()));
    for (const end of ['message-done', 'message-error', 'message-aborted'] as const) off.push(session.on(end, () => { keeper.turnEnded(); writeSoon(); }));
    off.push(session.on('message-paused', writeSoon));
    // What the app writes itself between two replies: a note, an advisor's message, another version.
    let ticking = false;
    off.push(store.subscribe(({ type }) => {
        if (type === 'conversation' || keeper.loading || turn.busy) return;
        // A reply the app writes itself, word by word: on the way, like one of ours, then its end.
        const writes = store.streamingId !== null;
        if (writes && !ticking) keeper.turnStarted();
        if (!writes && ticking) keeper.turnEnded();
        ticking = writes;
        if (!writes) writeSoon();
    }));
    off.push(manager.subscribe((rows) => {
        if (!keeper.id || !manager.initialized) return;
        if (!rows.some((c) => c.id === keeper.id)) {
            // Deleted, here or elsewhere: nothing of it is written again, and the next message starts another.
            keeper.opened(null);
            session.setMessages([]);
            return;
        }
        // What somebody else wrote comes in between two replies, never during one.
        const news = turn.busy ? null : keeper.news();
        if (!news) return;
        show(news);
        // With what this chat had not written yet, if anything.
        writeSoon();
    }));
    off.push(onPageLeaves(() => keeper.writeNow()));

    const dispose = (): void => {
        if (over) return;
        over = true;
        // Now, while the reply stands as it came; and once more if its conversation is still being created.
        const id = keeper.id ?? (creating ? store.conversationId : null), left = turn.busy;
        if (id !== null) void keeper.last(id, keeper.writing());
        if (creating) void creating.then(() => keeper.write());
        for (const stop of off.splice(0)) stop();
        if (id !== null && left) for (const other of chatsOn(manager)) other.takesUp?.(id);
        if (store.keeper === keeper) store.keeper = null;
    };
    off.push(inside.onDispose(dispose));

    const ready = options.id ? open(options.id)
        : manager.initialized ? Promise.resolve(true)
        // Its list is what says that a conversation was deleted, or written in elsewhere.
        : manager.init().then(() => true, (error: unknown) => { console.warn('[aparte] The conversations could not be read:', error); return true; });
    if (options.id) inside.openingUntil(ready);
    return {
        ready,
        async save() {
            await ready;
            await keeper.save();
        },
        dispose,
    };
}
