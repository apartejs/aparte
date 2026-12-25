import { fromLayer } from '../../roles/page.js';
import { resolveConfig } from '../../config/index.js';
import { presenceOn } from '../../utils/presence.js';
import { activeElementIn, eventOrigin, rootOf } from '../../utils/event-target.js';
import { inRenderedContent } from '../../utils/rendered-content.js';
import { foldText, filterConversationRows } from '../../utils/fold-text.js';
import { deferHydrationOf } from '../../interop/defer-hydration.js';
import { answersEscape, mustAnswerFirst } from '../../utils/escape-key.js';
import { wordOf } from '../../config/locale.js';

/** Detail of `aparte-sidebar-toggle`: the state just entered. */
export interface AparteSidebarToggleDetail {
    collapsed: boolean;
    /** True while the sidebar is a drawer: the window is under the breakpoint, or it is in a floating chat's card. */
    drawer: boolean;
}

/** The window width under which the sidebar becomes a drawer. Mirrored in `sidebar.css`. */
const DRAWER_QUERY = '(max-width: 48rem)';

/**
 * The column beside the chat — conversations, a new-chat button, a search field, an
 * account row — as an element, because it has behaviour: it collapses, it becomes a
 * drawer on a narrow window, and its search field filters the conversation list.
 *
 * What it does NOT own is its content. Children are yours, in the order you want them:
 * a `.aparte-sidebar__header`, a `.aparte-sidebar__search`, a `.aparte-sidebar__body`
 * holding the `<aparte-conversation-list>`, a `.aparte-sidebar__footer`. The
 * stylesheet lays those out and draws nothing you did not put there — the recipe
 * (`.aparte-sidebar`, in `styles/shell/sidebar.css`) is the look, this element is
 * the three behaviours.
 *
 * **Collapse.** `collapsed` is an attribute, reflected, so the host can set it, read
 * it and persist it. Any element carrying `data-aparte-sidebar-toggle` anywhere on
 * the page toggles its sidebar: the one it is in, else the one of the `.aparte-app-shell`
 * it is in, else the first of the page (or the one whose id the attribute names). So
 * a hamburger in the header needs no script — and the sidebar keeps `aria-expanded`
 * and `aria-controls` on that control in step, whoever changed the state (it gives
 * itself an id when the host wrote none). `aparte-sidebar-toggle` fires on every
 * change, whoever caused it.
 *
 * **Drawer.** Under 48rem of window the sidebar leaves the flow and slides over the
 * page (`data-drawer`, set by the element from a media query); open, it draws a
 * scrim, moves the focus to its first focusable child, closes on Escape from anywhere
 * on the page or on a click outside, and hands the focus back to the control that
 * opened it. Nothing here is a portal: the drawer is the same element in the same
 * place, positioned fixed, which is all a sidebar needs and what a dialog would not
 * get away with. Collapsed — folded as a column or slid off as a drawer — it carries
 * `inert` and `aria-hidden`, so nothing invisible keeps a tab stop.
 *
 * **Rail.** `collapsed="rail"` folds the column to `--aparte-sidebar-rail-width` and keeps it
 * in the flow: the children marked `data-rail` stay (icon buttons, an avatar), the rest and the
 * `.aparte-sidebar__label` texts hide, and it takes no `inert`. `collapsed` is still true, so a
 * toggle reads it as folded; the app swaps `collapsed` for `rail` itself, which is its call.
 *
 * **In the floating chat.** Inside `<aparte-launcher>` the chat is a card a few hundred pixels
 * wide in the widest window, so a sidebar that is the direct child of the card's
 * `.aparte-app-shell` follows the chat and not the window: a drawer in the card, held by the
 * shell, whose scrim covers the card and not the page; a column again once the chat fills the
 * window (maximized, unless `maximizable="panel"`, which is still narrow); and closed when the
 * chat closes. `breakpoint="none"` keeps it a column there too. Anywhere else in a card it
 * follows the window, as it does on a page.
 *
 * **Search.** An input carrying `data-aparte-sidebar-search` filters the conversation
 * list below it by title as the user types — rows that do not match are hidden, and a
 * date group with nothing left hides with them. Client-side, on the titles the list
 * already has: an index over message bodies is the storage adapter's business.
 *
 * @element aparte-sidebar
 *
 * @attr {boolean|"rail"} collapsed - Hidden (in the flow) or closed (as a drawer). `collapsed="rail"` folds the column to a narrow rail that stays usable instead of to nothing. Reflected; set it to start closed.
 * @attr {string} breakpoint - The window width under which the sidebar becomes a drawer: a length (default `48rem`), or `none` for a column that never does, in a floating chat's card included.
 * @attr {boolean} data-drawer - Reflected BY the element while the window is narrower than `breakpoint` (48rem unless you set it), and in the card of an `<aparte-launcher>` when it is the direct child of the card's `.aparte-app-shell`. Read-only.
 *
 * @fires {CustomEvent<AparteSidebarToggleDetail>} aparte-sidebar-toggle - The sidebar opened or closed, by a toggle, by Escape, by a click on the scrim or by `collapsed` being set. Bubbles.
 *
 * @cssprop [--aparte-sidebar-width=260px] - Width of the column, and of the drawer.
 * @cssprop [--aparte-sidebar-rail-width=56px] - Width of the column folded to a rail (`collapsed="rail"`).
 * @cssprop [--aparte-sidebar-inset=var(--aparte-space-4)] - The inline inset of the four
 *   regions (header, search, body, footer): one value, so their content stands on one axis.
 * @cssprop [--aparte-sidebar-bg=var(--aparte-surface-2)] - Its ground.
 *
 * @example
 * <!-- The sidebar alone, as a column: its header, a search field that filters the list,
 *      the list, a footer. The shell it sits in — header, chat — is the app-shell guide's.
 *      breakpoint="none" keeps it a column at any width; without it, under 48rem of
 *      window it becomes a drawer behind a [data-aparte-sidebar-toggle] control. -->
 * <aparte-sidebar breakpoint="none" style="height: 22rem">
 *   <div class="aparte-sidebar__header">
 *     <span class="aparte-sidebar__brand">aparté</span>
 *     <button class="aparte-btn aparte-btn--icon aparte-btn--sm" type="button" aria-label="New chat">
 *       <aparte-icon name="edit"></aparte-icon>
 *     </button>
 *   </div>
 *   <div class="aparte-sidebar__search aparte-field-group">
 *     <input class="aparte-field aparte-field--sm" type="search" placeholder="Search conversations" data-aparte-sidebar-search>
 *   </div>
 *   <div class="aparte-sidebar__body">
 *     <aparte-conversation-list active-id="c1"></aparte-conversation-list>
 *   </div>
 *   <div class="aparte-sidebar__footer">
 *     <span class="aparte-avatar aparte-avatar--sm">P</span> Paul
 *   </div>
 * </aparte-sidebar>
 * <script>
 *   const day = 864e5;
 *   document.querySelector('aparte-conversation-list').conversations = [
 *     { id: 'c1', title: 'Deploy checklist', updatedAt: Date.now() },
 *     { id: 'c2', title: 'Rename the segment types', updatedAt: Date.now() - day },
 *     { id: 'c3', title: 'Tokens, not selectors', updatedAt: Date.now() - 4 * day },
 *     { id: 'c4', title: 'The first release', updatedAt: Date.now() - 60 * day },
 *   ];
 * </script>
 */
export class AparteSidebar extends HTMLElement {
    static get observedAttributes(): string[] {
        return ['collapsed', 'breakpoint'];
    }

    private _media: MediaQueryList | null = null;
    private _scrim: HTMLElement | null = null;
    /** The control that last opened the drawer, to hand the focus back to. */
    private _opener: HTMLElement | null = null;
    private _lastCollapsed: boolean | null = null;
    private _lastRail = false;

    /**
     * `connectedCallback` has run and the element knows what its markup asked for.
     *
     * Not `isConnected`: during an UPGRADE the element is already in the document, so
     * `attributeChangedCallback` fires for every authored attribute — connected, and
     * before `connectedCallback` — which is the ordinary case for a server-rendered
     * `<aparte-sidebar collapsed>` upgraded when the module loads. Announcing there
     * tells the host its sidebar just closed when all that happened is that the markup
     * was read, and says `drawer: false` because the media query has not run yet.
     */
    private _ready = false;

    /**
     * The host (or the markup) asked for the column to be folded, so widening the
     * window must not unfold it. Only a collapse taken OUTSIDE the drawer state counts:
     * dismissing an overlay says nothing about what a wide window should show.
     */
    private _closedByHost = false;

    /**
     * `_closedByHost` has been taken from the markup once. A re-parent runs
     * `connectedCallback` again, and by then `collapsed` may be the BREAKPOINT's own
     * write — a drawer closes itself on the way in — so reading it back a second time
     * records the element's own doing as the host's word and the column never reopens.
     * Like `_initialCaptured` on `<aparte-split>`, it must survive the move.
     */
    private _hostIntentSeeded = false;

    /** Raised around `_applyDrawer`'s own writes, so the breakpoint is never read as a host's intent. */
    private _auto = false;

    /** The floating chat this sidebar is in, if any: its size decides the drawer, not the window's. */
    private _launcher: Element | null = null;
    private _launcherWatch: MutationObserver | null = null;

    /**
     * The element wrote `inert`/`aria-hidden` and may take them back. A host that inerts
     * the sidebar behind its own modal wrote them itself, and `_syncHidden` runs on every
     * breakpoint re-evaluation: without this it would un-inert the page behind the overlay.
     * Same convention as `_relabel`, which leaves a host-authored `aria-label` alone.
     */
    private _ownHidden = false;
    /** The query `filter()` was last given, kept so the sidebar's no-match can follow its lists. */
    private _query = '';
    /** Watches the lists' own `data-no-match` and `loading`, which change with their renders. */
    private _listWatch: MutationObserver | null = null;

    /** Whether the sidebar is collapsed (hidden in the flow, or closed as a drawer). */
    get collapsed(): boolean {
        return this.hasAttribute('collapsed');
    }

    set collapsed(value: boolean) {
        this.toggleAttribute('collapsed', presenceOn(value));
    }

    /**
     * A rail is a column folded to `--aparte-sidebar-rail-width` that stays in the flow and
     * stays usable (`collapsed="rail"`). Only in the flow: a drawer is open or closed, and a
     * closed one is off-screen whatever its attribute says.
     */
    private _rail(): boolean {
        return this.getAttribute('collapsed') === 'rail' && !this.drawer;
    }

    /** True while the sidebar is a drawer: the window is under the breakpoint, or it is in a floating chat's card. */
    get drawer(): boolean {
        return this.hasAttribute('data-drawer');
    }

    connectedCallback(): void {
        if (!this.classList.contains('aparte-sidebar')) this.classList.add('aparte-sidebar');
        if (!this.getAttribute('role')) this.setAttribute('role', 'complementary');
        this._relabel();
        // Before the breakpoint runs, and only the FIRST time: whatever the markup asked
        // for is the host's word. On a later connect `collapsed` may be our own.
        if (!this._hostIntentSeeded) {
            this._closedByHost = this.collapsed;
            this._hostIntentSeeded = true;
        }
        this.addEventListener('input', this._onInput);
        if (typeof MutationObserver === 'function') {
            this._listWatch = new MutationObserver((records) => {
                if (records.some((r) => r.target !== this)) this._syncNoMatch();
            });
            this._listWatch.observe(this, { subtree: true, attributes: true, attributeFilter: ['data-no-match', 'loading'] });
        }
        // On the DOCUMENT, not on the element: an overlay that only answers Escape when
        // the focus is already inside it answers nobody — the focus is on the page the
        // drawer is covering.
        document.addEventListener('keydown', this._onKeydown);
        answersEscape(this, (e) => {
            if (!this.drawer || this.collapsed || this._inModalDialog(e) || !mustAnswerFirst(e, this)) return false;
            this.close();
            return true;
        });
        document.addEventListener('click', this._onDocumentClick);
        window.addEventListener('aparte-config-change', this._onConfigChange);
        this._launcher = this.closest('aparte-launcher');
        if (this._launcher && typeof MutationObserver === 'function') {
            this._launcherWatch = new MutationObserver(() => this._followLauncher());
            this._launcherWatch.observe(this._launcher, { attributes: true, attributeFilter: ['open', 'maximized', 'maximizable'] });
        }
        this._watchBreakpoint();
        this._syncHidden();
        // Last: `_watchBreakpoint` may have closed the sidebar on its way in, and that
        // close is the drawer entering, not a change to announce.
        this._lastCollapsed = this.collapsed;
        this._lastRail = this._rail();
        if (!this.id) this.id = `aparte-sidebar-${++sidebarIdSeq}`;
        this._syncToggles();
        this._ready = true;
    }

    /**
     * The drawer's media query, from the `breakpoint` attribute: a length (`48rem`, the
     * default, or `640px`), or `none` for a column that never becomes a drawer — which
     * a narrow host that has room for it wants, and a documentation frame needs.
     */
    private _watchBreakpoint(): void {
        this._media?.removeEventListener('change', this._onMediaChange);
        this._media = null;
        const attr = (this.getAttribute('breakpoint') ?? '').trim();
        if (attr !== 'none' && typeof matchMedia === 'function') {
            const query = attr ? `(max-width: ${attr})` : DRAWER_QUERY;
            this._media = matchMedia(query);
            this._media.addEventListener('change', this._onMediaChange);
        } else if (attr !== 'none' && !this._launcher) {
            // No media queries here and no card to follow: the state is left as it stands.
            return;
        }
        this._applyDrawer(this._wantsDrawer());
    }

    /**
     * A drawer under the window's breakpoint, and in the card of a floating chat whatever
     * the window: the card is narrow in the widest one. `breakpoint="none"` is the host's
     * word for a column at any width, and it holds in a card too.
     */
    private _wantsDrawer(): boolean {
        if ((this.getAttribute('breakpoint') ?? '').trim() === 'none') return false;
        return (this._media?.matches ?? false) || this._inCard();
    }

    /**
     * In a floating chat that does not fill the window: its card, or the panel
     * `maximizable="panel"` runs along the window's edge, which is as narrow. Only as the
     * child of the card's shell, which is what holds the drawer there: anywhere else in a
     * card a drawer is fixed to the window, and one forced on a wide window would open over
     * the page the chat floats on.
     */
    private _inCard(): boolean {
        const launcher = this._launcher;
        if (!launcher || !this._cardShell()) return false;
        return !(launcher.hasAttribute('maximized') && launcher.getAttribute('maximizable') !== 'panel');
    }

    /**
     * The floating chat opened, closed or changed size. Its size decides the drawer, and a
     * drawer does not outlive the chat it is in: left open under a closed chat it would still
     * answer Escape for the whole page, and stand over the chat when it opens again.
     */
    private _followLauncher(): void {
        this._applyDrawer(this._wantsDrawer());
        if (this.drawer && !this.collapsed && !this._launcher?.hasAttribute('open')) {
            // No focus to hand back: the chat's own button has it.
            this._opener = null;
            this.close();
        }
    }

    /**
     * The shell the scrim covers in a floating chat, when the sidebar is that shell's own
     * child: the stylesheet positions the drawer against it there (`sidebar.css`).
     */
    private _cardShell(): Element | null {
        const shell = this._launcher ? this.parentElement : null;
        return shell?.classList.contains('aparte-app-shell') ? shell : null;
    }

    disconnectedCallback(): void {
        this.removeEventListener('input', this._onInput);
        this._listWatch?.disconnect();
        this._listWatch = null;
        document.removeEventListener('keydown', this._onKeydown);
        document.removeEventListener('click', this._onDocumentClick);
        window.removeEventListener('aparte-config-change', this._onConfigChange);
        this._media?.removeEventListener('change', this._onMediaChange);
        this._media = null;
        this._launcherWatch?.disconnect();
        this._launcherWatch = null;
        this._launcher = null;
        // In a floating chat the scrim is the shell's child, not this element's: it would stay.
        this._scrim?.remove();
        this._scrim = null;
        this._ready = false;
    }

    attributeChangedCallback(name: string): void {
        if (!this._ready) return;
        if (name === 'breakpoint') {
            this._watchBreakpoint();
            return;
        }
        if (name !== 'collapsed') return;
        const collapsed = this.collapsed;
        const rail = this._rail();
        if (collapsed === this._lastCollapsed && rail === this._lastRail) {
            return;
        }
        this._lastRail = rail;
        if (collapsed === this._lastCollapsed) {
            // Only the KIND of collapse changed (a rail to a full fold, or back): the column
            // is not announced as opening or closing, but what it hides is re-decided.
            this._syncHidden();
            return;
        }
        this._lastCollapsed = collapsed;
        // A collapse taken in the flow is a preference about the COLUMN, and survives a
        // resize. One taken over a drawer, or by the breakpoint itself, is not.
        if (!this._auto && !this.drawer) this._closedByHost = collapsed;
        this._syncScrim();
        this._syncHidden();
        this._syncToggles();
        if (collapsed && this.drawer && this._opener?.isConnected) {
            this._opener.focus();
            this._opener = null;
        } else if (!collapsed && this.drawer) {
            this._focusFirst();
        }
        this.dispatchEvent(new CustomEvent<AparteSidebarToggleDetail>('aparte-sidebar-toggle', {
            detail: { collapsed, drawer: this.drawer },
            bubbles: true,
            composed: true,
        }));
    }

    // ─── Public API ───────────────────────────────────────────────────────

    /** Open the sidebar. `opener` is the control to hand the focus back to when it closes. */
    open(opener?: HTMLElement): void {
        if (opener) this._opener = opener;
        this.collapsed = false;
    }

    close(): void {
        this.collapsed = true;
    }

    toggle(opener?: HTMLElement): void {
        if (this.collapsed) this.open(opener);
        else this.close();
    }

    // ─── Drawer ───────────────────────────────────────────────────────────

    private _onMediaChange = (): void => this._applyDrawer(this._wantsDrawer());

    /**
     * Entering the drawer state closes the sidebar: a narrow window that opens on an
     * overlay covering the chat is the wrong first screen. Leaving it reopens, since
     * a wide window has room for the column — unless the host had collapsed it before.
     */
    private _applyDrawer(drawer: boolean): void {
        const was = this.drawer;
        // The control that opened the drawer is where the focus goes back when THAT drawer
        // closes. Kept across a change of state, it took the focus from whatever brought the
        // drawer back: the button that restores a maximized chat to its card.
        if (drawer !== was) this._opener = null;
        this.toggleAttribute('data-drawer', drawer);
        this._auto = true;
        try {
            if (drawer && !was) this.collapsed = true;
            else if (!drawer && was && !this._closedByHost) this.collapsed = false;
        } finally {
            this._auto = false;
        }
        this._syncScrim();
        this._syncHidden();
        this._syncToggles();
    }

    /**
     * Every `[data-aparte-sidebar-toggle]` that drives THIS sidebar says what it does:
     * `aria-expanded` follows the state, `aria-controls` names the element. Synced from
     * the three places the state settles (connect, the attribute, the breakpoint), never
     * from `open()` alone — a close on Escape would otherwise leave an "expanded" that
     * lies. The row's own `⋯` button already did this; the sidebar's toggle did not.
     */
    private _syncToggles(): void {
        // Both trees: they are the same one in the ordinary case, and differ when a
        // consumer mounts the chat inside a shadow root of their own — where a control
        // can sit on either side of the boundary and still drive this sidebar.
        const selector = '[data-aparte-sidebar-toggle]';
        const root = rootOf(this);
        const controls = root === document
            ? Array.from(document.querySelectorAll<HTMLElement>(selector))
            : [...root.querySelectorAll<HTMLElement>(selector), ...document.querySelectorAll<HTMLElement>(selector)];
        for (const control of controls) {
            if (inRenderedContent(control) || !this._drives(control)) continue;
            control.setAttribute('aria-expanded', String(!this.collapsed));
            control.setAttribute('aria-controls', this.id);
        }
    }

    /** Whether a toggle control targets this sidebar: named by id, else the nearest one. */
    private _drives(control: HTMLElement): boolean {
        const named = control.getAttribute('data-aparte-sidebar-toggle');
        return named ? named === this.id : nearestSidebar(control) === this;
    }

    /**
     * A collapsed sidebar is invisible — folded to nothing in the flow, slid off the
     * screen as a drawer — so it must not keep its tab stops or its place in the
     * accessibility tree. `inert` covers focus and the pointer, `aria-hidden` covers
     * the readers that predate it; a browser without `inert` still gets the second.
     *
     * It removes only what it wrote. Both are standard global attributes a host sets
     * itself — inerting the sidebar behind its own modal is the ordinary pattern — and
     * this runs on every breakpoint re-evaluation, so clearing them unconditionally lets
     * an unrelated resize re-expose the page under an overlay. Same convention as
     * `_relabel`, which leaves a host-authored `aria-label` alone.
     *
     * Neither is declared `@attr`, and `data-drawer` is not the precedent: a `@attr` on a
     * STANDARD name displaces the wrappers' own prop for it — React's JSX props are
     * `Omit<HTMLAttributes, keyof T>`, so declaring `inert` here would retype
     * `<aparte-sidebar inert={busy}>` out of existence. The class docblock says it in prose.
     */
    private _syncHidden(): void {
        if (this.collapsed && !this._rail()) {
            this.toggleAttribute('inert', true);
            this.setAttribute('aria-hidden', 'true');
            this._ownHidden = true;
        } else if (this._ownHidden) {
            this.removeAttribute('inert');
            this.removeAttribute('aria-hidden');
            this._ownHidden = false;
        }
    }

    /**
     * The drawer covers the page, so the focus has to follow it in — otherwise the next
     * Tab walks the transcript under the overlay. The host owns the children, so this
     * takes the first thing that can hold focus and leaves the rest alone; a drawer with
     * nothing focusable in it keeps the focus where it was, which is the honest outcome.
     */
    private _focusFirst(): void {
        visibleFocusable(this)[0]?.focus();
    }

    private _syncScrim(): void {
        const wanted = this.drawer && !this.collapsed;
        if (wanted && !this._scrim) {
            this._scrim = document.createElement('div');
            this._scrim.className = 'aparte-sidebar__scrim';
            this._scrim.setAttribute('aria-hidden', 'true');
            this._scrim.addEventListener('click', () => this.close());
            // Over the page from inside this element, which is fixed to the window. In a
            // floating chat the drawer is positioned against the card's shell instead, and a
            // child of this element would be clipped to it: the scrim goes beside it.
            const shell = this._cardShell();
            if (shell) {
                this._scrim.classList.add('aparte-sidebar__scrim--contained');
                shell.appendChild(this._scrim);
            } else {
                this.appendChild(this._scrim);
            }
        } else if (!wanted && this._scrim) {
            this._scrim.remove();
            this._scrim = null;
        }
    }

    /**
     * A key typed in a modal dialog that is open above the drawer (one its own content opened,
     * beside the shell or inside the drawer itself): the dialog's. The drawer read it as its own,
     * so Tab in the dialog was pulled back into the drawer it covers (inert, so Tab did nothing)
     * and Escape closed the drawer behind the dialog instead of the dialog. One placed inside the
     * drawer was taken for the drawer's own content: the drawer closed, and made itself inert
     * with the open modal in it.
     */
    private _inModalDialog(e: Event): boolean {
        // Along the key's whole path: from a field inside a component's own shadow root,
        // `closest()` stops at that root and finds no dialog around it.
        const dialog = e.composedPath?.().find((node): node is HTMLDialogElement => node instanceof HTMLDialogElement && node.open)
            ?? (eventOrigin(e) as Element | null)?.closest?.('dialog[open]');
        if (!dialog) return false;
        try {
            return dialog.matches(':modal');
        } catch {
            return true;
        }
    }

    private _onKeydown = (e: KeyboardEvent): void => {
        if (!this.drawer || this.collapsed || fromLayer(e)) return;
        if (this._inModalDialog(e)) return;
        if (e.key === 'Escape') {
            // Answered already by something inside, which cancelled it: a row's menu closing.
            // That Escape is spent, and the next one is the drawer's. One that cancels a word
            // being composed (IME) in the search field is the field's.
            if (e.defaultPrevented || e.isComposing || e.keyCode === 229) return;
            e.preventDefault();
            this.close();
            return;
        }
        // The open drawer covers the page, so Tab stays inside it: from the last control
        // back to the first, and Shift+Tab the other way. It used to walk out under the
        // scrim onto the transcript the drawer was covering. Tab is the only path that
        // needs closing — the scrim already takes the pointer — and a `focusin` guard
        // was deliberately NOT added: it would steal the focus back from a dialog the
        // drawer's own content opens onto `<body>`.
        if (e.key === 'Tab') {
            const focusable = visibleFocusable(this);
            if (focusable.length === 0) return;
            const first = focusable[0]!;
            const last = focusable[focusable.length - 1]!;
            // `activeElementIn`, not `document.activeElement`: inside a consumer's shadow
            // root the latter reads as the shadow host, and the trap then fires on every
            // Tab as if the focus had already left the drawer.
            const active = activeElementIn(this);
            if (!this.contains(active)) {
                e.preventDefault();
                first.focus();
            } else if (e.shiftKey && active === first) {
                e.preventDefault();
                last.focus();
            } else if (!e.shiftKey && active === last) {
                e.preventDefault();
                first.focus();
            }
        }
    };

    /** A `[data-aparte-sidebar-toggle]` anywhere toggles this sidebar — no script in the host. */
    private _onDocumentClick = (e: Event): void => {
        // `eventOrigin`, not `e.target`: a click from inside a consumer's shadow root is
        // retargeted to the shadow host by the time it reaches `document`.
        const control = (eventOrigin(e) as HTMLElement | null)?.closest?.<HTMLElement>('[data-aparte-sidebar-toggle]');
        if (!control || inRenderedContent(control)) return;
        if (!this._drives(control)) return;
        this.toggle(control);
    };

    // ─── Search ───────────────────────────────────────────────────────────

    private _onInput = (e: Event): void => {
        const input = e.target as HTMLInputElement | null;
        if (!input?.matches?.('[data-aparte-sidebar-search]')) return;
        this.filter(input.value);
    };

    /**
     * Filter the conversation lists inside by title (case- and accent-insensitive; an
     * empty query shows everything), and return how many conversations match. Each list
     * keeps the query through its own renders and says when nothing matches; the
     * sidebar carries `data-no-match` then too.
     */
    filter(query: string): number {
        this._query = query;
        let matches = 0;
        let waiting = false;
        for (const list of this._lists()) {
            // A list not upgraded yet has no `filter()`: its rows are the page's markup, and
            // they are filtered here as they always were — and it is handed the query once it
            // upgrades, or its first render would show every row under the query.
            if (typeof list.filter === 'function') matches += list.filter(query);
            else { matches += filterConversationRows(list, foldText(query)); waiting = true; }
        }
        if (waiting && typeof customElements !== 'undefined') {
            void customElements.whenDefined('aparte-conversation-list').then(() => {
                if (this._query === query) for (const list of this._lists()) list.filter?.(query);
                this._syncNoMatch();
            });
        }
        this._syncNoMatch();
        return matches;
    }

    private _lists(): Array<HTMLElement & { filter?: (q: string) => number }> {
        return Array.from(this.querySelectorAll<HTMLElement & { filter?: (q: string) => number }>('aparte-conversation-list'));
    }

    /**
     * `data-no-match` while the held query matches nothing in any list — read from the lists
     * themselves, so it follows their renders (a conversation that matches arriving, the last
     * match leaving) and is never set while one of them is still loading.
     */
    private _syncNoMatch(): void {
        const needle = foldText(this._query);
        const none = needle !== '' && this._lists().every((list) => (typeof list.filter === 'function'
            ? list.hasAttribute('data-no-match')
            : !list.hasAttribute('loading') && filterConversationRows(list, needle) === 0));
        this.toggleAttribute('data-no-match', none);
    }

    // ─── Locale ───────────────────────────────────────────────────────────

    private _onConfigChange = (): void => this._relabel();

    private _relabel(): void {
        if (this.hasAttribute('aria-label') && this.dataset['ownLabel'] !== 'locale') return;
        const locale = resolveConfig(this).getLocale();
        this.setAttribute('aria-label', wordOf(locale, 'sidebarLabel'));
        this.dataset['ownLabel'] = 'locale';
    }
}

/** For the id a sidebar gives itself when the host wrote none, so a toggle can name it. */
let sidebarIdSeq = 0;

/** What the drawer hands the focus to when it opens. The host owns the children. */
const FOCUSABLE = [
    'a[href]',
    'button:not([disabled])',
    'input:not([disabled]):not([type="hidden"])',
    'select:not([disabled])',
    'textarea:not([disabled])',
    '[tabindex]:not([tabindex="-1"])',
].join(',');

/**
 * The focusables a reader can actually reach. The drawer's own search filter hides rows
 * with `hidden`, and a hidden row's buttons hold no tab stop — so a trap that compared
 * DOM-last rather than reachable-last never fired at the real end of the drawer and let
 * Tab walk out under the scrim.
 */
function visibleFocusable(root: ParentNode): HTMLElement[] {
    return Array.from(root.querySelectorAll<HTMLElement>(FOCUSABLE))
        .filter((el) => !el.closest('[hidden]') && el.checkVisibility?.() !== false);
}

/**
 * The sidebar a toggle belongs to: the closest ancestor, else the first in the toggle's
 * own tree, else the first in the document. `rootOf` before `document` is what makes a
 * control that names no id work inside a consumer's shadow root — and what stops a
 * sidebar in the light DOM from answering it.
 */
/**
 * The sidebar a control drives when it names none: the one it is in, else the one of the
 * shell it is in, else the first of its tree. The shell comes before the page because a page
 * can hold two: its own, and the one in a floating chat's card, whose header toggle opened the
 * page's column.
 */
function nearestSidebar(control: HTMLElement): Element | null {
    return control.closest('aparte-sidebar')
        ?? control.closest('.aparte-app-shell')?.querySelector('aparte-sidebar')
        ?? rootOf(control).querySelector('aparte-sidebar')
        ?? document.querySelector('aparte-sidebar');
}

/** Define `<aparte-sidebar>`, unless another copy of core already has. */
export function defineSidebar(): void {
    deferHydrationOf(AparteSidebar);
    if (!customElements.get('aparte-sidebar')) customElements.define('aparte-sidebar', AparteSidebar);
}
