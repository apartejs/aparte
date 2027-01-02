import { chatStoreNear } from '../utils/chat-boundary.js';
import { hasPageEvents } from '../utils/page-events.js';
import type { AparteSendEventDetail } from '../types/events.js';
import type { AparteComposer, AparteQueuedMessage } from '../components/composer/aparte-composer.js';
import type { AparteStorageAdapter } from './types.js';
import { cssEscape } from '../utils/css-escape.js';
import type { AparteMessage, AparteAttachment, AparteCompactDoneEventDetail } from '../types/index.js';
import type { AparteConversationManager } from './conversation-manager.js';
import type { AparteConversation, AparteConversationLoadedDetail } from './types.js';
import type { ExportedMessageRepository } from '../runtime/message-repository.js';
import { givenSession, offerKeeps } from '../client/chat-parts.js';
import { resolveConfig } from '../config/config-context.js';
import { aparteGlobalConfig } from '../config/aparte-config.js';
import type { AparteConfig } from '../config/aparte-config.js';
import { filesToAttachments } from '../utils/files-to-attachments.js';
import { uuid } from '../utils/uuid.js';
import { ownCopy } from '../utils/own-copy.js';
import {
    conversationStatusFrom,
    conversationStatusOf,
    rememberConversationStatus,
    tellConversationStatus,
    type AparteConversationStatus,
} from './conversation-status.js';
import { offerOpenConversation } from './open-conversation.js';
import { aloneOn, chatsOn, enrol } from './chats-on.js';
import { ConversationKeeper } from './conversation-keeper.js';
import type { ChatStore } from '../session/chat-store.js';
import { showFreshStore, showStore } from '../session/show-store.js';
import { dispatchChatEvent } from '../interop/chat-events.js';
import { keepLive, liveOf, livesOf, saveLeft, unseen, type Live } from './live-conversations.js';
import { onPageLeaves } from '../utils/page-leaves.js';

/**
 * Abstract binding between a chat UI and the conversation lifecycle.
 *
 * Each framework wrapper (Angular, React, Vue, Svelte) provides an
 * implementation that knows how to mutate its own message list. The
 * controller orchestrates loading, persistence and abort using only this
 * interface, keeping the conversation engine fully framework-agnostic.
 */
export interface AparteChatBinding {
    /** Stable id of the host element (used as `targetId` for scoped events). */
    readonly hostId: string;
    /** The element that emits/receives `aparte-send` and `aparte-path-changed`. */
    readonly host: HTMLElement;
    /** Replace the entire message list (used when switching conversations). */
    setMessages(messages: AparteMessage[]): void;
    /** Append a single message (used for the optimistic user-msg on send). */
    appendMessage(message: AparteMessage): void;
    /** Read the current message list. */
    getMessages(): AparteMessage[];
    /** Clear all messages (e.g. when starting a new conversation). */
    clearMessages(options?: { revokeAttachments?: boolean }): void;
    /**
     * The transcript is on its way, or no longer: a conversation was chosen and its
     * messages are being fetched. The DOM binding sets the viewport's `loading`.
     */
    setLoading?(loading: boolean): void;
    /**
     * Export the full conversation tree for persistence.
     * Optional: only available when the binding wraps a `AparteMessageRepository`
     * (e.g. the vanilla viewport). Returns `undefined` when not supported.
     */
    exportTree?(): ExportedMessageRepository | undefined;
    /**
     * Import a previously-persisted tree snapshot, restoring full branch
     * topology. Called by the controller after `setMessages` (which handles
     * cleanup) when the loaded conversation carries a `tree` field.
     * Optional: falls back to the flat `setMessages` load when absent.
     */
    importTree?(tree: ExportedMessageRepository): void;
    /**
     * Run a callback after the framework has applied its latest render. Optional: a
     * binding whose list is current the moment it is written (the vanilla viewport)
     * leaves it out. One that renders late — a transcript kept in a framework store —
     * declares it, so a save waits for the list to arrive instead of writing the old one.
     */
    afterRender?(cb: () => void): void;
}

/** How many renders a compaction's save waits for the summary to reach the binding. */
const MAX_COMPACTION_SAVE_WAITS = 6;

/** The part of `aparte-compact-done` the save reads. */
type CompactionSaveDetail = Pick<AparteCompactDoneEventDetail, 'targetId' | 'summary' | 'messageId' | 'restored'>;

export interface AparteConversationControllerOptions {
    /**
     * Keep what was typed in each conversation, and give it back on return. In memory,
     * unless the storage adapter has `loadDraft` and `saveDraft`. A pill comes back as its
     * text. Default: false.
     */
    keepDrafts?: boolean;
    /**
     * Conversation manager. If omitted, the controller resolves it from
     * `aparteGlobalConfig.getConversationManager()` when first needed.
     */
    manager?: AparteConversationManager;
    /**
     * Called whenever a new conversation is created lazily (on first user
     * message in an empty thread). Useful for the parent app to sync the URL.
     */
    onConversationCreated?: (id: string) => void;
}

/**
 * What a chat puts away, by conversation: the messages that waited for a reply it left, and the drafts, their files
 * beside. `typed`: what was written in one that was left before its draft had come; that one is read first, and this goes after.
 */
interface PutAway {
    readonly queues: Map<string, AparteQueuedMessage[]>; readonly drafts: Map<string, string>;
    readonly files: Map<string, File[]>; readonly typed: Map<string, string>;
}
/** By chat, which has another controller once it is taken back, and by manager: another account has its own. */
const putAway = new WeakMap<Element, WeakMap<object, PutAway>>();
const NO_MANAGER = {};
/** `null`: an app that took its manager off the config. */
const putAwayOf = (chat: Element, manager: object | null | undefined): PutAway => {
    const all = putAway.get(chat) ?? new WeakMap<object, PutAway>(), whose = manager ?? NO_MANAGER;
    putAway.set(chat, all);
    const kept = all.get(whose) ?? { queues: new Map(), drafts: new Map(), files: new Map(), typed: new Map() };
    all.set(whose, kept);
    return kept;
};

/** What there is of them, a blank line between. */
const paragraphs = (...parts: Array<string | undefined>): string => parts.filter(Boolean).join('\n\n');

/** The store refused: the manager holds what it held, and the next save carries it. */
const notSaved = (error: unknown): void => console.warn('[ConversationController] the conversation could not be saved; the next save tries again.', error);

/**
 * Connects an `AparteChatBinding` to a `AparteConversationManager`.
 *
 * Responsibilities:
 *   - Load messages when `setConversationId(id)` is called.
 *   - Lazily create a conversation on the first user `aparte-send` if none active.
 *   - Persist updates triggered by `aparte-path-changed` (branch nav, retry, edit).
 *   - Dispatch `aparte-abort` when the active conversation changes mid-stream.
 *   - Leave the open conversation readable on the host while bound, so `AparteClient` can say
 *     which conversation each turn belongs to (`StreamRunOptions.conversationId`).
 *
 * Usage:
 * ```ts
 * const controller = new AparteConversationController(binding);
 * const stop = controller.bind();
 * controller.setConversationId('abc-123');
 * // …
 * stop();
 * ```
 */
export class AparteConversationController {
    private _binding: AparteChatBinding;
    private _options: AparteConversationControllerOptions;
    /** One per conversation shown: it holds the messages it writes, not the chat that shows them. */
    private _keeper: ConversationKeeper;
    private get _activeId(): string | null { return this._keeper.id; }
    private set _activeId(id: string | null) { this._keeper.id = id; }
    private _isStreaming = false;
    private _isLoadingConversation = false;
    private _ensureInFlight: Promise<string> | null = null;
    /**
     * The conversation this chat's first message is creating, from the moment `createNew()`
     * is called until it resolves — see {@link pendingId}.
     */
    private _pendingId: string | null = null;
    /** The conversation the turn in flight started in, and what the lists were told of it. */
    private _turn: { id: string; status: AparteConversationStatus } | null = null;
    /** The reply the turn in flight writes into, from its `aparte-message-start`. */
    private _turnMessage: string | null = null;

    private _onSendCapture: ((e: Event) => void) | null = null;
    private _onPathChanged: ((e: Event) => void) | null = null;
    private _onStatusTold: ((e: Event) => void) | null = null;
    private _onMessageStart: ((e: Event) => void) | null = null;
    private _onMessageDone: ((e: Event) => void) | null = null;
    private _onMessageError: ((e: Event) => void) | null = null;
    private _onMessageAborted: ((e: Event) => void) | null = null;
    private _onMessagePaused: ((e: Event) => void) | null = null;
    private _onMessageResumed: ((e: Event) => void) | null = null;
    private _onTranscriptChange: ((e: Event) => void) | null = null;
    private _onSelectConversation: ((e: Event) => void) | null = null;
    private _onCompactDone: ((e: Event) => void) | null = null;
    /** The page hidden or closing (`visibilitychange`, `pagehide`): the reply being written is saved. */
    private _stopHearingThePage: (() => void) | null = null;
    private _unsubscribeManager: (() => void) | null = null;
    /** The manager the subscription above is on, so a replaced manager is re-subscribed. */
    private _subscribedTo: AparteConversationManager | null = null;
    /** Between bind() and unbind(): the only time a manager subscription may be installed. */
    private _bound = false;
    /** Bound once, and let go of: what it had asked for lands nowhere until it is taken back. */
    private _letGo = false;
    /** Read meanwhile, for nobody. */
    private _unseen: string | null = null;
    /** The binding shows the wait this controller asked for — see `_showWait`. */
    private _waitShown = false;

    /**
     * React to an external mutation of the manager (another component deleting or
     * archiving the active conversation). Without this the binding would keep
     * showing a phantom history for an id the manager no longer knows about.
     */
    private readonly _onManagerChanged = (convs: AparteConversation[]): void => {
        if (!this._activeId) return;
        const row = convs.find((c) => c.id === this._activeId);
        if (row && !row.archivedAt) return;
        // Whatever runs in it is cut before the binding is cleared, a turn that still reads a key or a file
        // included: left alone, it would ask the model, run its tools and put its questions in the emptied chat.
        const cut = this._writingNow();
        if (this._isStreaming || chatStoreNear(this._binding.host)?.busy) this._cut();
        // Archived, it can be opened again: the reply under way is saved as it stands, as when the chat is left.
        // And what waits, or is being typed, is put away with it.
        if (row) {
            this._persistActive(cut);
            this._leaveQueue();
            if (this._options.keepDrafts) {
                this._leaveDraft();
                this._leaveFiles();
                this._composer?.setValue('');
                this._draftKept = '';
                // Its draft was still on its way: it comes back with it, and not in this field.
                this._draftCalls++;
                this._draftDue = null;
            }
        }
        this._keeper.opened(null);
        // It was still being read: what is said from now on begins another one, and does not wait for it.
        this._reading = null;
        const store = chatStoreNear(this._binding.host);
        if (store) store.opening = null;
        // The manager keeps an archived one, its files included: their URLs stay good.
        this._binding.clearMessages({ revokeAttachments: !row });
        // Deleted while its messages were on their way: the fetch sees the id gone
        // and does nothing, so the wait it showed ends here.
        this._showWait(false);
    };

    /** Cut what writes in this chat: a turn of ours, then a loop of the app's own, which hears the event. */
    private _cut(): void {
        chatStoreNear(this._binding.host)?.stop('page');
        try {
            window.dispatchEvent(new CustomEvent('aparte-abort', {
                detail: { targetId: this._binding.hostId },
            }));
        } catch {
            /* environments without window */
        }
        this._isStreaming = false;
    }

    constructor(binding: AparteChatBinding, options: AparteConversationControllerOptions = {}) {
        this._binding = binding;
        this._options = options;
        this._keeper = this._newKeeper();
    }

    private _newKeeper(): ConversationKeeper {
        return new ConversationKeeper(this._shown(), () => this._manager());
    }
    /** What this chat shows, as its keeper reads it: `store`, or the one found at the first read. */
    private _shown(store?: ChatStore): Parameters<ConversationKeeper['follow']>[0] {
        const { _binding: binding } = this;
        // Taken once: the chat may show another by the time this one is written. A binding that gives
        // no tree is written as the list it gives: a store beside it may hold less.
        const own = (): ChatStore | undefined => (store ??= binding.exportTree ? chatStoreNear(binding.host) : undefined);
        // While they are shown, through the binding: an app may keep something else than what is drawn.
        const left = (): ChatStore | undefined => { const mine = own(); return mine && chatStoreNear(binding.host) !== mine ? mine : undefined; };
        return {
            messages: () => left()?.getMessages() ?? binding.getMessages(),
            tree: () => (left() ?? binding).exportTree?.(),
            writing: () => this._writingNow(),
            show: (id) => (this._activeId === id ? this._openConversation(id) : undefined),
            named: (id) => { const mine = store ?? chatStoreNear(binding.host); if (mine) mine.conversationId = id; },
        };
    }
    /** The chat's own turn asks its keeper what must be on the disk before it goes on. */
    private _keepIt(): void {
        if (givenSession(this._binding.host)) return;
        const store = chatStoreNear(this._binding.host);
        if (!store || (store.keeper === this._keeper && store === this._heard)) return;
        store.keeper = this._keeper;
        this._stopHearing?.();
        this._heard = store;
        // A message sent by code (`sessionOf(chat).send`) is no `aparte-send`: it is kept all the same.
        const off = [store.onSent((messageId) => {
            const message = messageId === this._echoed ? undefined : store.getMessage(messageId);
            if (message) this._keeper.creating(this._ensureConversationAndPersist(message));
        }), store.waits.subscribe(() => this._sayItWaits())];
        this._stopHearing = () => { this._heard = null; for (const stop of off) stop(); };
    }
    /** The store this controller hears, and what ends it. */
    private _heard: ChatStore | null = null;
    private _stopHearing: (() => void) | null = null;
    /** A question of a turn that runs here, a tool's or an approval: the lists say that the conversation waits, until it is answered. */
    private _sayItWaits(): void {
        if (this._turn?.status !== 'running') return;
        const { id } = this._turn;
        const now: AparteConversationStatus = this._heard?.waits.list.length ? 'waiting' : 'running';
        if (conversationStatusOf(id) !== now) tellConversationStatus(id, now);
    }
    /** The message this controller put in the chat itself, for the send under way. */
    private _echoed: string | null = null;

    /** Another conversation shows here from now on, in messages of its own. What this one held is saved already. */
    private _leaveShown(manager: AparteConversationManager | undefined, cut = false): void {
        const { id } = this._keeper, store = this._binding.exportTree && chatStoreNear(this._binding.host);
        this._keeper.turnEnded();
        this._keeper.left();
        showFreshStore(this._binding.host, { over: true, toFill: true });
        if (manager && id !== null && store && !cut) saveLeft(manager, id, store);
        this._keeper = this._newKeeper();
        this._keepIt();
    }

    /**
     * The conversation that is left goes on without this chat, with its messages, its turn, its queue and its
     * keeper: for its reply, where the manager lets one go on, or until the store has created it, when its first
     * question is still on its way there. This chat gets an empty transcript. `false`: nothing to carry on.
     *
     * A reply does not go on in an app's own loop, which writes in this element, nor in a binding that keeps
     * something else than what is drawn, which only it can hand over, nor in a thread the app emptied, which has
     * no message for it to be written in, nor when the app said no.
     */
    private _leaveAnswering(manager: AparteConversationManager | undefined): boolean {
        const { host, hostId, exportTree } = this._binding;
        const id = this._openId();
        const creating = this._ensureInFlight;
        if (!manager || !id) return false;
        const store = exportTree && chatStoreNear(host);
        const kept = this._binding.getMessages(), drawn = store ? store.getMessages() : [];
        const ours = store && drawn.length > 0 && kept.length === drawn.length && kept.every((message, i) => message === drawn[i]) ? store : null;
        const answers = manager.backgroundReplies && ours !== null && ours.busy;
        if (!answers && !creating) return false;
        const keeper = this._keeper;
        const paused = this._turn?.status === 'waiting';
        const cut = this._writingNow();
        // As it stands, before anything moves.
        const over = !answers && !paused;
        if (answers) keeper.write(keeper.writing(), true).catch(notSaved);
        else if (!paused) {
            // Nothing goes on in it: what waited is put away, and what stands there is its last word, as in any other.
            this._leaveQueue();
            this._setTurn(null);
            if (this._isStreaming || chatStoreNear(host)?.busy) this._cut();
            keeper.last(id, cut).catch(notSaved);
        }
        this._turn = null;
        this._turnMessage = null;
        this._isStreaming = false;
        this._pendingId = null;
        this._ensureInFlight = null;
        if (over) { /* it says no more */ } else if (!ours) {
            // A list of the binding's own, gone with the next one: as it is now, it is saved once there is where.
            const messages = [...kept];
            keeper.follow({ messages: () => messages, tree: () => undefined, writing: () => cut, show() { /* nobody shows it */ } }, () => manager);
        } else {
            // What waits was written for the model chosen here.
            const { defaultModel, defaultProvider } = resolveConfig(host).getModelConfig();
            for (const waiting of ours.queue.items) {
                if (waiting.modelId) continue;
                if (defaultModel) waiting.modelId = defaultModel;
                if (defaultProvider) waiting.providerId = defaultProvider;
            }
            // Its own manager from here on: this chat may be given another config meanwhile.
            keeper.follow(unseen(ours, manager), () => manager);
        }
        showFreshStore(host, { over: !answers, toFill: true });
        // An app's own loop writes in the element, not in what is left: nothing else would end its reply there.
        const open = ours && !ours.busy ? ours.streamingId : null;
        if (open) ours!.update(open, { status: 'completed', interrupted: 'page' });
        this._keeper = this._newKeeper();
        this._keepIt();
        if (ours && !over) keepLive(manager, {
            id, store: ours, keeper, owner: this, paused, creating,
            maySend: ({ content, files, tokens, meta }) => dispatchChatEvent(host, 'aparte-before-send', {
                content, timestamp: Date.now(), targetId: hostId, conversationId: id,
                ...(files?.length ? { files } : {}), ...(tokens?.length ? { tokens } : {}), ...(meta ? { meta } : {}),
            }, { cancelable: true }),
            putAway: (waiting) => { putAwayOf(host, manager).queues.set(id, waiting); },
        });
        // Shown by another chat of the page, it goes on there, and what it asks is asked there.
        if (ours) chatsOn(manager).some((other) => other !== this && other instanceof AparteConversationController && other._takesLeft(id));
        return true;
    }
    /** Another chat left a reply of the conversation shown here, at rest: this one goes on with it. */
    private _takesLeft(id: string): boolean {
        const manager = this._manager(), { host } = this._binding;
        const live = manager && this._activeId === id && !this._reading && !givenSession(host) && !chatStoreNear(host)?.busy ? liveOf(manager, id) : undefined;
        if (!live) return false;
        this._persistActive();
        this._comeBack(live.take(), manager!);
        return true;
    }

    /** The conversation this chat, or another, left answering: the reply itself, wherever it is by now. */
    private _comeBack({ id, store, keeper, paused, creating }: Live, manager: AparteConversationManager): void {
        const { host, hostId } = this._binding;
        this._keeper.turnEnded();
        this._keeper.left();
        this._keeper = keeper;
        // Not created yet: this chat waits for it as the one that sent the message did.
        if (creating && keeper.id === null) {
            const run = creating.then(() => id);
            this._pendingId = id;
            this._ensureInFlight = run;
            const over = (): void => { if (this._ensureInFlight === run) { this._ensureInFlight = null; this._pendingId = null; } };
            void run.then(over, over);
        }
        keeper.follow(this._shown(store), () => this._manager());
        manager.select(id);
        this._isLoadingConversation = true;
        // Says that its reply started, where it goes on: the lists are told by it.
        try { showStore(host, store); } finally { this._isLoadingConversation = false; }
        this._keepIt();
        this._showWait(false);
        if (paused) this._setTurn('waiting');
        this._sayItWaits();
        // Nothing sends it any more: the field has it.
        if (!store.busy && store.queue.items.length > 0) this._queues.set(id, store.queue.take());
        host.dispatchEvent(new CustomEvent<AparteConversationLoadedDetail>('aparte-conversation-loaded', {
            bubbles: true, composed: true, detail: { targetId: hostId, conversationId: id },
        }));
    }

    /** @internal What came is in the manager from here on: whoever binds this chat lets go of it in a moment. */
    saveAsItStands(): void { this._keeper.write(this._keeper.writing(), true).catch(notSaved); }

    /** The current active conversation id (null when none selected). */
    get activeId(): string | null {
        return this._activeId;
    }

    /**
     * The conversation this chat's first message is creating, while it is being created:
     * set when the send calls `createNew()`, `null` again once {@link activeId} holds it.
     *
     * It is this chat's own, whatever the manager says. The manager has ONE `activeId`,
     * which every chat on it writes when it opens or creates a conversation; with two chats
     * it names the one that moved last. A wrapper that is handed this id back — through
     * `onConversationCreated`, or bound to the manager's `activeId`, which changes before
     * the creation resolves — knows from it that the chat already shows that conversation.
     */
    get pendingId(): string | null {
        return this._pendingId;
    }

    /**
     * The conversation a message sent now belongs to: the open one, or — for the first
     * message of a chat — the one that send is creating. The client hears the send right
     * after this controller does, so the creation has already started and its id is known
     * ({@link pendingId}); this controller's own id follows once the conversation is saved.
     * `_ensureConversationAndPersist` reads the same two places to decide where the message
     * is saved, so a turn is carried to the conversation its message was written in. Never
     * the manager's `activeId`: that may be another chat's conversation.
     */
    private _openId(): string | null {
        return this._activeId ?? this._pendingId;
    }

    /**
     * Lazily resolve the conversation manager. Returns `undefined` if none is
     * registered — the controller then runs in degraded mode: optimistic UI
     * still works (user message is appended) but no persistence happens. This
     * keeps backward compatibility with hosts that haven't opted into the
     * conversation lifecycle yet.
     */
    private _manager(): AparteConversationManager | undefined {
        // Explicit option first, then the config governing the host element
        // (instance config under a [data-aparte-host] boundary, else the global).
        const manager = this._options.manager ?? this._keptManager ?? (() => {
            const scoped = resolveConfig(this._binding.host);
            const m = scoped.getConversationManager();
            if (!m) this._warnManagerOnTheWrongConfig(scoped);
            return m;
        })();
        // Subscribe here, once per manager, while bound: every path that can create an
        // `_activeId` worth protecting resolves the manager through this method, so
        // a manager registered after bind() — every wrapper's case — is subscribed the
        // first time it is needed, and a manager replaced on the config is re-subscribed.
        if (manager && this._bound && manager !== this._subscribedTo) {
            this._unsubscribeManager?.();
            enrol(this._subscribedTo, this, false);
            enrol(manager, this, true);
            this._subscribedTo = manager;
            this._unsubscribeManager = manager.subscribe(this._onManagerChanged);
        }
        return manager;
    }

    /**
     * The manager a config change could not take the open conversation away from: the new
     * config's manager does not hold it, or the new config has none. The chat keeps saving
     * that conversation where it lives until it opens another — see {@link followConfig}.
     */
    private _keptManager: AparteConversationManager | null = null;
    /** Release handle for a wait on a new manager still loading its list (see followConfig). */
    private _stopConfigWait: (() => void) | null = null;
    /** The config whose manager this chat follows, and what stops it. */
    private _hears: { readonly config: AparteConfig; stop(): void } | null = null;

    /**
     * The chat was given another config (`AparteChatHost.setConfig`), and its conversation
     * manager may be another one. Nothing on screen is lost either way:
     * - the new manager holds the open conversation: it is opened again from there, and saved there;
     * - it does not, or the new config has no manager: the chat keeps the manager it had for
     *   the conversation it shows, and goes on saving it there; the next conversation it
     *   opens comes from the new config.
     * A manager still loading its list is waited for before it is asked.
     */
    followConfig(): void {
        this._stopConfigWait?.();
        this._stopConfigWait = null;
        if (this._options.manager || !this._bound) return;
        const host = this._binding.host, config = resolveConfig(host);
        // Another manager registered on the same config (`setConversationManager`, a second `init()`) is heard as another config is.
        if (this._hears?.config !== config) {
            this._hears?.stop();
            this._hears = { config, stop: config.subscribe(() => this.followConfig()) };
        }
        const before = this._keptManager ?? this._subscribedTo;
        const next = resolveConfig(host).getConversationManager();
        const id = this._openId();
        if (!before || next === before || !id) {
            this._keptManager = null;
            this._manager();
            return;
        }
        this._keptManager = before;
        if (!next) return;
        const decide = (): void => {
            if (!this._bound || this._openId() !== id || resolveConfig(host).getConversationManager() !== next) return;
            if (!next.conversations.some((c) => c.id === id)) return;
            this._keptManager = null;
            this._manager();
            if (this._ahead()) void this._saveIn(next, id);
            else void this.setConversationId(id);
        };
        if (next.initialized) {
            decide();
            return;
        }
        const stop = next.subscribe(() => {
            if (!next.initialized) return;
            stop();
            this._stopConfigWait = null;
            decide();
        });
        this._stopConfigWait = stop;
    }

    /** What this chat shows goes on in `manager`, whose copy may have less: all of it is new there. */
    private async _saveIn(manager: AparteConversationManager, id: string): Promise<void> {
        const read = await manager.ensureFull(id).catch(() => false);
        // From nothing: what is there and was never shown here was written elsewhere, not removed here.
        if (read && this._activeId === id && this._manager() === manager) this._keeper.opened(id);
    }

    /**
     * Degraded mode is legitimate — a host that never opted into the conversation
     * lifecycle has no manager and should not be nagged. Registering one on the
     * WRONG config is not: a manager registered on the global singleton while the chat
     * uses its own `config` looks like it works (the optimistic UI still appends) and
     * saves nothing at all.
     *
     * Warned once per controller, and only in the case that is unambiguously a
     * mistake: no manager here, but one on the global.
     */
    private _warnedNoManager = false;
    private _warnManagerOnTheWrongConfig(scoped: AparteConfig): void {
        if (this._warnedNoManager) return;
        if (scoped === aparteGlobalConfig || !aparteGlobalConfig.getConversationManager()) return;
        this._warnedNoManager = true;
        console.warn(
            '[aparte] This chat resolves its own config, but the conversation manager was '
            + 'registered on aparteGlobalConfig — so nothing is being persisted. Pass the same '
            + 'config to init(): `init(adapter, myConfig)`, using the config you gave the chat.',
        );
    }

    /**
     * Tell every conversation list on the page what the turn is doing, through
     * `aparte-conversation-status` on `window` — the mirror of the list's
     * `aparte-conversation-select`, which this controller hears. Always about the
     * conversation the turn started in: the person may have opened another since. A turn
     * that starts before its conversation exists (a first message) is told once it does.
     */
    private _setTurn(status: AparteConversationStatus | null, starting = false): void {
        if (!status) {
            if (this._turn) tellConversationStatus(this._turn.id, null);
            this._turn = null;
            return;
        }
        // A first message's conversation is known as soon as its creation starts
        // (`pendingId`), so it is usually known here already. Only a turn STARTING falls back
        // on it: a pause or a resume belongs to a turn already known, and a late one after a
        // switch must not mark the conversation the person went to.
        const id = this._turn?.id ?? (status === 'running' ? this._openId() : null);
        if (!id) return;
        // A turn that starts while the host says it waits its turn behind another conversation's:
        // only the host knows when it is served, and says `running` then.
        if (starting && conversationStatusOf(id) === 'queued') {
            this._turn = { id, status: 'queued' };
            return;
        }
        this._turn = { id, status };
        tellConversationStatus(id, status);
    }

    /**
     * Whether a lifecycle event is about the turn in flight. A turn a newer send replaced
     * (a chip, a retry, an edit) says it stopped AFTER the new one started: its end must not
     * end the new turn's state. An event without a message id is taken as this turn's.
     */
    private _ofThisTurn(e: Event): boolean {
        const id = (e as CustomEvent<{ messageId?: string } | undefined>).detail?.messageId;
        return !id || !this._turnMessage || id === this._turnMessage;
    }

    /**
     * Attach event listeners to the binding host. Returns an unbind function.
     */
    bind(): () => void {
        const host = this._binding.host;

        // Capture-phase aparte-send so we can ensure a conversation exists and
        // append the user message BEFORE AparteClient (window-bubble listener)
        // sees the event. Without capture, AparteClient would race with us.
        this._onSendCapture = (e: Event) => {
            const evt = e as CustomEvent<AparteSendEventDetail>;
            // Only handle events targeting this binding
            const targetId = evt.detail?.targetId;
            if (targetId && targetId !== this._binding.hostId) return;
            // A session the app gave: which conversation it is kept in is the app's.
            if (givenSession(host)) return;
            // The field is closed while a conversation is read: only code sends one here. It waits, for
            // everybody who hears it, or what is read would take the place of the question and of its reply.
            const reading = this._reading;
            if (reading && this._activeId === reading.id) {
                e.stopImmediatePropagation();
                const from = e.composedPath()[0] ?? host;
                void reading.over.then(() => {
                    if (!this._bound || this._activeId !== reading.id) {
                        console.warn('[ConversationController] a message sent to a conversation that was left, or could not be read, is not sent:', reading.id);
                        return;
                    }
                    const { bubbles, composed, cancelable, detail } = evt;
                    ((from as Partial<Node>).isConnected === false ? host : from).dispatchEvent(new CustomEvent('aparte-send', { bubbles, composed, cancelable, detail }));
                });
                return;
            }

            this._forgetDraft();
            const content = evt.detail?.content ?? '';
            const files = evt.detail?.files;
            // Shared with raw-core consumers via the exported `filesToAttachments`
            // (it carries the raw File so a storage adapter can persist it and
            // rebuild `url` on reload).
            const attachments: AparteAttachment[] | undefined = files?.length
                ? filesToAttachments(files)
                : undefined;
            const userMsg: AparteMessage = {
                id: uuid(),
                role: 'user',
                content,
                timestamp: evt.detail?.timestamp ?? Date.now(),
                ...(attachments ? { attachments } : {}),
                ...(evt.detail?.tokens?.length ? { tokens: evt.detail.tokens } : {}),
                ...(evt.detail?.meta ? { metadata: evt.detail.meta } : {}),
            };

            // 1. Optimistic UI: append the user message immediately so it
            //    appears before any AI streaming begins — and say so on the event:
            //    `echoed` is the handshake AparteClient (whose own echo defaults ON)
            //    reads before echoing, so this pairing renders the message ONCE.
            this._echoed = userMsg.id;
            this._binding.appendMessage(userMsg);
            (evt.detail as { echoed?: boolean }).echoed = true;
            // Its id, for the client to find this turn's question by and for the app.
            (evt.detail as { messageId?: string }).messageId = userMsg.id;

            // 2. Ensure a conversation exists (lazy create on first send) and
            //    persist the user message. Done async; AparteClient continues.
            this._keepIt();
            this._keeper.creating(this._ensureConversationAndPersist(userMsg));
        };
        host.addEventListener('aparte-send', this._onSendCapture, { capture: true });

        // Persist after every path change (branch nav, edit, retry).
        // Note: streaming completion does NOT dispatch aparte-path-changed;
        // see _onMessageDone/Error/Aborted below for that case.
        // Guard: skip during setConversationId() — importTree() triggers
        // aparte-path-changed synchronously when restoring branch topology,
        // and persisting there would touch updatedAt causing the conv to
        // float to the top of the history list without any real modification.
        this._onPathChanged = () => {
            if (!this._isLoadingConversation) {
                this._persistActive();
            }
        };
        host.addEventListener('aparte-path-changed', this._onPathChanged);

        // Track streaming state so setConversationId can abort cleanly, AND
        // persist freshly-completed assistant turns to storage. Without this,
        // assistant messages would only ever live in the in-memory binding
        // because aparte-path-changed is reserved for branch operations.
        // And tell the conversation lists what the turn is doing (`_setTurn`) — about the
        // turn in flight only: a replaced turn's end comes after the new turn's start.
        // Not heard while the chat shows a session of the app's: it is not about a conversation kept here.
        const elsewhere = (): boolean => givenSession(host) !== null;
        this._onMessageStart = (e: Event) => {
            if (elsewhere()) return;
            this._isStreaming = true;
            const { messageId, switched } = (e as CustomEvent<{ messageId?: string; switched?: true } | undefined>).detail ?? {};
            this._turnMessage = messageId ?? null;
            this._setTurn('running', !switched);
            this._keeper.turnStarted();
        };
        const ended = (e: Event): void => {
            if (elsewhere()) return;
            // It goes on, in a conversation that is not here any more.
            if (!this._ofThisTurn(e) || (e as CustomEvent<{ switched?: true } | undefined>).detail?.switched) return;
            this._isStreaming = false;
            this._setTurn(null);
            this._turnMessage = null;
            this._keeper.turnEnded();
        };
        this._onMessageDone = (e: Event) => {
            ended(e);
            // Defer one microtask so any synchronous listener that finalises
            // the message in the binding (e.g. viewport state flush) runs
            // before we snapshot getMessages().
            queueMicrotask(() => this._persistActive());
        };
        this._onMessageError = (e: Event) => {
            ended(e);
            queueMicrotask(() => this._persistActive());
        };
        this._onMessageAborted = (e: Event) => {
            ended(e);
            queueMicrotask(() => this._persistActive());
        };
        // A server paused the turn on calls the page must answer. The turn goes on, but a
        // person who closes the tab now comes back to what was saved — the paused calls,
        // with the server's ticket, have to be in it. Its conversation now waits for them,
        // until the answers send the run on its way again (`aparte-message-resumed`).
        this._onMessagePaused = (e: Event) => {
            if (elsewhere()) return;
            if (this._ofThisTurn(e)) this._setTurn('waiting');
            queueMicrotask(() => this._persistActive());
        };
        this._onMessageResumed = (e: Event) => {
            if (elsewhere()) return;
            if (this._ofThisTurn(e)) this._setTurn('running');
        };
        // What a host says of a conversation (`queued`, say), so a turn's start does not take it back.
        this._onStatusTold = (e: Event) => {
            const detail = (e as CustomEvent<{ id?: unknown; status?: unknown }>).detail;
            if (typeof detail?.id === 'string') rememberConversationStatus(detail.id, conversationStatusFrom(detail.status));
        };
        if (hasPageEvents()) window.addEventListener('aparte-conversation-status', this._onStatusTold);
        host.addEventListener('aparte-message-start', this._onMessageStart);
        host.addEventListener('aparte-message-done', this._onMessageDone);
        host.addEventListener('aparte-message-error', this._onMessageError);
        host.addEventListener('aparte-message-aborted', this._onMessageAborted);
        host.addEventListener('aparte-message-paused', this._onMessagePaused);
        host.addEventListener('aparte-message-resumed', this._onMessageResumed);

        // What the app writes outside a turn — an advisor's reply, a notice, a note — is
        // saved now: during a human takeover no turn runs to save it, and a reload lost it.
        // Once for all that is written in the same breath: an app may add a hundred messages in a loop.
        let soon = false;
        this._onTranscriptChange = () => {
            if (soon || this._isLoadingConversation || this._isStreaming) return;
            soon = true;
            queueMicrotask(() => {
                soon = false;
                this._persistActive();
            });
        };
        host.addEventListener('aparte-transcript-change', this._onTranscriptChange);

        // The page hidden (a tab switched, a phone locked: the system may kill it there) or
        // closing (a reload): the reply being written is saved as it stands.
        this._stopHearingThePage = onPageLeaves(() => {
            this._keeper.writeNow();
            // What the store refused, here or in a conversation that was left, and nobody has asked it again since.
            if (this._keeper.owed) this._persistActive();
            this._manager()?.writeOwed();
            this._stashOpenDraft();
        });

        // App-level selection bus. Lets sidebars / nav menus drive the
        // active conversation without going through Angular @Input bindings,
        // and works even when the user clicks the conversation that's
        // already active (where route params don't re-emit).
        // Detail shape: { id: string | null, targetId?: string }.
        // When `targetId` is set, only the matching binding handles it
        // (multi-chat hosts). When omitted, every bound controller listens.
        this._onSelectConversation = (e: Event) => {
            const evt = e as CustomEvent<{ id: string | null; targetId?: string }>;
            const targetId = evt.detail?.targetId;
            if (targetId && targetId !== this._binding.hostId) return;
            void this.setConversationId(evt.detail?.id ?? null);
        };
        // A compaction changes the transcript — a checkpoint on one message, or, for an older
        // host, a summary message in place of the turns — and a Restore changes it back; both
        // say so on `window` only. Nothing else fires: the change was saved at the next
        // message, and a reload before it brought back the transcript as it stood. Saved now,
        // for the chat it names.
        this._onCompactDone = (e: Event) => {
            const detail = (e as CustomEvent<CompactionSaveDetail | undefined>).detail;
            if (detail?.targetId && detail.targetId !== this._binding.hostId) return;
            queueMicrotask(() => this._persistOnceSummarised(detail ?? {}, 0));
        };
        if (hasPageEvents()) {
            window.addEventListener('aparte-conversation-select', this._onSelectConversation);
            window.addEventListener('aparte-compact-done', this._onCompactDone);
        }

        // The manager subscription is installed by `_manager()` — the single lazy
        // resolution point — the first time a manager is seen while bound, not
        // latched here. Every wrapper registers its manager AFTER an async `init()`,
        // i.e. after this bind() ran in the mount effect, so a subscription taken
        // only here was never installed under React, Vue, Svelte or Angular: the
        // reaction to an external delete simply never ran. The eager call keeps the
        // vanilla path (manager registered first) exactly as it was.
        this._bound = true;
        this._manager();
        this.followConfig();
        // Taken back: it writes what this chat holds from now on, and what it was reading lands here again.
        if (this._letGo) this._takeBack();
        this._letGo = false;
        if (this._reading) this._showWait(true);
        this._keepIt();
        const unseen = this._unseen;
        this._unseen = null;
        if (unseen !== null && this._openId() === null) void this.setConversationId(unseen);
        else if (unseen !== null) this._draftDue = null;
        // So the client, which sits beside the chat and not in it, can say which
        // conversation a turn belongs to (`StreamRunOptions.conversationId`).
        this._withdrawOpenConversation = offerOpenConversation(host, () => this._openId());
        this._withdrawKeeps = offerKeeps(host, {
            // As "New chat" does: its reply goes on, or is cut and saved, and nothing of it is shown.
            away: () => {
                this._awaited?.stop();
                this._awaited = null;
                this._draftDue = null;
                void this._openConversation(null);
            },
            back: () => {
                this._keeper = this._newKeeper();
                this._keepIt();
            },
        });

        return () => this.unbind();
    }

    /**
     * In the breath it was let go of in (an element of the app's moves its chat), its turn is still ending, and what that
     * writes is nobody's word: once it has ended, the conversation is read again, and what was left open is asked again.
     */
    private _takeBack(): void {
        const { _keeper: keeper, _binding: { host } } = this, store = chatStoreNear(host);
        const back = (): void => {
            if (!this._bound || this._keeper !== keeper || !keeper.back(this._shown(), () => this._manager())) return;
            void keeper.reload(() => !store?.busy).catch(notSaved);
        };
        if (!store?.busy) { back(); return; }
        const off = store.onRest(() => { off(); back(); });
    }

    /** Takes the open-conversation reader off the host (see `bind`). */
    private _withdrawOpenConversation: (() => void) | null = null;
    private _withdrawKeeps: (() => void) | null = null;

    /** Asked for before the manager has read its list, and opened once it has (see setConversationId). */
    private _awaited: { readonly id: string; stop(): void } | null = null;

    /** Detach event listeners. */
    unbind(): void {
        if (!this._bound) return;
        this._stashOpenDraft();
        this._withdrawOpenConversation?.();
        this._withdrawOpenConversation = null;
        this._withdrawKeeps?.();
        this._withdrawKeeps = null;
        // Unbound FIRST: the save below resolves the manager, and while
        // bound that resolution would re-subscribe during teardown.
        this._bound = false;
        enrol(this._subscribedTo, this, false);
        this._subscribedTo = null;
        const store = chatStoreNear(this._binding.host);
        if (store?.keeper === this._keeper) store.keeper = null;
        // The reply of a session the app gave goes on, and is kept by it: it is the app's.
        if (!givenSession(this._binding.host)) {
            const id = this._openId(), cut = this._writingNow();
            // It has left (`utils/held-chats.ts`), and nobody would answer what its tools ask. Now, and not a moment
            // later: another controller may take the chat over at once.
            store?.stop('page');
            // Then what stands here is the last word of this conversation, still being created or not: a reply being
            // written is saved as interrupted, a question open as asked, and what the turn writes as it ends is not.
            if (id !== null) this._keeper.last(id, cut).catch(notSaved);
        }
        this._stopHearing?.();
        this._stopHearing = null;
        // The replies this chat left go with it: nobody shows them, and nobody would come back to them here.
        for (const live of livesOf(this)) live.cut();
        // What it was reading lands in nobody's chat, and the next controller knows nothing of the wait shown here.
        this._letGo = true;
        this._showWait(false);
        // A turn still running when the chat goes (a route change, a remount) ends here as
        // far as the lists know: its end event will come after these listeners are gone,
        // and a sidebar that outlives the chat would shimmer "Answering" for good. One the host
        // queued goes the same way, served since or not. A pause is saved, so its conversation
        // keeps waiting.
        if (this._turn && this._turn.status !== 'waiting') this._setTurn(null);
        this._turn = null;
        this._turnMessage = null;
        this._isStreaming = false;
        // Asked for while the manager reads its list: it opens when this chat is taken back.
        if (this._awaited) this._unseen = this._awaited.id;
        this._awaited?.stop();
        this._awaited = null;
        this._stopConfigWait?.();
        this._stopConfigWait = null;
        this._hears?.stop();
        this._hears = null;
        this._keptManager = null;
        const host = this._binding.host;
        if (this._onSendCapture) {
            host.removeEventListener('aparte-send', this._onSendCapture, { capture: true } as EventListenerOptions);
            this._onSendCapture = null;
        }
        if (this._onPathChanged) {
            host.removeEventListener('aparte-path-changed', this._onPathChanged);
            this._onPathChanged = null;
        }
        if (this._onTranscriptChange) {
            host.removeEventListener('aparte-transcript-change', this._onTranscriptChange);
            this._onTranscriptChange = null;
        }
        if (this._onStatusTold) {
            if (hasPageEvents()) window.removeEventListener('aparte-conversation-status', this._onStatusTold);
            this._onStatusTold = null;
        }
        if (this._onMessageStart) {
            host.removeEventListener('aparte-message-start', this._onMessageStart);
            this._onMessageStart = null;
        }
        if (this._onMessageDone) {
            host.removeEventListener('aparte-message-done', this._onMessageDone);
            this._onMessageDone = null;
        }
        if (this._onMessageError) {
            host.removeEventListener('aparte-message-error', this._onMessageError);
            this._onMessageError = null;
        }
        if (this._onMessageAborted) {
            host.removeEventListener('aparte-message-aborted', this._onMessageAborted);
            this._onMessageAborted = null;
        }
        if (this._onMessagePaused) {
            host.removeEventListener('aparte-message-paused', this._onMessagePaused);
            this._onMessagePaused = null;
        }
        if (this._onMessageResumed) {
            host.removeEventListener('aparte-message-resumed', this._onMessageResumed);
            this._onMessageResumed = null;
        }
        if (this._onCompactDone && hasPageEvents()) {
            window.removeEventListener('aparte-compact-done', this._onCompactDone);
            this._onCompactDone = null;
        }
        this._stopHearingThePage?.();
        this._stopHearingThePage = null;
        if (this._onSelectConversation && hasPageEvents()) {
            window.removeEventListener('aparte-conversation-select', this._onSelectConversation);
            this._onSelectConversation = null;
        }
        if (this._unsubscribeManager) {
            this._unsubscribeManager();
            this._unsubscribeManager = null;
        }
    }

    /**
     * Switch to (or clear) the active conversation.
     *  - `null`: clears the binding and deselects in the manager.
     *  - any id: loads the conversation's messages into the binding.
     *
     * Idempotent: calling with the current id forces a re-snapshot from the
     * manager (handy when external mutations could have desynchronised the
     * binding, or when a user re-selects the already-active conv from a
     * sidebar). Not while a reply is written in it, nor while its first message
     * is still creating it: what is shown is ahead of what is saved, and stays.
     */
    async setConversationId(id: string | null): Promise<void> {
        // Which session shows here is the app's to change (`attachSession`).
        if (givenSession(this._binding.host)) return;
        // It is here, and ahead of the copy that was saved: read again, it would lose what came since.
        if (id !== null && id === this._openId() && this._ahead()) return;
        if (!this._options.keepDrafts || (id === this._openId() && this._draftDue === null)) {
            await this._openConversation(id);
            this._giveQueueBack(id);
            return;
        }
        const call = ++this._draftCalls;
        // Asked for again once the list is read: what is in the field was written for this one already.
        if (this._draftDue !== (id ?? '')) {
            this._leaveDraft();
            this._leaveFiles();
            this._draftDue = id ?? '';
            // From now, not once the next draft is back: until then an Enter would send this one there. What was
            // typed in that one before its draft had come is there at once.
            const { typed } = putAwayOf(this._binding.host, this._manager());
            this._composer?.setValue(typed.get(this._draftDue) ?? '');
            typed.delete(this._draftDue);
        }
        // The list is on its way, and this comes again with it. Over a conversation that is open, that one stays
        // on screen until then, and so does what is in its field.
        const waits = (): boolean => this._awaited !== null && this._openId() === null;
        try {
            await this._openConversation(id);
            if (call !== this._draftCalls || waits()) return;
            this._draftDue = this._openId() ?? '';
            this._giveFilesBack();
            await this._restoreDraft(call);
        } finally {
            if (call === this._draftCalls && !waits()) this._draftDue = null;
        }
        if (call === this._draftCalls) this._giveQueueBack(id);
    }

    /** Something is being written here, or on its way to the store. Not in a thread the app emptied: there, the saved copy has more. */
    private _ahead(): boolean {
        return (this._activeId === null || this._keeper.arriving || this._isStreaming || chatStoreNear(this._binding.host)?.busy === true)
            && this._binding.getMessages().length > 0;
    }

    /** By conversation, the messages that waited for a reply this chat left; the empty key as for {@link _drafts}. */
    private get _queues(): PutAway['queues'] { return putAwayOf(this._binding.host, this._manager()).queues; }

    /** They belong to the conversation they were written in, not to the field: leaving takes them along… */
    private _leaveQueue(): void {
        // The chat's own queue first: it is there with no composer drawn. One placed outside keeps its own.
        const waiting = [...(chatStoreNear(this._binding.host)?.queue.take() ?? []), ...(this._composer?._takeQueue?.() ?? [])];
        if (waiting.length > 0) this._queues.set(this._openId() ?? chatStoreNear(this._binding.host)?.conversationId ?? '', waiting);
    }

    /** …and coming back puts them in its field, unsent, as a Stop does. Not for an opening the person left meanwhile. */
    private _giveQueueBack(id: string | null): void {
        const waiting = this._openId() === id ? this._queues.get(id ?? '') : undefined;
        const composer = this._composer;
        if (!waiting || !composer) return;
        this._queues.delete(id ?? '');
        composer._backToField(waiting);
    }

    /** The files of the draft go with it, off the field: left there, they would be sent with another conversation's question. In memory, as the page holds them. */
    private _leaveFiles(): void {
        const composer = this._composer, files = [...composer?.attachments ?? []];
        if (files.length === 0) return;
        const { files: away } = putAwayOf(this._binding.host, this._manager()), key = this._draftKey();
        away.set(key, [...away.get(key) ?? [], ...files]);
        composer!.clearAttachments();
    }
    private _giveFilesBack(): void {
        const { files } = putAwayOf(this._binding.host, this._manager()), key = this._draftKey();
        const waiting = files.get(key), composer = this._composer;
        if (!waiting || !composer) return;
        files.delete(key);
        composer.addAttachments(waiting);
    }

    /** Drafts by conversation; the empty key is a chat that has no conversation yet. */
    private get _drafts(): PutAway['drafts'] { return putAwayOf(this._binding.host, this._manager()).drafts; }
    private _draftCalls = 0;
    /** The conversation whose draft is on its way, when one is; what is in the field meanwhile was written for it. */
    private _draftDue: string | null = null;
    private _draftKey(): string { return this._draftDue ?? this._openId() ?? ''; }

    private get _composer(): AparteComposer | null {
        const { host, hostId } = this._binding;
        return host.querySelector<AparteComposer>('aparte-composer')
            ?? document.querySelector<AparteComposer>(`aparte-composer[target="${cssEscape(hostId)}"]`); // safe-attr: a selector, through cssEscape
    }

    /** The page goes, or the chat: what is being typed there is kept. While its draft is on its way, after that one, which is read first. */
    private _stashOpenDraft(): void {
        if (!this._options.keepDrafts) return;
        if (this._draftDue !== null) void this._keepBeforeItComes(this._draftDue);
        else if (this._composer?.value !== this._draftKept) this._stashDraft();
    }
    /** Its conversation is left: the same, and what was typed before its draft had come waits to go after it. */
    private _leaveDraft(): void {
        if (this._draftDue === null) { this._stashOpenDraft(); return; }
        const { typed } = putAwayOf(this._binding.host, this._manager()), text = this._composer?.value.trim();
        const early = this._early.get(this._draftDue);
        if (!text) {
            // Sent or erased since a hidden page kept it: the store has it still.
            if (!early || typed.has(this._draftDue)) return;
            this._early.delete(this._draftDue);
            this._drafts.set(this._draftDue, early.read);
            this._saveDraft(this._draftDue, early.read);
            return;
        }
        typed.set(this._draftDue, paragraphs(typed.get(this._draftDue), text));
        void this._keepTyped(this._draftDue);
    }

    /** By conversation, what was written to the store before its draft was back: `read`, what it held until then. */
    private readonly _early = new Map<string, { readonly read: string; readonly kept: string }>();
    /** The reads on their way, one for a conversation: of two, the older could end last. */
    private readonly _reads = new Map<string, Promise<string | null>>();
    /** What the store holds of it, without what was written early. `null`: it cannot be read, so it is not written over. */
    private async _readDraft(key: string): Promise<string | null> {
        const here = this._early.get(key)?.read ?? this._drafts.get(key), adapter = this._draftAdapter();
        if (here !== undefined) return here;
        if (!key || !adapter) return null;
        let read = this._reads.get(key);
        if (!read) {
            // Written early while this was on its way: what came may have it already.
            read = Promise.resolve(adapter.loadDraft!(key)).then((text) => this._early.get(key)?.read ?? text ?? '', () => null);
            this._reads.set(key, read);
            void read.then(() => { this._reads.delete(key); });
        }
        return read;
    }
    /** Typed in one that was left before its draft had come: the store has it now, or a page that closes takes it along. */
    private async _keepTyped(key: string): Promise<void> {
        const { typed, drafts } = putAwayOf(this._binding.host, this._manager()), save = this._draftSaver(key);
        const read = await this._readDraft(key), text = typed.get(key);
        // Come back to meanwhile: it is in the field again, and goes with it.
        if (read === null || !text) return;
        typed.delete(key);
        this._early.delete(key);
        const whole = paragraphs(read, text);
        drafts.set(key, whole);
        save(whole);
    }
    /** The same for the one on screen. The field is not touched: its draft still comes, and goes before what is in it. */
    private async _keepBeforeItComes(key: string): Promise<void> {
        const call = this._draftCalls, text = this._composer?.value.trim(), save = this._draftSaver(key);
        if (!text && !this._early.has(key)) return;
        const read = await this._readDraft(key);
        if (read === null) return;
        // Its draft came first, or it was left: what there is to keep is kept as ever.
        if (this._bound && (call !== this._draftCalls || this._draftDue !== key)) { this._stashOpenDraft(); return; }
        if (!this._bound && this._draftDue !== key) {
            // Let go of since, and its draft was back first: the field has it all, or nothing once it was sent.
            const whole = this._composer?.value;
            if (whole !== undefined && whole !== this._draftKept) save(whole);
            return;
        }
        const kept = paragraphs(read, text);
        this._early.set(key, { read, kept });
        save(kept);
    }
    /** What the store has of it: the text as it was read, or as this chat last kept it. A field nobody touched here is not a draft: another tab may hold one. */
    private _draftKept = '';
    private _stashDraft(): void {
        if (!this._options.keepDrafts) return;
        const composer = this._composer;
        if (!composer) return;
        const key = this._openId() ?? '';
        const text = composer.value;
        if (text) this._drafts.set(key, text);
        else this._drafts.delete(key);
        this._saveDraft(key, text);
        this._draftKept = text;
    }

    /** A message was sent: what it was drafted from must not come back, in this tab or the next. */
    private _forgetDraft(): void {
        if (!this._options.keepDrafts) return;
        if (this._draftDue !== null) {
            // Sent before the draft of its conversation came: that one is still to come back.
            // Or the list is still awaited: this message opens a conversation of its own, what is typed next is that
            // one's, and what was in the field before the address waits at home.
            if (this._awaited && this._openId() === null) this._draftDue = null;
            return;
        }
        const key = this._openId() ?? '';
        this._drafts.delete(key);
        this._saveDraft(key, '');
        this._draftKept = '';
    }

    /** A store that fails loses a draft, and nothing else. */
    private _saveDraft(key: string, text: string): void { this._draftSaver(key)(text); }
    /** To the store of now: read later, the chat may have gone, or have another account's. */
    private _draftSaver(key: string): (text: string) => void {
        const adapter = this._draftAdapter();
        return (text) => {
            if (!key || !adapter) return;
            Promise.resolve().then(() => adapter.saveDraft!(key, text)).catch((error: unknown) => {
                console.warn('[ConversationController] the draft could not be saved:', key, error);
            });
        };
    }

    private async _restoreDraft(call: number): Promise<void> {
        const key = this._draftKey();
        const adapter = this._draftAdapter();
        let text = this._drafts.get(key);
        if (text === undefined && key && adapter) {
            try {
                text = (await adapter.loadDraft!(key)) ?? '';
            } catch (error) {
                console.warn('[ConversationController] the draft could not be read:', key, error);
            }
        }
        const composer = this._composer;
        if (call !== this._draftCalls || !composer) return;
        // It is here: left from now on, the field holds the draft whole. What was written early is in the field.
        const early = this._early.get(key);
        this._early.delete(key);
        text = early?.read ?? text;
        // And not in what this chat holds of it: left as it is now, nothing would put it there.
        if (early) this._drafts.set(key, early.kept);
        this._draftDue = null;
        this._draftKept = early?.kept ?? text ?? '';
        // Before what was typed while it was on its way.
        if (text) composer.setValue(composer.value.trim() ? paragraphs(text, composer.value.trim()) : text);
    }

    private _draftAdapter(): AparteStorageAdapter | null {
        const adapter = this._manager()?.adapter ?? null;
        return adapter?.loadDraft && adapter.saveDraft ? adapter : null;
    }

    /** The conversation whose messages are on their way, and when they are here, or will not come. */
    private _reading: { readonly id: string; readonly over: Promise<boolean> } | null = null;
    /** Say so to whoever sends, here or through the store. Returns what says that it is over, and whether they came. */
    private _startReading(id: string): (came: boolean) => void {
        const store = chatStoreNear(this._binding.host);
        let done!: (came: boolean) => void;
        const over = new Promise<boolean>((resolve) => { done = resolve; });
        const mine = this._reading = { id, over };
        if (store) store.opening = over;
        return (came) => {
            if (this._reading === mine) this._reading = null;
            if (store?.opening === over) store.opening = null;
            done(came);
        };
    }

    private async _openConversation(id: string | null): Promise<void> {
        // One that waited for the manager's list is not to open over this.
        this._awaited?.stop();
        this._awaited = null;
        // The one its first message is still creating is one to leave, too.
        const isSwitch = id !== this._openId();
        // Leaving the conversation a config change could not take along: saved, and left, where it
        // lives; what opens now comes from the config's own manager.
        if (isSwitch && this._keptManager && !chatStoreNear(this._binding.host)?.busy) this._persistActive();
        const left = isSwitch && this._leaveAnswering(this._keptManager ?? this._manager());
        if (isSwitch && !left) this._leaveQueue();
        // Abort any in-flight stream tied to this binding only when actually
        // switching to a different conversation.
        // One that still reads a key or a file, too: its reply would begin in the chat that is opened.
        const cutShort = isSwitch && !left && (this._isStreaming || Boolean(chatStoreNear(this._binding.host)?.busy));
        if (cutShort) {
            // The lists first, about the conversation being left: a running turn ends
            // here, whenever its aborted event comes; a paused one survives the switch
            // (see a-paused-turn-survives-a-switch), so its conversation keeps waiting.
            // Read before the turn is let go: a running reply with something in it.
            const cut = this._writingNow();
            if (this._turn?.status === 'waiting') this._turn = null;
            else this._setTurn(null);
            // Cut, then saved at once (user message + partial assistant reply): what had not left yet is put
            // back by the cut, in this very step, and the turn's own end comes later — once this chat
            // shows another conversation — so it is not saved here. A running reply is saved as interrupted,
            // as when the page goes.
            this._cut();
            this._persistActive(cut);
        }

        // What was written in this very breath, a note, is saved in the conversation it is in. A reply cut
        // above is saved already, marked as cut: once more would take the mark off. The open one, chosen again, as well:
        // it is read from the store below. An empty chat has no word of its own.
        if ((isSwitch || this._binding.getMessages().length > 0) && !left && !cutShort) this._persistActive();
        if (isSwitch) this._keptManager = null;
        const manager = this._manager();
        const live = id !== null ? liveOf(manager, id) : undefined;
        if (id === null) {
            // Always sync the manager to null so external observers (e.g. sidebar
            // active-id highlight) reflect the cleared state — even when this
            // controller instance already has _activeId = null (new mount on root).
            if (isSwitch && !left) this._leaveShown(manager, cutShort);
            else this._keeper.opened(null);
            manager?.clearActive();
            // The manager keeps the conversation being left, its files included: their URLs stay good.
            if (isSwitch || left) this._binding.clearMessages({ revokeAttachments: false });
            // A new chat is not a conversation on its way: a wait shown for a fetch the
            // user just left ends here (that call sees the id moved and does nothing).
            this._showWait(false);
            return;
        }

        const conv = manager?.conversations.find((c: AparteConversation) => c.id === id);
        if (!manager || !conv) {
            // Race-condition guard. When the host (Angular APP_INITIALIZER, route
            // resolver, or any other async init) hands us a conversationId BEFORE
            // the manager has finished hydrating from IndexedDB, the id is
            // legitimately not in `manager.conversations` yet — but it WILL be
            // there shortly after `manager.init()` resolves. Clearing the binding
            // here would wipe the persisted tree from the UI (and break the
            // history that the LLM relies on for multi-turn coherence).
            //
            // Signal: when the manager exists but `initialized` is still false
            // (i.e. `init()` has not yet completed), treat this as "hydrating"
            // and defer the decision. Subscribe once; when the manager next
            // emits with the id NOW present, re-run setConversationId(id) to
            // load the tree. If the id is still missing after the emit, we
            // fall back to the clear path below (truly unknown id case).
            //
            // We deliberately do NOT use `conversations.length === 0` here —
            // that conflates "still hydrating" with "hydrated but empty"
            // (first-time user, no convs yet), which would defer forever.
            if (manager && !manager.initialized) {
                // Held so `unbind()` can release it: a host destroyed while the
                // manager is still hydrating used to leave this subscription
                // alive, and the later emit then called `setConversationId` on an
                // unbound controller — writing messages into a torn-down binding.
                const shown = this._openId();
                const stop = manager.subscribe(() => {
                    // Somebody else speaking on this manager says nothing of its list.
                    if (!manager.initialized && !manager.conversations.some((c: AparteConversation) => c.id === id)) return;
                    stop();
                    this._awaited = null;
                    // A message sent meanwhile has a conversation of its own, on screen: nothing opens over it.
                    if (this._openId() !== shown) { this._draftDue = null; return; }
                    // Only retry if the id has become known. Otherwise let the
                    // next emit (or a later setConversationId call) handle it.
                    if (manager.conversations.some((c: AparteConversation) => c.id === id)) {
                        void this.setConversationId(id);
                    } else if (this._activeId === null) {
                        // Hydration finished without the id — that id is truly
                        // unknown (deleted conv, stale URL). Clear now.
                        console.warn('[ConversationController] id still unknown after hydration — clearing. id:', id);
                        manager.clearActive();
                        this._binding.clearMessages();
                        this._showWait(false);
                        // Home again, where the field was put away for it.
                        if (this._draftDue !== null) {
                            this._draftDue = '';
                            this._giveFilesBack();
                            void this._restoreDraft(this._draftCalls);
                        }
                    }
                });
                this._awaited = { id, stop };
                // This call supersedes whatever was on its way: a wait shown for that
                // fetch ends here, or it would outlive the call it belongs to (the fetch
                // itself returns silently once the id has moved) and leave the composer
                // disabled until a reload. The retry shows its own.
                this._showWait(false);
                return;
            }
            console.warn('[ConversationController] unknown id or no manager — clearing. manager:', !!manager, 'conv:', !!conv);
            // Unknown id (or no manager) — treat as clear to keep state consistent.
            if (isSwitch && !left) this._leaveShown(manager, cutShort);
            else this._keeper.opened(null);
            manager?.clearActive();
            this._binding.clearMessages();
            // Same rule as the new-chat branch above: an id nobody knows — a deep link to
            // a deleted conversation — still ends the wait it superseded.
            this._showWait(false);
            return;
        }

        if (conversationStatusOf(id) === 'unread') tellConversationStatus(id, null);
        if (live) {
            if (!left) this._leaveShown(manager, cutShort);
            this._comeBack(live.take(), manager);
            return;
        }
        if (isSwitch && !left) this._leaveShown(manager, cutShort);
        this._activeId = id;
        // The controller is the sole writer of `manager._activeId`. Other
        // components must dispatch `aparte-conversation-select` rather than
        // calling `manager.select()` directly.
        manager.select(id);
        // setMessages always runs first: it handles cleanup (stop streaming,
        // clear rendered ids, reset spacer) and sets the flat active-path signal.
        // importTree (below) may dispatch aparte-path-changed synchronously — flag
        // the load to prevent _onPathChanged from calling _persistActive() and
        // touching updatedAt (which would cause the conv to float to the top).
        // The messages may not be in memory yet — split storage lists through loadMeta()
        // and fetches a conversation through loadFull(). The binding shows the wait, and
        // a reply that lands after the user moved on is dropped: the active id is read
        // again after the await, which is the whole race guard.
        let record = conv;
        if (!manager.isLoaded(id)) {
            const read = this._startReading(id);
            this._showWait(true);
            this._binding.clearMessages({ revokeAttachments: false });
            let loaded = false;
            try {
                loaded = await manager.ensureFull(id);
            } catch (err) {
                console.warn('[ConversationController] the conversation could not be loaded:', id, err);
            }
            // Heard once this call has put them in the chat, or found that it will not: nothing below waits.
            read(loaded && this._activeId === id && !this._letGo);
            // The user moved on while this was on its way: the newer call owns the
            // binding now, loading flag included. Nothing of this reply may land.
            if (this._activeId !== id) return;
            // Let go of, and not taken back: another controller may show another conversation here. Whoever takes
            // the chat back reads it again, and its turn starts there.
            if (this._letGo) {
                this._keeper.opened(null);
                this._unseen = id;
                return;
            }
            if (!loaded) {
                // The store failed, or has no such record: home, the wait over, and
                // nothing written — an emptied binding left active would be persisted
                // over the stored messages by the next send.
                if (manager.conversations.some((c: AparteConversation) => c.id === id)) {
                    console.warn('[ConversationController] no messages came back for', id, '— leaving it.');
                }
                this._activeId = null;
                manager.clearActive();
                this._binding.clearMessages();
                this._showWait(false);
                return;
            }
            record = manager.conversations.find((c: AparteConversation) => c.id === id) ?? conv;
        }
        this._isLoadingConversation = this._keeper.loading = true;
        try {
            // A copy: a view that writes into its messages in place would otherwise write
            // into the manager's record, which then finds nothing changed at the next save.
            const seen = new Map<unknown, unknown>();
            this._keeper.opened(id, record);
            this._binding.setMessages(ownCopy(record.messages ?? [], seen));
            // If the conversation has a full tree snapshot and the binding supports
            // importing it, restore the branch topology on top. This is a no-op
            // for bindings that don't implement importTree.
            if (record.tree && this._binding.importTree) {
                this._binding.importTree(ownCopy(record.tree, seen));
            }
        } finally {
            this._isLoadingConversation = this._keeper.loading = false;
            // AFTER the messages, never before: a frame with the wait gone and the
            // transcript still empty reads as "no messages", and center-empty centres
            // the composer for that frame.
            this._showWait(false);
        }
        // The messages are on screen: the moment to resume a turn a server loop paused
        // (`AparteClient` listens), to scroll, to measure. A load that failed or that the
        // user left returned above, so this says only what is true.
        this._binding.host.dispatchEvent(new CustomEvent<AparteConversationLoadedDetail>('aparte-conversation-loaded', {
            bubbles: true,
            composed: true,
            detail: { targetId: this._binding.hostId, conversationId: id },
        }));
    }

    /**
     * The binding's wait, owned here: whoever runs `setConversationId` last clears it
     * — a loaded conversation or a new chat that replaces a fetch, a delete of the
     * one being fetched — so a wait shown for one call never outlives the call that
     * superseded it.
     */
    private _showWait(on: boolean): void {
        if (this._waitShown === on) return;
        this._waitShown = on;
        this._binding.setLoading?.(on);
    }

    // ─────────────────────────────────────────────────────────────────────
    // Internal
    // ─────────────────────────────────────────────────────────────────────

    /**
     * Snapshot the binding's current messages and push them to the manager.
     * No-op when there is no active conversation or no manager registered.
     * Idempotent: safe to call multiple times in a row.
     *
     * Any message whose status is 'streaming' or 'pending' at persist-time is
     * normalised to 'completed' so that reloading the conversation does not
     * re-enter streaming UI (caret, spinner, no action buttons) for content
     * that was partially written before a switch or component destruction.
     */
    /**
     * Save once the binding holds what a compaction (or a Restore) announced. A transcript
     * kept in a framework store reaches the binding only when that framework renders, so a
     * save on the microtask wrote the conversation as it stood before the change. Bounded:
     * a run that changed nothing (skipped), or a binding that never shows the change, is
     * saved as it is.
     *
     * What "holds" means follows what the run said it did:
     * - a checkpoint — `messageId` names the message carrying it, and it holds once that
     *   message carries a `contextSummary` with its `createdAt` (a summary without the
     *   stamp is a half-written one);
     * - a Restore — it holds once no message of the path carries a checkpoint any more;
     * - an older host's summary MESSAGE (`compaction: true`, ending with the summary).
     * A run that names none of these has nothing to wait for.
     */
    private _persistOnceSummarised(detail: CompactionSaveDetail, waits: number): void {
        const messages = this._binding.getMessages();
        let holds = true;
        if (detail.restored) {
            holds = !messages.some((m) => m.contextSummary !== undefined);
        } else if (detail.messageId || detail.summary) {
            const { messageId, summary } = detail;
            const checkpointed = !!messageId && messages.some(
                (m) => m.id === messageId && typeof m.contextSummary?.createdAt === 'number',
            );
            const summaryMessage = !!summary && messages.some(
                (m) => m.compaction === true && typeof m.content === 'string' && m.content.endsWith(summary),
            );
            holds = checkpointed || summaryMessage;
        }
        if (holds || !this._binding.afterRender || waits >= MAX_COMPACTION_SAVE_WAITS) {
            this._persistActive();
            return;
        }
        this._binding.afterRender(() => this._persistOnceSummarised(detail, waits + 1));
    }

    /**
     * Saves the open conversation. `interrupted`: the reply being written is saved as
     * interrupted (`AparteMessage.interrupted`) — the page is going, or the chat is.
     */
    /** `cut`: the reply that is interrupted, read before it was ({@link _writingNow}): an app's own loop may end it at once. */
    private _persistActive(cut: string | null = null): void {
        if (givenSession(this._binding.host)) return;
        this._keeper.write(cut).catch(notSaved);
    }

    /**
     * The reply being written, with something in it to keep. Only a running turn's: a paused one is saved with its
     * pause, which comes back after a reload.
     */
    private _writingNow(): string | null {
        if (!this._isStreaming || !this._turnMessage || this._turn?.status === 'waiting') return null;
        const reply = this._binding.getMessages().find((m) => m.id === this._turnMessage);
        return reply && ((reply.content ?? '').trim() || reply.segments?.length) ? reply.id : null;
    }

    /**
     * The conversation the manager names as active, for a chat that has none: only when this
     * controller is the one chat on that manager (an app that called `manager.createNew()`
     * itself and never gave the id to the chat), and only an empty conversation, whose
     * messages are in memory — a save from this chat must not write over messages it never
     * showed. With several chats the manager's `activeId` names whichever moved last.
     */
    private _adoptable(manager: AparteConversationManager): string | null {
        const id = manager.activeId;
        if (!id || this._ensureInFlight) return null;
        if (!aloneOn(manager, this)) return null;
        const conv = manager.conversations.find((c) => c.id === id);
        if (!conv || conv.archivedAt || !manager.isLoaded(id) || (conv.messages?.length ?? 0) > 0) return null;
        return id;
    }

    private async _ensureConversationAndPersist(userMsg: AparteMessage): Promise<void> {
        const manager = this._manager();
        const keeper = this._keeper;
        if (!manager) {
            // No persistence layer wired — optimistic UI was already applied by
            // the send-handler; we have nothing more to do.
            return;
        }

        // Capture the active id at send-time. If the user switches
        // conversations while createNew()/addMessage() are in flight we
        // must not clobber the new active id.
        // A single chat whose app created an empty conversation on the manager itself joins it.
        const adopted = this._activeId === null && this._pendingId === null ? this._adoptable(manager) : null;
        if (adopted) this._activeId = adopted;
        const shown = chatStoreNear(this._binding.host) ?? undefined;
        // Never the manager's `activeId` otherwise: with several chats on one manager it may be
        // another chat's conversation, open or being created.
        let convId = this._openId();

        // A concurrent send is still creating the conversation: its id is known
        // (`_pendingId`) BEFORE the creation resolves, so we already read it above and
        // would otherwise call addMessage() ahead of the first sender: storage would hold
        // the two user messages in reverse order and `_autoTitle` would title the
        // conversation from the second one (the order self-heals on the next
        // _persistActive, the title does not). Waiting here — rather than entering the
        // creation branch — keeps send order and leaves the switch-away race guard below
        // alone.
        if (convId && this._activeId === null && this._ensureInFlight) {
            await this._ensureInFlight.catch(() => { /* the creating send reports it */ });
        }

        if (!convId) {
            // Coalesce concurrent sends (e.g. suggestion + quick type) into one
            // conversation creation.
            if (!this._ensureInFlight) {
                // Title kept full-length; UI surfaces handle visual truncation
                // via CSS (`min-w-0` + `truncate`). The manager decides the final
                // title when the message is added (title provider, empty text).
                const text = (userMsg.content ?? '').toString().trim();
                const created = manager.createNew(text);
                // `createNew()` makes the conversation the manager's active one before its
                // first await, so it is read here, synchronously, before another chat can
                // create one of its own: from now on this chat knows it as its own.
                this._pendingId = manager.activeId;
                if (shown) shown.conversationId = this._pendingId;
                this._ensureInFlight = created.then(conv => conv.id);
            }
            convId = await this._ensureInFlight;
            // Left meanwhile, or gone with the chat: it is its keeper's, which saves the question and all that came of
            // it, whatever the store answers to the question alone. The app is not told to show it.
            if (!this._bound || this._keeper !== keeper) {
                keeper.id = convId;
                // It is created, for this controller too: taken back, it is no more on its way.
                if (this._keeper === keeper) { this._ensureInFlight = null; this._pendingId = null; }
                try {
                    await manager.addMessage(convId, userMsg);
                } finally {
                    keeper.write(keeper.writing(), true).catch(notSaved);
                }
                return;
            }
            this._ensureInFlight = null;
            this._pendingId = null;
            this._activeId = convId;
            this._options.onConversationCreated?.(convId);
            // A turn that started before its conversation existed is told about now.
            if (this._isStreaming && !this._turn) this._setTurn('running');
        } else if (this._activeId !== null && this._activeId !== convId) {
            // Existing-conv path but the user switched between the optimistic
            // append and now. The message was visually shown in the old conv;
            // persist it there and stop — do not mutate the new active conv.
            await manager.addMessage(convId, userMsg).catch(() => { /* best effort */ });
            return;
        }

        try {
            await manager.addMessage(convId, userMsg);
        } finally {
            // A reply that ended while the conversation was being created — the list still
            // loading from a slow store — found no active id at its end, so its save did
            // nothing: saved now, or the conversation keeps the question alone. A reply still
            // streaming is saved by the end of its turn, which now finds the id.
            if (!this._isStreaming && this._activeId === convId) this._persistActive();
        }
    }
}
