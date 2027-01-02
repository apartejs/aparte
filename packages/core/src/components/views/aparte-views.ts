import { resolveConfig, type AparteConfig } from '../../config/index.js';
import { attachConfig, detachConfig } from '../../config/config-context.js';
import { aparteGlobalConfig } from '../../config/aparte-config.js';
import { subscribeConfigChange } from '../../config/config-subscribe.js';
import { wordOf } from '../../config/locale.js';
import { openConversationOf } from '../../conversations/open-conversation.js';
import type { AparteConversationManager } from '../../conversations/conversation-manager.js';
import { mountButton, mountMenu, releaseRoles, type RoleHandle } from '../../roles/index.js';
import { FOCUSABLE, focusIn } from '../../roles/focus.js';
import { order } from '../../roles/native-dom.js';
import type { IconName } from '../../roles/contract.js';
import { chevronLeftIcon, plusIcon } from '../../icons/extended.js';
import { chatStoreNear } from '../../utils/chat-boundary.js';
import { cssEscape } from '../../utils/css-escape.js';
import { activeElementIn, eventOrigin, rootOf } from '../../utils/event-target.js';
import { presenceOn } from '../../utils/presence.js';
import { inRenderedContent } from '../../utils/rendered-content.js';
import { deferHydrationOf } from '../../interop/defer-hydration.js';
import { AgentCalls } from './agent-calls.js';
import { kindsOf, onKinds, type AparteView, type AparteViewChange, type AparteViewItem, type AparteViewMounted, type AparteViewsCause, type AparteViewType } from './kinds.js';
import { OpenViews, type AparteOpenView, type AparteViewInit, type AparteViewsState } from './open-views.js';
import { isShortcut, shortcutText } from './shortcut.js';

/** What to open, beside its kind. */
export interface AparteViewOpen extends AparteViewInit {
    /** `'agent'`: it joins the row behind what is on screen, marked, and a hidden pane stays hidden. */
    by?: AparteViewsCause;
}

/** Detail of `aparte-views-change`: the state to keep, whose it is, and who changed it. */
export interface AparteViewsChangeDetail extends AparteViewsState {
    conversation: string | null;
    by: AparteViewsCause;
}

/** Detail of `aparte-view-close`. */
export interface AparteViewCloseDetail {
    id: string;
    type: string;
    by: AparteViewsCause;
}

/** The part of `<aparte-split>` this needs. */
interface Split extends HTMLElement {
    single: boolean;
    pane: 'start' | 'end';
}

interface Box {
    readonly host: HTMLElement;
    mounted: AparteViewMounted<never> | null;
    told: AparteView;
    /** What it says in place of a view that failed to open. */
    failed: HTMLElement | null;
}

/** One conversation's views. */
interface Pane {
    readonly views: OpenViews;
    readonly boxes: Map<string, Box>;
    /** The agent's calls under way in a view, and the views it worked in that nobody has looked at since. */
    readonly working: Map<string, Set<string>>;
    readonly unseen: Set<string>;
    /** The kinds the person closed: the agent does not open them again. */
    readonly shut: Set<string>;
    readonly badges: Map<string, string>;
    /** `restore` was asked for it. */
    asked: boolean;
    /** The app was told of a change: what it keeps is no longer what it kept. */
    told: boolean;
    /** Somebody other than the agent opened something: what `restore` gives after that comes too late. */
    own: boolean;
    /** Hidden by a window too narrow for two sides: it comes back with the room. */
    wide: boolean;
}

interface Tab {
    title: string;
    readonly box: HTMLElement;
    readonly name: RoleHandle<'button'>;
    readonly cross: RoleHandle<'button'>;
    readonly boxes: readonly [HTMLElement, HTMLElement];
}

type Part = 'back' | 'needs';

const TOGGLE = 'data-aparte-views-toggle';
const MARK = 'data-aparte-views-mark';

let made = 0;
/** One line of the list of what can be opened. */
interface Offer { key: string; type: string; init: AparteViewInit; label: string; icon: IconName | null; keys: string | null }

/** A pane of the page, as another one sees it. */
interface Neighbour {
    /** One of its kinds has this shortcut. */
    hears(event: KeyboardEvent): boolean;
    /** Its side of the page is drawn. */
    isDrawn(): boolean;
    /** The person is in it, or in its chat. */
    hasFocus(): boolean;
    /** The chat it goes with holds this line. */
    goesWith(row: Node): boolean;
    open(type: string, init: AparteViewInit): void;
}
/** The panes of the page: a shortcut, or a line of a chat, is for one of them. */
const onPage = new Set<Neighbour>();

/**
 * The views beside a chat: terminals, a browser, files, changes, a tab each. The person opens as many
 * as they like, and closes them; nothing is open at the start.
 *
 * Tell it the kinds there are with `registerView`: a name, an icon, and a function that fills a box.
 * It draws the row of tabs, the `+` that lists the kinds, and that list again while nothing is open.
 * A view keeps living while another tab is shown, while the pane is hidden, and while another
 * conversation is open; closing it destroys it.
 *
 * Beside a chat in an `<aparte-split>`, it hides and shows its side of it. Any button of the page
 * with `data-aparte-views-toggle` (its value the `id` of this element, when the page has several)
 * does it, says whether the pane is open, and carries `data-mark` while the agent works in a view
 * that is out of sight. An element with `data-aparte-views-mark` inside it says which view.
 *
 * Each conversation of the chat has its own views. With a conversation controller on the chat, it
 * follows by itself, and lets go of a conversation that is deleted or archived; else set `conversation`.
 *
 * It stores nothing. Keep the detail of `aparte-views-change`, by its `conversation`, and give it back
 * with `restore`.
 *
 * @element aparte-views
 *
 * @attr {string} for - The `id` of the chat the views go with. Without it, the chat of the `<aparte-split>` around them.
 * @attr {string} label - The row's accessible name. Defaults to the locale's `viewsLabel`.
 * @attr {boolean} visible - The pane is on screen. Reflected.
 * @attr {string | null} conversation - The conversation whose views are on screen. Set it when no conversation controller holds the chat; without it, it is one that has no message yet.
 *
 * @fires {CustomEvent<AparteViewsChangeDetail>} aparte-views-change - A view was opened, shown, renamed or closed, or the pane shown or hidden: `{ open, shown, visible, conversation, by }`, for the conversation it names. Bubbles.
 * @fires {CustomEvent<AparteViewCloseDetail>} aparte-view-close - A view is about to close, `{ id, type, by }`. Cancelable: `preventDefault()` keeps it open. Bubbles.
 *
 * @cssprop [--aparte-views-bar-height=2.75rem] - Least height of the row of tabs.
 *
 * @example
 * <div class="aparte-app-header">
 *   <div class="aparte-app-header__actions">
 *     <button class="aparte-btn aparte-btn--sm aparte-btn--surface" type="button" data-aparte-views-toggle="views-demo">Notes</button>
 *   </div>
 * </div>
 * <aparte-split position="48" style="height: 24rem">
 *   <aparte-chat>
 *     <aparte-chat-viewport>
 *       <aparte-chat-bubble message-id="u1" data-role="user" content="Where can I write this down?"></aparte-chat-bubble>
 *       <aparte-chat-bubble message-id="a1" data-role="assistant" name="Assistant" content="In a note, beside us. Open as many as you like with the plus."></aparte-chat-bubble>
 *     </aparte-chat-viewport>
 *   </aparte-chat>
 *   <aparte-views id="views-demo" visible></aparte-views>
 * </aparte-split>
 * <script>
 *   document.getElementById('views-demo').registerView({
 *     id: 'note',
 *     label: 'Note',
 *     icon: 'edit',
 *     mount(host, view) {
 *       const note = document.createElement('textarea');
 *       note.className = 'aparte-field';
 *       note.setAttribute('aria-label', view.title);
 *       host.append(note);
 *       return { update() {}, destroy: () => note.remove(), focus: () => note.focus() };
 *     },
 *   });
 * </script>
 */
export class AparteViews extends HTMLElement {
    static get observedAttributes(): string[] {
        return ['for', 'label', 'visible', 'conversation'];
    }

    /** The kinds told to this pane alone, and all of them with its config's. */
    private readonly _own = new Map<string, AparteViewType<never>>();
    private _types: ReadonlyMap<string, AparteViewType<never>> = new Map();
    private readonly _panes = new Map<string | null, Pane>();
    private _conversation: string | null = null;
    /** The app says which conversation is open: the chat is no longer asked. */
    private _told = false;

    private _bar: HTMLElement | null = null;
    private _row!: HTMLElement;
    private _add!: HTMLElement;
    private _none!: HTMLElement;
    private _status!: HTMLElement;
    private readonly _parts = new Map<Part, HTMLElement>();
    private readonly _tabs = new Map<string, Tab>();
    private readonly _buttons = new Map<Element, RoleHandle<'button'>>();
    private _menu: RoleHandle<'menu'> | null = null;
    private _itemsDue = false;
    private _barConfig: AparteConfig | null = null;
    /** Whose tabs the row has. */
    private _drawn: Pane | null = null;
    /** The tab a Tab key reaches: the one last focused, else the one shown. */
    private _stop: string | null = null;
    private _revealed: string | null = null;

    private _restore: AparteViews['restore'] = null;
    private _ready = false;
    private _due = false;
    private _reflecting = false;
    private _rowWatch: MutationObserver | null = null;
    /** The row and its tabs, which a library may draw, and so measure, a turn after they are there. */
    private _sizes: ResizeObserver | null = null;
    /** The person scrolled the row: it stays where they put it, until another tab is shown. */
    private _scrolled = false;
    private _splitWatch: MutationObserver | null = null;
    private _splitNow: Split | null = null;
    private _stacked = false;

    private _chatNow: HTMLElement | null = null;
    private _chatWatch: MutationObserver | null = null;
    /** It has met a chat. */
    private _met = false;
    private _managerNow: AparteConversationManager | null = null;
    private _unheed: (() => void) | null = null;
    /** Questions on screen in the chat, or in another of the same config. */
    private readonly _asked = new Set<{ conversationId?: string | undefined }>();
    /** Those of the conversation on screen: one that goes on out of sight asks nothing here. */
    private get _asking(): number { return [...this._asked].filter((r) => r.conversationId === undefined || r.conversationId === openConversationOf(this._chatNow)).length; }
    private readonly _stops: (() => void)[] = [];
    private readonly _chatStops: (() => void)[] = [];
    private _unoffer: (() => void) | null = null;
    private _offered: { config: AparteConfig | null; said: string } | null = null;
    /** Which view each of the agent's calls is in. */
    private readonly _calls = new Map<string, { pane: Pane; id: string }>();
    private readonly _agent = new AgentCalls<Pane>({
        kindOf: (tool) => [...this._types.values()].find((type) => type.follows?.includes(tool))?.id ?? null,
        here: () => this._pane,
        began: (type, call, pane) => this._began(type, call, pane),
        ended: (call) => this._ended(call),
    });

    private readonly _me: Neighbour = {
        hears: (event) => this._heard(event) !== undefined,
        isDrawn: () => (this._splitNow ?? this._chatNow ?? this).getClientRects().length > 0,
        hasFocus: () => [this, this._splitNow, this._chatNow].some((at) => at?.contains(activeElementIn(at))),
        goesWith: (row) => this._chatNow?.contains(row) === true,
        open: (type, init) => { this._openOne(type, init, 'person', true); },
    };

    // ─── Public API ───────────────────────────────────────────────────────

    /**
     * Tell this pane alone of a kind of view; `registerView()` of the package tells every pane. The
     * same `id` again replaces it, and the views open on it stay. Returns what takes it back: its
     * views leave the screen, and wait for a kind of that name.
     */
    registerView<D = unknown>(type: AparteViewType<D>): () => void {
        const mine = type as unknown as AparteViewType<never>;
        this._own.set(type.id, mine);
        this._readKinds();
        return () => {
            if (this._own.get(type.id) !== mine) return;
            this._own.delete(type.id);
            this._readKinds();
        };
    }

    /**
     * Open a view and show it, the pane with it. One more of its kind, unless the kind is `unique` or
     * `id` is one that is open: then it goes back to that one, with what is new about it. Returns its `id`.
     */
    open(type: string, view: AparteViewOpen = {}): string {
        const { by = 'app', ...init } = view;
        return this._openOne(type, init, by, by === 'person');
    }

    /** Show one that is open, and the pane. */
    show(id: string): void {
        this._select(id, 'app');
    }

    /** Close one. `aparte-view-close` can keep it open. */
    close(id: string): void {
        this._close(id, 'app');
    }

    /**
     * What is new about one: its name, its icon, what it is on, a short word on its tab (`badge`;
     * `null` takes it away). `conversation` when it is not in the one on screen: `view.conversation`.
     */
    update(id: string, what: AparteViewChange, conversation: string | null = this._conversation): void {
        const pane = this._panes.get(conversation);
        if (pane) this._change(pane, id, what);
    }

    private _change(pane: Pane, id: string, what: AparteViewChange): void {
        if (!pane.views.find(id)) return;
        const { badge, ...rest } = what;
        if (badge === null) pane.badges.delete(id);
        else if (badge !== undefined) pane.badges.set(id, badge);
        pane.views.change(id, rest);
        this._draw();
        if (Object.keys(rest).length > 0) this._announce('app', pane);
    }

    /** Show the pane or hide it, as its button does. With a kind: show the last one of it, or hide the pane when that is the one shown. */
    toggle(type?: string): void {
        this._toggle(type, 'app');
    }

    /** The pane is on screen. Hiding it closes nothing. */
    get visible(): boolean {
        return this._pane.views.visible;
    }

    set visible(value: boolean) {
        this._setVisible(presenceOn(value), 'app');
    }

    /** What is open in this conversation, as plain data: what `aparte-views-change` told last. */
    get state(): AparteViewsState {
        return this._stateOf(this._pane);
    }

    /**
     * Gives back what was open in a conversation, the first time it is shown: the state kept for it from
     * `aparte-views-change`, a promise of it, or nothing. `null` is a conversation with no message yet.
     */
    get restore(): ((conversation: string | null) => AparteViewsState | null | undefined | Promise<AparteViewsState | null | undefined>) | null {
        return this._restore;
    }

    set restore(restore: ((conversation: string | null) => AparteViewsState | null | undefined | Promise<AparteViewsState | null | undefined>) | null) {
        this._restore = restore;
        this._give();
    }

    /** The conversation whose views are on screen. Set it when no conversation controller holds the chat; `null` is one that has no message yet. */
    get conversation(): string | null {
        return this._conversation;
    }

    set conversation(id: string | null) {
        const pane = this._panes.get(null);
        // Shown before its first conversation was named, as a template may do: it is that one's pane.
        if (!this._told && id !== null && pane?.views.visible && pane.views.open.length === 0 && !this._panes.has(id)) {
            pane.asked = false;
            this._name(pane, id);
        }
        this._told = true;
        this._go(id);
    }

    /** The conversation that had no message yet got its first: its views are now `id`'s. Done by itself with a conversation controller. */
    keepAs(id: string): void {
        this._keepAs(id);
    }

    /** A conversation is gone (deleted, archived): its views are destroyed. */
    forget(conversation: string): void {
        const pane = this._panes.get(conversation);
        if (!pane) return;
        for (const id of [...pane.boxes.keys()]) this._destroy(pane, id);
        this._panes.delete(conversation);
        if (this._conversation !== conversation) return;
        // Still on screen for a moment: what the app kept of it is not asked for, and does not come back alive. It is
        // the next time it is opened, should it come back from the archive.
        this._pane.asked = true;
        this._gone = true;
        this._arrive();
    }

    // ─── Lifecycle ────────────────────────────────────────────────────────

    connectedCallback(): void {
        this._build();
        if (!this.id) this.id = `aparte-views-${++made}`;
        const doc = this.ownerDocument;
        doc.addEventListener('click', this._onPageClick);
        doc.addEventListener('keydown', this._onPageKey);
        this._stops.push(() => { for (const off of this._storesHeard.values()) off(); this._storesHeard.clear(); });
        this._stops.push(() => {
            doc.removeEventListener('click', this._onPageClick);
            doc.removeEventListener('keydown', this._onPageKey);
            onPage.delete(this._me);
        }, subscribeConfigChange(this, () => { this._listen(); this._heedManager(); this._readKinds(); }), onKinds(() => this._readKinds()));
        onPage.add(this._me);
        // A library may draw a button again, as another element: the row keeps one tab stop.
        this._rowWatch ??= new MutationObserver(() => this._syncStops());
        this._rowWatch.observe(this._row, { childList: true, subtree: true });
        if (typeof ResizeObserver !== 'undefined') {
            this._sizes ??= new ResizeObserver(() => {
                // A name too long for its tab fades at its end, and is whole in its tooltip.
                for (const { box, boxes: [name] } of this._tabs.values()) {
                    const cut = name.scrollWidth > name.clientWidth + 1;
                    box.toggleAttribute('data-cut', cut);
                    if (cut) name.title = name.textContent!.trim(); else name.removeAttribute('title');
                }
                if (!this._scrolled) this._reveal(this._stop);
            });
            this._sizes.observe(this._row);
            for (const tab of this._tabs.values()) this._sizes.observe(tab.box);
        }
        if (this.hasAttribute('visible')) this._pane.views.visible = true;
        this._ready = true;
        this._listen();
        this._watchChat();
        this._readKinds();
        this._arrive();
    }

    disconnectedCallback(): void {
        this._ready = false;
        for (const stop of [...this._stops.splice(0), ...this._chatStops.splice(0)]) stop();
        this._rowWatch?.disconnect();
        this._sizes?.disconnect();
        this._splitWatch?.disconnect();
        this._chatWatch?.disconnect();
        this._splitNow = null;
        this._chatNow = null;
        this._heedManager();
        this._offerLines();
        releaseRoles(this);
        // A move takes it out and puts it back: only one that has left lets go of what is in it.
        queueMicrotask(() => {
            if (this.isConnected) return;
            this._agent.stop();
            this._calls.clear();
            for (const pane of this._panes.values()) {
                pane.working.clear();
                for (const id of [...pane.boxes.keys()]) this._destroy(pane, id);
            }
        });
    }

    attributeChangedCallback(name: string, previous: string | null, value: string | null): void {
        if (previous === value) return;
        if (name === 'conversation') { this.conversation = value; return; }
        if (!this._ready || this._reflecting) return;
        if (name === 'visible') { this._setVisible(value !== null, 'app'); return; }
        if (name === 'for') { this._listen(); this._watchChat(); this._readKinds(); }
        this._draw();
    }

    /** Every kind: the page's, the chat's config's, and this pane's own, the last one told of a name. */
    private _readKinds(): void {
        const config = resolveConfig(this._chatNow ?? this);
        this._types = new Map([...kindsOf(aparteGlobalConfig), ...kindsOf(config), ...this._own]);
        for (const pane of this._panes.values()) {
            for (const view of pane.views.open) if (!this._types.has(view.type)) this._destroy(pane, view.id);
        }
        this._offerLines();
        this._soon();
    }

    // ─── The conversations ────────────────────────────────────────────────

    private get _pane(): Pane {
        let pane = this._panes.get(this._conversation);
        if (!pane) {
            pane = {
                views: new OpenViews((type) => this._types.get(type) ?? null),
                boxes: new Map(), working: new Map(), unseen: new Set(), shut: new Set(), badges: new Map(), asked: false, told: false, own: false, wide: false,
            };
            this._panes.set(this._conversation, pane);
        }
        return pane;
    }

    private _idOf(pane: Pane): string | null {
        return [...this._panes].find(([, one]) => one === pane)?.[0] ?? null;
    }

    /** As the person left it: a pane a narrow window hid is still wanted. */
    private _stateOf(pane: Pane): AparteViewsState {
        const { state } = pane.views;
        return { ...state, visible: state.visible || pane.wide };
    }

    private _go(id: string | null): void {
        if (id === this._conversation) return;
        // Nothing was opened there since: its place goes with it, and what was kept is asked for again.
        if (this._gone && this._pane.views.open.length === 0) this._panes.delete(this._conversation);
        this._gone = false;
        this._conversation = id;
        this._stop = null;
        this._arrive();
    }
    /** The conversation on screen was forgotten ({@link forget}). */
    private _gone = false;

    /** A conversation is on screen: with what was open in it, on the side there is room for. */
    private _arrive(): void {
        this._give();
        this._fit();
        this._place();
        this._draw();
    }

    /** Ask the app once for what was open, unless the person was faster. The agent's alone goes behind it. */
    private _give(): void {
        const pane = this._pane;
        if (!this._restore || !this._ready || pane.asked) return;
        pane.asked = true;
        const take = (state: AparteViewsState | null | undefined): void => {
            const late = pane.views.open.length > 0;
            // Its conversation was deleted meanwhile.
            if (![...this._panes.values()].includes(pane)) return;
            if (!state || (late && pane.own)) return;
            if (late) pane.views.putBefore(state); else pane.views.state = state;
            if (pane === this._pane && this._ready) {
                this._fit();
                this._place();
                this._draw();
            }
            // What the app keeps by now is what was opened meanwhile, or nothing once that was closed.
            if (late || pane.told) this._announce('agent', pane);
        };
        const failed = (error: unknown): void => { console.error('[aparte] what was open beside the chat could not be read.', error); };
        try {
            const given = this._restore(this._idOf(pane));
            if (given instanceof Promise) given.then(take).catch(failed);
            else take(given);
        } catch (error) {
            failed(error);
        }
    }

    /** One side at a time shows the chat first; with room for two, the pane is back where it was. */
    private _fit(): void {
        const pane = this._pane;
        if (this._stacked ? !pane.views.visible : !pane.wide) return;
        pane.wide = this._stacked;
        pane.views.visible = !this._stacked;
    }

    private _keepAs(id: string): void {
        const pane = this._panes.get(null);
        const there = this._panes.get(id);
        // Named already, by an app that says the conversation first: its place is there, and empty.
        if (pane && pane.views.open.length > 0 && !there?.views.open.length) this._name(pane, id);
        if (this._conversation === null) this._go(id);
        else this._arrive();
    }

    /** The pane that had no conversation is `id`'s. */
    private _name(pane: Pane, id: string): void {
        this._panes.delete(null);
        this._panes.set(id, pane);
        // What was kept for the one with no name is not the next one's.
        this._tell({ open: [], shown: null, visible: false, conversation: null, by: 'app' });
        this._announce('app', pane);
    }

    // ─── Opening and closing ──────────────────────────────────────────────

    private _openOne(type: string, init: AparteViewInit, by: AparteViewsCause, focus = false): string {
        const { views, shut, unseen } = this._pane;
        const behind = by === 'agent';
        if (!behind) this._pane.own = true;
        const view = views.add(type, init, behind);
        if (!behind) {
            shut.delete(type);
            views.visible = true;
        } else if (!this._isOnScreen(this._pane, view.id)) unseen.add(view.id);
        this._settle(by, !behind);
        // Opened now, so alive now, out of sight or not. What `state` gives back waits to be looked at.
        this._mount(this._pane, view.id);
        if (focus) this._enter(view.id);
        return view.id;
    }

    private _select(id: string, by: AparteViewsCause): void {
        const { views } = this._pane;
        if (!views.find(id) || (views.shown === id && views.visible)) return;
        views.shown = id;
        views.visible = true;
        this._settle(by, true);
    }

    private _close(id: string, by: AparteViewsCause, pane = this._pane): void {
        const view = pane.views.find(id);
        if (!view) return;
        const go = this.dispatchEvent(new CustomEvent<AparteViewCloseDetail>('aparte-view-close', {
            detail: { id, type: view.type, by }, bubbles: true, composed: true, cancelable: true,
        }));
        if (!go) return;
        const here = pane === this._pane;
        const held = here && this._holdsFocus();
        const at = pane.views.ready.indexOf(view);
        pane.views.remove(id);
        this._destroy(pane, id);
        pane.working.delete(id);
        pane.unseen.delete(id);
        pane.badges.delete(id);
        if (by === 'person') pane.shut.add(view.type);
        if (this._stop === id) this._stop = null;
        // Nothing left to look at: the room goes back to the chat.
        if (pane.views.open.length === 0) pane.views.visible = false;
        if (!here) { this._announce(by, pane); return; }
        this._settle(by, true);
        // Whatever held the focus went with the view: its neighbour's tab has it now, or the pane's button.
        if (!held) return;
        if (!pane.views.visible) { this._leave(); return; }
        const left = pane.views.ready;
        this._focusTab((left[Math.min(at, left.length - 1)] ?? pane.views.current)?.id ?? null);
    }

    private _toggle(type: string | undefined, by: AparteViewsCause): void {
        const { views } = this._pane;
        if (type === undefined) { this._setVisible(!views.visible, by); return; }
        if (!this._types.has(type)) return;
        const last = views.lastOf(type);
        if (last !== null && views.visible && views.shown === last) this._setVisible(false, by);
        else if (last === null) this._openOne(type, {}, by, by === 'person');
        else { this._select(last, by); if (by === 'person') this._enter(last); }
    }

    private _setVisible(value: boolean, by: AparteViewsCause): void {
        const { views } = this._pane;
        if (views.visible === value) return;
        const held = !value && this._holdsFocus();
        views.visible = value;
        if (value && views.shown === null) views.shown = views.open[0]?.id ?? null;
        this._settle(by, true);
        if (held) this._leave();
    }

    /** Something changed: draw it, and tell. */
    private _settle(by: AparteViewsCause, place: boolean): void {
        if (place) {
            this._pane.wide = false;
            this._place();
        }
        this._draw();
        this._announce(by);
    }

    private _announce(by: AparteViewsCause, pane = this._pane): void {
        pane.told = true;
        this._tell({ ...this._stateOf(pane), conversation: this._idOf(pane), by });
    }

    private _tell(detail: AparteViewsChangeDetail): void {
        this.dispatchEvent(new CustomEvent<AparteViewsChangeDetail>('aparte-views-change', { detail, bubbles: true, composed: true }));
    }

    // ─── What is in each view ─────────────────────────────────────────────

    private _isOnScreen(pane: Pane, id: string): boolean {
        return pane === this._pane && pane.views.visible && pane.views.current?.id === id;
    }

    /** `was`: what it was told last, whose functions it keeps. */
    private _viewOf(pane: Pane, view: AparteOpenView, was?: AparteView): AparteView {
        const { id } = view;
        const conversation = this._idOf(pane);
        return {
            id, type: view.type, title: pane.views.titleOf(view), data: view.data, shown: this._isOnScreen(pane, id), conversation,
            update: was?.update ?? ((what) => this._change(pane, id, what)),
            close: was?.close ?? (() => this._close(id, 'app', pane)),
        };
    }

    private _mount(pane: Pane, id: string): void {
        const view = pane.views.find(id);
        const type = view && this._types.get(view.type);
        if (!view || !type || pane.boxes.has(id) || !this._ready) return;
        const host = this.ownerDocument.createElement('div');
        host.className = 'aparte-views__view';
        host.setAttribute('role', 'region');
        const box: Box = { host, mounted: null, told: this._viewOf(pane, view), failed: null };
        pane.boxes.set(id, box);
        this._dressBox(pane, id, box);
        // In the page before it is filled: what draws by measuring has something to measure.
        this.append(host);
        try {
            box.mounted = type.mount(host, box.told as AparteView<never>);
            // It closed itself as it was drawn.
            if (pane.boxes.get(id) !== box) box.mounted.destroy();
        } catch (error) {
            console.error(`[aparte] the view "${view.type}" failed to open.`, error);
            // Not what it had begun to draw, which answers nothing. Closed, then opened, it tries again.
            box.failed = this.ownerDocument.createElement('p');
            box.failed.className = 'aparte-views__failed';
            box.failed.setAttribute('role', 'alert');
            host.replaceChildren(box.failed);
            this._dressBox(pane, id, box);
        }
    }

    private _dressBox(pane: Pane, id: string, box: Box): void {
        box.host.hidden = !(pane === this._pane && pane.views.current?.id === id);
        box.host.setAttribute('aria-label', box.told.title);
        const said = this._word('toolFailed');
        if (box.failed && box.failed.textContent !== said) box.failed.textContent = said;
    }

    private _destroy(pane: Pane, id: string): void {
        const box = pane.boxes.get(id);
        if (!box) return;
        pane.boxes.delete(id);
        try { box.mounted?.destroy(); } catch (error) { console.error('[aparte] a view failed to close.', error); }
        box.host.remove();
    }

    private _drawBoxes(): void {
        const here = this._pane;
        const current = here.views.current;
        if (current && here.views.visible) this._mount(here, current.id);
        for (const pane of this._panes.values()) {
            for (const [id, box] of pane.boxes) {
                const view = pane.views.find(id);
                if (!view) continue;
                const was = box.told;
                const next = this._viewOf(pane, view, was);
                box.told = next;
                this._dressBox(pane, id, box);
                if ((Object.keys(next) as (keyof AparteView)[]).every((key) => next[key] === was[key])) continue;
                try { box.mounted?.update(next as AparteView<never>); } catch (error) { console.error('[aparte] a view failed to update.', error); }
            }
        }
    }

    // ─── The row ──────────────────────────────────────────────────────────

    private _build(): void {
        const make = (tag: 'div' | 'p', name: string): HTMLElement => {
            const el = this.ownerDocument.createElement(tag);
            el.className = `aparte-views__${name}`;
            return el;
        };
        if (!this._bar) {
            this._bar = make('div', 'bar');
            this._row = make('div', 'tabs');
            this._row.setAttribute('role', 'toolbar');
            this._add = make('div', 'add');
            this._status = make('p', 'status aparte-sr-only');
            this._status.setAttribute('role', 'status');
            this._none = make('div', 'none');
            for (const part of ['back', 'needs'] as const) this._parts.set(part, make('div', part));
            this._bar.append(this._parts.get('back')!, this._row, this._add, this._parts.get('needs')!, this._status);
            this._row.addEventListener('keydown', this._onRowKey);
            this._row.addEventListener('focusin', this._onRowFocus);
            this._row.addEventListener('auxclick', this._onMiddle);
            // The middle button scrolls the page around where it is pressed, unless it is told not to.
            this._row.addEventListener('mousedown', (event) => { if (event.button === 1) event.preventDefault(); });
            this._row.addEventListener('wheel', this._onWheel, { passive: false });
        }
        // What a page brought back from its HTML holds of another element's row.
        for (const stale of this.querySelectorAll(':scope > .aparte-views__bar, :scope > .aparte-views__none, :scope > .aparte-views__view')) {
            if (stale !== this._bar && stale !== this._none && ![...this._panes.values()].some((pane) => [...pane.boxes.values()].some((box) => box.host === stale))) stale.remove();
        }
        if (this.firstElementChild !== this._bar || this._bar.nextElementSibling !== this._none) this.prepend(this._bar, this._none);
    }

    private _button(box: HTMLElement, ask: Parameters<typeof mountButton>[1] | null): void {
        const had = this._buttons.get(box);
        box.hidden = ask === null;
        if (ask === null) return;
        if (had) had.update(ask);
        else this._buttons.set(box, mountButton(box, ask, { owner: this }));
    }

    /** Once, after everything the app says in the same turn. */
    private _soon(): void {
        if (this._due) return;
        this._due = true;
        queueMicrotask(() => { this._due = false; this._draw(); });
    }

    private _word: (key: Parameters<typeof wordOf>[1], view?: string) => string = () => '';

    private _draw(): void {
        if (!this._ready || !this._bar) return;
        const config = resolveConfig(this._chatNow ?? this);
        const own = config === resolveConfig(this) ? null : config;
        // The row goes with the chat and stands outside it: it wears the chat's kit, icons and words.
        if (own !== this._barConfig) {
            this._barConfig = own;
            for (const el of [this._bar, this._none]) { if (own) attachConfig(el, own); else detachConfig(el); }
        }
        const locale = config.getLocale();
        this._word = (key, view) => wordOf(locale, key).replace('{view}', () => view ?? '');

        const pane = this._pane;
        const current = pane.views.current;
        if (pane.views.visible && current) pane.unseen.delete(current.id);
        this._reflecting = true;
        this.toggleAttribute('visible', pane.views.visible);
        this._reflecting = false;

        this._drawBoxes();
        this._drawTabs(pane, current);
        const offers = this._offers();
        this._drawAdd(offers);
        this._drawNone(current === null, offers);
        this._drawAround();
        this._drawToggles();
    }

    private _drawTabs(pane: Pane, current: AparteOpenView | null): void {
        const views = pane.views.ready;
        if (this._drawn !== pane) {
            this._drawn = pane;
            for (const id of [...this._tabs.keys()]) this._dropTab(id);
            this._revealed = null;
        }
        for (const id of [...this._tabs.keys()]) if (!views.some((view) => view.id === id)) this._dropTab(id);
        this._row.hidden = views.length === 0;
        this._row.setAttribute('aria-label', this.getAttribute('label') || this._word('viewsLabel'));
        for (const view of views) {
            const title = pane.views.titleOf(view);
            const shown = view.id === current?.id;
            const icon = view.icon ?? this._types.get(view.type)!.icon ?? null;
            const name = {
                label: title, icon, badge: pane.badges.get(view.id) ?? null, pressed: shown, emphasis: 'quiet' as const, size: 'sm' as const,
                onAct: () => { this._select(view.id, 'person'); pane.boxes.get(view.id)?.mounted?.focus?.(); },
            };
            const cross = {
                label: this._word('viewClose', title), icon: 'close', iconOnly: true, emphasis: 'quiet' as const, size: 'sm' as const,
                onAct: () => this._close(view.id, 'person'),
            };
            let tab = this._tabs.get(view.id);
            if (!tab) {
                const boxes = ['name', 'cross'].map((part) => {
                    const el = this.ownerDocument.createElement('span');
                    el.className = `aparte-views__${part}`;
                    return el;
                }) as [HTMLElement, HTMLElement];
                const box = this.ownerDocument.createElement('span');
                box.className = 'aparte-views__tab';
                box.dataset['view'] = view.id;
                box.append(...boxes);
                this._row.append(box);
                tab = { title: '', box, boxes, name: mountButton(boxes[0], name, { owner: this }), cross: mountButton(boxes[1], cross, { owner: this }) };
                this._tabs.set(view.id, tab);
            } else {
                tab.name.update(name);
                tab.cross.update(cross);
            }
            // Measured again, which its size alone would not ask for: one long name may take the place of another.
            if (tab.title !== title) {
                tab.title = title;
                this._sizes?.unobserve(tab.box);
                this._sizes?.observe(tab.box);
            }
            tab.box.toggleAttribute('data-shown', shown);
            const mark = this._markOf(pane, view.id);
            if (mark) tab.box.dataset['mark'] = mark; else delete tab.box.dataset['mark'];
        }
        order(this._row, views.map((view) => this._tabs.get(view.id)!.box));
        const id = current?.id ?? null;
        // Another one is shown: a Tab key reaches it, unless the person is moving along the row.
        if (id !== this._stop && !this._row.contains(activeElementIn(this._row))) this._stop = id;
        this._syncStops();
        if (id !== this._revealed && pane.views.visible) { this._revealed = id; this._reveal(id); }
    }

    private _dropTab(id: string): void {
        const tab = this._tabs.get(id)!;
        this._tabs.delete(id);
        tab.name.destroy();
        tab.cross.destroy();
        this._sizes?.unobserve(tab.box);
        tab.box.remove();
    }

    /** What can be opened: a kind, one more each time; and what this conversation has, by name. */
    private _offers(): { kinds: Offer[]; has: Offer[] } {
        return {
            kinds: this._listed().map((type) => ({ key: type.id, type: type.id, init: {}, label: nameOf(type), icon: type.icon ?? null, keys: type.keys ? shortcutText(type.keys) : null })),
            has: [...this._types.values()].flatMap((type) => this._itemsOf(type).map((item) => {
                const { id, label, icon, data } = item;
                return { key: `${type.id} ${id}`, type: type.id, init: { id, label, icon, data }, label, icon: icon ?? type.icon ?? null, keys: null };
            })),
        };
    }

    /** What a kind finds in the conversation. One that fails offers nothing, and keeps no other view from opening. */
    private _itemsOf(type: AparteViewType): readonly AparteViewItem[] {
        try {
            return type.items?.(this._conversation) ?? [];
        } catch (error) {
            console.error(`[aparte] what the "${type.id}" views have in this conversation could not be read.`, error);
            return [];
        }
    }

    private _take(offer: Offer): void {
        this._openOne(offer.type, offer.init, 'person', true);
    }

    private _drawAdd({ kinds, has } = this._offers()): void {
        this._add.hidden = kinds.length + has.length === 0;
        if (this._add.hidden) return;
        const entry = ({ key, label, icon, keys }: Offer) => ({ id: key, label, icon, keys });
        const ask = {
            label: this._word('viewOpen'),
            trigger: { label: this._word('viewOpen'), icon: plusIcon, iconOnly: true, size: 'sm' as const },
            entries: [
                ...kinds.map(entry),
                ...(has.length > 0 ? [{ kind: 'separator' as const }, { kind: 'group' as const, label: this._word('viewsInConversation'), entries: has.map(entry) }] : []),
            ],
            // What the conversation has may have changed since.
            onOpenChange: (open: boolean) => { if (open) this._drawAdd(); },
            onAct: (key: string) => {
                const offer = [...kinds, ...has].find((one) => one.key === key);
                if (offer) this._take(offer);
            },
        };
        if (this._menu) this._menu.update(ask);
        else this._menu = mountMenu(this._add, ask, { owner: this });
    }

    private _listed(): AparteViewType<never>[] {
        return [...this._types.values()].filter((type) => type.listed !== false);
    }

    /** Nothing open: what can be, a button each. */
    private _drawNone(on: boolean, { kinds, has }: { kinds: Offer[]; has: Offer[] }): void {
        const none = this._none;
        none.hidden = !on;
        if (!on) return;
        const heading = (name: string, text: string): HTMLElement => {
            let el = none.querySelector<HTMLElement>(`:scope > .aparte-views__${name}`);
            if (!el) {
                el = this.ownerDocument.createElement('p');
                el.className = `aparte-views__${name}`;
            }
            if (el.textContent !== text) el.textContent = text;
            return el;
        };
        const offers = [...kinds, ...has];
        const boxes = new Map([...none.querySelectorAll<HTMLElement>(':scope > [data-opens]')].map((box) => [box.dataset['opens']!, box]));
        for (const [id, box] of boxes) {
            if (offers.some((offer) => offer.key === id)) continue;
            this._buttons.get(box)?.destroy();
            this._buttons.delete(box);
            box.remove();
        }
        for (const { key } of offers) {
            if (boxes.has(key)) continue;
            const box = this.ownerDocument.createElement('div');
            box.className = 'aparte-views__kind';
            box.dataset['opens'] = key;
            boxes.set(key, box);
        }
        const over = heading('group', this._word('viewsInConversation'));
        over.hidden = has.length === 0;
        // Only what is out of place moves: a button that is moved loses the focus, and the click on it.
        const boxOf = (offer: Offer): HTMLElement => boxes.get(offer.key)!;
        order(none, [heading('title', this._word('viewsEmpty')), ...kinds.map(boxOf), over, ...has.map(boxOf)]);
        for (const offer of offers) {
            const { label, icon, keys } = offer;
            this._button(boxOf(offer), { label, icon, keys, shape: 'block', emphasis: 'quiet', onAct: () => this._take(offer) });
        }
    }

    /** What a pane that covers the chat owes the person: the way back, and that the chat waits for them. */
    private _drawAround(): void {
        const covers = this._pane.views.visible && this._stacked;
        this._button(this._parts.get('back')!, covers ? {
            label: this._word('viewsBack'), icon: chevronLeftIcon, iconOnly: true, emphasis: 'quiet', size: 'sm',
            onAct: () => this._setVisible(false, 'person'),
        } : null);
        this._button(this._parts.get('needs')!, covers && this._asking > 0 ? {
            label: this._word('conversationWaiting'), size: 'sm', emphasis: 'solid', tone: 'primary', onAct: () => this._toQuestion(),
        } : null);
    }

    /** One tab stop in the row; the crosses are reached with the pointer, and by Delete on their tab. */
    private _syncStops(): void {
        const ids = [...this._tabs.keys()];
        if (this._stop === null || !ids.includes(this._stop)) this._stop = this._pane.views.current?.id ?? ids[0] ?? null;
        for (const [id, tab] of this._tabs) {
            tab.boxes.forEach((box, i) => {
                const el = box.querySelector<HTMLElement>(FOCUSABLE);
                const at = i === 0 && id === this._stop ? 0 : -1;
                if (el && el.tabIndex !== at) el.tabIndex = at;
            });
        }
    }

    private _focusTab(id: string | null): void {
        if (id === null) return;
        this._stop = id;
        this._tabs.get(id)?.name.focus();
        this._syncStops();
        this._reveal(id);
    }

    /** The row scrolls to a tab; the page does not. */
    private _reveal(id: string | null): void {
        const box = id === null ? null : this._tabs.get(id)?.box;
        if (!box) return;
        this._scrolled = false;
        const [row, tab] = [this._row.getBoundingClientRect(), box.getBoundingClientRect()];
        if (tab.left < row.left) this._row.scrollLeft -= row.left - tab.left;
        else if (tab.right > row.right) this._row.scrollLeft += tab.right - row.right;
    }

    private _tabUnder(target: EventTarget | null): string | null {
        const box = target instanceof Element ? target.closest<HTMLElement>('.aparte-views__tab') : null;
        return box && this._row.contains(box) ? box.dataset['view'] ?? null : null;
    }

    private readonly _onRowFocus = (event: FocusEvent): void => {
        const id = this._tabUnder(event.target);
        if (id === null || id === this._stop) return;
        this._stop = id;
        this._syncStops();
    };

    private readonly _onRowKey = (event: KeyboardEvent): void => {
        const id = this._tabUnder(event.target);
        if (id === null || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
        const ids = this._pane.views.ready.map((view) => view.id);
        const at = ids.indexOf(id);
        const forth = getComputedStyle(this).direction === 'rtl' ? 'ArrowLeft' : 'ArrowRight';
        const back = forth === 'ArrowRight' ? 'ArrowLeft' : 'ArrowRight';
        const to = event.key === forth ? (at + 1) % ids.length : event.key === back ? (at - 1 + ids.length) % ids.length
            : event.key === 'Home' ? 0 : event.key === 'End' ? ids.length - 1 : -1;
        if (to < 0 && event.key !== 'Delete') return;
        event.preventDefault();
        if (to < 0) this._close(id, 'person');
        else this._focusTab(ids[to]!);
    };

    private readonly _onMiddle = (event: MouseEvent): void => {
        const id = event.button === 1 ? this._tabUnder(event.target) : null;
        if (id === null) return;
        event.preventDefault();
        this._close(id, 'person');
    };

    private readonly _onWheel = (event: WheelEvent): void => {
        const row = this._row;
        if (event.ctrlKey || row.scrollWidth <= row.clientWidth || Math.abs(event.deltaY) <= Math.abs(event.deltaX)) return;
        event.preventDefault();
        this._scrolled = true;
        row.scrollLeft += getComputedStyle(this).direction === 'rtl' ? -event.deltaY : event.deltaY;
    };

    // ─── The focus ────────────────────────────────────────────────────────

    private _holdsFocus(): boolean {
        const active = activeElementIn(this);
        return !!active && active !== this && this.contains(active);
    }

    /** The person opened it: they go on in it. */
    private _enter(id: string): void {
        const box = this._pane.boxes.get(id);
        if (box?.mounted?.focus) { box.mounted.focus(); return; }
        const wanted = (): HTMLElement | null => box?.host.querySelector<HTMLElement>('[autofocus], [data-autofocus]') ?? null;
        const now = wanted();
        if (now) { now.focus(); return; }
        this._focusTab(id);
        // A framework draws a turn later: what it wants the focus on takes it, unless the person has moved.
        requestAnimationFrame(() => { if (this._row.contains(activeElementIn(this._row))) wanted()?.focus(); });
    }

    /** The pane went, and the focus with it: its button has it, or the message box. */
    private _leave(): void {
        const button = this._toggles().find((el) => el.getClientRects().length > 0);
        (button ?? this._chatNow?.querySelector<HTMLElement>('aparte-composer-input [contenteditable]'))?.focus();
    }

    // ─── The page: buttons, shortcuts, the split ──────────────────────────

    private _toggles(): HTMLElement[] {
        const root = rootOf(this);
        const found = [...root.querySelectorAll<HTMLElement>(`[${TOGGLE}]`)];
        if (root !== this.ownerDocument) found.push(...this.ownerDocument.querySelectorAll<HTMLElement>(`[${TOGGLE}]`));
        return found.filter((el) => this._drives(el));
    }

    private _drives(button: HTMLElement): boolean {
        if (inRenderedContent(button)) return false;
        const named = button.getAttribute(TOGGLE);
        return named ? named === this.id : rootOf(this).querySelector('aparte-views') === this;
    }

    private _drawToggles(): void {
        const { views } = this._pane;
        const working = views.visible ? null : [...this._pane.working].filter(([, calls]) => calls.size > 0).pop()?.[0] ?? null;
        const id = views.visible ? null : working ?? [...this._pane.unseen].pop() ?? null;
        const view = views.find(id);
        const said = view ? this._word('viewsNew', views.titleOf(view)) : '';
        for (const button of this._toggles()) {
            button.setAttribute('aria-expanded', String(views.visible));
            button.setAttribute('aria-controls', this.id);
            if (view) button.dataset['mark'] = working ? 'working' : 'new'; else delete button.dataset['mark'];
            const words = button.querySelector<HTMLElement>(`[${MARK}]`);
            if (words) { words.textContent = said; words.hidden = !view; }
            else if (view) button.setAttribute('aria-description', said);
            else button.removeAttribute('aria-description');
        }
    }

    private readonly _onPageClick = (event: Event): void => {
        const button = (eventOrigin(event) as HTMLElement | null)?.closest?.<HTMLElement>(`[${TOGGLE}]`);
        if (button && this._drives(button)) this._toggle(undefined, 'person');
    };

    private readonly _onPageKey = (event: KeyboardEvent): void => {
        if (event.defaultPrevented || event.isComposing) return;
        const type = this._heard(event);
        if (!type || paneFor(event) !== this._me) return;
        event.preventDefault();
        if (!event.repeat) this._toggle(type.id, 'person');
    };

    private _heard(event: KeyboardEvent): AparteViewType<never> | undefined {
        return this._listed().find((one) => one.keys && isShortcut(event, one.keys));
    }

    private _split(): Split | null {
        return this.closest<Split>('aparte-split');
    }

    /** Which side of a split holds a node. */
    private _sideOf(split: Split, node: Node): 'start' | 'end' | null {
        const at = [...split.children].filter((el) => !el.classList.contains('aparte-split__handle')).findIndex((el) => el.contains(node));
        return at === 0 ? 'start' : at === 1 ? 'end' : null;
    }

    /** Put the pane on screen, or give its room back to the chat. */
    private _place(): void {
        if (!this._ready) return;
        const visible = this._pane.views.visible;
        const split = this._splitNow;
        const side = split && this._sideOf(split, this);
        if (!split || !side) { this.hidden = !visible; return; }
        const chat = side === 'end' ? 'start' : 'end';
        if (visible) {
            // Two sides first, from the chat alone: the split moves from what is on screen.
            if (split.single) split.single = false;
            if (split.pane !== side) split.pane = side;
        } else {
            if (split.pane !== chat) split.pane = chat;
            if (!split.single) split.single = true;
        }
    }

    /** The split changed by itself, or by a button of the app. */
    private readonly _onSplit = (): void => {
        const split = this._splitNow;
        const side = split && this._sideOf(split, this);
        if (!split || !side) return;
        const { views } = this._pane;
        const stacked = split.hasAttribute('data-stacked');
        if (stacked !== this._stacked) {
            this._stacked = stacked;
            this._fit();
            this._place();
            this._draw();
            return;
        }
        const visible = stacked || split.single ? split.pane === side : true;
        if (visible !== views.visible) { views.visible = visible; this._settle('person', true); }
    };

    // ─── The chat, and the agent in it ────────────────────────────────────

    private _chat(): HTMLElement | null {
        const id = this.getAttribute('for');
        if (id) return rootOf(this).querySelector<HTMLElement>(`[id="${cssEscape(id)}"]`); // safe-attr: a selector, not markup — cssEscape() is the right escape here.
        return this._split()?.querySelector<HTMLElement>('aparte-chat, [data-aparte-chat]') ?? null;
    }

    private _listen(): void {
        const split = this._split();
        if (split !== this._splitNow) {
            this._splitWatch?.disconnect();
            this._splitNow = split;
            this._stacked = split?.hasAttribute('data-stacked') ?? false;
            if (split) {
                this._splitWatch ??= new MutationObserver(this._onSplit);
                this._splitWatch.observe(split, { attributes: true, attributeFilter: ['data-stacked', 'pane', 'single'] });
            }
        }
        const chat = this._chat();
        if (chat === this._chatNow) return;
        for (const stop of this._chatStops.splice(0)) stop();
        this._chatNow = chat;
        this._asked.clear();
        this._offerLines();
        this._heedManager();
        if (!chat) return;
        // The page's config hears every chat of the page: a chat with a config of its own tells it too.
        this._chatStops.push(aparteGlobalConfig.observeRunEvents((event, { messageId }) => {
            // Told with every word: the reply is looked for in the whole thread, and only for what may change something.
            const unnamed = !this._told && openConversationOf(chat) !== this._conversation;
            // It may have left something to open: a document, a sub-agent's work.
            const left = (event.type === 'tool-resolved' || event.type === 'run-done') && [...this._types.values()].some((type) => type.items);
            if (!unnamed && !left && !this._agent.heeds(event, messageId)) return;
            const here = !!chat.querySelector(`[message-id="${cssEscape(messageId)}"]`); // safe-attr: a selector, not markup — cssEscape() is the right escape here.
            if (here) this._sync(false);
            // A conversation that goes on out of sight opens nothing here; a call begun here ends wherever the chat is.
            if (here || this._agent.has(messageId)) this._agent.hear(event, messageId);
            if (here) this._hearOut(chat);
            if (here && left) this._readItems();
        }));
        this._chatStops.push(resolveConfig(chat).observeElicitations(({ request, settled }) => {
            if (request.target && !chat.contains(request.target)) return;
            this._asked.add(request);
            this._draw();
            void settled.then(() => { this._asked.delete(request); this._draw(); });
        }));
        const onLeave = (): void => this._sync(true);
        for (const name of ['aparte-conversation-loaded', 'aparte-reset-done'] as const) {
            chat.addEventListener(name, onLeave);
            this._chatStops.push(() => chat.removeEventListener(name, onLeave));
        }
        // The first one it meets: what an app opened before that is that conversation's.
        this._sync(this._met);
        this._met = true;
    }

    private readonly _storesHeard = new Map<object, () => void>();
    /**
     * A run that fails may say no end of its own (a server that breaks off): its reply does, where it is written. The
     * page hears nothing of it once the chat shows another conversation.
     */
    private _hearOut(chat: HTMLElement): void {
        const store = chatStoreNear(chat);
        if (!store || this._storesHeard.has(store)) return;
        this._storesHeard.set(store, store.hear((type, detail) => {
            if (type === 'aparte-message-error') this._agent.over(String(detail['messageId']));
            if (!/^aparte-message-(?:done|aborted|error)$/.test(type)) return;
            // Its reply is over, and the store may be that of a conversation nobody comes back to.
            this._storesHeard.get(store)?.();
            this._storesHeard.delete(store);
        }));
    }

    /** The chat may come after its views, and another may take its place. */
    private _watchChat(): void {
        this._chatWatch ??= new MutationObserver(() => {
            // Asked with every token of a reply: the answer is there without a search.
            if (this._chatNow?.isConnected || this._chat() === this._chatNow) return;
            this._listen();
            this._readKinds();
        });
        this._chatWatch.disconnect();
        this._chatWatch.observe(this.hasAttribute('for') ? rootOf(this) : this._splitNow ?? rootOf(this), { childList: true, subtree: true });
    }

    /** A conversation the manager deletes or archives takes its views with it. */
    private _heedManager(): void {
        const manager = this._ready ? resolveConfig(this._chatNow ?? this).getConversationManager() ?? null : null;
        if (manager === this._managerNow) return;
        this._managerNow = manager;
        this._unheed?.();
        this._unheed = null;
        if (!manager) return;
        const idsOf = (list: AparteConversationManager['conversations']): string[] => list.filter((one) => !one.archivedAt).map((one) => one.id);
        let known = idsOf(manager.conversations);
        this._unheed = manager.subscribe((list) => {
            const now = idsOf(list);
            for (const id of known) if (!now.includes(id)) this.forget(id);
            known = now;
        });
    }

    /** Follow the chat to its conversation. `left`: it went to another; else one with no message yet may have got its name. */
    private _sync(left: boolean): void {
        if (this._told) return;
        const id = openConversationOf(this._chatNow);
        if (id === this._conversation) return;
        if (!left && this._conversation === null && id !== null) this._keepAs(id);
        else this._go(id);
    }

    /** The Open buttons of the chat's lines: told once for a config, whatever the number of panes on it. */
    private _offerLines(): void {
        const config = this._ready && this._chatNow ? resolveConfig(this._chatNow) : null;
        const said = [...this._types.values()].flatMap((type) => (type.opens ? [`${type.id} ${type.label} ${Object.keys(type.opens).join()}`] : [])).join('\n');
        // Telling it draws the chat's lines again: only when there is something new to tell.
        if (this._offered?.config === config && this._offered.said === said) return;
        this._unoffer?.();
        this._unoffer = null;
        this._offered = { config, said };
        if (!config || !said) return;
        this._unoffer = config.registerToolLineProvider((call) => {
            const tool = call.toolCall?.name ?? '';
            for (const type of this._types.values()) {
                const init = type.opens?.[tool]?.(call);
                if (!init) continue;
                return {
                    open: {
                        label: this._word('viewOpenIn', type.label),
                        onOpen: (row) => {
                            // Several chats on one config: the pane beside the one that was pressed.
                            const pane = [...onPage].find((one) => one.goesWith(row)) ?? this._me;
                            pane.open(type.id, init);
                        },
                    },
                };
            }
            return undefined;
        });
    }

    /** Once what the chat keeps of the answer is written. */
    private _readItems(): void {
        if (this._itemsDue) return;
        this._itemsDue = true;
        setTimeout(() => {
            this._itemsDue = false;
            this._draw();
        }, 0);
    }

    private _markOf(pane: Pane, id: string): 'working' | 'new' | null {
        return pane.working.get(id)?.size ? 'working' : pane.unseen.has(id) ? 'new' : null;
    }

    /** `pane`: the conversation the call was made in. */
    private _began(type: string, call: string, pane: Pane): void {
        if (pane.shut.has(type) || ![...this._panes.values()].includes(pane)) return;
        const had = pane.views.open.length;
        const unique = this._types.get(type)?.unique;
        const view = pane.views.add(type, unique ? {} : { id: `${type}:agent` }, true);
        this._calls.set(call, { pane, id: view.id });
        pane.working.set(view.id, (pane.working.get(view.id) ?? new Set()).add(call));
        if (!this._isOnScreen(pane, view.id)) {
            pane.unseen.add(view.id);
            if (pane === this._pane) this._status.textContent = this._word('viewsNew', pane.views.titleOf(view));
        }
        this._draw();
        if (pane.views.open.length !== had) this._announce('agent', pane);
    }

    private _ended(call: string): void {
        const at = this._calls.get(call);
        if (!at) return;
        this._calls.delete(call);
        const calls = at.pane.working.get(at.id);
        calls?.delete(call);
        if (!calls?.size) at.pane.working.delete(at.id);
        this._draw();
    }

    private _toQuestion(): void {
        this._setVisible(false, 'person');
        const chat = this._chatNow;
        const panel = chat?.querySelector('[data-aparte-panel]');
        ((panel && focusIn(panel)) || chat?.querySelector<HTMLElement>('aparte-composer-input [contenteditable]'))?.focus();
    }
}

/** Several panes hear the key: it is for the one the person is in, else for the first on screen. */
function paneFor(event: KeyboardEvent): Neighbour | undefined {
    const hear = [...onPage].filter((one) => one.hears(event));
    const drawn = hear.filter((one) => one.isDrawn());
    const among = drawn.length > 0 ? drawn : hear;
    return among.find((one) => one.hasFocus()) ?? among[0];
}

const nameOf = (type: AparteViewType<never>): string => (type.hint ? `${type.label} ${type.hint}` : type.label);

/** Define `<aparte-views>`, unless another copy of core already has. */
export function defineViews(): void {
    deferHydrationOf(AparteViews);
    if (!customElements.get('aparte-views')) customElements.define('aparte-views', AparteViews);
}
