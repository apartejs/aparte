import { aparteGlobalConfig, AparteConfig } from '../config/aparte-config.js';
import { resolveConfig } from '../config/config-context.js';
import { registerDefaultRenderers, declineDefaultRenderers } from '../renderers/segment-renderers.js';
import { ChatSession, type SessionDraft } from '../session/chat-session.js';
import { storeOf } from '../session/chat-store.js';
import { chatStoreNear } from '../utils/chat-boundary.js';
import { isModelReply } from '../utils/is-model-reply.js';
import { chatOf, type ForeignChatElement } from '../session/chat-writes.js';
import type { SessionOptions } from '../session/options.js';
import type { SessionPorts } from '../session/ports.js';
import type { AparteAbortEventDetail, AparteContinueEventDetail, AparteRetryEventDetail } from '../types/index.js';
import { eventOrigin, rootOf } from '../utils/event-target.js';
import { hasPageEvents } from '../utils/page-events.js';
import { openConversationOf } from '../conversations/open-conversation.js';
import { isHeld } from '../utils/held-chats.js';
import { askOnPage } from './approval-request.js';
import { answers, givenSession, sessionsMade, startedClients, turnOver, turnsUnder, underWay, type StartedClient } from './chat-parts.js';
import { standIn } from '../session/stand-in.js';
import { pagePorts, targetIdOf, type Seat } from './page-ports.js';

export type { AparteToolApprovalResolver } from '../session/options.js';

/** What a chat is drawn in: `<aparte-chat-viewport>`, a wrapper's host, or an element of the app's own. */
type ChatElement = HTMLElement & ForeignChatElement;

/**
 * Configuration options for AparteClient
 */
export interface AparteClientOptions extends SessionOptions {
    /**
     * Whether to register core's default segment renderers.
     *
     * Rarely needed either way: the built-ins install themselves the first time a
     * segment needs one, so leaving this alone just works. Set it to `false` to
     * keep them out entirely — a decision that is remembered, so nothing installs
     * them later; register your own with `registerSegmentRenderer`. Do it at
     * startup, before the first segment renders.
     * @default true
     */
    autoRegister?: boolean;

    /**
     * Optional resolver that returns the host element exposing `appendMessage`.
     * Use this when the default event-bubble walk cannot reach the host
     * (e.g. Angular re-renders detach the input element mid-flight).
     *
     * @example
     * targetResolver: () => document.querySelector('aparte-chat')
     */
    targetResolver?: () => HTMLElement | null;

    /**
     * Scope this client to a specific target element id.
     * When set, the client will only handle `aparte-send`, `aparte-retry`, `aparte-edit`
     * and `aparte-abort` events whose `detail.targetId` matches this id.
     * This allows multiple AparteClient instances (one per conversation) to coexist
     * on the same page without interfering with each other.
     *
     * @example
     * // Two independent conversations:
     * new AparteClient({ scopeToTargetId: 'chat-left' }).start();
     * new AparteClient({ scopeToTargetId: 'chat-right' }).start();
     */
    scopeToTargetId?: string;

    /**
     * Config this client reads (providers, model selection, tools, system
     * prompt). Defaults to `aparteGlobalConfig`. Pass a host's
     * instance config when scoping a client to one chat among several
     * (pairs with `scopeToTargetId`).
     */
    config?: AparteConfig;
}

/** What a chat looks like from outside: the shell, the viewport, or a host that says so. */
const CHAT_SELECTOR = 'aparte-chat, aparte-chat-viewport, [data-aparte-chat]';

/**
 * AparteClient
 *
 * The "Automatic Transmission" for Aparte.
 * Connects the UI events (aparte-send) to the AI Providers (chat).
 * Handles:
 * - Listening to send events
 * - Resolving API keys
 * - Calling the appropriate Provider
 * - Streaming the response back to the UI
 * - Tool use: awaiting handlers and re-calling the provider
 *
 * @example
 * ```typescript
 * const client = new AparteClient({
 *   keyResolver: (providerId) => process.env[providerId.toUpperCase() + '_KEY']
 * });
 * client.start();
 * ```
 */
export class AparteClient {
    private _boundHandler: ((e: Event) => void) | null = null;
    /** Between `start()` and `stop()`: the listeners are on `window`. The send handler alone is
     *  not the sign — the constructor prepares it without listening. */
    private _listening = false;
    private _boundAbortHandler: (() => void) | null = null;
    private _boundLoadedHandler: ((e: Event) => void) | null = null;
    private _boundRetryHandler: ((e: Event) => void) | null = null;
    private _boundContinueHandler: ((e: Event) => void) | null = null;
    private _boundEditHandler: ((e: Event) => void) | null = null;
    private _releaseKeyResolver: (() => void) | null = null;
    /** Provider and model pairs whose window was already read again after a turn (see `_readWindowAfterTurn`). */
    private readonly _windowReadFor = new Set<string>();

    /**
     * The current model's window, read again once after a turn when it had none.
     *
     * A local server that loads a model on its first request — LM Studio's just-in-time
     * loading, Ollama — has no loaded window to report when the model list is fetched at
     * start-up, so the model comes without one, and the gauge and the compaction have
     * nothing to measure against. After a reply the model is loaded, and the provider's
     * own probe finds it. Once per provider and model: a server that never says costs one
     * request, not one per turn. The config announces the window when it appears.
     */
    private async _readWindowAfterTurn(): Promise<void> {
        // The config the turn picked its provider and model from — the client's own.
        const config = this._config;
        const model = config.getCurrentModel();
        const providerId = config.getModelConfig().defaultProvider;
        if (!model || model.contextWindow || !providerId) return;
        const key = `${providerId}\u0000${model.id}`;
        if (this._windowReadFor.has(key)) return;
        this._windowReadFor.add(key);
        await config.refreshProviderModels(providerId);
    }

    /**
     * Does this window event belong to this client?
     *
     * One rule for all the window-event handlers, so none of them can lack the guard:
     * in a two-client layout an unguarded event would make BOTH clients run — two paid
     * calls against whichever chat the DOM scan found first.
     *
     * A scoped client also answers only events ADDRESSED to it; an untargeted event is
     * not let through to every scoped client, or one broadcast would act on every chat
     * on the page.
     */
    private _isForThisInstance(e?: Event): boolean {
        // No event at all means a direct, programmatic call — not a broadcast, so
        // no addressing rule applies to it.
        if (!e) return true;
        const detail = (e as CustomEvent).detail as { targetId?: string } | undefined;

        const me = { config: this._config, page: this._config === aparteGlobalConfig, ...(this.options.scopeToTargetId ? { scope: this.options.scopeToTargetId } : {}) };
        const named = detail?.targetId;
        // The chat shows a session the app gave it: that session answers.
        if (named && givenSession(this._byId(named, e))) return false;
        if (me.scope) return answers(me, null, named);
        // A chat with no id is not named: the event still came up through it.
        const from = named ? undefined : this._originChain(e).find((node) => node instanceof Element && node.matches(CHAT_SELECTOR)) as Element | undefined;
        // A stop that names no chat and comes from none is for the whole page.
        if (!named && !from && e.type === 'aparte-abort') return true;
        const target = from ?? this._resolveTarget(named, e);
        if (givenSession(target)) return false;
        // Nothing says which chat it is for: a client with a config of its own takes it for its own.
        return answers(me, target, named) || (!me.page && !named && !from && (!target || resolveConfig(target) === aparteGlobalConfig));
    }
    private options: AparteClientOptions;
    /** Config read by this client — an instance config, or the global default. */
    private readonly _config: AparteConfig;
    /** This client in the page's list, between `start()` and `stop()`. */
    private _started: StartedClient | null = null;

    /**
     * A `keyResolver` becomes a key source on the client's config at once, before `start()`,
     * so everything that needs a key can use it — the model selector's list included.
     * `autoRegister` (on by default) installs core's built-in renderers on that config.
     */
    constructor(options: AparteClientOptions = {}) {
        this.options = {
            autoRegister: true,
            ...options
        };
        this._config = options.config ?? aparteGlobalConfig;

        /*
         * The key channel this client was given becomes a key source on its CONFIG,
         * so everything that needs a key can see it — not the chat alone.
         *
         * `refreshProviderModels`, the model selector's one data path, reads
         * `config.getKey` only: without this, an app following the documented primary
         * channel (`keyResolver`) would get an empty picker on every cloud provider,
         * because `fetchModels` returns `[]` without a key, with no warning.
         *
         * Registered on the config rather than answered by the client, so the
         * capability stays reachable without one (decision #9).
         */
        this._registerKeyResolver();

        // Both take THIS client's config, not the global one. Segment renderers are
        // registered per config as of 0.8.0, so a client constructed with
        // `{ config }` must register — or decline — on that instance; otherwise
        // `autoRegister: false` on a scoped client silently muted the global chat
        // instead of its own.
        if (this.options.autoRegister) {
            registerDefaultRenderers(this._config);
        } else {
            // Explicit: keep core's built-ins out, including the lazy install the
            // bubble would otherwise do on first render.
            declineDefaultRenderers(this._config);
        }

        this._setupListeners();
    }

    /**
     * Put this client's `keyResolver` on its config, and hold the teardown so
     * `stop()` can take it back off.
     *
     * The teardown means a stopped client stops signing model-list requests, and a
     * remount — the way the wrappers document swapping options — replaces the source
     * instead of adding one behind it. Idempotent, so the usual
     * `new AparteClient({…}).start()` registers once.
     */
    private _registerKeyResolver(): void {
        if (this._releaseKeyResolver || !this.options.keyResolver) return;
        this._releaseKeyResolver = this._config.registerKeyProvider(this.options.keyResolver);
    }

    /**
     * Sets up the event listeners.
     * This is called once in the constructor.
     */
    private _setupListeners(): void {
        if (this._boundHandler) return; // Already set up

        this._boundHandler = (e: Event) => {
            const event = e as CustomEvent;
            if (event.type !== 'aparte-send') return;
            // Scope guard: ignore events not for this instance
            if (!this._isForThisInstance(event)) return;
            void this._handleSend(event);
        };
    }

    /**
     * Answer the chats: listen on `window` for `aparte-send`, `aparte-retry`, `aparte-edit`,
     * `aparte-abort` and `aparte-conversation-loaded`. Nothing streams before this is
     * called. Starting a stopped client puts its `keyResolver` back on the config. Where there is
     * no page (a server, React Native) it warns and listens to nothing.
     */
    start(): void {
        if (!hasPageEvents()) {
            console.warn('[aparte] AparteClient.start() did nothing: there is no page here to listen to (no window events). '
                + 'It answers the chats of a page; in a server render it is started in the browser only.');
            return;
        }
        // A client that was stopped and started again signs requests with its own
        // key again: `stop()` takes the resolver off the config.
        this._registerKeyResolver();
        const scope = this.options.scopeToTargetId;
        this._started ??= {
            config: this._config, page: this._config === aparteGlobalConfig, ...(scope ? { scope } : {}),
            partsOf: (chat) => {
                const target = this._asRenderTarget<ChatElement>(chat as HTMLElement);
                const store = target && storeOf(target);
                return store ? { store, ...this._turnOf(target) } : null;
            },
        };
        startedClients().add(this._started);
        if (!this._boundHandler) {
            this._setupListeners();
        }
        if (this._boundHandler) {
            window.addEventListener('aparte-send', this._boundHandler);
        }
        if (!this._boundAbortHandler) {
            this._boundAbortHandler = (e?: Event) => {
                const { targetId, conversationId } = (e as CustomEvent<AparteAbortEventDetail | null> | undefined)?.detail ?? {};
                if (conversationId !== undefined) {
                    // A conversation has one name on the page, whichever client answers in it.
                    for (const [session, { ports }] of [...this._busy]) if (ports.conversationId() === conversationId) session.stop();
                    return;
                }
                // Scope guard
                if (!this._isForThisInstance(e)) return;
                this._stopNamed(targetId, e);
            };
        }
        window.addEventListener('aparte-abort', this._boundAbortHandler);
        if (!this._boundRetryHandler) {
            this._boundRetryHandler = (e: Event) => {
                const evt = e as CustomEvent;
                if (!this._isForThisInstance(evt)) return;
                void this._handleRetry(evt);
            };
        }
        window.addEventListener('aparte-retry', this._boundRetryHandler);
        if (!this._boundContinueHandler) {
            this._boundContinueHandler = (e: Event) => {
                const evt = e as CustomEvent;
                if (!this._isForThisInstance(evt)) return;
                void this._handleContinue(evt);
            };
        }
        window.addEventListener('aparte-continue', this._boundContinueHandler);

        if (!this._boundEditHandler) {
            this._boundEditHandler = (e: Event) => {
                const evt = e as CustomEvent;
                if (!this._isForThisInstance(evt)) return;
                void this._handleEdit(evt);
            };
        }
        window.addEventListener('aparte-edit', this._boundEditHandler);

        // A conversation came back with a turn a server loop paused: answer it now.
        if (!this._boundLoadedHandler) {
            this._boundLoadedHandler = (e: Event) => {
                if (!this._isForThisInstance(e)) return;
                const host = e.target instanceof HTMLElement ? e.target : undefined;
                void this.resumeDeferred(host ?? (e as CustomEvent<{ targetId?: string }>).detail?.targetId);
            };
        }
        window.addEventListener('aparte-conversation-loaded', this._boundLoadedHandler);
        this._listening = true;
        // A conversation opened before this client listened (a framework runs a child's effects before its parent's,
        // and one the manager holds in memory opens at once): what it waits for is asked now. React Native has no page.
        if (typeof document === 'undefined') return;
        for (const chat of document.querySelectorAll<HTMLElement>(CHAT_SELECTOR)) {
            if (openConversationOf(chat) !== null && !givenSession(chat) && answers(this._started, chat, targetIdOf(chat))) void this.resumeDeferred(chat);
        }
    }

    /**
     * Stop answering: abort the reply in flight, take this client's `keyResolver` off the
     * config, and remove the listeners.
     *
     * It is the page that goes, and not the person who presses Stop, which is {@link abort}: what a kept
     * conversation left to answer is asked again when it is opened.
     */
    stop(): void {
        // Abort what is in flight, not just the listeners.
        //
        // `stop()` used to remove event handlers and nothing else, so a wrapper
        // unmounting mid-stream — both `useAparteClient` and the Svelte store call
        // this on teardown — left the vendor request running: the user navigates
        // away and the tokens keep being generated and billed, with nothing left on
        // the page to render them.
        //
        // Before the early return: a client that was never `start()`ed can still
        // have a stream, because `_handleSend` can be invoked directly.
        // By the page: its client goes, often a breath before its chat, and nobody pressed Stop.
        for (const session of [...this._busy.keys()]) session.stop('page');
        if (this._started) startedClients().delete(this._started);
        this._started = null;
        // Before the early return as well: the key source is put on the config in
        // the CONSTRUCTOR, so a client that never started still holds one, and a
        // resolver left behind keeps answering for whatever mounts next.
        this._releaseKeyResolver?.();
        this._releaseKeyResolver = null;
        // A client that never started has nothing on `window` to remove — and on a server there
        // is no `window`: Svelte stops it from onDestroy, which runs at the end of a server render.
        if (!this._listening || !this._boundHandler) return;
        this._listening = false;
        window.removeEventListener('aparte-send', this._boundHandler);
        this._boundHandler = null;
        if (this._boundAbortHandler) {
            window.removeEventListener('aparte-abort', this._boundAbortHandler);
            this._boundAbortHandler = null;
        }
        if (this._boundLoadedHandler) {
            window.removeEventListener('aparte-conversation-loaded', this._boundLoadedHandler);
            this._boundLoadedHandler = null;
        }
        if (this._boundRetryHandler) {
            window.removeEventListener('aparte-retry', this._boundRetryHandler);
            this._boundRetryHandler = null;
        }
        if (this._boundContinueHandler) {
            window.removeEventListener('aparte-continue', this._boundContinueHandler);
            this._boundContinueHandler = null;
        }
        if (this._boundEditHandler) {
            window.removeEventListener('aparte-edit', this._boundEditHandler);
            this._boundEditHandler = null;
        }
    }

    /**
     * Stop every reply this client is writing on screen, in every chat, and the tool calls of each.
     * Dispatches `aparte-message-aborted` on each chat it stops. To stop one chat, dispatch
     * `aparte-abort` with its id as `targetId`; a reply that goes on in a conversation no chat
     * shows, with the conversation's id as `conversationId`. {@link stop} ends them all.
     */
    abort(): void {
        for (const [session, { seat }] of [...this._busy]) if (!seat.away) session.stop();
    }

    /** Stop the chat an `aparte-abort` names, and no other; every chat on screen when it names none of this page. */
    private _stopNamed(id: string | undefined, event?: Event): void {
        // By the id of the chat, or by its transcript's own.
        const chat = id ? this._asRenderTarget<ChatElement>(this._byId(id, event)) : null;
        const store = storeOf(chat);
        const shown = chat && this._turns.get(store ?? chat)?.turn;
        const named = [...this._busy].filter(([session, { seat }]) => session === shown || (id !== undefined && !seat.away && session.id === id)).map(([session]) => session);
        for (const session of named) session.stop();
        // Written by another client: the one of the chat this conversation was in when the person asked.
        store?.stop('user');
        // An id that is a chat of the page, at rest: there is nothing to stop in it.
        if (named.length > 0 || chat) this._stopTheGone();
        else this.abort();
    }

    /** A chat that left the page has no Stop any more, and no name: it ends with the next act of another. Not one its framework holds, which it puts back. */
    private _stopTheGone(but?: ChatSession): void {
        for (const [session, { seat, inPage }] of [...this._busy]) if (session !== but && inPage && !seat.away && !seat.at.isConnected && !isHeld(seat.at)) session.stop('page');
    }

    // ── from an event to its chat ──────────────────────────────────────────

    /** One session per chat, known by the store it draws: an element that shows another is another chat. */
    private readonly _turns = new WeakMap<object, { turn: ChatSession; ports: SessionPorts }>();
    /** The sessions with an action under way, which {@link abort} stops, each with where it is and whether that was in the page. */
    private readonly _busy = new Map<ChatSession, { readonly seat: Seat; readonly ports: SessionPorts; readonly inPage: boolean }>();

    /** The turns of the chat `target` shows, made once, and held as long as an action goes on, whoever started it. */
    private _turnOf(target: ChatElement): { turn: ChatSession; ports: SessionPorts } {
        const key = storeOf(target) ?? target;
        let made = this._turns.get(key);
        if (!made) {
            const seat: Seat = { at: target, away: null };
            const ports = pagePorts(seat, this._config, {
                turnDone: () => { void this._readWindowAfterTurn(); },
                session: () => sessionsMade.get(turn),
                runsElsewhere: (messageId) => turnsUnder(this._config).some(({ turn: other }) => other !== turn && !other.ending && other.runsInto(messageId)),
            });
            const turn = new ChatSession(chatOf(target), this._config, this.options, ports);
            turn.subscribe(() => {
                if (!turn.busy) { this._busy.delete(turn); turnOver(turn); return; }
                if (this._busy.has(turn)) return;
                this._stopTheGone(turn);
                this._busy.set(turn, { seat, ports, inPage: seat.at.isConnected });
                underWay({ turn, config: this._config, conversationId: ports.conversationId() ?? null });
            });
            this._turns.set(key, made = { turn, ports });
            this._ask(turn, seat);
        }
        return made;
    }

    /** The panel over the composer is one view of what a chat waits for: where the chat is shown, and nowhere while it is not. */
    private _ask(turn: ChatSession, seat: Seat): void {
        let close = askOnPage(turn.waits, seat.at, this._config);
        const store = storeOf(seat.at);
        store?.onSeat((chat) => {
            const at = this._asRenderTarget<HTMLElement>(chat as HTMLElement | null);
            turn.waits.later = !at && resolveConfig(seat.at).canAskNear(seat.at);
            // Closed first: one left on screen would answer nobody.
            close();
            if (at) seat.at = at;
            seat.away = at ? null : standIn(store, () => resolveConfig(seat.at), () => targetIdOf(seat.at) ?? '') as HTMLElement;
            if (at) close = askOnPage(turn.waits, at, this._config);
        });
    }

    private async _handleSend(event: CustomEvent): Promise<void> {
        // 1. Use targetId from event detail — the most reliable path.
        //    The composer sets detail.targetId = host.id (set by AparteChatComponent).
        //    document.getElementById works even when the composer is temporarily detached.
        let targetElement: ChatElement | null = null;
        const targetId = (event.detail as { targetId?: string })?.targetId as string | undefined;
        if (targetId) {
            // Resolve through the shared helper: an `<aparte-chat>` shell carries
            // the id but owns no appendMessage (it delegates to `.viewport`), so
            // requiring the method ON the element made every `target`-attributed
            // send fall through to the DOM scan below — which returns the FIRST
            // chat on the page. With two chats, one chat's reply landed in the
            // other. retry/edit already used this helper; send had drifted.
            const byId = this._byId(targetId, event);
            const resolved = this._asRenderTarget<HTMLElement>(byId) as ChatElement | null;
            if (resolved) {
                targetElement = resolved;
            } else {
                console.warn('[AparteClient] ⚠️ targetId present but element not found or missing appendMessage:', targetId);
            }
        }

        // 2. User-supplied resolver (e.g. provided via APARTE_CLIENT_OPTIONS).
        //    Through _asRenderTarget, like step 1: the documented answer to a chat in a
        //    shadow root of your own is `targetResolver: () => root.querySelector('aparte-chat')`,
        //    and requiring appendMessage ON the element rejected the shell that returns —
        //    so the escape hatch out of a missed lookup missed in exactly the same way.
        if (!targetElement && this.options.targetResolver) {
            targetElement = this._asRenderTarget<HTMLElement>(
                this.options.targetResolver(),
            ) as ChatElement | null;
        }

        // 3. Walk the chain the event really came up, as last resort. `composedPath()`
        //    and not `parentElement` from `event.target`: this listens on the window, so
        //    a send that left a shadow tree is retargeted to the host and the walk would
        //    start outside the chat it came from.
        if (!targetElement) {
            targetElement = this._originTarget<ChatElement>(event);
        }

        // 4. Same-page DOM scan. The composer/input and the viewport are usually
        //    SIBLINGS (the viewport fills the scroll area, the composer docks
        //    below it) — exactly the documented flat quick-start layout — so the
        //    parentElement walk above never reaches the viewport. Mirror the
        //    retry/edit resolver's scan so a bare `<aparte-chat-viewport>` works
        //    out of the box without a targetResolver.
        if (!targetElement) {
            // Prefer the first candidate that can actually render. The <aparte-chat>
            // shell matches the selector first but delegates to its viewport (no
            // appendMessage of its own), so a blind querySelector returned an
            // unusable shell and the send silently no-op'd. _asRenderTarget skips
            // to the shell's viewport (or the bare viewport) — see also _resolveTarget.
            targetElement = this._scanForTarget<ChatElement>(event);
        }

        if (!targetElement) {
            console.warn('[AparteClient] ⚠️ No target element found with appendMessage support. Provide a targetResolver in AparteClientOptions or ensure the composer has a `target` attribute.');
            return;
        }

        // The event's own detail: what the session marks on it (`echoed`, `messageId`) is read by
        // whoever hears the send after this.
        // One said on the window reaches no chat's own listener, which makes it wait for a conversation being read.
        const store = chatStoreNear(targetElement);
        if (store?.opening && !await store.opening) {
            console.warn('[AparteClient] a message sent to a conversation that was left, or could not be read, is not sent.');
            return;
        }
        await this._turnOf(targetElement).turn.send(event.detail as SessionDraft);
    }

    /** The chat a retry, an edit or a continuation is for; said when there is none. */
    private _targetOf(event: CustomEvent): ChatElement | null {
        const target = this._resolveTarget<ChatElement>((event.detail as { targetId?: string } | null)?.targetId, event);
        if (!target) console.warn(`[AparteClient] ${event.type} — no target found`);
        return target;
    }

    private async _handleRetry(event: CustomEvent): Promise<void> {
        const { messageId, modelId, providerId } = (event.detail ?? {}) as Partial<AparteRetryEventDetail>;
        const target = messageId ? this._targetOf(event) : null;
        if (messageId && target) {
            await this._turnOf(target).turn.retry(messageId, { ...(modelId ? { modelId } : {}), ...(providerId ? { providerId } : {}) });
        }
    }

    private async _handleContinue(event: CustomEvent): Promise<void> {
        const { messageId } = (event.detail ?? {}) as Partial<AparteContinueEventDetail>;
        const target = messageId ? this._targetOf(event) : null;
        if (messageId && target) await this._turnOf(target).turn.continue(messageId);
    }

    private async _handleEdit(event: CustomEvent): Promise<void> {
        const { messageId, content } = (event.detail ?? {}) as { messageId?: string; content?: string };
        if (!messageId || content === undefined) return;
        const target = this._targetOf(event);
        if (target) await this._turnOf(target).turn.edit(messageId, content, 'branch');
    }

    /**
     * Answer a turn a server loop paused, when the conversation comes back — a reload, a
     * conversation reopened days later. The last reply's paused calls (they carry the
     * server's ticket) are put to the person again, or run in the page, and the loop
     * resumes on the server, into the same bubble.
     *
     * Called on its own when a conversation manager loads a conversation
     * (`aparte-conversation-loaded`); call it yourself after `setMessages` if you load
     * conversations another way. Resolves `true` when a resume ran, `false` when there
     * was nothing to resume.
     *
     * @param target The chat — an element, or its id. Defaults to the one `targetResolver` names, else the first on the page.
     */
    async resumeDeferred(target?: HTMLElement | string): Promise<boolean> {
        const host = typeof target === 'string' ? this._byId(target) : target ?? this.options.targetResolver?.() ?? null;
        const chat = host ? this._asRenderTarget<ChatElement>(host) : this._scanForTarget<ChatElement>();
        if (!chat) return false;
        const { turn } = this._turnOf(chat);
        // Another chat of the page still holds that reply. It may be about to go (a page that takes the place of
        // another): what it leaves is then for this one to go on with. So is what this very chat was cut on a breath
        // ago (a client stopped and started again), once that has ended.
        const holds = storeOf(chat)?.getMessages().filter(isModelReply).at(-1)?.id;
        const conversation = openConversationOf(chat);
        // Not in a chat that went too, in the same breath, nor for a conversation it has left since.
        const here = (): boolean => (chat.isConnected || isHeld(chat)) && this._turnOf(chat).turn === turn;
        for (const { turn: other, conversationId } of turnsUnder(this._config)) {
            const own = other === turn || other.isIn(storeOf(chat));
            // By the reply, or by the conversation: this chat may have read it before the reply was in it at all.
            const holding = (holds !== undefined && other.runsInto(holds)) || (conversation !== null && conversationId === conversation);
            if (own ? !other.ending : other.ending || !holding) continue;
            const off = other.subscribe(() => {
                if (other.busy && (own || !other.ending)) return;
                off();
                if (own || other.ending) void turn.takeUp(here);
            });
        }
        return await turn.resume() !== null;
    }

    /**
     * The chain the gesture really came up, nearest node first.
     *
     * Read from a `window` listener, `event.target` is the shadow HOST when the event
     * left a tree of the consumer's own, and `parentElement` stops at that tree's root —
     * so a walk from either starts, or ends, outside the chat the person typed into.
     * `composedPath()` is the one chain that crosses. The fallback is for an event
     * dispatched by hand, which has no path.
     */
    private _originChain(event?: Event | null): EventTarget[] {
        const path = event?.composedPath?.() ?? [];
        if (path.length > 0) return path;
        const chain: EventTarget[] = [];
        let node = (event ? eventOrigin(event) : null) as HTMLElement | null;
        while (node) { chain.push(node); node = node.parentElement; }
        return chain;
    }

    /**
     * The trees a lookup must search, the one the gesture came from FIRST.
     *
     * `document.getElementById` and `document.querySelectorAll` cannot see into a shadow
     * root, so a chat mounted in one — the arrangement the theming guide endorses — is
     * invisible to both: alone, the send would be dropped with a warning; on a page that
     * also holds a chat in the light DOM, the scan would answer with the WRONG chat, and
     * the person's message AND the model's reply would land in a transcript they never
     * typed into. Nearest tree first keeps it from swapping the other way round.
     */
    private _rootsFor(event?: Event | null): ParentNode[] {
        const roots: ParentNode[] = [];
        for (const node of this._originChain(event)) {
            if (typeof (node as Node).getRootNode !== 'function') continue;
            const root = rootOf(node as Node);
            if (!roots.includes(root)) roots.push(root);
        }
        if (!roots.includes(document)) roots.push(document);
        return roots;
    }

    /** The element an id names, looked up in the gesture's own tree before the document. */
    private _byId(targetId: string, event?: Event | null): HTMLElement | null {
        for (const root of this._rootsFor(event)) {
            const el = (root as Partial<NonElementParentNode>).getElementById?.(targetId) as HTMLElement | null | undefined;
            if (el) return el;
        }
        return null;
    }

    /** The nearest chat the gesture came up through, which a chat with no id is known by. */
    private _originTarget<T extends HTMLElement>(event?: Event | null): T | null {
        for (const node of this._originChain(event)) {
            const target = node instanceof HTMLElement ? this._asRenderTarget<T>(node) : null;
            if (target) return target;
        }
        return null;
    }

    /** The first chat that can render, own tree first — the path when nothing names one. */
    private _scanForTarget<T extends HTMLElement>(event?: Event | null): T | null {
        for (const root of this._rootsFor(event)) {
            for (const candidate of root.querySelectorAll<HTMLElement>(CHAT_SELECTOR)) {
                const target = this._asRenderTarget<T>(candidate);
                if (target) return target;
            }
        }
        return null;
    }

    /**
     * Resolve a target element by id (from event detail.targetId) or via targetResolver / DOM scan.
     */
    private _resolveTarget<T extends HTMLElement>(targetId?: string, event?: Event | null): T | null {
        // An explicit id / resolver is TRUSTED as given (it may gain its render
        // methods later); only the implicit DOM scan must prefer a candidate that
        // can actually render — the <aparte-chat> shell matches the selector first
        // but delegates rendering to its viewport (see _asRenderTarget), so a blind
        // candidates[0] returned an unusable shell and retry/edit silently no-op'd.
        if (targetId) {
            const el = this._byId(targetId, event);
            if (el) return this._asRenderTarget<T>(el) ?? (el as unknown as T);
        }
        if (this.options.targetResolver) {
            const el = this.options.targetResolver() as HTMLElement | null;
            if (el) return this._asRenderTarget<T>(el) ?? (el as unknown as T);
        }
        const near = this._originTarget<T>(event) ?? this._scanForTarget<T>(event);
        if (near) return near;
        for (const root of this._rootsFor(event)) {
            const first = root.querySelector<HTMLElement>(CHAT_SELECTOR);
            if (first) return first as unknown as T;
        }
        return null;
    }

    /**
     * Resolve an element to a usable render target: itself when it exposes
     * `appendMessage`, else the viewport it delegates to. The `<aparte-chat>`
     * shell matches the host selectors/id but owns no `appendMessage` (it forwards
     * rendering to its `.viewport`), so returning the bare shell would make
     * send / retry / edit silently no-op. Returns null when neither can render.
     */
    private _asRenderTarget<T extends HTMLElement>(el: HTMLElement | null | undefined): T | null {
        if (!el) return null;
        if (typeof (el as { appendMessage?: unknown }).appendMessage === 'function') return el as unknown as T;
        const viewport = (el as { viewport?: HTMLElement | null }).viewport;
        if (viewport && typeof (viewport as { appendMessage?: unknown }).appendMessage === 'function') {
            return viewport as unknown as T;
        }
        return null;
    }

}
