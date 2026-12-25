import { ChatQueue } from '../../session/chat-queue.js';
import { chatBoundaryOf, chatStoreNear } from '../../utils/chat-boundary.js';
import { isTerminalStatus } from '../../utils/segments.js';
import type { ChatStore } from '../../session/chat-store.js';
import type { AparteComposerInput } from './aparte-composer-input.js';
import { installTypeToFocus } from './type-to-focus.js';
import type { AparteComposerAttachments } from './aparte-composer-attachments.js';
import type { AparteAttachmentState } from '../../types/index.js';
import type { AparteSendEventDetail, AparteMessageToken } from '../../types/index.js';
import { type AparteConfig } from '../../config/aparte-config.js';
import { resolveConfig } from '../../config/config-context.js';
import { openConversationOf } from '../../conversations/open-conversation.js';
import { activeElementIn, eventOrigin } from '../../utils/event-target.js';
import { presenceOn } from '../../utils/presence.js';
import { mountActions, releaseRoles, type RoleHandle } from '../../roles/index.js';
import { order, prune } from '../../roles/native-dom.js';
import { deferHydrationOf } from '../../interop/defer-hydration.js';
import { chatIdOf, dispatchChatEvent } from '../../interop/chat-events.js';
import type { AparteChatScoped } from '../../interop/chat-events.js';

/** The order of the parts of the message box: one line, or the text over a row. See `composer-layout` on `<aparte-chat>`. */
export type AparteComposerLayout = 'inline' | 'stacked' | 'under' | 'dock';

/**
 * What the composer's one button means while a panel is up — and whether it is
 * there at all.
 *
 * `'submit'` answers, and `'none'` says this panel has NO act left for that button,
 * so it is not drawn. The chips are the navigation through a form's questions, so the
 * button never means "next".
 *
 * `'none'` is for a panel whose options settle on the first click (an approval, a
 * single-choice question): a button beside them would sit permanently disabled,
 * meaning nothing. A control that is never the way forward is not disabled, it is
 * absent.
 *
 * Named rather than inlined at each of its six readers, so they share one list.
 */
export type AparteComposerPanelMode = 'submit' | 'none';

const ONE_LINE_INPUTS = new Set(['text', 'search', 'email', 'url', 'tel', 'number', 'password']);

/**
 * Whether Enter in this element can mean "send": it is a field of one line. An app's
 * `<textarea rows="1">` is one; a taller one was drawn to hold several lines, and in it Enter
 * is the next line, as in any form. So is one a kit draws: it was asked for several lines, and
 * a field that grows starts at one row. Its input may be in a shadow root of its own.
 */
function isOneLineField(e: KeyboardEvent): boolean {
    const field = eventOrigin(e);
    if (field instanceof HTMLTextAreaElement) return field.rows === 1 && !(e.target as Element).closest('[data-aparte-role]');
    return field instanceof HTMLInputElement && ONE_LINE_INPUTS.has(field.type);
}

// ─────────────────────────────────────────────────────────────────────────────
// Event map for internal pub/sub between primitives
// ─────────────────────────────────────────────────────────────────────────────
export interface AparteComposerEventMap {
    'value-change': { value: string };
    'streaming-change': { streaming: boolean };
    'disabled-change': { disabled: boolean };
    'attachments-change': { attachments: File[] };
    'submit': { value: string; attachments: File[] };
    'cancel': Record<string, never>;
    'panel-change': { active: boolean; submitEnabled: boolean; mode: AparteComposerPanelMode };
    'queue-change': { queued: AparteQueuedMessage[] };
    'stop-label-change': { stopLabel: string | null };
}

/**
 * A message written while a reply streamed, waiting for it to end (see
 * `aparteGlobalConfig.setQueueWhileStreaming`): what `aparte-send` will carry for it.
 */
export interface AparteQueuedMessage {
    /** The text, trimmed. */
    content: string;
    /** The files it was written with. */
    files?: File[];
    /** The tokens its draft held. */
    tokens?: AparteMessageToken[];
}

export type AparteComposerEventType = keyof AparteComposerEventMap;

/**
 * Public snapshot of the composer's observable state. Delivered on every
 * `aparte-composer-change` DOM event and available synchronously via
 * {@link AparteComposer.getState}. Lets an element OUTSIDE the composer package
 * (a custom send button, a footer control) mirror the composer's live state
 * without the internal `_on`/`_emit` bus.
 */
export interface AparteComposerState {
    value: string;
    streaming: boolean;
    disabled: boolean;
    attachments: File[];
    /** A panel (e.g. an elicitation form) is showing in place of the input. */
    panelActive: boolean;
    /** Whether the send button should act as "submit" while a panel is active. */
    submitEnabled: boolean;
    /** The messages waiting for the reply to end, first to go first (`setQueueWhileStreaming`). */
    queued: AparteQueuedMessage[];
}

/** Detail of the public `aparte-composer-change` DOM event. */
export interface AparteComposerChangeEventDetail extends AparteChatScoped {
    state: AparteComposerState;
    composer: AparteComposer;
}

// ─────────────────────────────────────────────────────────────────────────────
// AparteComposer — root context provider
// ─────────────────────────────────────────────────────────────────────────────

/**
 * The root context for every `aparte-composer-*` primitive. It imposes no visual
 * layout — the consumer owns the structure — and holds the shared state the parts
 * read: the value, the streaming flag, pending attachments, whether a panel is up.
 *
 * It renders nothing of its own — no shadow root, no markup, no default children — so
 * an `<aparte-composer>` with nothing inside is an empty block. The parts that need
 * that state locate it with `closest('aparte-composer')`, which is why they may sit at
 * any depth and why the opt-in `.aparte-composer-shell` / `.aparte-composer-row`
 * wrappers can exist without this element knowing about them.
 * Not every part looks it up, though: `<aparte-composer-toolbar>` is purely structural
 * — it lays its children out and never resolves this element at all.
 *
 * WHAT GOES INSIDE — ordinary light-DOM children. Core has no shadow root and no
 * `<slot>`, so there is no slot name to write: drop in `<aparte-composer-input>`,
 * `<aparte-composer-send>`, `<aparte-composer-cancel>`,
 * `<aparte-composer-attachments>`, `<aparte-composer-add-attachment>`,
 * `<aparte-composer-action>`, `<aparte-composer-toolbar>`, plus whatever markup you
 * wrap them in. Order and nesting are yours. Two behaviours read the tree rather than a
 * flag, so they depend on what you put in: `focus()` forwards to the first
 * `<aparte-composer-input>` descendant, and `showPanel()` inserts the panel right after
 * it (appending to the host when there is none).
 *
 * A PANEL is neither markup you write nor a named slot: `showPanel()` takes the element,
 * stamps it `data-aparte-panel` and inserts it — inside the descendant you marked
 * `data-aparte-panel-host` if there is one, else right after the first input —
 * and `hidePanel()` removes it. One at a time
 * — a second `showPanel()` evicts the first and calls its `onEvict`. While one is up the
 * host carries `[data-panel-active]`, which hides `<aparte-composer-input>`,
 * `<aparte-composer-add-attachment>` and `<aparte-composer-toolbar>` (unless that row
 * holds the send button) and leaves the attachments strip in place.
 *
 * It is not a transport either. `submit()` trims, checks the gates (disabled, empty,
 * no model selected), dispatches `aparte-send` and clears — nothing here talks to a
 * model, so without `AparteClient` or a listener of your own a send is a dispatched
 * event and no answer. With no panel up it doubles as the stop button: while `streaming`
 * it routes to `cancel()`, which is why the `getState` example below keeps a custom send
 * button clickable rather than disabling it mid-stream. With a panel up it means "answer
 * the question" instead — it calls the panel's `onSubmit` and returns, so neither the
 * stop branch nor a send is reached.
 *
 * The streaming flag comes from WINDOW lifecycle events, filtered by target:
 * `aparte-message-start` sets it, and any of `aparte-message-done` /
 * `aparte-message-error` / `aparte-message-aborted` clears it (and evicts an open
 * panel). `AparteClient` dispatches them on the chat host, bubbling, so they reach
 * both this element's `window` listener and the host-bound readers; a host that runs
 * its own loop dispatches the same two (start, done) the same way, with
 * `detail.targetId` set to this composer's `target` — that is the whole contract,
 * documented under
 * "Make the composer follow your turn" in the bring-your-own-loop guide. On a page
 * with two chats, give the composer a `target` — or put it under a chat host that has
 * an `id` — otherwise it answers to every chat's events, and one chat's Stop resets the
 * other's composer and evicts its open panel.
 *
 * `aparte-abort` and `aparte-message-aborted` have to be declared by hand and always
 * will: they go out through `window.dispatchEvent` (they concern the whole page, not
 * this subtree), and the analyser's fallback only recognises `this.dispatchEvent`.
 *
 * @element aparte-composer
 *
 * @attr {string} placeholder - Fallback placeholder for `<aparte-composer-input>`, which
 *   reads it off this element when it carries none of its own. Changing it here reaches
 *   the inputs already on the page too.
 * @attr {boolean} disabled - Disables the composer's own controls — the input, send,
 *   add-attachment and `<aparte-composer-action>` buttons each read it. What you put in
 *   the toolbar is yours to disable.
 * @attr {string} target - The id of the `<aparte-chat>` this composer drives.
 * @attr {string} stop-label - What the Stop button says it stops — its accessible name and its
 *   tooltip — in place of the locale's `stopButton`: "Stop the sub-agents". This chat's only;
 *   remove it to go back to the locale's word. The `stopLabel` property mirrors it.
 * @attr {boolean} submit-on-enter - Enter sends and Shift+Enter breaks the line (the
 *   default); set it to the string `"false"` to swap them. Read lazily by the
 *   `submitOnEnter` getter rather than observed.
 * @attr {'chat'|'page'|'off'} type-to-focus - A key typed while no field has the caret
 *   returns to the input. `chat` (the default): only after a click or a selection in the
 *   chat, so the page around an embedded chat keeps its own keys. `page`: from anywhere in
 *   the page, for an app whose page is the chat. `off`: never. Read at every key rather
 *   than observed.
 * @attr {'off'} edit-last-key - `off` turns off ↑ in an empty field, which otherwise opens the
 *   person's last message for editing wherever the `edit` bubble action is on (Slack's key). The
 *   key counts pressed alone, with no reply being written, once nothing inside (the `/` menu)
 *   took it. Read at every key rather than observed.
 * @attr {string} stop-key - A key that stops the reply being written while the focus is in
 *   this composer, as Stop does: `stop-key="Escape"`. None by default. A key pressed with
 *   Ctrl, Alt, Meta or Shift is not it, and one that something inside took first (the `/`
 *   menu, a select, a question or an approval in the composer) and cancelled stays theirs.
 *   Read at every key rather than observed.
 * @attr {boolean} data-panel-active - Reflected BY the element while a panel (an elicitation, an
 *   approval) is mounted inside it; the shipped stylesheet keys off it. Read-only.
 * @attr {string} data-panel-mode - Reflected BY the element while a panel is active: what the send
 *   button does meanwhile (`'none'` removes it — through this attribute, not by reaching into the
 *   button). Read-only.
 * @attr {boolean} data-model-gated - Reflected BY the element when `requireModelSelection` is on and
 *   no model is selected: sending is blocked and the shipped stylesheet greys the composer. Read-only.
 *
 * @fires {CustomEvent<AparteSendEventDetail>} aparte-before-send - A message is about to be sent, with the detail `aparte-send` will carry. Cancelable: `preventDefault()` holds it, keeping the text and the files in the composer and appending nothing; `submit()` sends it later.
 * @fires {CustomEvent<AparteSendEventDetail>} aparte-send - A message was submitted: the text, its attachments and the target.
 * @fires aparte-cancel - The stop button was pressed. No detail; the two window events below carry the target.
 * @fires {CustomEvent<AparteAbortEventDetail>} aparte-abort - Dispatched on `window`: stop the run for this target.
 * @fires {CustomEvent<AparteMessageAbortedEventDetail>} aparte-message-aborted - The run for this target ended early — the user pressed Stop, or `abort()` was called. This element dispatches it on `window`; `AparteClient` also dispatches it on the chat host, so it is listenable on either.
 * @fires {CustomEvent<AparteComposerChangeEventDetail>} aparte-composer-change - Any of value / streaming / disabled / attachments / panel changed, folded into one event.
 *
 * @cssprop [--aparte-composer-control-size=var(--aparte-btn-size-md)] - Width and height of the composer's
 *   own control buttons (each is an `.aparte-btn--icon`, so it needs the opt-in
 *   `.aparte-composer-row` wrapper, which is what carries the size down) and the
 *   minimum height of the input's editor, which needs no wrapper. One knob for the
 *   whole control set, so buttons stay aligned with a single line of text and anchored
 *   to the bottom once the input grows. It reaches the buttons by declaration, not by
 *   out-specifying them, so a panel mounted in the row keeps its own content's sizing.
 * @cssprop [--aparte-input-bg=var(--aparte-surface-1)] - Background of the opt-in
 *   `.aparte-composer-shell` wrapper.
 * @cssprop [--aparte-input-border=var(--aparte-border)] - Border colour of that shell.
 *   Its `:focus-within` colour is `--aparte-primary`, a global token rather than a
 *   composer one.
 * @cssprop [--aparte-radius-input=var(--aparte-radius-xl)] - Corner radius of the shell,
 *   and of the dashed outline drawn while files are dragged over the composer.
 * @cssprop [--aparte-message-max-width=800px] - Max width of the shell, which is
 *   `margin: 0 auto` at this width — the same width `.aparte-message` uses, so the
 *   composer keeps the transcript's column. Set on THIS element it moves the shell only:
 *   custom properties inherit downward and the transcript is a sibling subtree, so set
 *   it on a shared ancestor (the chat host, `:root`) to move both.
 * @cssprop [--aparte-viewport-padding=var(--aparte-space-8)] - Inline gutter between this element and the
 *   chat's edge — the same token the transcript reads, so the shell keeps
 *   `.aparte-message`'s column BELOW the max-width above as well as above it, where the
 *   two would otherwise diverge by the transcript's whole inset. Only the inline halves
 *   are read here: the block axis is spaced by the viewport above and
 *   `--aparte-chat-bottom-gap` below. A container narrower than 520px tightens the
 *   transcript's copy of this token but not the composer's — a container query cannot
 *   reach this element, which is its own container root.
 *
 * @example
 * <!-- It renders nothing of its own — no shadow root, no default children — so this
 *      markup IS the component. The shell draws the border; the row keeps the controls
 *      on the bottom edge of the text as it grows. Both are opt-in classes: drop them
 *      and the parts still work, they just sit wherever your own layout puts them. -->
 * <aparte-composer placeholder="Ask anything…">
 *   <div class="aparte-composer-shell">
 *     <div class="aparte-composer-row">
 *       <aparte-composer-input></aparte-composer-input>
 *       <aparte-composer-send></aparte-composer-send>
 *     </div>
 *   </div>
 * </aparte-composer>
 */
export class AparteComposer extends HTMLElement {
    private _value = '';
    private _streaming = false;
    private _attachments: File[] = [];
    private _listeners = new Map<string, Set<(payload: unknown) => void>>();
    private _panelActive = false;
    /** What the send button means while a panel is up — see `showPanel`. */
    private _panelMode: AparteComposerPanelMode = 'submit';
    private _panelSubmitEnabled = false;
    private _panelOnSubmit: (() => void) | null = null;
    /**
     * Who owns the one panel slot, and how to tell them they lost it.
     *
     * There is exactly one slot and `showPanel` empties it unconditionally, so every
     * path that closes a panel whose owner is still awaiting an answer — a second
     * `showPanel`, `hidePanel` without the owner's token, `_handleMessageDone` (which
     * fires on EVERY turn end) — must tell the owner. An owner that is not told keeps
     * its request pending, and every later request is short-circuited behind it.
     */
    private _panelToken: symbol | null = null;
    private _panelOnEvict: (() => void) | null = null;

    // Internal bus events that represent an observable STATE change — these are
    // mirrored to the public `aparte-composer-change` DOM event. `submit`/`cancel`
    // are actions, not state, and are covered by `aparte-send`/`aparte-cancel`.
    private static readonly _STATE_EVENTS: ReadonlySet<AparteComposerEventType> = new Set([
        'value-change', 'streaming-change', 'disabled-change', 'attachments-change', 'panel-change',
        'queue-change',
    ]);

    /** The messages written during a reply, waiting for it to end — see {@link queue}. */
    private get _queue(): ChatQueue {
        // The chat's: a framework that draws the composer again during a reply loses nothing of
        // what waits. A composer of no chat keeps its own.
        const queue = chatStoreNear(this)?.queue ?? (this._ownQueue ??= new ChatQueue());
        if (queue !== this._followed) {
            this._unfollow?.();
            this._followed = queue;
            this._unfollow = queue.subscribe(() => this._queueChanged());
        }
        return queue;
    }
    /**
     * @internal The chat this composer is in may have changed, or shows another conversation: what waits
     * there is drawn here, whoever wrote it, and what waited before is not.
     */
    _followChat(): void {
        this._catchUp();
        if (this._queue.items.length > 0 || this.querySelector(':scope .aparte-composer-queue')) this._queueChanged();
    }
    /**
     * Read what this chat is doing. A composer out of the page hears neither the start of a reply nor its
     * end, and one drawn again during a reply was not there for the start: the chat's own state says both.
     * A loop of the app's own writes in no store, and is only ever heard.
     */
    private _catchUp(): void {
        const store = chatStoreNear(this);
        if (!store) return;
        const id = store.busy ? store.streamingId : null;
        if (!this._streaming) {
            if (id !== null) this._turnStarted(id);
            return;
        }
        const reply = this._streamingMessageId === null ? undefined : store.getMessage(this._streamingMessageId);
        // The app's own loop: nothing says that it works, but its message, once it is over, says that.
        if (!this._turnIn && (!reply || reply.isStreaming || !isTerminalStatus(reply.status))) return;
        // Another conversation opened meanwhile: what waits for the one before stays with it.
        const elsewhere = this._turnIn !== null && this._turnIn !== store;
        if (!elsewhere && store.busy) {
            // Another reply, started while nobody heard: its end is the one to wait for.
            if (id !== null && id !== this._streamingMessageId && !reply?.isStreaming) this._turnStarted(id);
            return;
        }
        this._turnEnded(elsewhere ? 'elsewhere' : reply?.status === 'completed' && !reply.interrupted ? 'well' : 'cut');
        if (id !== null) this._turnStarted(id);
    }
    /** Where the reply it follows is written; `null` for a loop of the app's own. */
    private _turnIn: ChatStore | null = null;
    private _ownQueue: ChatQueue | null = null;
    private _followed: ChatQueue | null = null;
    private _unfollow: (() => void) | null = null;
    // Window event bindings
    private _onMessageStart = this._handleMessageStart.bind(this);
    private _onMessageDone = this._handleMessageDone.bind(this);

    /** Config governing THIS composer (nearest instance boundary, else global). */
    /**
     * Resolved LIVE, not cached at connect.
     *
     * A wrapper runs `AparteChatHost.bind()` — which calls `attachConfig` — from its
     * POST-mount hook, so this element connects BEFORE the boundary exists. Caching
     * would latch the global config forever: an instance `config` carrying an RTL
     * locale would flip the transcript and not the composer, and the
     * `requireModelSelection` gate would be read off the wrong object.
     * `aparte-chat-bubble` resolves live too, and its JSDoc names this race.
     */
    private get _cfg(): AparteConfig {
        return resolveConfig(this);
    }
    /** Only OUR config: a change on another chat's instance must not touch us. */
    private _onConfigChangeEvent = (e: Event): void => {
        const detail = (e as CustomEvent).detail as { config?: unknown } | undefined;
        if (detail?.config && detail.config !== this._cfg) return;
        this._onConfigChange();
    };
    /** True while `requireModelSelection` is on AND no model is selected — blocks send. */
    private _modelGated = false;
    private _onConfigChange = (): void => {
        this._evaluateModelGate();
        this._applyDirection();
        if (this._waiting.size > 0) this._drawQueue(); // in another language
    };
    /** Another conversation opened: the AI may answer there and not here (`setAutoReply`). */
    private _onConversationLoaded = (e: Event): void => {
        if (this._isForThisComposer(e)) this._evaluateModelGate();
    };

    /**
     * Mirror `locale.direction` onto ourselves, so everything inside — input, buttons,
     * the toolbar row and whatever the consumer put in it — inherits it.
     *
     * Without it an RTL locale flips the conversation and leaves the composer
     * left-to-right. It is also what makes the toolbar's placement idiom real:
     * `margin-inline-start: auto` in a subtree that inherits no direction is just
     * `margin-left`.
     *
     * One attribute on the host rather than a stamp per child: inheritance is the
     * mechanism, so nothing needs to know about the consumer's markup.
     */
    private _applyDirection(): void {
        const direction = (this._cfg ?? resolveConfig(this)).getLocale().direction;
        if (direction) this.setAttribute('dir', direction);
        else this.removeAttribute('dir');
    }

    static get observedAttributes(): string[] {
        return ['placeholder', 'disabled', 'target', 'stop-label'];
    }

    /** Stops the document listeners of `type-to-focus`; null while disconnected. */
    private _offTypeToFocus: (() => void) | null = null;

    connectedCallback(): void {
        window.addEventListener('aparte-message-start', this._onMessageStart);
        window.addEventListener('aparte-message-done', this._onMessageDone);
        window.addEventListener('aparte-message-error', this._onMessageDone);
        window.addEventListener('aparte-message-aborted', this._onMessageDone);
        // Model-selection gate (opt-in via aparteGlobalConfig.setRequireModelSelection).
        // A window listener rather than `_cfg.subscribe(...)`: subscribing binds to
        // whichever config was resolvable AT CONNECT, which is the bug above wearing
        // a different hat. `_notify()` dispatches `aparte-config-change` with
        // `detail.config`, so the same information arrives without the early binding
        // — and the filter below compares against the LIVE config.
        window.addEventListener('aparte-config-change', this._onConfigChangeEvent);
        window.addEventListener('aparte-conversation-loaded', this._onConversationLoaded);
        // After the current parse: the other chats of the page may be mounted later in
        // the same document, and the question is only worth asking once they are.
        queueMicrotask(() => {
            this._warnIfUnattached();
            if (this.isConnected) this._followChat();
        });
        this._evaluateModelGate();
        this._applyDirection();
        this._offTypeToFocus?.();
        this._offTypeToFocus = installTypeToFocus(this);
        this.addEventListener('keydown', this._onStopKey);
    }

    /**
     * `stop-key`. Bubble phase, on this element: what of aparté's sits inside and takes the
     * key (the `/` menu, a select, a panel's options) has run by then, and said so by
     * cancelling it. Element listeners above (a launcher closing its card) run after, and read
     * this cancel the same way, so the first Escape stops the reply and the next one closes.
     */
    private readonly _onStopKey = (event: KeyboardEvent): void => {
        const key = this.getAttribute('stop-key');
        if (!key || event.key !== key || !this._streaming || this._panelActive) return;
        if (event.defaultPrevented || event.isComposing || event.keyCode === 229) return;
        if (event.ctrlKey || event.altKey || event.metaKey || event.shiftKey) return;
        event.preventDefault();
        this.cancel();
    };

    disconnectedCallback(): void {
        window.removeEventListener('aparte-message-start', this._onMessageStart);
        window.removeEventListener('aparte-message-done', this._onMessageDone);
        window.removeEventListener('aparte-message-error', this._onMessageDone);
        window.removeEventListener('aparte-message-aborted', this._onMessageDone);
        window.removeEventListener('aparte-config-change', this._onConfigChangeEvent);
        window.removeEventListener('aparte-conversation-loaded', this._onConversationLoaded);
        this._listeners.clear();
        this._unfollow?.();
        this._unfollow = null;
        this._followed = null;
        this._offTypeToFocus?.();
        this._offTypeToFocus = null;
        this.removeEventListener('keydown', this._onStopKey);
        releaseRoles(this);
    }

    attributeChangedCallback(name: string, _old: string | null, value: string | null): void {
        if (_old === value) return; // the same string is no news: a wrapper re-applying its props writes it again
        if (name === 'disabled') {
            this._emit('disabled-change', { disabled: value !== null });
        }
        if (name === 'stop-label') {
            this._emit('stop-label-change', { stopLabel: this.stopLabel });
        }
        if (name === 'placeholder') {
            // Pushed, not merely readable: the input reads this element's placeholder
            // when it renders, and nothing else re-read it, so a placeholder bound to a
            // translated string went stale on the first language switch after mount.
            for (const input of this.querySelectorAll('aparte-composer-input')) {
                (input as { syncPlaceholder?: () => void }).syncPlaceholder?.();
            }
        }
    }

    // ── Public API ─────────────────────────────────────────────────────────

    get value(): string { return this._value; }
    get streaming(): boolean { return this._streaming; }
    get disabled(): boolean { return this.hasAttribute('disabled'); }
    /**
     * The attribute is the state, so the property writes it. It has to exist: React 19
     * and Svelte assign the PROPERTY whenever the element has one of that name, and a
     * getter alone would make `<aparte-composer disabled="">` — a spelling the wrappers
     * type as valid — throw and take the render down. `presenceOn` because `''` is what
     * those templates hand a presence property.
     */
    set disabled(value: boolean) { this.toggleAttribute('disabled', presenceOn(value)); }
    /**
     * When false, Shift+Enter submits and a bare Enter inserts a newline —
     * the inverse of the default. Driven by the `submit-on-enter` attribute, and it
     * holds in a panel's one-line fields as it does in the editor.
     */
    get submitOnEnter(): boolean { return this.getAttribute('submit-on-enter') !== 'false'; }
    get attachments(): File[] { return this._attachments; }
    get placeholder(): string { return this.getAttribute('placeholder') ?? ''; }
    /** Writes the attribute the inputs read (see `disabled` for why the setter exists). */
    set placeholder(value: string) {
        if (value === null || value === undefined) this.removeAttribute('placeholder');
        else this.setAttribute('placeholder', String(value));
    }
    get targetId(): string | null { return this.getAttribute('target'); }

    /**
     * Snapshot of the composer's observable state. Pair with the
     * `aparte-composer-change` DOM event to drive a custom send button or footer
     * control that lives outside the composer package:
     *
     * @example
     * // A custom send button. Keep it CLICKABLE while streaming — submit()
     * // routes to cancel() when a response is in flight, so one button is
     * // Send/Stop. Disabling it on `streaming` would make "stop" unreachable.
     * composer.addEventListener('aparte-composer-change', (e) => {
     *   const { streaming, disabled, value, attachments } = e.detail.state;
     *   myButton.textContent = streaming ? 'Stop' : 'Send';
     *   myButton.disabled = disabled || (!streaming && !value.trim() && attachments.length === 0);
     * });
     * myButton.addEventListener('click', () => composer.submit()); // send or stop
     */
    getState(): AparteComposerState {
        return {
            value: this._value,
            streaming: this._streaming,
            disabled: this.disabled,
            attachments: [...this._attachments],
            panelActive: this._panelActive,
            submitEnabled: this._panelSubmitEnabled,
            queued: this.queued,
        };
    }

    /**
     * What the Stop button says it stops: its accessible name and its tooltip, in place of the
     * locale's `stopButton`. For an app that knows what a stop would interrupt — "Stop the
     * sub-agents", "Stop the download". `null` (the default) is the locale's word. The
     * `stop-label` attribute is the state and this property writes it, so a framework binding
     * and a script reach the same thing; set it back to `null` when the run it named is over.
     * This chat's composer only, where `extendLocale({ stopButton })` would rename every chat
     * sharing the config.
     */
    get stopLabel(): string | null {
        const label = this.getAttribute('stop-label');
        return label?.trim() ? label : null;
    }

    set stopLabel(label: string | null) {
        if (label?.trim()) this.setAttribute('stop-label', label);
        else this.removeAttribute('stop-label');
    }

    /** The messages waiting for the reply to end, first to go first. A copy. */
    get queued(): AparteQueuedMessage[] {
        return this._queue.items.map(({ id: _id, ...message }) => message);
    }

    /**
     * Whether Enter in the field queues the draft while a reply streams: the config's
     * `setQueueWhileStreaming`.
     */
    get queueWhileStreaming(): boolean {
        return this._cfg.getQueueWhileStreaming();
    }

    /**
     * Put the draft in the queue while a reply streams; it is sent when the reply ends well
     * (`aparte-message-done`), after the ones queued before it. With no reply in flight this
     * is a send. What Enter does with `setQueueWhileStreaming(true)`; call it from a button of
     * your own to queue whatever the setting.
     */
    queue(): void {
        if (this._panelActive) return;
        if (!this._streaming) {
            this.submit();
            return;
        }
        const content = this._value.trim();
        if (!content && this._attachments.length === 0) return;
        if (this.disabled) return;
        const tokens = this.querySelector<AparteComposerInput>('aparte-composer-input')?.getTokens?.();
        this._queue.push({
            content,
            ...(this._attachments.length > 0 ? { files: [...this._attachments] } : {}),
            ...(tokens?.length ? { tokens } : {}),
        });
        this.setValue('');
        this.clearAttachments();
    }

    /**
     * Set the composer's value — both what a send will submit and what the editor
     * shows. `<aparte-composer-input>` writes through any value it does not already
     * hold, so this prefills the visible field (a template button, a restored draft)
     * as readily as it stages text for an immediate `submit()`.
     */
    setValue(value: string): void {
        this._value = value;
        this._emit('value-change', { value });
    }

    /** Append files to the pending attachments and notify. Does not de-duplicate. */
    addAttachments(files: FileList | File[]): void {
        this._attachments = [...this._attachments, ...Array.from(files)];
        this._emit('attachments-change', { attachments: this._attachments });
    }

    /**
     * Show how an attachment's upload is going, for an app that uploads as soon as a file
     * is picked. While one is `uploading`, nothing is sent. `null` clears it.
     */
    setAttachmentState(file: File, state: AparteAttachmentState | null): void {
        if (state) this._attachmentStates.set(file, state);
        else this._attachmentStates.delete(file);
        this._syncUploading();
        this.querySelector<AparteComposerAttachments>('aparte-composer-attachments')?.showState(file, state);
    }

    /** The state {@link setAttachmentState} last gave this file. */
    getAttachmentState(file: File): AparteAttachmentState | undefined {
        return this._attachmentStates.get(file);
    }

    private readonly _attachmentStates = new WeakMap<File, AparteAttachmentState>();

    private get _uploading(): boolean {
        return this._attachments.some((file) => this._attachmentStates.get(file)?.status === 'uploading');
    }

    /** Reflected for the shipped CSS, the way the model gate is. */
    private _syncUploading(): void {
        this.toggleAttribute('data-uploading', this._uploading);
    }

    /**
     * Drop one pending attachment and notify. Matched by IDENTITY — pass the same
     * `File` object the composer handed you, not an equal one; two picks of the same
     * file on disk are two distinct objects.
     */
    removeAttachment(file: File): void {
        this._attachments = this._attachments.filter(f => f !== file);
        this._syncUploading();
        this._emit('attachments-change', { attachments: this._attachments });
    }

    /** Drop every pending attachment and notify. */
    clearAttachments(): void {
        this._attachments = [];
        this._syncUploading();
        this._emit('attachments-change', { attachments: [] });
    }

    /**
     * Inject a panel into the composer. The send button calls `onSubmit` when clicked.
     *
     * While a panel is up, the composer is answering a QUESTION, not composing a
     * message — so the affordances that lead nowhere go away with the text input:
     * the attachment picker above all, which would otherwise stay clickable while the
     * user is being asked something. An affordance nothing can honour is not rendered.
     *
     * What STAYS, deliberately: the attachments strip, because pending attachments
     * are the user's state and not an action to offer — hiding them would look like
     * losing them; and the toolbar, because switching model still does something.
     *
     * The send button is the part the PANEL decides, through `mode`. `'submit'`
     * keeps it; `'none'` says this panel has no act for it and it is not drawn. `'none'`
     * is what a panel whose options settle on the first click needs — a single-choice
     * question, an approval. Flip between them at any time with
     * {@link setPanelSubmitEnabled}, which is how a panel that grows an act (an
     * "Other…" field, a written instruction) turns the button back on.
     *
     * The mode is declared with an attribute + CSS rather than inline `style.display`
     * on a child: an attribute is themeable, is visible to a consumer's own rules, and
     * does not clobber a `display` the consumer set.
     *
     * Returns the TOKEN for this panel. Pass it back to `hidePanel` so a presenter
     * that has already lost the slot cannot close the panel that replaced it, and
     * supply `onEvict` to be told when that happens — an owner that is not told is an
     * owner whose promise nobody can settle.
     */
    showPanel(
        panel: HTMLElement,
        options?: {
            submitEnabled?: boolean;
            onSubmit?: () => void;
            /**
             * What the send button means for this panel — `'none'` if it has no act
             * for it, in which case the button is not drawn. See
             * {@link AparteComposerPanelMode}.
             */
            mode?: AparteComposerPanelMode;
            /** Called when something other than this owner closes the panel. */
            onEvict?: () => void;
        },
    ): symbol {
        // Evict rather than hide: the previous owner is awaiting an answer it will
        // never get, and it is the only thing that can settle its own promise.
        this._evictPanel();
        // Where it goes, in order: the element the author marked as the panel's host,
        // else right after the first input, else the end of the composer. The marker
        // exists because "after the input" is a position, and a layout with the input
        // in a row and the panel meant for a block of its own had no way to say so.
        const host = this.querySelector('[data-aparte-panel-host]') as HTMLElement | null;
        const inputEl = this.querySelector('aparte-composer-input') as HTMLElement | null;
        this.setAttribute('data-panel-active', '');
        panel.dataset['apartePanel'] = 'true';
        panel.addEventListener('keydown', this._onPanelKeydown);
        if (host) {
            host.appendChild(panel);
        } else if (inputEl) {
            inputEl.insertAdjacentElement('afterend', panel);
        } else {
            this.appendChild(panel);
        }
        this._panelActive = true;
        this._panelSubmitEnabled = options?.submitEnabled ?? false;
        this._panelMode = options?.mode ?? 'submit';
        this._reflectPanelMode();
        this._panelOnSubmit = options?.onSubmit ?? null;
        this._panelOnEvict = options?.onEvict ?? null;
        const token = Symbol('aparte-composer-panel');
        this._panelToken = token;
        this._emit('panel-change', { active: true, submitEnabled: this._panelSubmitEnabled, mode: this._panelMode });
        return token;
    }

    /**
     * Remove the panel, tell its owner, and restore the composer's own controls.
     *
     * With a `token`, this closes the panel only if that token still owns the slot —
     * so a presenter settling late cannot tear down the panel that replaced it. With
     * no token it closes whatever is there, which is what a consumer driving the
     * composer directly means.
     *
     * The two forms differ on purpose, and the difference is who already knows:
     *
     * - **With a matching token** the OWNER is closing its own panel, which is what
     *   `<aparte-elicitation>`'s `close()` does right after it resolves. It must NOT be
     *   notified — telling it "you were evicted" for a request it just settled would
     *   fire `onEvict` against a finished promise.
     * - **With no token** somebody else is closing a panel they do not own, so the owner
     *   cannot know and has to be told. That includes the presenter's own defensive
     *   `hidePanel(undefined)` when it settles before `showPanel` ran: whatever is open
     *   then belongs to another request, and that request must not orphan.
     */
    hidePanel(token?: symbol): void {
        if (token !== undefined) {
            if (token !== this._panelToken) return;
            this._teardownPanel();
            return;
        }
        this._evictPanel();
    }

    /**
     * Enter in a panel's one-line field presses the send button, as it does in the editor.
     *
     * The panel takes the editor's place and the editor was the only thing listening, so
     * what a person wrote in a panel went out by mouse alone: Enter added a line to an
     * approval's instruction and did nothing in a question's text box. It lives here, once,
     * because the button is the composer's and so is `submit-on-enter`; `submit()` then
     * applies the panel's own gates (no act for the button, nothing written, put aside).
     * The key is cancelled even when nothing can be sent, as the editor does, so an empty
     * field does not fill with blank lines.
     *
     * Same IME guard as the editor: that Enter confirms a candidate. `defaultPrevented`
     * leaves the key to a field that used it, a combobox picking its highlighted row.
     */
    private _onPanelKeydown = (e: KeyboardEvent): void => {
        if (e.key !== 'Enter' || e.isComposing || e.keyCode === 229 || e.defaultPrevented) return;
        if (!isOneLineField(e)) return;
        const submits = this.submitOnEnter ? !e.shiftKey : e.shiftKey;
        if (!submits) return;
        e.preventDefault();
        this.submit();
    };

    /** Close the panel AND tell its owner, so a pending request never orphans. */
    private _evictPanel(): void {
        const onEvict = this._panelOnEvict;
        // State first, callback second: the owner's settle path calls `hidePanel` with
        // its own token, which must find the slot already empty rather than recurse.
        this._teardownPanel();
        onEvict?.();
    }

    private _teardownPanel(): void {
        /*
         * Read BEFORE the panel is removed. Removing the focused element drops the
         * focus to `<body>`, after which "was the reader in here?" has no answer —
         * the same reasoning `aparte-elicitation`'s `close()` already records for its
         * own restoration.
         *
         * And it has to be asked at all: the teardown ended on an unconditional
         * `this.focus()`, so every close pulled the caret into the composer's editor.
         * A turn ending closes any open panel, and a turn ends because the model
         * finished, not because the reader did anything — so a reader who had moved to
         * another chat's field, a search box or a link was yanked back mid-keystroke.
         * The panel may hand back the focus it took; it may not take focus it never had.
         */
        const hadFocus = this.contains(activeElementIn(this));
        const existing = this.querySelector('[data-aparte-panel]') as HTMLElement | null;
        if (existing) existing.remove();
        this.removeAttribute('data-panel-active');
        this._panelActive = false;
        this._panelSubmitEnabled = false;
        this._panelMode = 'submit';
        this._reflectPanelMode();
        this._panelOnSubmit = null;
        this._panelOnEvict = null;
        this._panelToken = null;
        this._emit('panel-change', { active: false, submitEnabled: false, mode: 'submit' });
        if (hadFocus) this.focus();
    }

    /**
     * Update the send button's state while a panel is active.
     *
     * `mode` moves with it because both can change on the same event — opening the
     * "Other…" field of a panel whose options settle on the click gives the button
     * an act it did not have — and two separate calls would flash a wrong state
     * between them.
     */
    setPanelSubmitEnabled(enabled: boolean, mode?: AparteComposerPanelMode): void {
        if (!this._panelActive) return;
        this._panelSubmitEnabled = enabled;
        if (mode) this._panelMode = mode;
        this._reflectPanelMode();
        this._emit('panel-change', { active: true, submitEnabled: enabled, mode: this._panelMode });
    }

    /**
     * Publish the panel mode as an attribute, so CSS can act on it.
     *
     * The same reasoning `data-panel-active` is set for: an attribute is themeable, is
     * visible to a consumer's own rules, and does not clobber what the consumer set. It
     * is what lets `'none'` remove the send button without this component reaching
     * into it.
     */
    private _reflectPanelMode(): void {
        if (this._panelActive) this.setAttribute('data-panel-mode', this._panelMode);
        else this.removeAttribute('data-panel-mode');
    }

    get panelActive(): boolean { return this._panelActive; }

    /**
     * Recompute the model gate from the resolved config. When
     * `requireModelSelection` is on and no model is selected, block sending and
     * reflect `data-model-gated` so the shipped CSS greys the composer. Re-runs on
     * every config change (e.g. the model selector's auto-select firing).
     */
    private _evaluateModelGate(): void {
        // With the AI off for this conversation (`setAutoReply(false)`) no model reads the
        // message: there is nothing to wait for.
        const gated = this._cfg.getRequireModelSelection() && !this._cfg.hasSelectedModel() && this._aiAnswers();
        if (gated === this._modelGated) return;
        this._modelGated = gated;
        this.toggleAttribute('data-model-gated', gated);
    }

    /** Submit the current value. Called by aparte-composer-send or programmatically. */
    submit(): void {
        if (this._panelActive) {
            // `'none'` is authoritative over `submitEnabled`, and deliberately so: the
            // two are set by the same caller and can disagree, and the mode is the one
            // that says whether an act exists at all. Reached by Enter inside the panel
            // and by a consumer calling `submit()` directly — the button itself is not
            // drawn in this mode.
            if (this._panelMode !== 'none' && this._panelSubmitEnabled) this._panelOnSubmit?.();
            return;
        }
        if (this._streaming) {
            this.cancel();
            return;
        }
        const value = this._value.trim();
        if (!value && this._attachments.length === 0) return;
        if (this.disabled) return;
        if (this._modelGated) return; // no model selected yet (require-model gate)
        if (this._uploading) return; // a file is still on its way

        const tokens = this.querySelector<AparteComposerInput>('aparte-composer-input')?.getTokens?.();
        const sent = this._send({
            content: value,
            ...(this._attachments.length > 0 ? { files: [...this._attachments] } : {}),
            ...(tokens?.length ? { tokens } : {}),
        });
        if (!sent) return;

        // Clear after send
        this.setValue('');
        this.clearAttachments();
    }

    /**
     * Send one message: `aparte-before-send`, then — unless a listener held it — `aparte-send`.
     * Returns whether it went. The one path for a message typed and for one that waited in the
     * queue, so a hold applies to both.
     */
    private _send(message: AparteQueuedMessage): boolean {
        const detail: AparteSendEventDetail = {
            content: message.content,
            timestamp: Date.now(),
            /*
             * `_ownTargetId()`, not the bare attribute — the same resolution `cancel()`
             * uses, and for the same reason. The wrappers all set `target`, so this is
             * byte-identical there; in RAW core nothing writes it, so every send carried
             * `targetId: undefined` and a page with two hand-written chats delivered the
             * reply to whichever one the host resolved first.
             */
            targetId: this._ownTargetId(),
            files: message.files?.length ? [...message.files] : undefined,
            ...(message.tokens?.length ? { tokens: message.tokens } : {}),
        };

        /*
         * Held: the draft stays as it is and nothing is appended. A cancel on `aparte-send`
         * itself would come too late — the conversation controller appends the message in
         * the capture phase on the chat, before any listener an app can place — so the
         * question is asked by an event of its own, sent first (the platform's `beforeinput`).
         */
        if (!dispatchChatEvent(this, 'aparte-before-send', detail, { cancelable: true })) return false;

        this._emit('submit', { value: message.content, attachments: message.files ?? [] });
        this.dispatchEvent(new CustomEvent<AparteSendEventDetail>('aparte-send', {
            bubbles: true,
            composed: true,
            detail,
        }));
        return true;
    }

    /**
     * The reply ended well: send the first queued message. After the event that said so has
     * reached every listener (the client is still closing that turn while it runs), and only
     * if no other reply started meanwhile — it then waits for that one.
     */
    private _sendNextQueued(): void {
        if (this._streaming || !this.isConnected) return;
        // One composer of a chat sends what waits in it, if it has two. One of a chat inside is not its.
        const chat = chatBoundaryOf(this);
        const first = [...(chat?.querySelectorAll('aparte-composer') ?? [])].find((one) => chatBoundaryOf(one) === chat);
        if (first && first !== this) return;
        const next = this._queue.next();
        if (!next) return;
        if (this.disabled || this._modelGated || !this._send(next)) {
            this._backToField([next]);
            return;
        }
        // With the AI off no reply ends to send the next one: it goes now, in order.
        if (!this._aiAnswers()) this._sendNextQueued();
    }

    /** Whether the AI answers in the conversation open in this composer's chat (see `setAutoReply`). */
    private _aiAnswers(): boolean {
        return this._cfg.getAutoReply(openConversationOf(this) ?? undefined);
    }

    /** The field that went a moment ago, for the one drawn in its place. */
    private _lastField: AparteComposerInput | null = null;

    /** @internal A field went, and no other is here yet: kept for the length of this step. */
    _fieldLeft(field: AparteComposerInput): void {
        this._lastField = field;
        queueMicrotask(() => { this._lastField = null; });
    }

    /** @internal The field that went in this same step, once. */
    _fieldBefore(): AparteComposerInput | null {
        const field = this._lastField;
        this._lastField = null;
        return field;
    }

    /** @internal Empty the queue and hand over what waited in it: its reply was cut, or its conversation is left. */
    _takeQueue(): AparteQueuedMessage[] {
        return this._queue.take();
    }

    /**
     * @internal Put queued messages back into the field, before what is being written there: after a
     * Stop or an error, when one is held, or when the conversation they were written in is opened
     * again. Nothing is sent behind the person's back, and nothing is lost.
     */
    _backToField(messages: AparteQueuedMessage[]): void {
        if (messages.length === 0) return;
        const text = [...messages.map((m) => m.content), this._value.trim()].filter(Boolean).join('\n\n');
        this.setValue(text);
        const files = messages.flatMap((m) => m.files ?? []);
        if (files.length > 0) this.addAttachments(files);
    }

    /** The queue changed: say so, and redraw the list over the field. */
    private _queueChanged(): void {
        this._emit('queue-change', { queued: this.queued });
        this._drawQueue();
    }

    /**
     * The queued messages, drawn above the field's row (or first in the composer when it has
     * none): one line each, with a button that takes it back into the field and one that
     * removes it. Hidden while the queue is empty. Drawn by the composer, like a panel, so a
     * framework's own composition needs no part for it.
     */
    private _drawQueue(): void {
        let strip = this.querySelector<HTMLElement>(':scope .aparte-composer-queue');
        if (!strip) {
            if (this._queue.items.length === 0) return;
            strip = document.createElement('div');
            strip.className = 'aparte-composer-queue';
            strip.setAttribute('role', 'group');
            // Over the text: the field itself when it stands over its row, else the row it is in.
            const row = this.querySelector('.aparte-composer-row');
            const field = this.querySelector('aparte-composer-input');
            const top = field && row && field.parentElement === row.parentElement ? field : row;
            if (top?.parentElement) top.parentElement.insertBefore(strip, top);
            else this.prepend(strip);
        }
        const cfg = this._cfg;
        const label = cfg.t('queueLabel') || 'Sent when the reply ends';
        strip.setAttribute('aria-label', label);
        strip.hidden = this._queue.items.length === 0;
        let [head, list] = strip.children as unknown as HTMLElement[];
        if (!head || !list || this._waiting.size === 0) {
            head = document.createElement('div');
            head.className = 'aparte-composer-queue__label';
            list = document.createElement('ul');
            list.className = 'aparte-composer-queue__list';
            strip.replaceChildren(head, list);
        }
        head.textContent = label;
        const items = this._queue.items;
        prune(this._waiting, items.map(({ id }) => id), ({ line, actions }) => { actions.destroy(); line.remove(); });
        for (const message of items) {
            const said = message.content || (message.files ?? []).map((f) => f.name).join(', ');
            const ask = {
                label: said, onAct: (act: string) => this._onQueueAct(act, message.id),
                items: [{ id: 'edit', label: cfg.t('queueEdit') || 'Edit', icon: 'edit' }, { id: 'trash', label: cfg.t('queueRemove') || 'Remove', icon: 'trash' }],
            };
            const one = this._waiting.get(message.id);
            if (one) {
                one.line.firstElementChild!.textContent = said;
                one.actions.update(ask);
                continue;
            }
            const line = document.createElement('li');
            line.className = 'aparte-composer-queue__item';
            const text = document.createElement('span');
            text.className = 'aparte-composer-queue__text';
            text.textContent = said;
            const box = document.createElement('div');
            box.className = 'aparte-composer-queue__actions';
            line.append(text, box);
            list.append(line); // then the ask: a kit draws where the box is
            this._waiting.set(message.id, { line, actions: mountActions(box, ask, { owner: this }) });
        }
        order(list, items.map(({ id }) => this._waiting.get(id)!.line));
    }

    /** The line of each message that waits, kept from one drawing to the next: the focus stays on it. Its message names its two buttons. */
    private readonly _waiting = new Map<string, { line: HTMLElement; actions: RoleHandle<'actions'> }>();

    private _onQueueAct(act: string, id: string): void {
        const ids = this._queue.items.map((one) => one.id);
        const at = ids.indexOf(id);
        // Removed from the keyboard, one gives the focus to the next. The last one of all, to the field.
        const next = this._waiting.get(ids[at + 1] ?? ids[at - 1] ?? '');
        if (act === 'trash' && this._waiting.get(id)?.line.contains(activeElementIn(this))) next?.actions.focus('trash');
        const [message] = this._queue.take(id);
        if (act !== 'edit' || !message) return;
        this._backToField([message]);
        this.focus();
    }

    /** Cancel the current streaming response. */
    cancel(): void {
        this._emit('cancel', {});
        // Public, element-scoped signal — symmetric with `aparte-send` on submit,
        // for consumers that want to observe cancel on the composer itself.
        this.dispatchEvent(new CustomEvent('aparte-cancel', { bubbles: true, composed: true }));
        // aparte-abort → tells AparteClient to actually stop the stream
        // aparte-message-aborted → resets the composer's own streaming state
        // Scope the abort to this composer's host so cancelling one chat doesn't
        // abort every scoped client / reset every composer on the page.
        /*
         * `_ownTargetId()`, not the bare attribute.
         *
         * The receive side got this fix and the SEND side did not, which left the whole
         * scoping inert in raw core: nothing writes the `target` attribute in the
         * hand-written markup the quick start shows, so this detail carried
         * `targetId: undefined` — and `_isForThisComposer` treats a missing id as "for
         * everyone". So Stop in chat A still tore down chat B's open panel, which is
         * exactly the failure `_ownTargetId`'s own docblock describes as fixed.
         *
         * Both sides now resolve the same way: the attribute if the wrapper set one,
         * otherwise the id of the chat host above us.
         */
        const abortDetail = { targetId: this._ownTargetId() };
        window.dispatchEvent(new CustomEvent('aparte-abort', { bubbles: false, detail: abortDetail }));
        window.dispatchEvent(new CustomEvent('aparte-message-aborted', { bubbles: false, detail: abortDetail }));
    }

    /**
     * Reset the composer to its initial state.
     * Clears value, attachments, and hides any active panel.
     * Call this when switching conversations.
     */
    reset(): void {
        this.setValue('');
        this.clearAttachments();
        if (this._panelActive) this._evictPanel();
    }

    /** Focus the input primitive inside this composer. */
    override focus(): void {
        const input = this.querySelector('aparte-composer-input') as HTMLElement | null;
        input?.focus();
    }

    // ── Internal pub/sub ────────────────────────────────────────────────────

    /** @internal The composer parts' own bus. From outside, listen for `aparte-composer-change`. */
    _emit<K extends AparteComposerEventType>(event: K, payload: AparteComposerEventMap[K]): void {
        this._listeners.get(event)?.forEach(cb => cb(payload));
        // Mirror state changes to a public DOM event so elements outside the
        // composer package can observe them without the private bus.
        if (AparteComposer._STATE_EVENTS.has(event)) {
            dispatchChatEvent<AparteComposerChangeEventDetail>(this, 'aparte-composer-change', { state: this.getState(), composer: this });
        }
    }

    /** @internal The composer parts' own bus. From outside, listen for `aparte-composer-change`. */
    _on<K extends AparteComposerEventType>(event: K, cb: (payload: AparteComposerEventMap[K]) => void): () => void {
        if (!this._listeners.has(event)) this._listeners.set(event, new Set());
        this._listeners.get(event)!.add(cb as unknown as (payload: unknown) => void);
        return () => this._listeners.get(event)?.delete(cb as unknown as (payload: unknown) => void);
    }

    // ── Window events ───────────────────────────────────────────────────────

    /** A window lifecycle event is for THIS composer when neither side is scoped
     *  (single-instance broadcast) or the target ids match (multi-chat page).
     *  Without this filter, streaming in one chat flips every composer's state. */
    private _isForThisComposer(e: Event): boolean {
        const evtTargetId = (e as CustomEvent).detail?.targetId as string | undefined;
        return !evtTargetId || !this._ownTargetId() || evtTargetId === this._ownTargetId();
    }

    /**
     * Which chat this composer belongs to: its `target` attribute, or the id of the
     * chat host above it.
     *
     * All four wrappers set `target` themselves. In RAW core — the documented quick
     * start, where the markup is hand-written — nothing sets it, so the chat host above
     * is what identifies the composer; without either, it would accept every chat's
     * lifecycle events and, on a two-chat page, one chat's Stop would tear down the
     * other's open elicitation panel.
     *
     * The hosts matched are the ones `aparte-chat-bubble._resolveTargetId()` matches,
     * for the reason written there — Angular's wrapper root IS `<aparte-chat>`, the
     * other three render a `[data-aparte-chat]` div.
     */
    /**
     * A signal, not a guard: on a page with several chats, a composer attached to none
     * answers to every chat's lifecycle events (see `_ownTargetId`), and the symptom —
     * one chat's Stop evicting another's open question — is nowhere near its cause.
     * Said once, at the console, where the developer is.
     */
    private _warnIfUnattached(): void {
        if (!this.isConnected || this._ownTargetId()) return;
        if (document.querySelectorAll('aparte-chat, [data-aparte-chat]').length < 2) return;
        console.warn('[aparte-composer] this composer belongs to no chat while the page has several: give it target="<chat id>" or place it under a chat host with an id, or it will answer to every chat\'s events.');
    }

    private _ownTargetId(): string | undefined {
        return chatIdOf(this);
    }

    /**
     * The message this composer's turn is writing, when the event that started it said.
     * Kept so the END of a DIFFERENT turn cannot be read as the end of this one — see
     * `_isForThisTurn`.
     */
    private _streamingMessageId: string | null = null;

    /**
     * Whether a terminal event ends the turn this composer is following.
     *
     * `_isForThisComposer` answers "is this chat's?", and both turns of a retry belong
     * to the same chat: the client aborts the superseded reply and the engine emits
     * `run-aborted` for it, which must not turn Stop back into Send while the new reply
     * is still streaming, nor evict the open panel (the approval question a tool is
     * still waiting on). An event with no `messageId` still ends the turn: a loop of
     * one's own saying "done" means this one.
     */
    private _isForThisTurn(e: Event): boolean {
        const id = (e as CustomEvent).detail?.messageId as string | undefined;
        return !id || this._streamingMessageId === null || id === this._streamingMessageId;
    }

    private _handleMessageStart(e: Event): void {
        if (!this._isForThisComposer(e)) return;
        this._turnStarted(((e as CustomEvent).detail?.messageId as string | undefined) ?? null);
    }

    private _turnStarted(messageId: string | null): void {
        const store = chatStoreNear(this);
        this._turnIn = store?.busy ? store : null;
        this._streamingMessageId = messageId;
        this._streaming = true;
        this._emit('streaming-change', { streaming: true });
    }

    private _handleMessageDone(e: Event): void {
        if (!this._isForThisComposer(e) || !this._isForThisTurn(e)) return;
        // `switched`: the reply goes on, out of sight, and what waits for it stays with its conversation.
        const switched = (e as CustomEvent<{ switched?: true }>).detail?.switched;
        this._turnEnded(switched ? 'elsewhere' : e.type === 'aparte-message-done' ? 'well' : 'cut');
    }

    private _turnEnded(how: 'well' | 'cut' | 'elsewhere'): void {
        this._turnIn = null;
        this._streamingMessageId = null;
        this._streaming = false;
        this._emit('streaming-change', { streaming: false });
        // Always hide any active panel when a message lifecycle ends
        if (this._panelActive) this._evictPanel();
        if (how === 'elsewhere' || this._queue.items.length === 0) return;
        // Stopped, or failed: what waited comes back into the field, unsent.
        if (how === 'cut') this._backToField(this._takeQueue());
        else setTimeout(() => this._sendNextQueued(), 0);
    }
}

/** Define `<aparte-composer>`, unless another copy of core already has. */
export function defineComposer(): void {
    deferHydrationOf(AparteComposer);
    if (!customElements.get('aparte-composer')) customElements.define('aparte-composer', AparteComposer);
}
