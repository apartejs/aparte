import type { AparteContextSummary, AparteMessage } from '../types/models.js';
import type { AparteConversation, AparteStorageAdapter } from './types.js';
import type { ExportedMessageRepository } from '../runtime/message-repository.js';
import { APARTE_CONVERSATION_SCHEMA_VERSION } from './types.js';
import { uuid } from '../utils/uuid.js';
import { adoptMessageSegments } from '../utils/segments.js';
import { ownCopy } from '../utils/own-copy.js';
import { takeLock } from '../utils/page-lock.js';
import { callsMoved, stableStringify, withoutDerived } from './content.js';
import { mergeRecords, mergeTranscripts } from './merge.js';

/** What {@link AparteConversationManager.subscribe} calls with the list, on every change. */
export type AparteConversationsListener = (conversations: AparteConversation[]) => void;

/**
 * Titles a conversation from its first user message.
 *
 * Receives the message's text and the message itself, and returns the title —
 * synchronously or not. An empty answer, or a throw, leaves
 * the default title (the text as typed), so a titler that fails never loses the
 * message from the sidebar. Registered with `AparteConversationManager.setTitleProvider`;
 * `@aparte/plugin-titler` binds one to an aparte-titler model.
 */
export type AparteConversationTitleProvider = (text: string, message: AparteMessage) => string | Promise<string>;

export interface ConversationManagerOptions {
    /**
     * Titles a new conversation from its first user message, instead of the default
     * (the message's text). Same as calling `setTitleProvider` after construction.
     */
    titleProvider?: AparteConversationTitleProvider;
    /**
     * Opt-in history retention. When set, `updateMessages()` trims a persisted
     * conversation to at most `maxMessages` on the active path (dropping the
     * oldest history and the branches hanging off it) before writing to storage.
     * Omit for unbounded history (the default) — retention is a deliberate
     * consumer choice, never silent.
     */
    retention?: { maxMessages: number };
    /**
     * The order of `activeConversations` and `archivedConversations`: `'updated'` (the default),
     * newest change of content first, a reply that ends included, as most chat products order
     * them; `'created'`, newest started first, so a conversation keeps its place while its reply
     * ends; or a compare function of your own (the person's last message, say). A conversation
     * list draws its date groups from each row's `updatedAt`: with another order, hand it the
     * date you order by, or the groups and the order disagree.
     */
    orderBy?: 'updated' | 'created' | ((a: AparteConversation, b: AparteConversation) => number);
    /**
     * How often, in milliseconds, a reply that is still being written is saved — and it is
     * also saved when the page is hidden or closes, marked `interrupted: 'page'`, so a reload
     * keeps what had arrived. Default: `5000`. A write that changes nothing is skipped. `false`
     * saves a reply only when it ends, as before 1.18: what a reload lost mid-reply was lost.
     *
     * A store that writes asynchronously (IndexedDB, a server) may not finish a write started
     * as the page closes; the periodic save is what such a store can rely on.
     */
    saveWhileStreaming?: number | false;
    /**
     * Whether a reply goes on when its chat opens another conversation: written, its tools run, and
     * saved, out of sight. Default: `true`. `false` cuts it, as in 1.x: the request is aborted and
     * what had arrived is kept. A reply costs its tokens whether or not somebody comes back to read it.
     */
    backgroundReplies?: boolean;
}

/**
 * Pure retention transform: keep at most `maxMessages` on the active path.
 *
 * Keeps the subtree rooted at the new-oldest kept message (so recent history AND
 * recent branches survive) and drops everything before it. Exported for testing.
 *
 * A checkpoint (`contextSummary`) the cut falls after is not lost with the messages it
 * sat among: the new first message inherits it — the same summary and date, its count
 * raised by the messages the cut takes after the checkpoint's own position. Without it
 * a trimmed conversation would send the model no summary of what came before and no
 * originals either, which is how retention would quietly undo a compaction.
 */
export function applyRetention(
    messages: AparteMessage[],
    tree: ExportedMessageRepository | undefined,
    maxMessages: number,
): { messages: AparteMessage[]; tree: ExportedMessageRepository | undefined } {
    if (maxMessages <= 0 || messages.length <= maxMessages) return { messages, tree };
    const cutIndex = messages.length - maxMessages;
    const trimmedFlat = messages.slice(cutIndex);
    const first = trimmedFlat[0];
    const cutoffId = first?.id;

    // The latest checkpoint of the path, when the cut leaves it behind.
    let inherited: AparteContextSummary | undefined;
    for (let i = messages.length - 1; i >= 0; i--) {
        const own = messages[i]!.contextSummary;
        if (!own) continue;
        if (i < cutIndex) {
            // A carrier the summary covered is counted already; the inheritor is kept, so the
            // checkpoint it gets does not cover it.
            const { includesSelf, ...rest } = own;
            inherited = { ...rest, count: own.count + (cutIndex - i) - (includesSelf ? 1 : 0) };
        }
        break;
    }
    if (first && inherited) trimmedFlat[0] = { ...first, contextSummary: inherited };

    if (!cutoffId || !tree) return { messages: trimmedFlat, tree };

    const treeIds = new Set(tree.messages.map((m) => m.message.id));
    if (!treeIds.has(cutoffId)) return { messages: trimmedFlat, tree }; // flat/tree mismatch → don't corrupt

    const childrenOf = new Map<string, string[]>();
    for (const { message, parentId } of tree.messages) {
        if (parentId != null) {
            const arr = childrenOf.get(parentId) ?? [];
            arr.push(message.id);
            childrenOf.set(parentId, arr);
        }
    }
    const keep = new Set<string>();
    const queue = [cutoffId];
    while (queue.length) {
        const id = queue.pop()!;
        if (keep.has(id)) continue;
        keep.add(id);
        for (const child of childrenOf.get(id) ?? []) queue.push(child);
    }
    const trimmedTree: ExportedMessageRepository = {
        headId: tree.headId,
        messages: tree.messages
            .filter((m) => keep.has(m.message.id))
            .map((m) => (m.message.id === cutoffId
                ? { message: inherited ? { ...m.message, contextSummary: inherited } : m.message, parentId: null }
                : m)),
    };
    return { messages: trimmedFlat, tree: trimmedTree };
}

/**
 * Framework-agnostic conversation manager.
 *
 * Usage:
 * ```ts
 * const manager = new AparteConversationManager(myAdapter);
 * await manager.init();                    // load from storage
 * const conv = await manager.createNew(); // returns new AparteConversation
 * ```
 *
 * The manager emits synchronous notifications to registered listeners on every
 * mutation so framework wrappers (Angular signals, Vue reactive, etc.) can
 * react without polling.
 */
function withoutDerivedSegments(messages: AparteMessage[]): AparteMessage[] {
    return messages.map(withoutDerived);
}

/**
 * The same, for the branch tree — the two halves of a record have to agree. A viewport
 * imports the TREE, and its parser short-circuits on a message that already has
 * segments, so segments left in the tree would come back UNMARKED, not strippable, and
 * the next persist would read them as a change.
 */
function withoutDerivedTree(tree: ExportedMessageRepository): ExportedMessageRepository {
    return {
        ...tree,
        messages: tree.messages.map((entry) => ({ ...entry, message: withoutDerived(entry.message) })),
    };
}

/**
 * A message as CONTENT, for "did anything change?": without the segments a viewport derived
 * on display, and through the same adoption the viewport applies on load (each segment
 * stamped with its message id, its index and `isStreaming: false`, a call nobody can answer
 * any more closed). Compared raw, a stored record that lacks those stamps would read as
 * changed the moment it is opened, be re-saved on leave and float to the top of the list.
 */
function asContent(message: AparteMessage): AparteMessage {
    return adoptMessageSegments(withoutDerived(message));
}

function contentOf(messages: AparteMessage[]): string {
    return stableStringify(messages.map(asContent));
}

/**
 * A tree's content: every message of every branch, by id, with its parent — not which branch
 * is shown. Moving between the versions of a reply (‹1/2›) changes the head and the active
 * path, which is navigation, not an edit: it is saved, but it does not date the conversation.
 */
function treeContentOf(tree: ExportedMessageRepository): string {
    const byId = [...tree.messages].sort((a, b) => (a.message.id < b.message.id ? -1 : a.message.id > b.message.id ? 1 : 0));
    return stableStringify(byId.map((entry) => ({ parentId: entry.parentId, message: asContent(entry.message) })));
}

/** A record the store took after all, as it stood before anyone wrote in it: every word of both sides counts as new, and the names as they are. */
const emptied = ({ tree: _tree, ...named }: AparteConversation): AparteConversation => ({ ...named, messages: [] });

/**
 * The message a conversation's title is read from: the first `user` message a person
 * wrote. After a compaction the first one in the list is the summary notice, which says
 * what the conversation was, not what it is about — a title taken from it read
 * "Conversation summary The user requested…".
 */
const isTitleSource = (m: AparteMessage): boolean => m.role === 'user' && !m.compaction;

export class AparteConversationManager {
    private _adapter: AparteStorageAdapter;
    private _conversations: AparteConversation[] = [];
    private _activeId: string | null = null;
    private _listeners: Set<AparteConversationsListener> = new Set();
    private _initialized = false;
    private _retention: { maxMessages: number } | null = null;
    private _titleProvider: AparteConversationTitleProvider | null = null;
    /** Ids whose messages are in memory. Every id, after a loadAll(); only fetched ones after loadMeta(). */
    private _loaded = new Set<string>();
    /** One fetch per id at a time: a second ensureFull(id) while the first is in flight joins it. */
    private _fetching = new Map<string, Promise<boolean>>();
    /** One append per id at a time: the next addMessage(id) reads what the previous one wrote. */
    private _appending = new Map<string, Promise<void>>();
    /**
     * One write per id at a time, in the order they were made. Each save is the whole record,
     * so the one that lands last is what a reload reads, and a store that answers out of order
     * — a server behind HTTP — kept a save made mid-reply over the one made when it ended, or
     * brought back a conversation it had just deleted.
     */
    private _writing = new Map<string, Promise<void>>();
    /**
     * What a write the store refused was counted from, for the next one to carry both; `null` for a
     * conversation it never took. See {@link writeOwed}.
     */
    private _owed = new Map<string, AparteConversation | null>();
    /** Owed, and found changed in a store with no `update`: not read again for it until its own next save. */
    private readonly _changedThere = new Set<string>();
    /** The list on its way: a conversation created meanwhile waits for it, or the list would replace it. */
    private _initPromise: Promise<void> | null = null;

    /** The store this manager writes to. */
    get adapter(): AparteStorageAdapter {
        return this._adapter;
    }

    /** `ConversationManagerOptions.saveWhileStreaming`, as the conversation controller reads it. */
    readonly saveWhileStreaming: number | false;
    /** `ConversationManagerOptions.backgroundReplies`, as the conversation controller reads it. */
    readonly backgroundReplies: boolean;

    constructor(adapter: AparteStorageAdapter, options?: ConversationManagerOptions) {
        this._adapter = adapter;
        const every = options?.saveWhileStreaming ?? 5000;
        this.saveWhileStreaming = typeof every === 'number' && every > 0 ? every : false;
        this.backgroundReplies = options?.backgroundReplies !== false;
        this._retention = options?.retention ?? null;
        this._titleProvider = options?.titleProvider ?? null;
        const order = options?.orderBy ?? 'updated';
        this._order = typeof order === 'function' ? order
            : order === 'created' ? (a, b) => b.createdAt - a.createdAt
            : (a, b) => b.updatedAt - a.updatedAt;
    }

    /** How the lists are ordered (`ConversationManagerOptions.orderBy`). */
    private readonly _order: (a: AparteConversation, b: AparteConversation) => number;

    // ─── Title provider ─────────────────────────────────────────────────────

    /**
     * Replace how a new conversation is titled from its first user message.
     * `null` restores the default (the message's text). The provider is consulted
     * once per conversation, on that first message; `updateTitle` is untouched.
     */
    setTitleProvider(provider: AparteConversationTitleProvider | null): void {
        this._titleProvider = provider;
    }

    /** The registered title provider, or `null` when the default applies. */
    getTitleProvider(): AparteConversationTitleProvider | null {
        return this._titleProvider;
    }

    // ─── Initialisation ────────────────────────────────────────────────────

    /**
     * Load all conversations from the adapter. Call once at app startup.
     *
     * A later call re-reads the list from the store: rows it no longer lists are
     * dropped, and a conversation whose messages are already in memory keeps them —
     * so the one on screen goes on being persisted.
     */
    async init(): Promise<void> {
        const load = (async () => {
            // The list first, the messages on demand — when the adapter can split the two.
            // loadMeta() and loadFull() were in the contract from the start and nothing
            // called them: every store loaded everything, and between a click and its
            // messages there was no moment at all (the chat-site review, 2026-09-05). An
            // adapter without loadMeta loads everything as before, and every
            // conversation counts as loaded.
            const split = !!(this._adapter.loadMeta && this._adapter.loadFull);
            if (this._adapter.loadMeta && !this._adapter.loadFull) {
                console.warn('[AparteConversationManager] the adapter lists through loadMeta() but has no loadFull(): everything is loaded through loadAll() instead.');
            }
            // A second init() reads the store again, and the page goes on meanwhile: a reply
            // ends, a first question creates its conversation. Nothing is let go of before the
            // list is there, then all of it changes at once, with nothing awaited in between.
            const before = new Set(this._conversations.map((c) => c.id));
            const written = new Set([...this._writing.keys(), ...this._owed.keys()]), since = this._changes, turn = ++this._reads;
            const read: AparteConversation[] = split
                ? (await this._adapter.loadMeta!()).map((m) => ({ ...m, messages: [] }))
                : (await this._adapter.loadAll()).map((c) => ({ ...c, messages: c.messages ?? [] }));
            // Asked for again meanwhile, and answered: that list is the fresher one.
            if (turn < this._readUpTo) return;
            this._readUpTo = turn;
            /** Changed here while the list was read, on its way to the store, or refused by it: the store answered with less. */
            const newer = (id: string): boolean => (this._changedAt.get(id) ?? 0) > since || written.has(id) || this._writing.has(id) || this._owed.has(id);
            const rows = read.flatMap((row): AparteConversation[] => {
                const ours = this._find(row.id);
                // Without one of ours, `newer` is a deletion the store had not heard of.
                if (newer(row.id)) return ours ? [ours] : [];
                // The list is metadata: a conversation whose messages are in memory keeps them, and stays
                // loaded. The one on screen would otherwise come back empty, and nothing more of it be saved.
                return [split && ours && this._loaded.has(row.id) ? { ...row, messages: ours.messages, ...(ours.tree ? { tree: ours.tree } : {}) } : row];
            });
            // A row the store no longer lists is forgotten with its messages, unless it was not told of it yet.
            const listed = new Set(read.map((c) => c.id));
            rows.unshift(...this._conversations.filter((c) => !listed.has(c.id) && newer(c.id)));
            // One row per id: a list that repeats one would make every later write, and
            // every delete, hit twins.
            const seen = new Set<string>();
            const unique = rows.filter((c) => !seen.has(c.id) && (seen.add(c.id), true));
            if (unique.length !== rows.length) {
                console.warn(`[AparteConversationManager] ${rows.length - unique.length} repeated id(s) in the list; the first row wins.`);
            }
            this._conversations = unique;
            const kept = new Set(unique.map((c) => c.id));
            // One being created now is loaded already, and waits for this list to be put in it.
            for (const id of before) if (!kept.has(id)) this._loaded.delete(id);
            if (!split) for (const id of kept) this._loaded.add(id);
            this._initialized = true;
            this._notify();
        })();
        this._initPromise = load;
        try {
            await load;
        } finally {
            if (this._initPromise === load) this._initPromise = null;
        }
    }

    /** Whether a conversation's messages are in memory (always, without split storage). */
    isLoaded(id: string): boolean {
        return this._loaded.has(id);
    }

    /**
     * Fetch a conversation's messages through the adapter's loadFull(), the first time
     * they are needed; later calls resolve at once. The row keeps its place and its meta;
     * the messages (and the tree) come from the full record, and a message written to
     * the row while the fetch ran goes after them. Resolves `false` when the store has no
     * such record (or answers with another id) — the row is then NOT loaded, and says so,
     * rather than counting as an empty conversation.
     */
    async ensureFull(id: string): Promise<boolean> {
        if (this._loaded.has(id)) return true;
        if (!this._adapter.loadFull) return false;
        const inFlight = this._fetching.get(id);
        if (inFlight) return inFlight;
        const fetch = (async (): Promise<boolean> => {
            const full = await this._adapter.loadFull!(id);
            const row = this._find(id);
            if (!row || !full) return false;
            if (full.id !== id) {
                console.warn(`[AparteConversationManager] loadFull('${id}') answered with '${full.id}': ignored.`);
                return false;
            }
            // No write can have landed on the row meanwhile: every write to a
            // conversation whose messages are not in memory fetches them first (or, for
            // a wholesale replace, is refused), so the record is the store's plus nothing.
            this._replace({ ...row, ...full, id, messages: full.messages ?? [] });
            this._loaded.add(id);
            this._notify();
            return true;
        })().finally(() => this._fetching.delete(id));
        this._fetching.set(id, fetch);
        return fetch;
    }

    /**
     * The row with its messages in memory — fetched first when they are not, so a
     * metadata change never writes a row back without them. `null` when the id is
     * unknown or the store has no record to fetch.
     */
    private async _full(id: string): Promise<AparteConversation | null> {
        if (!this._loaded.has(id) && this._adapter.loadFull) {
            const loaded = await this.ensureFull(id);
            if (!loaded) return null;
        }
        return this._find(id) ?? null;
    }

    /**
     * Whether `init()` has completed at least once. Consumers use this to
     * distinguish "manager still hydrating from storage" from "manager
     * hydrated, conversations is genuinely empty". The conversation-controller
     * relies on this to defer clearing the binding during the IndexedDB
     * hydration window (Angular APP_INITIALIZER race).
     */
    get initialized(): boolean {
        return this._initialized;
    }

    // ─── Read ───────────────────────────────────────────────────────────────

    get conversations(): AparteConversation[] {
        return this._conversations;
    }

    get activeId(): string | null {
        return this._activeId;
    }

    get active(): AparteConversation | null {
        if (!this._activeId) return null;
        return this._conversations.find(c => c.id === this._activeId) ?? null;
    }

    /**
     * The order its lists follow (`orderBy`), for a list of its conversations sorted elsewhere:
     * a framework helper's, which keeps the list as its own reactive state.
     */
    compare(a: AparteConversation, b: AparteConversation): number {
        return this._order(a, b);
    }

    /** Active conversations (not archived), in `orderBy`'s order: newest change first by default. */
    get activeConversations(): AparteConversation[] {
        return this._conversations
            .filter(c => !c.archivedAt)
            .sort(this._order);
    }

    /** Archived conversations, in `orderBy`'s order: newest change first by default. */
    get archivedConversations(): AparteConversation[] {
        return this._conversations
            .filter(c => !!c.archivedAt)
            .sort(this._order);
    }

    // ─── Mutations ──────────────────────────────────────────────────────────

    /**
     * Create a new empty conversation, persist it, and make it active. Untitled by
     * default: the list shows its locale's `newChat` word for an empty title, so the
     * store never carries an English string a French UI would then display.
     */
    async createNew(title = ''): Promise<AparteConversation> {
        const now = Date.now();
        const conv: AparteConversation = {
            id: uuid(),
            title,
            createdAt: now,
            updatedAt: now,
            messages: [],
            schemaVersion: APARTE_CONVERSATION_SCHEMA_VERSION,
        };
        // Active SYNCHRONOUSLY, before any await: the controller reads `activeId` on a
        // send that overlaps the creation, to join it rather than create a second one.
        this._activeId = conv.id;
        this._loaded.add(conv.id); // born in memory: nothing to fetch
        // The list on its way replaces `_conversations` when it lands: a conversation
        // created meanwhile waits for it, or it would vanish from the list while staying
        // the active one.
        if (this._initPromise) await this._initPromise.catch(() => { /* init reports it */ });
        this._conversations = [conv, ...this._conversations];
        this._changedAt.set(conv.id, ++this._changes);
        try {
            await this._write(conv, null);
        } catch (err) {
            // The conversation exists in memory and is active: the next write saves the
            // whole record again. Failing here used to leave the controller with no
            // active id for the rest of the session — nothing persisted after that.
            console.warn('[AparteConversationManager] save() failed for a new conversation; it stays in memory and the next write retries.', err);
        }
        this._notify();
        return conv;
    }

    /** Switch active conversation without touching storage. */
    select(id: string): void {
        if (!this._conversations.find(c => c.id === id)) return;
        this._activeId = id;
        this._notify();
    }

    /** Deselect the active conversation (no conv selected). */
    clearActive(): void {
        this._activeId = null;
        this._notify();
    }

    /**
     * Append a message to a conversation. Auto-generates title from first user message.
     *
     * One append at a time per conversation: two sends that overlap (a suggestion and a
     * quick type, coalesced into one new conversation) both suspend before reading the
     * record — for the messages, then for the title provider — so the queue keeps the
     * second one from reading a conversation with no user message in it yet and
     * taking its text as the title.
     */
    async addMessage(convId: string, msg: AparteMessage): Promise<void> {
        // A copy of its own, as in `updateMessages`.
        const own = ownCopy(msg);
        const previous = this._appending.get(convId);
        const run = previous
            ? previous.then(() => this._append(convId, own))
            : this._append(convId, own);
        // The queue never carries a rejection: a failed append must not swallow the next
        // message. The caller still sees its own.
        const tail = run.catch(() => { /* the caller's promise reports it */ });
        this._appending.set(convId, tail);
        void tail.then(() => { if (this._appending.get(convId) === tail) this._appending.delete(convId); });
        return run;
    }

    /** @internal Settles once the writes already made to `id` have landed, or failed. */
    async written(id: string): Promise<void> { await this._writing.get(id); }

    /**
     * @internal Read, change and write a record with nobody between, once this manager's own writes have
     * landed. A store that does it in one step (`update`) keeps every other tab out; any other is read
     * then written, one page at a time. `change` answers `null` to write nothing.
     */
    change(id: string, change: (stored: AparteConversation | null) => AparteConversation | null): Promise<void> {
        return this._inOrder(id, async () => {
            if (this._adapter.update) { await this._adapter.update(id, change); return; }
            const release = await takeLock(`aparte:save:${id}`, true);
            try {
                const next = change(await this._stored(id));
                if (next) await this._adapter.save(next);
            } finally { void release?.(); }
        });
    }
    private async _stored(id: string): Promise<AparteConversation | null> {
        return this._adapter.loadFull ? this._adapter.loadFull(id) : (await this._adapter.loadAll()).find((c) => c.id === id) ?? null;
    }

    /** @internal Read a conversation again from the store: another page wrote in it. `false`: it is no longer there. */
    async reload(id: string): Promise<boolean> {
        const before = this._find(id);
        let there = false;
        // In its turn, so that no write of this page lands while the store is read.
        await this._inOrder(id, async () => {
            const stored = await this._stored(id);
            const row = this._find(id);
            if (!stored || !row) return;
            const read: AparteConversation = { ...row, ...stored, id, messages: stored.messages ?? [] };
            // What this page made of it meanwhile, or the store refused, goes on what was read, never under it.
            const from = this._owed.get(id) ?? before;
            this._replace(from && row !== from ? mergeRecords(from, row, read) : read);
            this._loaded.add(id);
            there = true;
        });
        if (there) this._notify();
        return there;
    }

    /** @internal A write of it was refused by the store, and nothing has carried it since: the store is behind this page. */
    owes(id: string): boolean { return this._owed.has(id) || this._going.get(id)?.behind === true; }

    /** Runs `write` once the writes already made to `id` have landed; the caller sees its own outcome. */
    private _inOrder(id: string, write: () => Promise<void>): Promise<void> {
        const previous = this._writing.get(id);
        const run = previous ? previous.then(write) : write();
        // The queue never carries a rejection: a failed write must not block the next one.
        const tail = run.catch(() => { /* the caller's promise reports it */ });
        this._writing.set(id, tail);
        void tail.then(() => { if (this._writing.get(id) === tail) this._writing.delete(id); });
        return run;
    }

    /**
     * Writes `next`, which this manager made from `base` (`null`: a conversation it just made). A
     * store that reads and writes in one step (`update`) puts what changed since `base` on the record
     * as it stands, so another tab's words, its rename or its archive stay. Any other is handed the
     * whole record, as ever.
     */
    private _write(next: AparteConversation, base: AparteConversation | null): Promise<void> {
        const { id } = next;
        // It is going: written now, it would come back. Refused, it is written then (`delete`).
        // Until then the store is behind this page, and says so to whoever asks (`owes`).
        const going = this._going.get(id);
        if (going) {
            going.behind = true;
            return Promise.resolve();
        }
        return this._inOrder(id, async () => {
            const owed = this._owed.has(id), from = owed ? this._owed.get(id)! : base;
            this._changedThere.delete(id);
            try {
                // `null`, and owed: the store never said it took this one, and may have.
                await (this._adapter.update && (from || owed) ? this._writeAmongTabs(next, from) : this._adapter.save(next));
                this._owed.delete(id);
            } catch (err) {
                this._owed.set(id, from);
                throw err;
            }
            this.writeOwed();
        });
    }

    /**
     * @internal What the store refused, whichever conversation it is of, tried once more: a write has just
     * landed, or the page goes. Nobody may come back to that conversation to save it again.
     */
    writeOwed(): void {
        for (const id of [...this._owed.keys()]) {
            // One being deleted is written only if the store refuses that (`delete`).
            if (this._writing.has(id) || this._going.has(id) || this._changedThere.has(id)) continue;
            this._inOrder(id, () => this._writeLate(id)).catch(() => { /* still owed: with the next one */ });
        }
    }

    /**
     * An owed write, long after it was made: another tab or another device may have gone on in that conversation, or
     * deleted it, and nobody here is looking.
     */
    private async _writeLate(id: string): Promise<void> {
        const row = this._find(id), base = this._owed.get(id);
        if (!row || base === undefined) return;
        if (this._adapter.update) await this._writeAmongTabs(row, base);
        else if (!await this._writeAlone(row, base)) return;
        this._owed.delete(id);
    }

    /**
     * For a store with no `update`, which cannot put two versions together: written only where the messages are
     * as this page last wrote them. Anything else is left alone, somebody's words or what the store makes of its own
     * (ids, dates), and so is a store that answers nothing, which may be one that is down
     * (`r.ok ? r.json() : null`): `false`, and it is still owed, and still on screen.
     */
    private async _writeAlone(row: AparteConversation, base: AparteConversation | null): Promise<boolean> {
        const stored = await this._storedFor(row.id, base);
        if (!stored && base) return false;
        const was = base ?? (stored && emptied(stored));
        if (was && mergeTranscripts(was, row, stored!) !== row) {
            this._changedThere.add(row.id);
            return false;
        }
        await this._adapter.save(was ? mergeRecords(was, row, stored!) : row);
        return true;
    }

    /** What the store holds of one it owes: one it never said it took is most often not there, which a store may say by an error (a 404). */
    private async _storedFor(id: string, base: AparteConversation | null): Promise<AparteConversation | null> {
        const stored = base ? await this._stored(id) : await this._stored(id).catch(() => null);
        return stored ? { ...stored, messages: stored.messages ?? [] } : null;
    }

    /** For a store with `update`. `base` is `null` for a conversation it never said it took. */
    private async _writeAmongTabs(next: AparteConversation, base: AparteConversation | null): Promise<void> {
        const { id } = next;
        const written: { record: AparteConversation | null } = { record: null };
        const change = (stored: AparteConversation | null): AparteConversation | null => {
            if (!stored) return (written.record = base ? null : next);
            return (written.record = mergeRecords(base ?? emptied(stored), next, stored));
        };
        if (base) await this._adapter.update!(id, change);
        else await this._adapter.save(change(await this._storedFor(id, base))!);
        if (!written.record) {
            // Deleted in another tab. Saved, it would come back; kept here, the chat would go on
            // writing in a conversation nobody keeps. It leaves the list, and the chat, as on a delete here.
            this._forget(id);
        } else if (written.record !== next) {
            // What the other tab wrote is this page's from now on, its files included.
            const stands = (await this._adapter.loadFull?.(id).catch(() => null)) ?? written.record;
            const now = this._find(id);
            if (now) this._replace(mergeRecords(next, now, stands));
        } else {
            return;
        }
        this._notify();
    }

    private async _append(convId: string, msg: AparteMessage): Promise<void> {
        // The messages first, when they are not in memory: appending to the `[]` the
        // list came with, then saving, wrote that one message over the stored ones.
        const conv = await this._full(convId);
        if (!conv) return;

        const isFirstUserMsg =
            msg.role === 'user' &&
            !msg.compaction &&
            conv.messages.every(m => m.id === msg.id || m.role !== 'user' || m.compaction);

        // The first words, until the provider has a title: it may take its time (a model loads on the first send), and
        // a page closed meanwhile keeps the question.
        const title = isFirstUserMsg ? this._autoTitle(msg) : null;
        const fresh = this._find(convId);
        if (!fresh) return;
        const present = fresh.messages.some(m => m.id === msg.id);
        // A stored tree is what a reopened conversation reads: the message goes on its
        // active path too, or the tree would bring the conversation back without it.
        const tree = fresh.tree && !fresh.tree.messages.some((n) => n.message.id === msg.id)
            ? { headId: msg.id, messages: [...fresh.tree.messages, { message: msg, parentId: fresh.tree.headId }] }
            : fresh.tree;
        // Named by the person while its title was made: the name is theirs.
        const ours = fresh.autoTitle !== false ? title : null;
        const updated: AparteConversation = {
            ...fresh,
            messages: present ? fresh.messages : [...fresh.messages, msg],
            ...(tree ? { tree } : {}),
            updatedAt: Date.now(),
            title: ours ?? fresh.title,
        };
        if (ours !== null) updated.autoTitle = true;
        this._replace(updated);
        await this._write(updated, fresh);
        this._notify();
        if (ours === null || !this._titleProvider) return;
        const made = await this._title(msg);
        // Named by the person while its title was made: the name is theirs.
        if (this._find(convId)?.autoTitle && await this._meta(convId, (c) => ({ ...c, title: made }), undefined)) this._notify();
    }

    /**
     * Replace the flat active-path messages and optionally the full branch tree.
     * `messages` is always written (active path, for sidebar/title/compat).
     * `tree` is written when provided — it carries the full branching topology.
     * What is kept is a copy: a view goes on writing into the messages it handed over.
     * `writing`: the last reply goes on, and this is not its end. Its question dated the
     * conversation, and its end will: two that are written at once keep their places in the list.
     */
    async updateMessages(convId: string, messages: AparteMessage[], tree?: ExportedMessageRepository, { writing = false }: { writing?: boolean } = {}): Promise<void> {
        const conv = this._find(convId);
        if (!conv) return;
        // A conversation whose messages are not in memory cannot be replaced: the
        // binding that asks is showing an empty transcript while the fetch runs, and
        // writing that through would wipe the stored messages.
        if (!this._loaded.has(convId)) {
            console.warn(`[AparteConversationManager] updateMessages('${convId}') before its messages were loaded: ignored.`);
            return;
        }
        // The title follows the first user message the CALLER sent — read before
        // retention trims the list, or a later message becomes "the first".
        const firstUser = messages.find(isTitleSource);
        // Opt-in history retention (bounds STORAGE, never the live session).
        if (this._retention) {
            ({ messages, tree } = applyRetention(messages, tree, this._retention.maxMessages));
        }
        // `updatedAt` drives the sidebar sort — bump it ONLY on a genuine
        // content change. `_persistActive()` also fires on plain navigation /
        // teardown (opening a conversation, switching away) ; without this
        // guard, merely viewing a conversation re-saves identical messages and
        // floats it to the top of the list. Segments a viewport DERIVED from a
        // message's markdown on display are not a change either.
        // A copy, compared and kept: the viewport writes into its messages in place, so a
        // record holding them would be compared with itself at the next save, and what
        // changed since — the words Continue added, a note the app put — never written.
        const seen = new Map<unknown, unknown>();
        const storedMessages = ownCopy(withoutDerivedSegments(messages), seen);
        const storedTree = tree === undefined ? undefined : ownCopy(withoutDerivedTree(tree), seen);
        let contentChanged = true;
        let treeChanged = tree !== undefined;
        try {
            // With a tree on both sides, content is judged over EVERY branch: the active path
            // alone counts a branch switch as an edit. Without one, the flat messages decide.
            // The flat list still counts when the head did not move: under a framework the
            // list and the viewport's tree can disagree (a field set through `updateMessage`,
            // a message a controlled prop removed), and the tree alone would drop that edit.
            // A moved head is the one case where the list differs and nothing was edited.
            // Each side is serialised once: a serialisation walks the whole conversation.
            if (storedTree !== undefined && conv.tree !== undefined) {
                const treesDiffer = treeContentOf(storedTree) !== treeContentOf(conv.tree);
                contentChanged = treesDiffer
                    || (storedTree.headId === conv.tree.headId && contentOf(storedMessages) !== contentOf(conv.messages));
                treeChanged = treesDiffer || storedTree.headId !== conv.tree.headId;
            } else {
                contentChanged = contentOf(storedMessages) !== contentOf(conv.messages);
                if (storedTree !== undefined) treeChanged = true;
            }
            const all = (record: { messages: AparteMessage[]; tree?: ExportedMessageRepository | undefined }): AparteMessage[] => record.tree?.messages.map((n) => n.message) ?? record.messages;
            contentChanged ||= callsMoved(all(conv), all({ messages: storedMessages, tree: storedTree }));
        } catch { /* unserialisable payload → assume changed */ }
        // The title follows the first user message while it is the manager's decision:
        // editing that message re-titles, the way the first send titled. A title the
        // user typed (`updateTitle`) is not the manager's and stays.
        const retitled = conv.autoTitle && firstUser
            && (firstUser.content ?? '') !== (conv.messages.find(isTitleSource)?.content ?? '') ? firstUser : undefined;
        // Nothing changed: nothing to write. A conversation opened and left keeps its record byte for byte, and its
        // place in the list. What the store refused goes as any other late write does, which reads it first: another
        // device may have written there since, or deleted it.
        if (!contentChanged && !treeChanged && !retitled) {
            // Not one on its way out, nor one left alone because somebody else wrote there.
            if (this._owed.has(convId) && !this._going.has(convId) && !this._changedThere.has(convId)) await this._inOrder(convId, () => this._writeLate(convId));
            return;
        }
        const updated: AparteConversation = {
            ...conv,
            // What is stored is what the caller sent: segments a viewport DERIVED on
            // display are not the app's content. Stored, they would fill the record with
            // core-generated ids and freeze the parse as it stood the day it was saved —
            // a block grammar registered later would never apply to that message.
            messages: storedMessages,
            updatedAt: contentChanged && !writing ? Date.now() : conv.updatedAt,
        };
        if (storedTree !== undefined) updated.tree = storedTree;
        if (retitled && !this._titleProvider) updated.title = this._autoTitle(retitled);
        // Handed to the store (or queued behind its write in flight), then held as written. A browser may
        // stop the script of a page that is going between the two (Firefox does), and the save its next
        // event asks for has to find something left to write. A script stopped so runs no `finally`; a
        // store that throws does, and what it refused is held.
        let written: Promise<void>;
        try { written = this._write(updated, conv); } finally { this._replace(updated); }
        await written;
        this._notify();
        if (!retitled || !this._titleProvider) return;
        // Its own title comes after the messages are saved: a provider may take its time (a model), and
        // a save that waited for it wrote, once it answered, the messages as they stood before.
        const title = await this._title(retitled);
        if (this._find(convId)?.autoTitle && await this._meta(convId, (c) => ({ ...c, title }), undefined)) this._notify();
    }

    /** Permanently delete a conversation. Rejects when the store refuses, and the conversation stays. */
    async delete(id: string): Promise<void> {
        // Nothing of it is written from here on, and it is not gone before the store says so: the chat that
        // shows it goes on, and what it wrote meanwhile is saved if the store refuses. No first message joins it.
        const going = this._going.get(id) ?? { asked: 0, row: this._find(id), behind: false };
        going.asked++;
        this._going.set(id, going);
        const active = this._activeId === id;
        if (active) this._activeId = null;
        const answered = (): void => { if (--going.asked === 0) this._going.delete(id); };
        try {
            await this._inOrder(id, () => this._adapter.delete(id));
        } catch (error) {
            answered();
            const now = this._find(id);
            if (now && active) this._activeId ??= id;
            if (now && going.asked === 0 && now !== going.row) await this._write(now, going.row ?? null).catch(() => { /* its next save carries it */ });
            throw error;
        }
        answered();
        this._forget(id);
        this._notify();
    }
    /** Being deleted: the store has not answered yet. How many times it was asked, and the row it holds. */
    private readonly _going = new Map<string, { asked: number; readonly row: AparteConversation | undefined; behind: boolean }>();

    /** Archive a conversation (soft-delete). */
    async archive(id: string): Promise<void> {
        // Archiving is a metadata change, not a content change — leave
        // `updatedAt` untouched so the conv keeps its real chronological slot.
        if (!await this._meta(id, (conv) => ({ ...conv, archivedAt: Date.now() }), this._adapter.archive)) return;
        if (this._activeId === id) this._activeId = null;
        this._notify();
    }

    /**
     * A metadata change, through the adapter's own hook when it has one (the row is
     * updated in memory, nothing else travels), else through `save()` — with the
     * messages fetched first, so a row the list came with (`messages: []`) is never
     * written back over the stored ones.
     */
    private async _meta(
        id: string,
        change: (conv: AparteConversation) => AparteConversation,
        hook: ((id: string) => Promise<void>) | undefined,
    ): Promise<boolean> {
        if (hook) {
            // Being deleted: whether there is anything to change is the store's to say.
            while (this._going.has(id)) await this._writing.get(id);
            const conv = this._find(id);
            if (!conv) return false;
            this._replace(change(conv));
            await this._inOrder(id, () => hook.call(this._adapter, id));
            return true;
        }
        if (!await this._full(id)) return false;
        // Read again: a message may have been written while this waited.
        const conv = this._find(id);
        if (!conv) return false;
        const updated = change(conv);
        this._replace(updated);
        await this._write(updated, conv);
        return true;
    }

    /** Restore an archived conversation. */
    async unarchive(id: string): Promise<void> {
        // Unarchiving is metadata-only — don't bump `updatedAt`, otherwise the
        // restored conv wrongly floats to the top instead of returning to its
        // real chronological position.
        if (!await this._meta(id, (conv) => ({ ...conv, archivedAt: undefined }), this._adapter.unarchive)) return;
        this._notify();
    }

    /**
     * Pin a conversation, which the list shows in its "Pinned" group first. Metadata
     * only, like archive: `updatedAt` keeps the conversation's real chronological slot
     * for the day it is unpinned. An adapter that has `pin()` gets the call; one that
     * does not gets the whole record through `save()`.
     */
    async pin(id: string): Promise<void> {
        if (!await this._meta(id, (conv) => ({ ...conv, pinnedAt: Date.now() }), this._adapter.pin)) return;
        this._notify();
    }

    /** Unpin a conversation. Metadata only — see `pin()`. */
    async unpin(id: string): Promise<void> {
        if (!await this._meta(id, (conv) => ({ ...conv, pinnedAt: undefined }), this._adapter.unpin)) return;
        this._notify();
    }

    /** Update the title manually. The full input is preserved — UI surfaces
     *  (sidebar list, topbar) are responsible for visual truncation via CSS
     *  (`min-w-0` + `truncate`). Auto-titles produced internally by
     *  `_autoTitle()` remain capped at a sensible length on input. */
    async updateTitle(id: string, title: string): Promise<void> {
        if (!this._find(id)) {
            console.warn(`[AparteConversationManager] updateTitle('${id}'): unknown conversation.`);
            return;
        }
        const next = title.trim();
        // A rename is metadata, like archive and pin: `updatedAt` keeps the
        // conversation's real chronological slot. It also has to — an adapter's
        // `rename()` hook carries the title alone, so a bump here would live in memory
        // only, re-group the row under "Today" and send it back to its old date on the
        // next reload.
        const done = await this._meta(
            id,
            (conv) => ({ ...conv, title: next, autoTitle: false }),
            this._adapter.rename ? (convId) => this._adapter.rename!(convId, next) : undefined,
        );
        if (done) this._notify();
    }

    // ─── Observer ───────────────────────────────────────────────────────────

    subscribe(listener: AparteConversationsListener): () => void {
        this._listeners.add(listener);
        return () => this._listeners.delete(listener);
    }

    // ─── Private ────────────────────────────────────────────────────────────

    private _find(id: string): AparteConversation | undefined {
        return this._conversations.find(c => c.id === id);
    }

    /** How many changes this page made, and which was the last of each conversation: a list read meanwhile is behind it. */
    private _changes = 0;
    private readonly _changedAt = new Map<string, number>();
    private _reads = 0;
    private _readUpTo = 0;

    private _forget(id: string): void {
        this._changedAt.set(id, ++this._changes);
        this._conversations = this._conversations.filter(c => c.id !== id);
        this._loaded.delete(id);
        this._owed.delete(id);
        this._changedThere.delete(id);
        if (this._activeId === id) this._activeId = null;
    }

    private _replace(updated: AparteConversation): void {
        this._changedAt.set(updated.id, ++this._changes);
        this._conversations = this._conversations.map(c =>
            c.id === updated.id ? updated : c
        );
    }

    private _notify(): void {
        const snapshot = [...this._conversations];
        // Each listener is isolated: a throwing/slow listener must not break
        // the notification chain for the others. Errors are surfaced via
        // console.error so they remain debuggable in dev tools.
        this._listeners.forEach(l => {
            try {
                l(snapshot);
            } catch (err) {
                console.error('[AparteConversationManager] listener threw:', err);
            }
        });
    }

    /**
     * The title of a conversation, decided on its first user message — and again if
     * that message is edited while the title is still the manager's: the provider's
     * answer when one is registered and answers, else the default.
     */
    private async _title(msg: AparteMessage): Promise<string> {
        const fallback = this._autoTitle(msg);
        if (!this._titleProvider) return fallback;
        try {
            const title = (await this._titleProvider((msg.content ?? '').trim(), msg)).trim();
            return title || fallback;
        } catch (err) {
            console.warn('[AparteConversationManager] the title provider threw; the default title stands:', err);
            return fallback;
        }
    }

    private _autoTitle(msg: AparteMessage): string {
        // Auto-title from the first user message. Full content is preserved
        // (UI surfaces handle visual truncation via CSS). The user can rename
        // freely afterwards via updateTitle() — also untouched. No text, no
        // title: the list shows its locale's `newChat` word for an empty one.
        return (msg.content ?? '').trim();
    }
}
