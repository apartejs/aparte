/**
 * The conversations whose reply goes on while no chat shows them: the person asked, then opened
 * another. Each keeps its own messages, its own turn and the keeper that saves it, so whichever chat
 * opens the conversation again gets the reply itself and not a copy. One list per manager.
 *
 * Nothing is kept once a reply has ended and is saved: the conversation is a record like the others.
 */
import type { QueuedMessage } from '../session/chat-queue.js';
import type { ChatStore } from '../session/chat-store.js';
import { onPageLeaves } from '../utils/page-leaves.js';
import { ConversationKeeper } from './conversation-keeper.js';
import type { AparteConversationManager } from './conversation-manager.js';
import { conversationStatusOf, tellConversationStatus } from './conversation-status.js';
import { treeOf } from './merge.js';

/** What the chat that is left gives with it. */
export interface Left {
    readonly id: string;
    readonly store: ChatStore;
    readonly keeper: ConversationKeeper;
    /** The chat that left it: gone, it takes the reply with it. */
    readonly owner: object;
    /** A server's pause: it waits for the person, and is no item of `store.waits`. */
    readonly paused: boolean;
    /** The conversation is still being created, by the chat that sent its first message. */
    readonly creating: Promise<unknown> | null;
    /** Ask the app whether a message that waited may go (`aparte-before-send`). */
    maySend(message: QueuedMessage): boolean;
    /** Cut, nothing sends what waited: it is put away for the next time the conversation is opened there. */
    putAway(waiting: QueuedMessage[]): void;
}

export interface Live extends Left {
    /** A chat shows it again: it is not this file's any more. */
    take(): Live;
    /** Cut it, and keep what came. */
    cut(): void;
}

/** By conversation, the last one left at the end: two chats may have been answering in it. */
const lists = new WeakMap<AparteConversationManager, Map<string, Live[]>>();
const owned = new WeakMap<object, Set<Live>>();

/** The conversation, when it answers out of sight. */
export function liveOf(manager: AparteConversationManager | undefined, id: string): Live | undefined {
    return manager && lists.get(manager)?.get(id)?.at(-1);
}
/** Every reply `owner` left, whichever manager it had then. */
export function livesOf(owner: object): Live[] { return [...owned.get(owner) ?? []]; }

/** The conversation goes on from here, seen by nobody, until a chat takes it back or it is over. */
export function keepLive(manager: AparteConversationManager, left: Left): Live {
    const { id, store, keeper, owner } = left;
    const list = lists.get(manager) ?? new Map<string, Live[]>();
    lists.set(manager, list);
    const mine = owned.get(owner) ?? new Set<Live>();
    owned.set(owner, mine);

    let here = true;
    let { paused } = left;
    /** How the last reply ended. Only one that ended well lets what waits go. */
    let ended: 'done' | 'error' | 'aborted' | null = null;
    /** One being created is not in the list yet: that is not a deleted one. */
    let listed = manager.conversations.some((c) => c.id === id);
    const off: (() => void)[] = [];

    /** The store refused: what is written stays here, and goes with the next write. */
    const save = (run: Promise<unknown>): Promise<boolean> => run.then(() => true, (error: unknown) => {
        console.warn('[aparte] A conversation that is not on screen could not be saved:', id, error);
        return false;
    });
    const tell = (): void => {
        if (!here || !store.busy) return;
        const now = conversationStatusOf(id);
        // Only the host knows when a turn it queued is served.
        const status = store.waits.list.length > 0 || paused ? 'waiting' : now === 'queued' ? 'queued' : 'running';
        if (status !== now) tellConversationStatus(id, status);
    };
    const leave = (): void => {
        if (!here) return;
        here = false;
        store.goesOn = false;
        for (const stop of off.splice(0)) stop();
        const others = (list.get(id) ?? []).filter((one) => one !== live);
        if (others.length > 0) list.set(id, others);
        else list.delete(id);
        mine.delete(live);
    };
    /** Nothing is under way any more: the next message goes, or the conversation is a record again. */
    const rested = (): void => {
        if (!here || store.busy) return;
        const next = ended === 'done' && !store.queue.held ? store.queue.items[0] : undefined;
        if (next && left.maySend(next)) {
            const { id: _id, ...draft } = store.queue.take(next.id)[0]!;
            ended = null;
            store.send(draft);
            // The question with nobody to see it: on the disk at once.
            void save(keeper.write());
            return;
        }
        store.queue.hold(true);
        // The person stopped it: there is nothing to come and read.
        const status = ended === null || ended === 'aborted' ? null : 'unread';
        const others = (list.get(id) ?? []).some((one) => one !== live && one.store.busy);
        if (!others && conversationStatusOf(id) !== status) tellConversationStatus(id, status);
        // A first message may still be on its way to the store, with the conversation it creates.
        void save(keeper.save()).then((saved) => { if (saved && !store.busy && store.queue.items.length === 0) leave(); });
    };

    off.push(
        store.hear((name) => {
            const what = name.replace('aparte-message-', '');
            if (what === 'paused') paused = true;
            if (what === 'resumed') paused = false;
            if (what === 'start') keeper.turnStarted();
            if (what === 'done' || what === 'error' || what === 'aborted') {
                ended = what;
                keeper.turnEnded();
                // Once the turn wrote its end, which it does after it said so.
                queueMicrotask(() => { if (here) void save(keeper.write()); });
            }
            if (what === 'paused') queueMicrotask(() => { if (here) void save(keeper.write(keeper.writing(), true)); });
            tell();
        }),
        store.waits.subscribe(tell),
        store.onRest(rested),
        onPageLeaves(() => keeper.writeNow()),
        manager.subscribe((all) => {
            const row = all.find((c) => c.id === id);
            if (row) listed = true;
            if (!listed || (row && !row.archivedAt)) return;
            // Deleted: a save would bring it back.
            if (!row) keeper.lost();
            live.cut();
        }),
    );
    const live: Live = {
        ...left,
        get paused() { return paused; },
        take() { leave(); return live; },
        cut() {
            if (!here) return;
            const reply = keeper.writing();
            // What was open stays open there, for the next page: the turn that ends now has nothing more to save.
            if (store.keeper === keeper) store.keeper = null;
            // A pause is saved, and its conversation goes on waiting.
            const waits = paused;
            leave();
            const waiting = store.queue.take();
            if (waiting.length > 0) left.putAway(waiting);
            store.stop('page');
            void save(keeper.last(id, reply));
            if (!waits && conversationStatusOf(id) !== null) tellConversationStatus(id, null);
        },
    };
    list.set(id, [...list.get(id) ?? [], live]);
    mine.add(live);
    store.goesOn = true;
    tell();
    // It may have ended while the chat was changing.
    queueMicrotask(rested);
    return live;
}

/**
 * A conversation left with nothing under way: what somebody who holds it writes there from now on (a summary
 * asked for while it was open) is saved in it, over what others wrote since. Nothing here holds it: with its
 * last holder, it is gone.
 */
export function saveLeft(manager: AparteConversationManager, id: string, store: ChatStore): void {
    const record = manager.conversations.find((c) => c.id === id);
    if (!record || !manager.isLoaded(id)) return;
    const keeper = new ConversationKeeper(unseen(store, manager), () => manager);
    keeper.opened(id, record);
    let soon = false;
    store.subscribe(({ type }) => {
        if (soon || type === 'conversation' || type === 'step' || store.headId === null) return;
        soon = true;
        queueMicrotask(() => {
            soon = false;
            keeper.write().catch((error: unknown) => console.warn('[aparte] A conversation that is not on screen could not be saved:', id, error));
        });
    });
}

/** What a keeper writes of a conversation no chat shows. */
export function unseen(store: ChatStore, manager: AparteConversationManager): Parameters<ConversationKeeper['follow']>[0] {
    return {
        messages: () => store.getMessages(),
        tree: () => store.exportTree(),
        writing: () => store.writing,
        named: (id) => { store.conversationId = id; },
        show(id) {
            const row = manager.conversations.find((c) => c.id === id);
            if (!row) return;
            store.clear();
            store.importTree(treeOf(row));
        },
    };
}
