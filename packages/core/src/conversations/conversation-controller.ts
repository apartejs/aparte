import type { AparteSendEventDetail } from '../types/events.js';
import type { AparteComposer, AparteQueuedMessage } from '../components/composer/aparte-composer.js';
import type { AparteStorageAdapter } from './types.js';
import { cssEscape } from '../utils/css-escape.js';
import type { AparteMessage, AparteAttachment, AparteCompactDoneEventDetail, AparteToolCallSegment } from '../types/index.js';
import type { AparteConversationManager } from './conversation-manager.js';
import type { AparteConversation, AparteConversationLoadedDetail } from './types.js';
import type { ExportedMessageRepository } from '../runtime/message-repository.js';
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
import { mergeTranscripts, type Transcript } from './merge.js';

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

/**
 * The controllers bound to each manager. A chat's first message joins the conversation the
 * manager names as active only when its controller is the one chat on that manager — see
 * `_adoptable`.
 */
const boundTo = new WeakMap<AparteConversationManager, Set<AparteConversationController>>();

function enrol(manager: AparteConversationManager | null, controller: AparteConversationController, on: boolean): void {
    if (!manager) return;
    let set = boundTo.get(manager);
    if (on) {
        if (!set) boundTo.set(manager, set = new Set());
        set.add(controller);
    } else {
        set?.delete(controller);
    }
}

/** A conversation on its way from the store, and the messages sent to it meanwhile. */
interface Reading { id: string; waiting: { target: EventTarget; detail: AparteSendEventDetail }[] }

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

/** What there is of them, a blank line between. */
const paragraphs = (...parts: Array<string | undefined>): string => parts.filter(Boolean).join('\n\n');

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
    private _activeId: string | null = null;
    private _isStreaming = false;
    private _isLoadingConversation = false;
    private _ensureInFlight: Promise<string> | null = null;
    /**
     * The conversation this chat's first message is creating, from the moment `createNew()`
     * is called until it resolves — see {@link pendingId}.
     */
    private _pendingId: string | null = null;
    /**
     * What this chat held of a conversation as it left it, while the store was still creating it:
     * written there once it exists. The view shows something else by then.
     */
    private readonly _leftWhileCreated = new Map<string, Transcript>();
    /** The conversation whose messages are on their way, and what was sent meanwhile; `null` once they are there. */
    private _reading: Reading | null = null;
    /** One whose reading `unbind()` cut short: `bind()` asks for it again. */
    private _unread: string | null = null;
    /** The conversation the turn in flight started in, and what the lists were told of it. */
    private _turn: { id: string; status: AparteConversationStatus } | null = null;
    /** The reply the turn in flight writes into, from its `aparte-message-start`. */
    private _turnMessage: string | null = null;
    /** The conversation as this chat last read or saved it: a save writes what it changed since. */
    private _base: Transcript = { messages: [] };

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
    private _onPageHidden: ((e: Event) => void) | null = null;
    /** The periodic save of a reply being written (`ConversationManagerOptions.saveWhileStreaming`). */
    private _saveTimer: ReturnType<typeof setInterval> | null = null;
    private _unsubscribeManager: (() => void) | null = null;
    /** The manager the subscription above is on, so a replaced manager is re-subscribed. */
    private _subscribedTo: AparteConversationManager | null = null;
    /** Between bind() and unbind(): the only time a manager subscription may be installed. */
    private _bound = false;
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
        if (!row || row.archivedAt) {
            // Archived during a reply: what was written of it since the last save goes with it.
            if (row && this._isStreaming) this._persistActive(this._midStreamWorthSaving());
            // If a stream is in flight, kill it before clearing the binding.
            // Without this, deleting the active conv leaves the orchestrator
            // and AI provider running until they finish naturally.
            if (this._isStreaming) {
                try {
                    window.dispatchEvent(new CustomEvent('aparte-abort', {
                        detail: { targetId: this._binding.hostId },
                    }));
                } catch {
                    /* environments without window */
                }
                this._isStreaming = false;
            }
            this._activeId = null;
            this._reading = null;
            this._base = { messages: [] };
            this._binding.clearMessages();
            // Deleted while its messages were on their way: the fetch sees the id gone
            // and does nothing, so the wait it showed ends here.
            this._showWait(false);
        }
    };

    constructor(binding: AparteChatBinding, options: AparteConversationControllerOptions = {}) {
        this._binding = binding;
        this._options = options;
    }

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
        const host = this._binding.host;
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
            void this.setConversationId(id);
        };
        if (next.initialized) {
            decide();
            return;
        }
        const stop = next.subscribe(() => {
            if (!next.initialized) return; // not the list yet: a selection, a conversation just made
            stop();
            this._stopConfigWait = null;
            decide();
        });
        this._stopConfigWait = stop;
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

            // Its conversation is still being read (the composer is shut, a button of the app is not): what
            // comes from the store would take the place of this message. It is sent once that is there.
            if (this._reading) {
                evt.stopImmediatePropagation();
                this._reading.waiting.push({ target: evt.target ?? host, detail: evt.detail });
                return;
            }

            this._forgetDraft();
            const userMsg = this._messageOf(evt.detail);

            // 1. Optimistic UI: append the user message immediately so it
            //    appears before any AI streaming begins — and say so on the event:
            //    `echoed` is the handshake AparteClient (whose own echo defaults ON)
            //    reads before echoing, so this pairing renders the message ONCE.
            this._binding.appendMessage(userMsg);
            (evt.detail as { echoed?: boolean }).echoed = true;
            // Its id, for the client to find this turn's question by and for the app.
            (evt.detail as { messageId?: string }).messageId = userMsg.id;

            // 2. Ensure a conversation exists (lazy create on first send) and
            //    persist the user message. Done async; AparteClient continues.
            void this._ensureConversationAndPersist(userMsg);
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
        this._onMessageStart = (e: Event) => {
            this._isStreaming = true;
            this._turnMessage = (e as CustomEvent<{ messageId?: string } | undefined>).detail?.messageId ?? null;
            this._setTurn('running', true);
            this._stopSaveTimer();
            const every = this._saveEvery();
            if (every !== false) this._saveTimer = setInterval(() => this._saveMidStream(), every);
        };
        const ended = (e: Event): void => {
            if (!this._ofThisTurn(e)) return;
            this._isStreaming = false;
            this._setTurn(null);
            this._turnMessage = null;
            this._stopSaveTimer();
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
            if (this._ofThisTurn(e)) this._setTurn('waiting');
            queueMicrotask(() => this._persistActive());
        };
        this._onMessageResumed = (e: Event) => {
            if (this._ofThisTurn(e)) this._setTurn('running');
        };
        // What a host says of a conversation (`queued`, say), so a turn's start does not take it back.
        this._onStatusTold = (e: Event) => {
            const detail = (e as CustomEvent<{ id?: unknown; status?: unknown }>).detail;
            if (typeof detail?.id === 'string') rememberConversationStatus(detail.id, conversationStatusFrom(detail.status));
        };
        if (typeof window !== 'undefined') window.addEventListener('aparte-conversation-status', this._onStatusTold);
        host.addEventListener('aparte-message-start', this._onMessageStart);
        host.addEventListener('aparte-message-done', this._onMessageDone);
        host.addEventListener('aparte-message-error', this._onMessageError);
        host.addEventListener('aparte-message-aborted', this._onMessageAborted);
        host.addEventListener('aparte-message-paused', this._onMessagePaused);
        host.addEventListener('aparte-message-resumed', this._onMessageResumed);

        // What the app writes outside a turn — an advisor's reply, a notice, a note — is
        // saved now: during a human takeover no turn runs to save it, and a reload lost it.
        this._onTranscriptChange = () => {
            if (this._isLoadingConversation || this._isStreaming) return;
            queueMicrotask(() => this._persistActive());
        };
        host.addEventListener('aparte-transcript-change', this._onTranscriptChange);

        // The page hidden (a tab switched, a phone locked: the system may kill it there) or
        // closing (a reload): the reply being written is saved as it stands.
        this._onPageHidden = (e: Event) => {
            if (e.type === 'visibilitychange' && document.visibilityState !== 'hidden') return;
            this._saveMidStream();
            // What the store refused, here or in a conversation that was left, and nobody has asked it again since.
            this._manager()?.writeOwed?.();
        };
        if (typeof window !== 'undefined') window.addEventListener('pagehide', this._onPageHidden);
        if (typeof document !== 'undefined') document.addEventListener('visibilitychange', this._onPageHidden);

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
        if (typeof window !== 'undefined') {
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
        // So the client, which sits beside the chat and not in it, can say which
        // conversation a turn belongs to (`StreamRunOptions.conversationId`).
        this._withdrawOpenConversation = offerOpenConversation(host, () => this._openId(), () => this._persistActive());

        const unread = this._unread;
        if (unread) void this.setConversationId(unread);
        return () => this.unbind();
    }

    /** The message a send makes. */
    private _messageOf(detail: AparteSendEventDetail | undefined): AparteMessage {
        // Shared with raw-core consumers via the exported `filesToAttachments`
        // (it carries the raw File so a storage adapter can persist it and
        // rebuild `url` on reload).
        const attachments: AparteAttachment[] | undefined = detail?.files?.length
            ? filesToAttachments(detail.files)
            : undefined;
        return {
            id: uuid(),
            role: 'user',
            content: detail?.content ?? '',
            timestamp: detail?.timestamp ?? Date.now(),
            ...(attachments ? { attachments } : {}),
            ...(detail?.tokens?.length ? { tokens: detail.tokens } : {}),
            ...(detail?.meta ? { metadata: detail.meta } : {}),
        };
    }

    /** Takes the open-conversation reader off the host (see `bind`). */
    private _withdrawOpenConversation: (() => void) | null = null;

    /** Detach event listeners. */
    /** Release handle for the hydration-retry subscription (see setConversationId). */
    private _stopHydrationRetry: (() => void) | null = null;

    unbind(): void {
        this._withdrawOpenConversation?.();
        this._withdrawOpenConversation = null;
        // Unbound FIRST: `_persistActive()` below resolves the manager, and while
        // bound that resolution would re-subscribe during teardown.
        this._bound = false;
        enrol(this._subscribedTo, this, false);
        this._subscribedTo = null;
        // Persist current state before tearing down. This covers the case where
        // the host component is destroyed mid-stream (e.g. "New Chat" navigates
        // to a new route instance): _persistActive() would never be called
        // otherwise, losing the partially-written assistant message.
        // _persistActive() is a no-op when _activeId is null, so this is safe
        // for new instances that were never given a conversation id. A reply still being
        // written is saved as interrupted: nothing here will save its end.
        this._stopSaveTimer();
        if (this._reading) {
            // Nothing of it is on screen: what the store answers belongs to nobody here any more, and
            // must not land in what this element shows by then.
            this._unread = this._reading.id;
            this._reading = null;
            this._activeId = null;
            this._base = { messages: [] };
            this._showWait(false);
        }
        // Still being created: the creation goes on, and finds here what there was to keep.
        if (this._activeId === null && this._pendingId) this._leftWhileCreated.set(this._pendingId, this._held(this._midStreamWorthSaving()));
        this._persistActive(this._midStreamWorthSaving());
        // A turn still running when the chat goes (a route change, a remount) ends here as
        // far as the lists know: its end event will come after these listeners are gone,
        // and a sidebar that outlives the chat would shimmer "Answering" for good. One the host
        // queued goes the same way, served since or not. A pause is saved, so its conversation
        // keeps waiting.
        if (this._turn && this._turn.status !== 'waiting') this._setTurn(null);
        this._turn = null;
        this._turnMessage = null;
        this._stopHydrationRetry?.();
        this._stopHydrationRetry = null;
        this._stopConfigWait?.();
        this._stopConfigWait = null;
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
            if (typeof window !== 'undefined') window.removeEventListener('aparte-conversation-status', this._onStatusTold);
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
        if (this._onCompactDone && typeof window !== 'undefined') {
            window.removeEventListener('aparte-compact-done', this._onCompactDone);
            this._onCompactDone = null;
        }
        if (this._onPageHidden) {
            if (typeof window !== 'undefined') window.removeEventListener('pagehide', this._onPageHidden);
            if (typeof document !== 'undefined') document.removeEventListener('visibilitychange', this._onPageHidden);
            this._onPageHidden = null;
        }
        if (this._onSelectConversation && typeof window !== 'undefined') {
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
     * sidebar). While a reply is being written there, or while the store creates
     * it, the same id changes nothing: the manager does not hold that reply yet.
     */
    async setConversationId(id: string | null): Promise<void> {
        this._unread = null;
        if (!this._options.keepDrafts || (id === this._openId() && this._draftDue === null)) {
            await this._openConversation(id);
            this._giveQueueBack(id);
            return;
        }
        const call = ++this._draftCalls;
        // Asked for again once the list is read: what is in the field was written for this one already.
        if (this._draftDue !== (id ?? '')) {
            this._stashDraft();
            this._leaveFiles();
            // Empty from now, not once the next draft is back: until then an Enter would send this one there.
            this._composer?.setValue('');
            this._draftDue = id ?? '';
        }
        // The list is on its way, and this comes again with it. Over a conversation that is open, that one stays
        // on screen until then, and so does what is in its field.
        const waits = (): boolean => this._stopHydrationRetry !== null && this._openId() === null;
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

    /** By conversation, the messages that waited for a reply this chat left; the empty key as for {@link _drafts}. */
    private readonly _queues = new Map<string, AparteQueuedMessage[]>();

    /** They belong to the conversation they were written in, not to the field: leaving takes them along… */
    private _leaveQueue(): void {
        const waiting = this._composer?._takeQueue?.() ?? [];
        if (waiting.length > 0) this._queues.set(this._openId() ?? '', waiting);
    }

    /** …and coming back puts them in its field, unsent, as a Stop does. Not for an opening the person left meanwhile. */
    private _giveQueueBack(id: string | null): void {
        const waiting = this._activeId === id ? this._queues.get(id ?? '') : undefined;
        if (!waiting) return;
        this._queues.delete(id ?? '');
        this._composer?._backToField(waiting);
    }

    /** The conversation whose draft is on its way, when one is; what is in the field meanwhile was written for it. */
    private _draftDue: string | null = null;
    private _draftKey(): string { return this._draftDue ?? this._openId() ?? ''; }
    /** What was typed in one that was left before its draft had come: that one is read first, and this goes after. */
    private readonly _typedBefore = new Map<string, string>();

    /** By conversation, the files attached and not sent; the empty key as for {@link _drafts}. In memory, as the page holds them. */
    private readonly _files = new Map<string, File[]>();

    /** The files of the draft go with it, off the field: left there, they would be sent with another conversation's question. */
    private _leaveFiles(): void {
        const composer = this._composer, files = [...composer?.attachments ?? []];
        if (files.length === 0) return;
        const key = this._draftKey();
        this._files.set(key, [...this._files.get(key) ?? [], ...files]);
        composer!.clearAttachments();
    }

    private _giveFilesBack(): void {
        const key = this._draftKey(), files = this._files.get(key), composer = this._composer;
        if (!files || !composer) return;
        this._files.delete(key);
        composer.addAttachments(files);
    }

    /** Drafts by conversation; the empty key is a chat that has no conversation yet. */
    private readonly _drafts = new Map<string, string>();
    private _draftCalls = 0;

    private get _composer(): AparteComposer | null {
        const { host, hostId } = this._binding;
        return host.querySelector<AparteComposer>('aparte-composer')
            ?? document.querySelector<AparteComposer>(`aparte-composer[target="${cssEscape(hostId)}"]`); // safe-attr: a selector, through cssEscape
    }

    private _stashDraft(): void {
        if (!this._options.keepDrafts) return;
        const composer = this._composer;
        if (!composer) return;
        const key = this._draftKey();
        const text = composer.value;
        if (this._draftDue !== null) {
            if (text.trim()) this._typedBefore.set(key, paragraphs(this._typedBefore.get(key), text.trim()));
            return;
        }
        if (text) this._drafts.set(key, text);
        else this._drafts.delete(key);
        this._saveDraft(key, text);
    }

    /** A message was sent: what it was drafted from must not come back, in this tab or the next. */
    private _forgetDraft(): void {
        if (!this._options.keepDrafts) return;
        if (this._draftDue !== null) {
            // Sent before the draft of its conversation came: that one is still to come back.
            // Or the list is still awaited: this message opens a conversation of its own, what is typed next is that
            // one's, and what was in the field before the address waits at home.
            if (this._stopHydrationRetry && this._openId() === null) this._draftDue = null;
            return;
        }
        const key = this._activeId ?? '';
        this._drafts.delete(key);
        this._saveDraft(key, '');
    }

    /** A store that fails loses a draft, and nothing else. */
    private _saveDraft(key: string, text: string): void {
        const adapter = this._draftAdapter();
        if (!key || !adapter) return;
        Promise.resolve().then(() => adapter.saveDraft!(key, text)).catch((error: unknown) => {
            console.warn('[ConversationController] the draft could not be saved:', key, error);
        });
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
        const before = paragraphs(text, this._typedBefore.get(key));
        this._typedBefore.delete(key);
        // It is here: left from now on, the field holds the draft whole.
        this._draftDue = null;
        // Before what was typed while it was on its way.
        if (before) composer.setValue(composer.value.trim() ? paragraphs(before, composer.value.trim()) : before);
    }

    private _draftAdapter(): AparteStorageAdapter | null {
        const adapter = this._manager()?.adapter ?? null;
        return adapter?.loadDraft && adapter.saveDraft ? adapter : null;
    }

    private async _openConversation(id: string | null): Promise<void> {
        // Chosen again while a reply is being written in it, or while it is being created: it is on
        // screen, and ahead of what the manager holds. Read again, the reply was gone.
        if (id !== null && id === this._openId() && (this._isStreaming || this._activeId === null)) return;
        const isSwitch = id !== this._openId();
        if (isSwitch && this._keptManager) {
            // Leaving the conversation a config change could not take along: saved where it
            // lives, and what opens now comes from the config's own manager.
            this._persistActive();
            this._keptManager = null;
        }
        const manager = this._manager();
        // Another one asked for, or none: the one that waited for the list is not opened over it.
        this._stopHydrationRetry?.();
        this._stopHydrationRetry = null;
        if (isSwitch) {
            this._leaveQueue();
            this._leaveCreation(this._midStreamWorthSaving());
        }
        // Abort any in-flight stream tied to this binding only when actually
        // switching to a different conversation.
        const cutShort = isSwitch && this._isStreaming;
        if (cutShort) {
            // The lists first, about the conversation being left: a running turn ends
            // here, whenever its aborted event comes; a paused one survives the switch
            // (see a-paused-turn-survives-a-switch), so its conversation keeps waiting.
            // Read before the turn is let go: a running reply with something in it.
            const cut = this._midStreamWorthSaving();
            if (this._turn?.status === 'waiting') this._turn = null;
            else this._setTurn(null);
            // Persist the current state (user message + partial assistant reply)
            // BEFORE aborting. The abort event fires asynchronously; if we
            // persist after it, the binding may already be cleared/replaced. The reply's
            // end is not saved here — the abort lands once this chat shows another
            // conversation — so a running reply is saved as interrupted, as when the page goes.
            this._persistActive(cut);
            try {
                window.dispatchEvent(new CustomEvent('aparte-abort', {
                    detail: { targetId: this._binding.hostId },
                }));
            } catch {
                /* environments without window */
            }
            this._isStreaming = false;
        }

        if (id === null) {
            // Always sync the manager to null so external observers (e.g. sidebar
            // active-id highlight) reflect the cleared state — even when this
            // controller instance already has _activeId = null (new mount on root).
            // A reply cut above is saved already, marked as cut: once more would take the mark off.
            if (isSwitch && !cutShort) this._persistActive();
            // Abort any in-flight stream when navigating away to home (null),
            // mirroring the same guard that exists for non-null switches above.
            if (isSwitch && this._isStreaming) {
                try {
                    window.dispatchEvent(new CustomEvent('aparte-abort', {
                        detail: { targetId: this._binding.hostId },
                    }));
                } catch {
                    /* environments without window */
                }
                this._isStreaming = false;
            }
            this._activeId = null;
            this._reading = null;
            this._base = { messages: [] };
            manager?.clearActive();
            // The manager keeps the conversation being left, its files included: their URLs stay good.
            if (isSwitch) this._binding.clearMessages({ revokeAttachments: false });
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
                const asked = this._openId();
                const stop = manager.subscribe(() => {
                    const known = manager.conversations.some((c: AparteConversation) => c.id === id);
                    // Not the list yet: a selection, a conversation just made.
                    if (!known && !manager.initialized) return;
                    stop();
                    this._stopHydrationRetry = null;
                    // A message was sent meanwhile, and its conversation is on screen: it stays.
                    if (this._openId() !== asked) { this._draftDue = null; return; }
                    // Only retry if the id has become known. Otherwise let the
                    // next emit (or a later setConversationId call) handle it.
                    if (known) {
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
                this._stopHydrationRetry = stop;
                // This call supersedes whatever was on its way: a wait shown for that
                // fetch ends here, or it would outlive the call it belongs to (the fetch
                // itself returns silently once the id has moved) and leave the composer
                // disabled until a reload. The retry shows its own.
                this._showWait(false);
                return;
            }
            console.warn('[ConversationController] unknown id or no manager — clearing. manager:', !!manager, 'conv:', !!conv);
            // Unknown id (or no manager) — treat as clear to keep state consistent.
            this._activeId = null;
            this._reading = null;
            this._base = { messages: [] };
            manager?.clearActive();
            this._binding.clearMessages();
            // Same rule as the new-chat branch above: an id nobody knows — a deep link to
            // a deleted conversation — still ends the wait it superseded.
            this._showWait(false);
            return;
        }

        this._activeId = id;
        // Asked for again while it is read: what was sent to it meanwhile waits on.
        // Moved, not shared: whichever of the two readings ends last, each message goes once.
        const waiting = this._reading?.id === id ? this._reading.waiting.splice(0) : [];
        this._reading = null;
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
        const fetching = !manager.isLoaded(id);
        const reading: Reading = { id, waiting };
        const sendWaiting = (): void => {
            for (const { target, detail } of reading.waiting) target.dispatchEvent(new CustomEvent('aparte-send', { bubbles: true, composed: true, detail }));
        };
        if (fetching) {
            this._reading = reading;
            this._showWait(true);
            this._binding.clearMessages({ revokeAttachments: false });
            let loaded = false;
            try {
                loaded = await manager.ensureFull(id);
            } catch (err) {
                console.warn('[ConversationController] the conversation could not be loaded:', id, err);
            }
            // The user moved on while this was on its way: the newer call owns the
            // binding now, loading flag included. Nothing of this reply may land. Nor once the
            // controller was let go of: the element may show another conversation by then.
            if (this._reading !== reading) {
                for (const { detail } of reading.waiting) void manager.addMessage(id, this._messageOf(detail)).catch(() => { /* best effort */ });
                return;
            }
            this._reading = null;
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
                sendWaiting();
                return;
            }
            record = manager.conversations.find((c: AparteConversation) => c.id === id) ?? conv;
        }
        this._isLoadingConversation = true;
        try {
            // A copy: a view that writes into its messages in place would otherwise write
            // into the manager's record, which then finds nothing changed at the next save.
            const seen = new Map<unknown, unknown>();
            this._base = { messages: record.messages, tree: record.tree };
            this._binding.setMessages(ownCopy(record.messages ?? [], seen));
            // If the conversation has a full tree snapshot and the binding supports
            // importing it, restore the branch topology on top. This is a no-op
            // for bindings that don't implement importTree.
            if (record.tree && this._binding.importTree) {
                this._binding.importTree(ownCopy(record.tree, seen));
            }
        } finally {
            this._isLoadingConversation = false;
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
        sendWaiting();
    }

    /**
     * The chat goes on to something else while the store creates its conversation: what it holds of it
     * waits for it to exist (`_ensureConversationAndPersist`). What is sent next is not for that one.
     */
    private _leaveCreation(cut: boolean): void {
        if (this._activeId !== null || !this._pendingId) return;
        this._leftWhileCreated.set(this._pendingId, this._held(cut));
        this._pendingId = null;
        this._ensureInFlight = null;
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
    private _persistActive(interrupted = false): void {
        if (!this._activeId) return;
        const manager = this._manager();
        if (!manager) return;
        // Not while the messages are on their way: the binding shows an empty
        // transcript then, and a persist — an abort landing after a switch, a path
        // change, a send — would write that emptiness over the stored ones.
        if (!manager.isLoaded(this._activeId)) return;
        const mine = this._held(interrupted);
        const id = this._activeId;
        const record = (): AparteConversation | undefined => manager.conversations.find((c) => c.id === id);
        const stands = record();
        // Somebody else wrote in this conversation since: another chat of the page, or another tab
        // the manager heard of. What this chat changed goes on it, never over it.
        const saved = !stands || (stands.messages === this._base.messages && stands.tree === this._base.tree)
            ? mine : mergeTranscripts(this._base, mine, stands);
        void manager.updateMessages(id, saved.messages, saved.tree);
        const now = record();
        this._base = saved !== mine || !now ? ownCopy(mine) : { messages: now.messages, tree: now.tree };
    }

    /** What the chat shows, as it is saved. `interrupted`: as for {@link _persistActive}. */
    private _held(interrupted: boolean): Transcript {
        // Only a running turn's reply is interrupted: a paused one is saved with its pause,
        // which comes back after a reload.
        const cut = interrupted && this._turn?.status !== 'waiting' ? this._turnMessage : null;
        const held: Transcript = { messages: this._binding.getMessages().map((m) => savedCopy(m, m.id === cut)) };
        // Export the full branch tree when the binding supports it, settled the same way.
        const tree = this._binding.exportTree?.();
        if (tree) {
            held.tree = {
                headId: tree.headId,
                messages: tree.messages.map(({ message, parentId }) => ({ message: savedCopy(message, message.id === cut), parentId })),
            };
        }
        return held;
    }

    /** `ConversationManagerOptions.saveWhileStreaming` of the manager in use (5000 when there is none yet). */
    private _saveEvery(): number | false {
        return this._manager()?.saveWhileStreaming ?? 5000;
    }

    private _stopSaveTimer(): void {
        if (this._saveTimer !== null) clearInterval(this._saveTimer);
        this._saveTimer = null;
    }

    /** Whether a reply is being written, with something in it to keep. */
    private _midStreamWorthSaving(): boolean {
        if (!this._isStreaming || !this._turnMessage || this._turn?.status === 'waiting') return false;
        const reply = this._binding.getMessages().find((m) => m.id === this._turnMessage);
        return Boolean(reply && ((reply.content ?? '').trim() || reply.segments?.length));
    }

    /** Saves the reply being written, as interrupted — unless `saveWhileStreaming` is `false`. */
    private _saveMidStream(): void {
        if (this._saveEvery() === false || !this._midStreamWorthSaving()) return;
        this._persistActive(true);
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
        const chats = boundTo.get(manager);
        if (!chats || chats.size !== 1 || !chats.has(this)) return null;
        const conv = manager.conversations.find((c) => c.id === id);
        if (!conv || conv.archivedAt || !manager.isLoaded(id) || (conv.messages?.length ?? 0) > 0) return null;
        return id;
    }

    private async _ensureConversationAndPersist(userMsg: AparteMessage): Promise<void> {
        const manager = this._manager();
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
        // Never the manager's `activeId` otherwise: with several chats on one manager it may be
        // another chat's conversation, open or being created.
        let convId = this._activeId ?? this._pendingId;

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
                this._ensureInFlight = created.then(conv => conv.id);
            }
            const creating = this._ensureInFlight;
            convId = await creating;
            const left = this._leftWhileCreated.get(convId);
            this._leftWhileCreated.delete(convId);
            if (left) {
                // The question as every first question (its title), and what the chat held as it went.
                const added = manager.addMessage(convId, userMsg);
                void manager.updateMessages(convId, left.messages, left.tree);
                await added.catch(() => { /* best effort */ });
                // What a chat that was only moved saves next goes on this, its cut mark taken off included.
                const now = manager.conversations.find((c) => c.id === convId);
                if (now && this._ensureInFlight === creating) this._base = { messages: now.messages, tree: now.tree };
            }
            // Another conversation, or a new chat, was asked for while the store created this one: the
            // chat shows that, and this one is in the list with all that was said in it.
            if (this._ensureInFlight !== creating) return;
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

        await manager.addMessage(convId, userMsg);
        // A reply that ended while the conversation was being created — the list still
        // loading from a slow store — found no active id at its end, so its save did
        // nothing: saved now, or the conversation keeps the question alone. A reply still
        // streaming is saved by the end of its turn, which now finds the id.
        // Not from a controller let go of meanwhile: the element may show another one's messages.
        if (this._bound && !this._isStreaming && this._activeId === convId) this._persistActive();
    }
}
