import type {
    AparteAbortEventDetail,
    AparteMessage,
    AparteSegment,
    AparteUsage,
    AparteSiblingInfo,
    ApartePathChangedEventDetail,
} from '../types/index.js';
import type { SyncableBubble } from '../components/bubble/bubble-sync.js';
import { populateBubbleFromMessage } from '../components/bubble/bubble-sync.js';
import { ChatStore, keepCut, offerStore, storeOf, type ChatStoreChange, type Say } from '../session/chat-store.js';
import { giveStore, takeStore } from '../session/show-store.js';
import type { ExportedMessageRepository } from '../runtime/message-repository.js';
import {
    AparteConversationController,
    type AparteChatBinding,
} from '../conversations/conversation-controller.js';
import { AparteConfig, aparteGlobalConfig } from '../config/aparte-config.js';
import { resolveConfig, attachConfig, configOn, detachConfig } from '../config/config-context.js';
import { cssEscape } from '../utils/css-escape.js';
import { KeptBubble } from '../utils/kept-bubble.js';
import { isAwaitingReply } from '../utils/is-awaiting-reply.js';
import { holdChat } from '../utils/held-chats.js';
import { chatIdOf, dispatchChatEvent } from '../interop/chat-events.js';
import { givenSession, lendConfig } from '../client/chat-parts.js';
import { attachSession } from '../client/attach-session.js';
import { changedInMessage } from '../conversations/content.js';
import { savedCopy } from '../conversations/conversation-keeper.js';
import { internalsOf } from '../session/session-internals.js';
import type { AparteChatSession } from '../types/session.js';
import { dispatchLifecycleEvent } from '../client/lifecycle-events.js';
import { gateGlide } from '../components/chat/glide-gate.js';
import { CheckpointStateWatcher } from '../context/checkpoint-state.js';
import { isTerminalStatus } from '../utils/segments.js';

/**
 * Imperative slice of `<aparte-chat-bubble>` the host mutates directly during
 * streaming (segment add/update/remove + status). Loosely typed so any element
 * exposing the surface works (custom element, test double).
 */
interface StreamingBubble extends SyncableBubble {
    setStep?(name: string | null, detail?: Record<string, unknown>): void;
    addSegment?(segment: AparteSegment): void;
    removeSegment?(segmentId: string): void;
    updateMessage?(updates: { status?: string }): void;
}

/**
 * Imperative slice of `<aparte-chat-viewport>` the host forwards to. Every method
 * is optional so the host degrades gracefully if a consumer passes a stripped
 * element; the real viewport implements them all.
 */
interface ViewportApi {
    appendToken?(messageId: string, chunk: string): void;
    /** Direct, in-place segment write — the fast path behind `appendToSegment`. */
    appendToSegment?(messageId: string, segmentId: string, chunk: string): void;
    completeMessage?(messageId: string): void;
    addBranch?(messageId: string): number;
    addSiblingOf?(existingId: string, newMessage: AparteMessage): string | null;
    truncateFrom?(messageId: string): void;
    truncateResponsesAfter?(userMessageId: string): void;
    getMessage?(messageId: string): AparteMessage | undefined;
    appendMessage?(message: AparteMessage): void;
    /** Framework-managed DOM: record a message in the tree without painting a bubble. */
    addMessage?(message: AparteMessage): void;
    /** Replace the tree with a list — what opening a stored conversation does. */
    setMessages?(messages: AparteMessage[]): void;
    updateMessage?(messageId: string, updates: Partial<AparteMessage>): void;
    /** The transcript's read-only-while-streaming flag; in framework-managed mode the host is its one writer. */
    setTranscriptBusy?(busy: boolean): void;
    setLoading?(loading: boolean): void;
    exportTree?(): ExportedMessageRepository;
    importTree?(tree: ExportedMessageRepository): void;
    clearAll?(options?: { revokeAttachments?: boolean }): void;
    resetSpacer?(): void;
    configure?(config: { layoutTransitionMs?: number }): void;
    setAutoScroll?(enabled: boolean): void;
    setFrameworkManagedDOM?(managed: boolean): void;
    requestSmoothScroll?(): void;
}

/**
 * Everything `AparteChatHost` needs from the framework, expressed without any
 * framework types. Each wrapper (Angular signals, React state, Vue refs, Svelte
 * stores) implements these ~10 closures over its own reactive message list.
 */
export interface AparteChatHostBinding {
    /** Stable id for the host element (used as `targetId` for scoped events). */
    readonly hostId: string;
    /** The element `AparteClient` drives + that emits lifecycle/path events. */
    readonly host: HTMLElement;
    /** The `<aparte-chat-viewport>` element (branch ops, token append, bubbles). */
    readonly viewport: HTMLElement | null;

    /** Read the current message list (a snapshot). */
    getMessages(): AparteMessage[];
    /** Replace the framework's message list (triggers its re-render). */
    setMessages(messages: AparteMessage[]): void;

    /** Notify the consumer that messages changed (drives `messagesChange`). */
    onMessagesChange?(messages: AparteMessage[]): void;
    /** Notify the consumer a message was appended (drives `messageAppended`). */
    onMessageAppended?(message: AparteMessage): void;
    /** Flip the typing/“thinking” indicator. */
    onTypingChange?(isTyping: boolean): void;
    /** Streaming target id changed (drives `isStreaming`). */
    onStreamingChange?(streamingId: string | null): void;
    /** Run a callback after the framework has applied the latest render. */
    afterRender(cb: () => void): void;
    /** Reset the composer (clear text/attachments) on conversation swap. */
    resetComposer?(): void;
    /**
     * The transcript is on its way (`true`) or has arrived (`false`): the controller's
     * wait, forwarded so a wrapper that draws its own DOM can draw the wait — the
     * skeleton, the empty state kept off, the composer disabled.
     *
     * Declaring it makes the wait YOURS, `aria-busy` included: the host stops writing the
     * viewport's `loading` attribute and leaves it to you, so two writers never disagree
     * about when the wait ends. A binding without this callback keeps the attribute
     * written for it.
     */
    onLoadingChange?(loading: boolean): void;
}

export interface AparteChatHostOptions {
    /** Forwarded to `viewport.configure({ layoutTransitionMs })` when > 0. */
    layoutTransitionMs?: number;
    /** Initial conversation id to load when the controller is created. */
    conversationId?: string | null;
    /** Called when the controller lazily creates a conversation on first send. */
    onConversationCreated?: (id: string) => void;
    /**
     * Instance config for this chat. When provided, {@link bind} marks the host
     * element as a `[data-aparte-host]` boundary so every Aparte component inside it
     * (bubbles, composer, renderers) resolves THIS config instead of the global
     * `aparteGlobalConfig` — the seam that lets several independently-configured chats
     * coexist on one page. Omit to keep the global-config behaviour.
     */
    config?: AparteConfig;
    /** The session this chat shows from the start: see {@link AparteChatHost.setSession}. */
    session?: AparteChatSession | undefined;
}

/**
 * Framework-agnostic chat-host orchestrator.
 *
 * Owns the streaming/branch/host-method layer shared by the framework wrappers:
 * it installs the imperative method surface `AparteClient`
 * calls onto the host element, tracks the streaming target id from
 * `apartemessage*` lifecycle events, guards writes against orphan streams (late
 * SSE after a conversation switch), handles `aparte-path-changed` branch
 * navigation, keeps the viewport's repo in sync before branch ops, and
 * reconciles bubbles via `populateBubbleFromMessage`.
 *
 * It composes — does not replace — `AparteConversationController` (persistence /
 * load / lazy-create) which it instantiates internally from the same binding.
 *
 * Each framework provides an {@link AparteChatHostBinding} over its reactive
 * message list and calls {@link bind} after the view mounts; the framework is
 * responsible for rendering `<aparte-chat-bubble message-id="…">` elements inside
 * the viewport and calling {@link syncBubbles} whenever its message list
 * changes (its idiomatic reactive hook: Angular effect, React effect, Vue
 * watch, Svelte afterUpdate).
 */
/**
 * How many render passes to wait for a sibling's bubble before giving up.
 *
 * The race needs ONE tick; six is slack for a slow commit. It is bounded because a
 * message that left the active path has no bubble and never will, and an unbounded
 * retry would hold a callback for the life of the page.
 */
const MAX_SIBLING_RETRIES = 6;

/**
 * What an update to a message the framework has ALREADY rendered must still reach its
 * bubble for: the fields the bubble draws from, bar `status` (which has its own immediate
 * path in `updateMessage`). Without this a write to any message but the last stayed in the
 * list and never on screen — `syncBubbles` re-syncs the last message on every render and
 * every other one once.
 */
const RENDERED_FIELDS = ['content', 'segments', 'attachments', 'usage', 'finishReason', 'model', 'contextSummary', 'compaction', 'author', 'kind', 'note'] as const;

/** The words of a message, those of its parts included. */
const saidIn = (m: AparteMessage): string => [m.content ?? '', ...(m.segments ?? []).map((s) => (s as { content?: unknown }).content ?? '')].join('\u0000');
/** Whether `list` is made of messages of `kept` alone, as they stand there or as they stood while they were written. */
function isMadeOf(list: readonly AparteMessage[], kept: readonly AparteMessage[]): boolean {
    if (!kept.some((m) => m.id === list[0]!.id)) return false;
    const by = new Map(kept.map((m) => [m.id, m]));
    return list.every((m) => { const was = by.get(m.id); return was !== undefined && saidIn(was).startsWith(saidIn(m)); });
}

const sameMessages = (a: readonly AparteMessage[], b: readonly AparteMessage[]): boolean => a.length === b.length && a.every((m, i) => m.id === b[i]!.id);
/** Whether `list` is a copy of `told`, or of what it was while its reply was being written: nothing in it is the app's own word. */
const isCopyOf = (list: readonly AparteMessage[], told: readonly AparteMessage[]): boolean => sameMessages(list, told) && list.every((m, i) =>
    ((m.isStreaming ?? m.status === 'streaming') ? saidIn(told[i]!).startsWith(saidIn(m)) : changedInMessage(told[i], m).length === 0));
/** How long a copy of what the parent was told may take to come back, in ms: a server that answers what it saved. */
const LATE = 3000;

/** The token stream each conversation has now. */
const tokenStreams = new WeakMap<ChatStore, AbortController>();

/** How each host of the page that is bound takes a reply cut with another chat. */
const bound = new Set<(cut: AparteMessage, from: object) => void>();

export class AparteChatHost {
    private readonly binding: AparteChatHostBinding;
    private readonly options: AparteChatHostOptions;

    /** Id of the assistant message currently streaming (null when idle). */
    private _streamingId: string | null = null;
    /** The step the streaming reply is on: kept until its bubble is painted, never in the list. */
    private _step: { messageId: string; name: string; detail?: Record<string, unknown> } | null = null;
    /**
     * The message object each bubble was last drawn from, by id (skip-rerender cache).
     *
     * An id alone could not say whether the list had changed under a bubble: a framework
     * that owns the transcript (a controlled `messages` prop, a v-model, a store behind a
     * compaction target) never goes through {@link updateMessage}, it hands over a list
     * with a NEW object for the message it changed, and a checkpoint written that way to a
     * message that was not the last never reached its bubble. Immutable updates always
     * produce a new object, so the reference is the signal; the same object again means
     * nothing changed and the bubble is left alone.
     */
    private readonly _renderedIds = new Map<string, AparteMessage>();
    /**
     * Says on the bubble what a compaction is doing to the message it will sit on. The
     * viewport answers for this in a chat with no framework; here the framework owns the
     * list and the host is the one that knows which bubble is whose.
     */
    private readonly _checkpointState = new CheckpointStateWatcher({
        ownId: () => this.binding.hostId,
        bubbleOf: (id) => this._bubbleById(id) as unknown as HTMLElement | null,
        owns: (id) => this.binding.getMessages().some((m) => m.id === id),
    });
    /** Sibling info from the last path-change, applied after the next render. */
    private _pendingSiblings?: AparteSiblingInfo[];
    /** How many render passes the sibling write has waited for — see `_applyPendingSiblings`. */
    private _siblingRetries = 0;
    /** Abort handle for an in-flight {@link streamTokens} loop. */
    private _streamAbort?: AbortController;
    /** The chat's state: the viewport's, or this host's own when there is no viewport. */
    private _store: ChatStore;
    /** Stops drawing it, reading the framework's list for it, and speaking for it. */
    private _leaveStore: () => void = () => {};
    /** The list last handed to the framework. Another one in its place is the parent's word. */
    private _projected: AparteMessage[] | null = null;
    /** Text the store holds and the framework was not handed yet. */
    private _dirty = false;
    /** Inside a load: the list is handed over once, at the end. */
    private _loading = false;
    /** The messages of its conversation are on their way: the chat is empty meanwhile, and that is news to nobody. */
    private _waits = false;
    /** The store kept more than the parent's copy: it is the store that is read, until the framework has it. */
    private _refused = false;
    /** Handle of the scheduled coalesced sync, or null when none is pending. */
    private _flushHandle: number | null = null;

    /**
     * Lists reported through `onMessagesChange` that the parent has not handed back yet, oldest
     * first — what {@link takeEcho} recognises. Bounded: a parent that never hands a list back
     * (an uncontrolled chat) must not make it grow for the life of the page.
     */
    private readonly _pendingEchoes: AparteMessage[][] = [];

    private _conversationId: string | null = null;
    private _controller?: AparteConversationController;
    private _teardown: Array<() => void> = [];
    private _bound = false;
    /** A config given while a turn was in flight, applied when it ends — see {@link setConfig}. */
    private _nextConfig: { config: AparteConfig | undefined } | null = null;

    constructor(binding: AparteChatHostBinding, options: AparteChatHostOptions = {}) {
        this.binding = binding;
        this.options = options;
        this._conversationId = options.conversationId ?? null;
        this._store = new ChatStore(() => resolveConfig(binding.host));
        this._draw(this._store);
    }

    /** Draw `store` from now on: the viewport's, once bound, then one for each conversation opened. */
    private _draw(store: ChatStore): void {
        this._leaveStore();
        this._store = store;
        const off = [store.subscribe((change) => this._onChange(change)), store.follow(() => this._pull()), store.speakThrough(this._say)];
        this._leaveStore = () => { for (const stop of off) stop(); };
    }

    /** Another conversation shows here, in a store of its own: what the framework holds is still the one before's. */
    private _showStore(store: ChatStore): void {
        // A token stream of the one before goes on where it writes, or was stopped with it.
        this._streamAbort = undefined;
        // The one place where the field is emptied: a conversation is left for another. Not for the one this chat
        // was waiting for, which finds what was typed meanwhile, unless they went on with another one here.
        this._beginConversationSwap(this._owed === null || this._owed === this._wentOn);
        giveStore(this.binding.viewport, store);
        this._projected = this.binding.getMessages();
        this._draw(store);
        if (this._gone) return;
        // A token stream that went on here is this host's to stop again.
        this._streamAbort = tokenStreams.get(store);
        // An empty one is about to be filled, or cleared, by whoever gave it: one list for the framework, not
        // two. One that went on out of sight, or a session of the app's, an empty one too, is news to a parent that holds the list.
        if (store.headId !== null || givenSession(this.binding.host)) this._report(this._project());
    }

    /** The chat's events go out of the element the app listens to. */
    private readonly _say: Say = (type, detail) =>
        dispatchLifecycleEvent(this.binding.host, type, detail, chatIdOf(this.binding.host) ?? this.binding.hostId);

    /** Added here, and not reported yet: a list of the parent's without them was made before, and takes none of them out. */
    private readonly _unheard = new Set<string>();
    /** The list to read next is one the parent pushed, and not one its wrapper changed. */
    private _parentSpoke = false;
    /** How many messages the parent's list had, the last time it handed one. */
    private _gave = 0;
    /** Every report goes through here, so {@link takeEcho} knows what the parent may hand back. */
    private _report(next: AparteMessage[]): void {
        for (const { id } of next) this._unheard.delete(id);
        this._pendingEchoes.push(next);
        if (this._pendingEchoes.length > 64) this._pendingEchoes.shift();
        const at = Date.now();
        this._told = this._told.filter((one, i) => at - one.at < LATE && !(i === this._told.length - 1 && sameMessages(one.list, next)));
        this._told.push({ list: next, at });
        this.binding.onMessagesChange?.(next);
    }
    /** What the parent was told of late, since it last spoke: once for each run of messages, with the words it had last. */
    private _told: { readonly list: AparteMessage[]; readonly at: number }[] = [];

    /**
     * Whether a list the parent hands back is this host's own report coming back — the echo of
     * `onMessagesChange` through a two-way binding (`bind:messages`, `v-model:messages`,
     * `[(messages)]`, a controlled React prop). A wrapper asks before applying the list it is
     * given, because applying an echo rolls back what the host did since without reporting (an
     * optimistic append).
     *
     * True for a list reported and not handed back yet, however late it lands — a parent whose
     * render comes after the host's next write hands back an EARLIER report — and that list and
     * every older one are taken. False for any other list, the parent's own word, which clears
     * them: a list the parent restores later (a reopened conversation, an undo) is applied,
     * where remembering every list ever reported swallowed it.
     *
     * True as well for the list that comes with another conversation, in one render: see
     * {@link syncConversationId}, which a wrapper calls first.
     */
    takeEcho(list: AparteMessage[]): boolean {
        const i = this._pendingEchoes.indexOf(list);
        if (i >= 0) this._pendingEchoes.splice(0, i + 1);
        return this.leavesOut(list, i >= 0);
    }

    /**
     * @internal Whether a list the parent hands is not to be applied. `back`: it is a report coming back. Svelte 5 asks
     * here: it knows a report by its values, and not by the list.
     */
    leavesOut(list: readonly AparteMessage[], back = false): boolean {
        const gave = this._gave, held = new Set(this._projected), shown = new Set(this._projected?.map((m) => m.id));
        this._gave = list.length;
        // A copy of what it was told a moment ago (a server that answers what it saved): it may have been told more since,
        // or be shown another conversation. Not with a message of ours in it: an app that keeps the first ones takes the others out.
        this._copied = !list.some((m) => held.has(m));
        if (back) return true;
        if (this._copied && this._told.some((one) => Date.now() - one.at < LATE && isCopyOf(list, one.list))) {
            if (list.length !== shown.size || list.some((m) => !shown.has(m.id))) this._tellAgain();
            return true;
        }
        // It comes with another conversation. Or it is empty as it was, while the store creates this one, or just after: the parent's
        // render may have begun before it was told.
        if (this._followingId || (list.length === 0 && gave === 0 && (this._controller?.pendingId != null || Date.now() - this._madeAt < LATE))) return true;
        if (this._ofAnother(list)) {
            this._tellAgain();
            return true;
        }
        // The parent's word: what it was told before may be what it goes back to next.
        this._pendingEchoes.length = 0;
        this._told = [];
        this._parentSpoke = true;
        // An app that empties its list means it. And one with nothing of what is shown is another conversation, in an app that has no manager.
        if (list.length === 0 ? gave > 0 : !list.some((m) => shown.has(m.id))) this._unheard.clear();
        return false;
    }
    /** When the store created the conversation shown, until the parent names it. */
    private _madeAt = 0;
    /** The parent holds another list than this one, which was not applied: its next word would bring it along. */
    private _tellAgain(): void { queueMicrotask(() => { if (this._bound && !this._waits) this._report(this._project()); }); }
    /** The parent's list is a copy, with no message of ours in it. */
    private _copied = false;
    /**
     * `list` as the parent handed it, with what was added here since and it never heard of, each in its place: before
     * what the parent added itself. Not a message the app wrote on its own side too, a question for one.
     *
     * And with the turn under way, where it is a copy made before that turn: nothing of the app's own in it, and it stops
     * where the turn begins.
     */
    private _withUnheard(list: AparteMessage[]): AparteMessage[] {
        const { busy } = this._store;
        if (!this._parentSpoke || (this._unheard.size === 0 && !busy)) return list;
        const path = this._store.getMessages(), here = new Set(path.map((m) => m.id));
        const theirs = new Set(list.map((m) => m.id)), known = new Set(this._store.getAllMessages().map((m) => m.id));
        const added = list.filter((m) => !known.has(m.id)).map((m) => `${m.role}:${saidIn(m).trim()}`);
        const older = busy && this._copied && list.length > 0 && added.length === 0;
        // Another version of the reply being written, or of its question: the one that was there before.
        if (older && list.some((m) => here.has(m.id)) && list.some((m) => !here.has(m.id))) return path;
        const before = older && list.every((m, i) => m.id === path[i]?.id);
        const ours = path.filter((m) => !theirs.has(m.id) && (before || this._unheard.has(m.id)) && !added.includes(`${m.role}:${saidIn(m).trim()}`));
        if (ours.length === 0) return list;
        let at = list.length;
        while (at > 0 && !known.has(list[at - 1]!.id)) at--;
        return [...list.slice(0, at), ...ours, ...list.slice(at)];
    }

    /**
     * Whether a list the parent hands back is of another conversation that is kept, and not of the one shown: a save
     * that took its time. By its words, and not by its ids alone: an app may number its messages in each conversation,
     * or begin them all with one greeting. Only where it would be written over something, a session of the app's
     * included: a conversation with nothing in it is the app's to fill, and so is a new chat. Nothing here reads the
     * framework's list: Angular asks within the computation that makes it.
     */
    private _ofAnother(list: readonly AparteMessage[]): boolean {
        const here = this._store.conversationId, shown = new Set(this._projected?.map((m) => m.id));
        if ((here === null && !givenSession(this.binding.host)) || list.length === 0 || (shown.size === 0 && !this._waits) || list.every((m) => shown.has(m.id))) return false;
        return resolveConfig(this.binding.host).getConversationManager()?.conversations.some((c) => c.id !== here && isMadeOf(list, c.messages ?? [])) ?? false;
    }

    // ── lifecycle ──────────────────────────────────────────────────────────

    /**
     * Install the host-method surface + event listeners and create the
     * conversation controller. Returns a teardown function; call once after the
     * view (viewport + composer) has mounted.
     */
    bind(): () => void {
        if (this._bound) return () => this.unbind();
        this._bound = true;
        bound.add(this._takeCut);

        const host = this.binding.host as HTMLElement & Record<string, unknown>;
        if (!host.id) host.id = this.binding.hostId;

        // Mark this host as an instance-config boundary FIRST, so everything
        // below (and every component inside, which resolves live) reads the
        // instance config rather than the global singleton.
        if (this.options.config) attachConfig(this.binding.host, this.options.config);
        else lendConfig(this.binding.host, aparteGlobalConfig);

        const vp = this._vp();
        vp?.setFrameworkManagedDOM?.(true);
        if (this.options.layoutTransitionMs && this.options.layoutTransitionMs > 0) {
            vp?.configure?.({ layoutTransitionMs: this.options.layoutTransitionMs });
        }

        this._projected = null;
        this._gave = this.binding.getMessages().length;
        this._letGo = holdChat(this.binding.host);
        this._draw(storeOf(this.binding.viewport) ?? this._store);
        this._teardown.push(() => this._leaveStore());
        this._installHostMethods(host);
        this._installLifecycleListeners(host);
        this._teardown.push(this._checkpointState.start());
        // `centerWhenEmpty` slides only once a person is in the page (see glide-gate.ts).
        this._teardown.push(gateGlide(host));
        this._installViewportListeners();
        this._hearConfig();
        this._teardown.push(() => this._deafConfig());
        // Before the controller, which would open a conversation in a chat that shows a session.
        this._attach();
        this._createController(host);

        return () => this.unbind();
    }

    unbind(): void {
        if (!this._bound) return;
        this._remember();
        // Read before a token stream of this host's is stopped, which writes its last words first.
        const cut = this._store.busy && !givenSession(this.binding.host) ? this._store.streamingId : null;
        this.stopTokenStream();
        // A frame still to come would hand this list to an app that may show another conversation by then.
        this._cancelFlush();
        this._bound = false;
        bound.delete(this._takeCut);
        this._leaveTheCut(cut);
        for (const off of this._teardown.splice(0)) {
            try { off(); } catch { /* ignore */ }
        }
        this._unbindController?.();
        this._unbindController = undefined;
        // Its reply was cut, and nobody heard its end: a chat taken back writes nothing.
        this._setStreamingId(null, true);
        // It empties the chat, and the parent's list is not the chat's to empty any more.
        this._gone = true;
        this._detach?.();
        this._detach = undefined;
        this._gone = false;
        this._controller = undefined;
        if (this.options.config) detachConfig(this.binding.host);
        this._letGo?.();
        this._letGo = undefined;
    }

    private _letGo: (() => void) | undefined;

    /**
     * What this chat shows, for the next {@link bind}: a framework may let go of a chat and take the same
     * elements back (React runs its effects again, for an `<Activity>` shown again). It opens there, and
     * what the person was typing, still in the field, stays.
     */
    private _remember(): void {
        this._cameFrom = null;
        if (givenSession(this.binding.host)) return;
        // None shown is a new chat, picked in a list no prop hears of; or one still on its way.
        this._cameFrom = this.getConversationId();
        // Still being created: the app was not told of it, and whoever would tell it is let go of.
        if (this._controller?.activeId === null) this._untold = this._controller.pendingId;
        this._conversationId = this._cameFrom ?? this._owed;
    }
    private _cameFrom: string | null = null;
    /** The conversation this chat was creating when it was let go of: told once it is taken back. */
    private _untold: string | null = null;

    /**
     * The reply being written is cut with this chat. Its parent is not told: it may show another conversation by now, and
     * one list for both would be given the messages of this one. A chat that shows the same list takes it at once (a
     * panel drawn again elsewhere), else the next one that is given it. One of a session the app gave goes on.
     */
    private _leaveTheCut(id: string | null): void {
        const message = id === null ? undefined : this._store.getMessage(id);
        if (!message) return;
        const kept = savedCopy(message, true);
        // One paused for a server's answer is not cut: its pause is kept.
        const cut = kept.interrupted ? { ...kept, status: 'completed' as const, isStreaming: false } : kept;
        for (const take of bound) take(cut, this._store);
        // Kept all the same: the list of this chat's parent may be another one than theirs.
        keepCut(cut);
    }
    /** Two chats on one list share its store: it was cut there already. */
    private readonly _takeCut = (cut: AparteMessage, from: object): void => { if (this._store !== from) this._store.takeCut(cut); };

    // ── streaming state ────────────────────────────────────────────────────

    get streamingId(): string | null { return this._streamingId; }
    get isStreaming(): boolean { return this._streamingId !== null; }

    /** The internally-managed conversation controller (created in {@link bind}). */
    get conversationController(): AparteConversationController | undefined {
        return this._controller;
    }

    /** Clear the bubble-render cache (e.g. when the host clears messages externally). */
    clearRenderCache(): void {
        this._renderedIds.clear();
    }

    private _takeNextConfig(): void {
        const next = this._nextConfig;
        this._nextConfig = null;
        if (next) this._applyConfig(next.config);
    }

    private _setStreamingId(id: string | null, halfway = false): void {
        if (this._streamingId === id) return;
        this._streamingId = id;
        if (id === null && this._nextConfig) {
            // A chat that opens another conversation says that its reply stopped halfway through: a config that
            // opened one of its own there would empty the messages being left. Once it is done, then.
            if (halfway) queueMicrotask(() => { if (this._streamingId === null) this._takeNextConfig(); });
            else this._takeNextConfig();
        }
        this.binding.onStreamingChange?.(id);
        // The transcript's read-only-while-streaming flag has one writer per mode. In
        // framework-managed mode the repository is not written during a turn, so the
        // viewport could never derive it — retry, edit and the branch arrows stayed
        // live on every other message while a reply streamed, under all four wrappers.
        // This host already knows the truth for every wrapper: it says it.
        this._vp()?.setTranscriptBusy?.(id !== null);
    }

    // ── config ─────────────────────────────────────────────────────────────

    /**
     * Give the chat another instance config, or none (`undefined`: the page's). A wrapper
     * calls it when its `config` prop changes: the boundary on the host moves, and every
     * element inside re-resolves its config. The config it already has changes nothing, so a
     * wrapper may hand it on every render — a NEW object each render is a new config each time.
     *
     * The messages stay. When the new config's conversation manager is another one, the open
     * conversation is opened again from it if it holds that conversation; otherwise the chat
     * keeps saving it to the manager it had, until it opens another one.
     *
     * Not in the middle of a turn: a reply half-drawn with one configuration's renderers and
     * finished with another's is worse than a change that waits. The last config given
     * during the turn is applied when the turn ends.
     */
    setConfig(config: AparteConfig | undefined): void {
        if (config === this.options.config) {
            this._nextConfig = null;
            return;
        }
        if (this._streamingId !== null) {
            this._nextConfig = { config };
            return;
        }
        this._nextConfig = null;
        this._applyConfig(config);
    }

    private _applyConfig(config: AparteConfig | undefined): void {
        if (config === this.options.config) return;
        this.options.config = config;
        // A session of the app's brings its own to draw with: this one is for the chat it leaves behind.
        if (!this._bound || this.options.session?.config instanceof AparteConfig) return;
        this._followConfig();
        this._controller?.followConfig();
        this._openOwed();
    }

    private _followConfig(): void {
        const { host } = this.binding, { config } = this.options;
        // With none of its own, the page's: said on the chat when another version draws it.
        if (configOn(host) === config || (!config && configOn(host) === aparteGlobalConfig)) return;
        if (config) attachConfig(host, config);
        else {
            detachConfig(host);
            lendConfig(host, aparteGlobalConfig);
        }
        this._hearConfig();
    }
    private _deafConfig: () => void = () => {};
    /** A conversation asked for before its manager was registered opens when it is (`setConversationManager`), in a chat still empty. */
    private _hearConfig(): void {
        this._deafConfig();
        this._deafConfig = resolveConfig(this.binding.host).subscribe(() => { if (this._store.headId === null) this._openOwed(); });
    }

    // ── session ────────────────────────────────────────────────────────────

    private _detach: (() => void) | undefined;
    /** Being unbound: what leaves the chat is told to nobody. */
    private _gone = false;

    /**
     * Show `session` in this chat (`attachSession`), in place of the one before; `undefined`: none of the
     * app's any more. A wrapper hands on its `session` prop, the first value in the options and each new
     * one here. The session says what the chat holds and where it is kept: a `conversationId` and a first
     * list given beside it are not applied, and the developer is told.
     */
    setSession(session: AparteChatSession | undefined): void {
        if (session === this.options.session) return;
        this.options.session = session;
        if (!this._bound) return;
        // The conversation it takes the place of is shown again once the session goes, for a chat that was given one.
        if (this._conversationId !== null && !givenSession(this.binding.host)) this._owed = this.getConversationId() ?? this._owed;
        // A parent that changes both in one render: its list is not written in the session that is left.
        this._projected = this.binding.getMessages();
        this._detach?.();
        this._detach = undefined;
        this._followConfig();
        this._attach();
        this._openOwed();
    }

    private _attach(): void {
        const { session } = this.options;
        if (!session) return;
        const list = this.binding.getMessages();
        // The parent's own, and not what this chat drew before, or this session in a mount before this one.
        const theirs = list !== this._projected && list.some((message) => !session.getMessage(message.id));
        // Once the render is over: the conversation may be taken back in it, after the session is given.
        queueMicrotask(() => {
            if (!this._bound || this.options.session !== session) return;
            const beside = [...(this._conversationId !== null ? ['conversationId'] : []), ...(theirs ? ['messages'] : [])];
            if (beside.length > 0) console.warn(`[aparte] This chat shows a session, and does not read what is given beside it: ${beside.join(', ')}. The session holds the messages; give it a conversation with linkConversation().`);
        });
        // Closed by whoever made it, often as the chat leaves: what empties the chat then is not the parent's
        // list to hear of. If the chat is still there once that is done, it is.
        const { onDispose } = internalsOf(session);
        const quiet = onDispose(() => { this._gone = true; });
        const detach = attachSession(this.binding.host, session);
        const after = onDispose(() => {
            this._gone = false;
            queueMicrotask(() => { if (this._bound && this.options.session === session) this._report(this._project()); });
        });
        this._detach = () => { quiet(); after(); detach(); };
    }

    // ── conversation ───────────────────────────────────────────────────────

    /**
     * Load / switch the active conversation via the controller. The same id again re-reads
     * it from the manager: this is the imperative call, the one that means "open this now".
     * A `conversationId` prop goes through {@link syncConversationId}.
     */
    setConversationId(id: string | null): Promise<void> {
        this._conversationId = id;
        const controller = this._controller;
        if (!controller) return Promise.resolve();
        this._asked(id);
        this._wentOn = null;
        if (this._nextConfig && id !== controller.activeId && !givenSession(this.binding.host)) {
            // A config waits for the end of a reply this chat now leaves: the conversation is left with the one
            // it had, and what opens is the new one's.
            void controller.setConversationId(null);
            this._takeNextConfig();
        }
        const opening = controller.setConversationId(id);
        this._owed = id === controller.activeId || id === controller.pendingId ? null : id;
        return opening;
    }

    /**
     * The conversation this chat was asked for and could not show yet: a session was in its place, or the
     * config that knows it had not come. A framework hands over the props of one render in an order of its
     * own, so what was asked too early is asked again when what it waited for arrives.
     */
    private _owed: string | null = null;
    /** The one that was waited for when a message was sent here: what is typed after it is for this conversation, not for that one. */
    private _wentOn: string | null = null;
    /** Another one is asked for, "none" included: the one waited for is not to open any more, nor is the one before a way back. */
    private _asked(id: string | null): void {
        if (id !== this._owed) this._owed = null;
        if (id !== this._cameFrom) this._cameFrom = null;
    }
    private _openOwed(): void {
        const id = this._owed, controller = this._controller;
        if (id === null || !controller || givenSession(this.binding.host)) return;
        const manager = resolveConfig(this.binding.host).getConversationManager();
        const shows = controller.activeId !== null || controller.pendingId !== null;
        // Not known there either: a chat that has nothing to open is left as it is.
        if (!shows && (!manager || (manager.initialized && !manager.conversations.some((one) => one.id === id)))) return;
        // Owed until it is shown: a manager that still reads its list opens it later.
        if (shows) this._owed = null;
        else void this.setConversationId(id);
    }

    /**
     * Follow a wrapper's `conversationId` prop: open `id`, unless it is the conversation this
     * chat already shows or is creating.
     *
     * The documented pattern gives the created conversation back to the chat — the prop set
     * from `onConversationCreated`, or bound to the manager's `activeId`, which names the new
     * conversation before the creation even resolves. That id arrives while the first reply
     * streams, and opening it then re-read a conversation the manager did not hold the reply
     * of yet: the transcript was replaced under the stream. Compared with the controller, not
     * with the last prop: the person opens other conversations from the list without the prop
     * hearing of it.
     *
     * An app that keeps a list per conversation changes both props at once, so a wrapper hands
     * over the id BEFORE the list, and that render's list is not applied. It would be the chat's
     * content while the conversation it leaves is saved, which then held another's messages; and
     * with the id of a conversation just created, it is the app's list from before the first
     * message. The conversation itself says what it holds.
     */
    syncConversationId(id: string | null): Promise<void> {
        const controller = this._controller;
        if (!controller) {
            this._conversationId = id;
            return Promise.resolve();
        }
        this._madeAt = 0;
        this._followingId = true;
        queueMicrotask(() => { this._followingId = false; });
        const { activeId, pendingId } = controller;
        // "None" is the new chat that is shown, its first question sent or not, unless the app had named the
        // conversation that question creates: then it is one to leave.
        const shown = id === null ? activeId === null && (pendingId === null || this._conversationId !== pendingId) : id === activeId || id === pendingId;
        // Under a session, what the chat is given waits for the session to go; and one asked for before, on its
        // way still, is not to open once another word is given, "none" included.
        if (!shown || this._owed !== null || givenSession(this.binding.host)) return this.setConversationId(id);
        this._conversationId = id;
        // The list given in this render is not applied: a parent that keeps one per conversation hears, under this id, what is here.
        queueMicrotask(() => { if (this._bound && this.getConversationId() === id && !this._waits) this._report(this._project()); });
        return Promise.resolve();
    }

    /** Within the render that changed the conversation. */
    private _followingId = false;

    /**
     * The conversation this chat shows: the one it opened, or the one its first message is
     * creating; `null` for a chat with none yet. Per chat, which the manager's single
     * `activeId` cannot say once several chats share it.
     */
    getConversationId(): string | null {
        const controller = this._controller;
        return controller ? controller.activeId ?? controller.pendingId : this._conversationId;
    }

    private _unbindController?: () => void;

    private _createController(host: HTMLElement): void {
        const convBinding: AparteChatBinding = {
            hostId: this.binding.hostId,
            host,
            // Controller-driven flushes mirror AparteConversationManager state, not
            // user intent — deliberately NOT emitted as `messagesChange` to
            // avoid a feedback loop with hosts using a two-way `messages` input.
            setMessages: (msgs) => {
                this._owed = null;
                this._beginConversationSwap(false);
                this._cameFrom = null;
                this._vp()?.resetSpacer?.();
                this._loading = true;
                try {
                    if (this._drawn()) this._vp()!.setMessages!(msgs);
                    else { this._store.clear(); this._store.load(msgs); }
                } finally {
                    this._loading = false;
                }
                this._project();
            },
            appendMessage: (msg) => {
                this._wentOn = this._owed;
                this.appendMessage(msg);
            },
            getMessages: () => this.getMessages(),
            clearMessages: (options) => { this._beginConversationSwap(false); this._empty(options); },
            exportTree: () => this._store.exportTree(),
            importTree: (tree) => {
                // Emptied first, then filled: one change for the parent, not two.
                const waits = this._waits;
                this._waits = true;
                try {
                    if (this._drawn()) this._vp()!.importTree!(tree);
                    else { this._store.importTree(tree); this._project(); }
                } finally { this._waits = waits; }
            },
            // The framework's list arrives at its render, so a save that must see a write
            // the app made to its own store (a compaction through `resolveTarget`) waits for it.
            afterRender: (cb) => this.binding.afterRender(cb),
            // One writer for the wait. A wrapper that hears `onLoadingChange` draws the
            // wait itself and writes the viewport's attribute from its own
            // `loading || hostLoading` — so the host writing it too meant that, with the
            // consumer's own prop on, a `setLoading(false)` here removed the attribute
            // (and `aria-busy`) while the wrapper still drew the skeleton and still held
            // the composer shut. A binding that cannot hear it has no other way to know,
            // and there the attribute stays the host's to write.
            setLoading: (on) => {
                this._waits = on;
                // Found, and being read: it is not waited for any more, whether its messages come or not.
                if (on) this._owed = null;
                if (this.binding.onLoadingChange) this.binding.onLoadingChange(on);
                else this._vp()?.setLoading?.(on);
                if (on || !this._bound) return;
                // What the chat holds now is told, a conversation or none (New chat, one that could not be read, or was deleted).
                const now = this.binding.getMessages();
                if (this._pendingEchoes.at(-1) !== now) this._report(now);
            },
        };

        this._controller = new AparteConversationController(convBinding, {
            onConversationCreated: (id) => {
                this._conversationId = id;
                this._madeAt = Date.now();
                this.options.onConversationCreated?.(id);
            },
        });
        this._unbindController = this._controller.bind();
        void this.setConversationId(this._conversationId);
        const untold = this._untold;
        this._untold = null;
        // Once the render is over, which may name another one.
        if (untold !== null) queueMicrotask(() => { if (this._bound && untold === this.getConversationId()) this.options.onConversationCreated?.(untold); });
    }

    /** Drop transient streaming state so a new conversation starts clean. `another`: it takes the place of one that is left. */
    private _beginConversationSwap(another = true): void {
        // Drop pending stream chunks: they belong to the conversation being left,
        // and its bubbles already show them.
        this._cancelFlush();
        this.stopTokenStream();
        this._setStreamingId(null, true);
        this.binding.onTypingChange?.(false);
        this._renderedIds.clear();
        // The message a summary was being written onto belongs to the chat being left.
        this._checkpointState.clear();
        // The conversation this chat showed before it was let go of, on its way back: the draft is of this one.
        const open = this._controller?.activeId ?? null;
        if (another && (this._cameFrom === null || (open !== null && open !== this._cameFrom))) this.binding.resetComposer?.();
    }

    // ── host method surface (also installed on the host element) ───────────

    /**
     * Append a message optimistically (streaming writes target the new last).
     *
     * Deliberately does NOT call `onMessagesChange` (unlike the other mutations):
     * `setMessages` updates the wrapper's OWN render list, but `onMessagesChange`
     * is the OUTBOUND "the user changed the list" notification. During an
     * optimistic append the wrapper's local list can lag a controlled parent's
     * (the parent added a user message that hasn't propagated back yet), so
     * echoing the local list to the parent would overwrite the parent's
     * authoritative list and drop that message — a real race the Angular wrapper
     * spec guards ("optimistic-append + parent-push race"). `onMessageAppended`
     * is the append-specific signal instead.
     */
    appendMessage(message: AparteMessage, options?: { historical?: boolean }): void {
        if (message.role === 'user') this._vp()?.setAutoScroll?.(true);
        this._store.append(message, options);
    }

    // ── the framework's list and the store ─────────────────────────────────

    /** Whether a real viewport draws the store: a host with none, or a stand-in, writes it itself. */
    private _drawn(): boolean {
        return storeOf(this.binding.viewport) === this._store;
    }

    /**
     * The framework's list is the parent's to change (a controlled prop, a store behind it). Read
     * before every write and every save: a list this host did not hand over is taken as it is.
     */
    private _pull(): void {
        const list = this.binding.getMessages();
        if (list === this._projected) return;
        this._projected = list;
        const all = this._withUnheard(list);
        this._parentSpoke = false;
        this._refused = this._store.adopt(all) || all !== list;
        // The framework draws what the store kept, and not the older copy. Its parent is not told of it, or it would
        // hand the copy back for ever; of a word that waits for its frame, it is, as ever.
        if (this._refused) queueMicrotask(() => {
            if (!this._bound || !this._refused) return;
            const waits = this._dirty || this._store.tookCut, now = this._hand(this._store.getMessages());
            this._store.tookCut = false;
            if (waits) this._report(now);
        });
        // The app wrote it: its last reply may have a call that waits, or no longer.
        this._vp()?.setTranscriptBusy?.(this._streamingId !== null);
    }

    /** Hand the path to the framework. */
    private _project(): AparteMessage[] {
        return this._hand(this._store.getMessages());
    }

    private _hand(list: AparteMessage[]): AparteMessage[] {
        this._cancelFlush();
        this._refused = false;
        this._projected = list;
        // A framework may push the list back down into the viewport: that is no change to hear.
        const loading = this._loading;
        this._loading = true;
        try { this.binding.setMessages(list); } finally { this._loading = loading; }
        return list;
    }

    /** What a change of the store does to the framework: its list, and what it is told. */
    private _onChange(change: ChatStoreChange): void {
        if (this._loading || this._gone) return;
        switch (change.type) {
            case 'path':
                // The viewport says it with the siblings (`aparte-path-changed`).
                if (!this._drawn()) this._report(this._project());
                return;
            case 'cleared':
                // By a session (`setMessages([])`), or one that was let go of. Through the host, the list is written by whoever clears.
                // Nor while the messages of its conversation are on their way: the parent would hand an empty list back over them.
                if (this.binding.getMessages().length > 0 && !this._waits) this._report(this._project());
                return;
            case 'conversation':
            case 'usage':         // recorded with `aparte-message-done`
                return;
            case 'step':
                this._step = change.name === null ? null
                    : { messageId: change.messageId, name: change.name, ...(change.detail ? { detail: change.detail } : {}) };
                return;
            case 'removed':
                this._report(this._project());
                return;
            case 'message-added':
                this._unheard.add(change.message.id);
                this._project();
                this.binding.onMessageAppended?.(change.message);
                this._announceWrite(change.message, 'append');
                return;
        }
        const isText = change.type === 'segment-text' || (change.type === 'text' && !change.replace)
            || (change.type === 'segment-updated' && this._isMoreOfReply(change));
        // The frame that hands over the text before it takes this one along.
        if (isText && this._dirty) return;
        // A message off the path is written in the tree; the list does not hold it.
        const path = this._store.getMessages();
        const index = path.at(-1)?.id === change.messageId ? path.length - 1 : path.findIndex((m) => m.id === change.messageId);
        if (index === -1) return;
        if (isText) {
            // The bubble has it; the framework's state follows once a frame.
            this._dirty = true;
            this._scheduleStreamFlush();
            return;
        }
        if (change.type === 'segment-added') this.binding.onTypingChange?.(false);
        // A write to a message that is not the last: the next sync draws it from the list, as its
        // bubble may not be on the page yet, or the framework may replace it.
        if (change.type === 'message-updated') {
            if (this._step?.messageId === change.messageId && isTerminalStatus(change.message.status)) this._step = null;
            if (index !== path.length - 1 && RENDERED_FIELDS.some((key) => key in change.updates)) {
                this._renderedIds.delete(change.messageId);
            }
        }
        this._report(this._hand(path));
        if (change.type === 'message-updated') this._announceWrite(change.message, 'update');
    }

    /** The client gives a segment its whole text with every word. What settles it, or says anything else of it, is no word. */
    private _isMoreOfReply({ messageId, updates }: { messageId: string; updates: Partial<AparteSegment> }): boolean {
        const message = this._store.getMessage(messageId);
        return message?.status === 'streaming' && 'content' in updates && Object.keys(updates).every((key) => key === 'content' || key === 'meta');
    }

    /**
     * Say that the app wrote into the transcript outside a turn (`aparte-transcript-change`),
     * so a controller saves it: during a human takeover no turn runs, and nothing else would.
     * Not for the AI's empty shell, not while a reply streams — the turn's end saves then.
     */
    private _announceWrite(message: AparteMessage, change: 'append' | 'update'): void {
        if (this._streamingId !== null || isAwaitingReply(message)) return;
        dispatchChatEvent(this.binding.host, 'aparte-transcript-change', { messageId: message.id, change });
    }

    /** Atomic partial update of a message by id. */
    updateMessage(messageId: string, updates: Partial<AparteMessage>): void {
        this._store.update(messageId, updates);
    }

    /**
     * Say the step the agent is on in the reply's waiting indicator, or `null` for none. Live
     * only: never written into the message list. Kept for a bubble the framework has not
     * painted yet, and given to it when it is.
     */
    setStep(messageId: string, name: string | null, detail?: Record<string, unknown>): void {
        this._store.setStep(messageId, name, detail);
    }

    /**
     * Append/replace the content of the turn's message (streaming text): the message
     * being streamed while a turn runs, else the last one.
     */
    updateLastMessage(content: string, options?: { append?: boolean }): void {
        if (options?.append) this.binding.onTypingChange?.(false);
        const id = this._turnTarget();
        if (!id) return;
        this._store.setText(id, options?.append ? (this._store.getMessage(id)?.content ?? '') + content : content);
    }

    /** Add a segment to the turn's message (immediate bubble + state sync). */
    addSegment(segment: AparteSegment): void {
        const id = this._turnTarget();
        const reply = id ? this._store.getMessage(id) : undefined;
        if (!id || !reply) return;
        // The empty shell a reply is written into by hand (no status): its first segment ends its
        // wait, not its stream. It streams until its status ends it.
        if (reply.status === undefined && isAwaitingReply(reply)) this._store.update(id, { status: 'streaming' });
        this._store.addSegment(id, segment);
    }

    /** Update a segment in the turn's message in place. */
    updateSegment(segmentId: string, updates: Partial<AparteSegment>): void {
        const id = this._turnTarget();
        if (id) this._store.updateSegment(id, segmentId, updates);
    }

    /** Remove a transient segment (a status row the host added itself) from the turn's message. */
    removeSegment(segmentId: string): void {
        const id = this._turnTarget();
        if (id) this._store.removeSegment(id, segmentId);
    }

    /**
     * Append text to a segment's content in the turn's message — the streaming path
     * for thinking blocks, tool pills and any segment that grows token by token.
     *
     * The chunk is in the chat's store, and in the bubble its viewport draws, at once. The
     * framework's message list follows **once per frame**, or four times a second in a tab nobody looks at: that avoids a full list rebuild plus `setMessages` +
     * `onMessagesChange`, i.e. one complete framework render, for every chunk.
     */
    appendToSegment(segmentId: string, content: string): void {
        const id = this._turnTarget();
        if (id && this._store.getMessage(id)?.segments) this._store.appendToSegment(id, segmentId, content);
    }

    /** Schedule the coalesced segment-state sync (idempotent within a frame). */
    private _scheduleStreamFlush(): void {
        if (this._flushHandle !== null) return;
        const run = () => {
            this._flushHandle = null;
            this._flushStreamState();
        };
        // A hidden tab is given no frame: what an app saves from its list would stop with the reply halfway.
        this._flushLate = setTimeout(() => this._flushStreamState(), 250);
        // rAF paces the sync with rendering; without it (SSR, jsdom without the
        // polyfill) fall back to a macrotask so the batching still happens.
        this._flushHandle = typeof requestAnimationFrame === 'function'
            ? requestAnimationFrame(run)
            : (setTimeout(run, 0) as unknown as number);
    }

    /**
     * Hand the framework the text it was not given yet, in **one** update. Called by the
     * scheduled frame, and before a stream says it ended. Any other change of the store hands
     * the whole path over, this text included.
     */
    private _flushStreamState(): void {
        const dirty = this._dirty;
        this._cancelFlush();
        if (dirty) this._report(this._project());
    }

    private _flushLate: ReturnType<typeof setTimeout> | undefined;
    private _cancelFlush(): void {
        this._dirty = false;
        clearTimeout(this._flushLate);
        if (this._flushHandle === null) return;
        if (typeof cancelAnimationFrame === 'function') cancelAnimationFrame(this._flushHandle);
        else clearTimeout(this._flushHandle);
        this._flushHandle = null;
    }

    /** Read the current message list. */
    getMessages(): AparteMessage[] {
        this._pull();
        return this._dirty || this._refused ? this._store.getMessages() : this.binding.getMessages();
    }

    /**
     * Clear all messages + reset viewport state. The option travels to the viewport
     * untouched: a compaction passes `{ revokeAttachments: false }` because it re-appends
     * the turns it keeps and revokes the dropped ones' object URLs itself.
     */
    clearMessages(options?: { revokeAttachments?: boolean }): void {
        this._beginConversationSwap();
        this._empty(options);
    }
    private _empty(options?: { revokeAttachments?: boolean }): void {
        this._vp()?.clearAll?.(options);
        if (!this._drawn()) this._store.clear();
        this._project();
    }

    /** Create a new branch from a message (returns the new sibling index). */
    addBranch(messageId: string): number {
        return this._vp()?.addBranch?.(messageId) ?? 0;
    }

    /** Add a sibling of an existing message (returns the new id). */
    addSiblingOf(existingId: string, newMessage: AparteMessage): string | null {
        return this._store.addSiblingOf(existingId, newMessage);
    }

    /** Remove a message and all descendants (edit flow). */
    truncateFrom(messageId: string): void {
        this._store.removeFrom(messageId);
    }

    /** Keep up to and including a user message, drop later responses (retry). */
    truncateResponsesAfter(userMessageId: string): void {
        this._store.removeAnswersTo(userMessageId);
    }

    // ── manual token streaming (agnostic core of injectTokenStream) ─────────

    /**
     * Drive a manual token stream into the viewport. Sets the streaming guard,
     * appends each token, completes the message at the end. Per-framework
     * wrappers adapt their native stream type (RxJS Observable, AsyncIterable,
     * ReadableStream) into this.
     *
     * Each token reaches the bubble immediately and the framework's message list
     * is synced **once per frame** (same discipline as {@link appendToSegment}),
     * with a guaranteed flush before completion and on abort, so the framework list
     * and the DOM agree and a custom bubble (which renders from that state) shows the
     * reply.
     */
    async streamTokens(messageId: string, tokens: AsyncIterable<string>): Promise<void> {
        this.stopTokenStream();
        // The conversation it starts in: another may be opened before it ends.
        const store = this._store;
        this._setStreamingId(messageId);
        store.ensure(messageId);
        const ac = new AbortController();
        this._streamAbort = ac;
        // One at a time in a conversation, wherever the one before was started.
        tokenStreams.get(store)?.abort();
        tokenStreams.set(store, ac);
        const iterator = tokens[Symbol.asyncIterator]();
        // Resolve as soon as the stream is aborted, so an IDLE source (e.g. the
        // Angular Observable→AsyncIterable adapter parked on a pending next())
        // still unwinds promptly: racing next() against this lets the loop break
        // and call iterator.return() — which unsubscribes — instead of leaving a
        // zombie subscription parked on a next() that never resolves.
        const aborted = new Promise<'aborted'>((resolve) => {
            if (ac.signal.aborted) { resolve('aborted'); return; }
            ac.signal.addEventListener('abort', () => resolve('aborted'), { once: true });
        });
        // Announced only now, past the setup that can throw (the source's iterator), so a
        // start always meets the `finally` that ends it. The turn announces itself the way `AparteClient` does, so what listens for a turn
        // works here too: the composer shows Stop, the conversation controller saves at the
        // end. And the composer's Stop (`aparte-abort` for this chat, or for every chat when
        // it names none) stops this stream.
        const { hostId } = this.binding;
        const emitLifecycleEvent = store.say;
        const stop = (): void => { if (this._streamAbort === ac) this.stopTokenStream(); else ac.abort(); };
        const over = store.atWork({ stop });
        const onAbort = (e: Event): void => {
            const { targetId, conversationId } = ((e as CustomEvent).detail ?? {}) as AparteAbortEventDetail;
            if (conversationId !== undefined ? conversationId === store.conversationId : (!targetId || targetId === hostId) && !store.hidden) stop();
        };
        window.addEventListener('aparte-abort', onAbort);
        const replaced = (): boolean => tokenStreams.get(store) !== ac;
        const shown = (): boolean => this._store === store;
        emitLifecycleEvent('aparte-message-start', { messageId, role: 'assistant' });
        try {
            for (;;) {
                const res = await Promise.race([iterator.next(), aborted]);
                if (res === 'aborted' || ac.signal.aborted || res.done) break;
                store.appendText(messageId, res.value);
            }
            // The state must carry the text BEFORE the message is marked complete —
            // completion is a structural change, and a consumer reacting to it would
            // otherwise read a message that is finished and empty.
            if (shown()) this._flushStreamState();
            // Aborted or not: the message is FINISHED. It used to be completed only on
            // a clean end, so a stopped stream left a message the viewport still held
            // as streaming — and everything read-only that hangs off that (the branch
            // arrows, retry, edit of every message) stayed disabled for good.
            store.complete(messageId);
            // Replaced by a newer stream (which stopped this one, then took the slot): the
            // turn in flight is the newer one. Clearing the streaming id, or ending a turn
            // the listeners now follow, would be this loop speaking for it.
            if (!replaced()) {
                if (shown()) this._setStreamingId(null);
                if (ac.signal.aborted) emitLifecycleEvent('aparte-message-aborted', { messageId });
                else emitLifecycleEvent('aparte-message-done', { messageId, role: 'assistant' });
            }
        } catch (err) {
            if (shown()) this._flushStreamState();
            if (!replaced()) {
                if (shown()) this._setStreamingId(null);
                emitLifecycleEvent('aparte-message-error', { messageId, error: err });
            }
            throw err;
        } finally {
            window.removeEventListener('aparte-abort', onAbort);
            // On abort the source may still be mid-flight; return() triggers its
            // cleanup (generator finally / subscription teardown).
            if (ac.signal.aborted) { try { await iterator.return?.(); } catch { /* ignore */ } }
            if (this._streamAbort === ac) this._streamAbort = undefined;
            if (!replaced()) tokenStreams.delete(store);
            over();
        }
    }

    /** Abort an in-flight {@link streamTokens} loop. */
    stopTokenStream(): void {
        if (this._streamAbort) {
            this._streamAbort.abort();
            this._streamAbort = undefined;
            // Keep whatever was already streamed: the bubble shows it, so the state
            // must agree — an aborted turn is truncated, not erased.
            this._flushStreamState();
            this._setStreamingId(null, true);
        }
    }

    // ── reconciliation ─────────────────────────────────────────────────────

    /**
     * Reconcile rendered bubbles with the current message list. The framework
     * calls this from its reactive message-change hook after rendering; the
     * last message is always re-synced (streaming), the others whenever the list
     * holds a different object for them than the one they were drawn from.
     */
    syncBubbles(): void {
        this._pull();
        const msgs = this.getMessages();
        msgs.forEach((message, index) => {
            const isLast = index === msgs.length - 1;
            if (this._renderedIds.get(message.id) === message && !isLast) return;
            const bubble = this._bubbleById(message.id);
            if (!bubble) return;
            populateBubbleFromMessage(bubble, message);
            this._renderedIds.set(message.id, message);
            if (this._step?.messageId === message.id) {
                if (this._step.detail) bubble.setStep?.(this._step.name, this._step.detail);
                else bubble.setStep?.(this._step.name);
            }
        });
        // The bubbles may be new since the compaction began (a framework renders late).
        this._checkpointState.reapply();
    }

    /**
     * Take the framework's list as it is now, before an operation on the branches. Every read
     * and write of the store does it already; kept for a wrapper that calls it.
     */
    syncRepoFromMessages(): void {
        this._pull();
    }

    /**
     * Write the branch counts onto their bubbles — and RESCHEDULE for the ones that are
     * not on the page yet, instead of dropping them.
     *
     * Frameworks render LATE: a binding's `afterRender` can run before its commit, so a
     * bubble may not exist yet when its count arrives. A count that was dropped would
     * leave the bubble at one sibling, the picker hidden and the other version
     * unreachable. The retry lives here rather than in a wrapper, so it covers all four.
     *
     * Bounded, because a sibling can legitimately never arrive — a message that left the
     * path has no bubble and never will, and an unbounded retry would hold a callback for
     * the page's lifetime. Six passes is far more than the one tick the race needs.
     */
    private _applyPendingSiblings(): void {
        if (!this._pendingSiblings) return;
        const msgs = this.binding.getMessages();
        const unresolved: AparteSiblingInfo[] = [];
        for (const sib of this._pendingSiblings) {
            if (sib.count <= 1) continue;
            const bubble = this._bubbleById(sib.id);
            if (!bubble) { unresolved.push(sib); continue; }
            const message = msgs.find((m) => m.id === sib.id);
            if (message) populateBubbleFromMessage(bubble, message, sib);
        }
        this._pendingSiblings = undefined;
        if (unresolved.length && this._siblingRetries < MAX_SIBLING_RETRIES) {
            this._siblingRetries += 1;
            this._pendingSiblings = unresolved;
            this.binding.afterRender(() => this._applyPendingSiblings());
            return;
        }
        this._siblingRetries = 0;
    }

    // ── internals ──────────────────────────────────────────────────────────

    /**
     * The message a turn's writes go to, and where it sits in the list. While a turn
     * runs, the message being streamed — never another one, not even the last: an app
     * may append a message mid-turn (an advisor's reply, a notice), and a list swapped
     * under a stream no longer holds its message, whose late writes are then dropped
     * rather than moved. With no turn running, the last message, as before.
     */
    private _turnTarget(): string | null {
        const last = this._store.headId;
        // Asked at every chunk, and nearly always the last one: the path is read for the others only.
        if (this._streamingId === null || this._streamingId === last) return last;
        return this._store.getMessages().some((m) => m.id === this._streamingId) ? this._streamingId : null;
    }

    private _vp(): ViewportApi | null {
        return (this.binding.viewport as unknown as ViewportApi | null) ?? null;
    }

    private readonly _keptBubble = new KeptBubble();

    private _bubbleById(id: string): StreamingBubble | null {
        const vp = this.binding.viewport;
        if (!vp) return null;
        return this._keptBubble.find(vp, id, () => vp.querySelector(
            `aparte-chat-bubble[message-id="${cssEscape(id)}"]`,
        )) as unknown as StreamingBubble | null;
    }

    private _installHostMethods(host: Record<string, unknown>): void {
        // Bracket notation: these come from the index signature, and consumers
        // compiled with `noPropertyAccessFromIndexSignature` reject dot access.
        offerStore(host, () => this._store);
        takeStore(host, (store) => this._showStore(store));
        host['appendMessage'] = (m: AparteMessage) => this.appendMessage(m);
        host['updateMessage'] = (id: string, u: Partial<AparteMessage>) => this.updateMessage(id, u);
        host['updateLastMessage'] = (c: string, o?: { append?: boolean }) => this.updateLastMessage(c, o);
        host['addSegment'] = (s: AparteSegment) => this.addSegment(s);
        host['updateSegment'] = (id: string, u: Partial<AparteSegment>) => this.updateSegment(id, u);
        host['setStep'] = (id: string, name: string | null, detail?: Record<string, unknown>) => this.setStep(id, name, detail);
        host['removeSegment'] = (id: string) => this.removeSegment(id);
        host['appendToSegment'] = (id: string, c: string) => this.appendToSegment(id, c);
        host['getMessages'] = () => this.getMessages();
        // The viewport's own surface, so a caller that resolved the root reads one message
        // the way it would from the viewport. The client rebuilds a retried or edited
        // history through it, and a root without it handed back the snapshot taken before
        // a compaction wrote its checkpoint.
        host['getMessage'] = (id: string) => this._store.getMessage(id);
        host['addBranch'] = (id: string) => this.addBranch(id);
        host['addSiblingOf'] = (id: string, m: AparteMessage) => this.addSiblingOf(id, m);
        host['truncateFrom'] = (id: string) => this.truncateFrom(id);
        host['truncateResponsesAfter'] = (id: string) => this.truncateResponsesAfter(id);
        // Installed since 0.16.0 for `@aparte/plugin-compaction`, which replaces a
        // transcript through the element it resolves by id — under a wrapper, this root.
        // Without it the host had `getMessages` and `appendMessage` but no way to empty
        // itself, and the plugin could not tell it from a stray `[data-aparte-chat]`.
        host['clearAll'] = (options?: { revokeAttachments?: boolean }) => this.clearMessages(options);
    }

    private _installLifecycleListeners(host: HTMLElement): void {
        const onStart = (e: Event) => {
            const d = (e as CustomEvent)?.detail as { messageId?: string } | undefined;
            if (d?.messageId) this._setStreamingId(d.messageId);
        };
        /**
         * Whether a terminal event ends the turn THIS host is following.
         *
         * A retry supersedes the reply being written: the client aborts it, and the
         * engine's `run-aborted` reaches this host as an `aparte-message-aborted`
         * carrying the superseded message's id, which must not end the turn still
         * streaming. An event with no id still ends the turn: that is a host or a loop
         * of its own saying "done".
         */
        const endsThisTurn = (e: Event): boolean => {
            const id = ((e as CustomEvent)?.detail as { messageId?: string } | undefined)?.messageId;
            return !id || this._streamingId === null || id === this._streamingId;
        };
        const onDone = (e: Event) => {
            if (endsThisTurn(e)) {
                this.binding.onTypingChange?.(false);
                this._setStreamingId(null);
            }
            const d = (e as CustomEvent)?.detail as
                | { messageId?: string; usage?: AparteUsage }
                | undefined;
            // The usage is recorded whoever reported it: it belongs to the message the
            // event names, not to the turn in flight.
            if (!d?.messageId || !d.usage) return;
            this._store.setUsage(d.messageId, d.usage);
            this._report(this._project());
        };
        const onEnd = (e: Event) => {
            if (!endsThisTurn(e)) return;
            this.binding.onTypingChange?.(false);
            this._setStreamingId(null, e.type === 'aparte-message-aborted');
        };
        // The parent that holds the list is told once what the conversation opened holds, with versions (it is by
        // then) or without: from here on, an older list of its own is known for one.
        const onLoaded = (): void => {
            const now = this.binding.getMessages();
            if (this._pendingEchoes.at(-1) !== now) this._report(now);
        };
        // Picked in a list no prop hears of. Before the controller's own listener, which opens it.
        const onSelect = (e: Event): void => {
            const { id = null, targetId } = (e as CustomEvent<{ id?: string | null; targetId?: string } | undefined>).detail ?? {};
            if ((!targetId || targetId === this.binding.hostId) && !givenSession(host)) this._asked(id);
        };
        host.addEventListener('aparte-message-start', onStart);
        host.addEventListener('aparte-message-done', onDone);
        host.addEventListener('aparte-message-error', onEnd);
        host.addEventListener('aparte-message-aborted', onEnd);
        host.addEventListener('aparte-conversation-loaded', onLoaded);
        window.addEventListener('aparte-conversation-select', onSelect);
        this._teardown.push(() => {
            host.removeEventListener('aparte-conversation-loaded', onLoaded);
            window.removeEventListener('aparte-conversation-select', onSelect);
            host.removeEventListener('aparte-message-start', onStart);
            host.removeEventListener('aparte-message-done', onDone);
            host.removeEventListener('aparte-message-error', onEnd);
            host.removeEventListener('aparte-message-aborted', onEnd);
        });
    }

    private _installViewportListeners(): void {
        const vp = this.binding.viewport;
        if (!vp) return;

        const onPathChanged = (e: Event) => {
            const evt = e as CustomEvent<ApartePathChangedEventDetail>;
            // New bubbles created by the framework's diff are empty; force a
            // full re-sync so segments/content land on the right elements.
            this._renderedIds.clear();
            this._report(this._hand(evt.detail.messages as AparteMessage[]));
            if (evt.detail.siblings.some((s) => s.count > 1)) {
                this._pendingSiblings = evt.detail.siblings;
                this.binding.afterRender(() => this._applyPendingSiblings());
            }
        };
        // capture=true fires before the viewport's own bubbling handler so the
        // repo is fresh when the navigate op reads it.
        const onBranchNavigate = () => this._pull();

        vp.addEventListener('aparte-path-changed', onPathChanged);
        vp.addEventListener('aparte-branch-navigate', onBranchNavigate, { capture: true });
        this._teardown.push(() => {
            vp.removeEventListener('aparte-path-changed', onPathChanged);
            vp.removeEventListener('aparte-branch-navigate', onBranchNavigate, { capture: true });
        });
    }
}
