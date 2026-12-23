import { deferHydrationOf } from '../../interop/defer-hydration.js';
/**
 * The composer's bottom row — the strip a mode picker, a model selector or a token
 * counter belongs in, rather than a bar of your own floating below the chat. Purely
 * structural: it lays its children out in a row and gets out of the way.
 *
 * **Position is the DOM order.** `margin-inline-start: auto` on a child pushes it (and
 * everything after it) to the end of the row. That is the whole placement API on
 * purpose: there is no `left`/`right` to be wrong about, so the row reads correctly in a
 * right-to-left locale without the author thinking about it.
 *
 * The controls the row is made of can be any element, or plain text. Nothing is wrapped or
 * reordered — the children ARE the row, laid out by flex in DOM order, and they may arrive
 * after connection (a framework commits children in its own order). Non-whitespace TEXT
 * counts as content too, so a hand-written row holding a bare token count stays visible
 * instead of tripping the `data-empty` hide.
 *
 * The row is not part of the default `<aparte-chat>` shell — nothing is drawn until you
 * put something in it.
 *
 * It is hidden while an approval or a question is open in the composer: the panel is all
 * there is to answer. A row holding `<aparte-composer-send>` stays, since a written answer
 * is sent with it, and so does one you made the panel's host.
 *
 * It declares no custom property of its own: the gap, the padding and the top separator
 * come from the global `--aparte-space-*` and `--aparte-border*` tokens, so it inherits a
 * theme rather than exposing knobs to re-set.
 *
 * @element aparte-composer-toolbar
 *
 * @attr {boolean} data-empty - Reflected BY the element while it holds neither a visible
 *                    element child nor non-whitespace text; the stylesheet hides it then.
 *                    A child that hides itself — `hidden`, or its own `data-empty` the
 *                    way `<aparte-context>` does before its first usage — does not count:
 *                    a row whose only child shows nothing is an empty band with a border.
 *                    Read-only, do not set it yourself.
 *
 * @example
 * <aparte-composer>
 *   <div class="aparte-composer-shell">
 *     <div class="aparte-composer-row">
 *       <aparte-composer-input></aparte-composer-input>
 *       <aparte-composer-send></aparte-composer-send>
 *     </div>
 *
 *     <!-- `aparte-model-selector` is NOT part of core: importing
 *          `@aparte/plugin-model-selector` is what defines it. Until then the tag
 *          renders empty and inert with no error, and upgrades by itself when the
 *          definition arrives. Any element of your own works here too. -->
 *     <aparte-composer-toolbar>
 *       <my-mode-picker></my-mode-picker>
 *       <aparte-model-selector style="margin-inline-start:auto"></aparte-model-selector>
 *     </aparte-composer-toolbar>
 *   </div>
 * </aparte-composer>
 */
export class AparteComposerToolbar extends HTMLElement {
    private _observer: MutationObserver | null = null;

    connectedCallback(): void {
        this._syncEmpty();
        // Children can arrive after connection — a framework commits the element and its
        // children in whichever order suits it, and a consumer may add a control later.
        // Its own data-empty write is a mutation too: an ATTRIBUTE record on this element
        // is skipped, or the write re-enters the observer without end. A childList record
        // also targets this element — the parent — and must not be skipped.
        this._observer ??= new MutationObserver((records) => {
            if (records.some((r) => !(r.type === 'attributes' && r.target === this))) this._syncEmpty();
        });
        // Children's own `hidden` / `data-empty` count too (see _syncEmpty), so the
        // subtree's attributes are watched, filtered to those two.
        this._observer.observe(this, { childList: true, subtree: true, attributes: true, attributeFilter: ['hidden', 'data-empty'] });
    }

    disconnectedCallback(): void {
        this._observer?.disconnect();
        this._observer = null;
    }

    /**
     * Reflect `data-empty` from the presence of an ELEMENT child.
     *
     * Not `:empty` in CSS: that selector does not match an element holding a whitespace
     * text node, so a template that indents its content keeps the row — separator,
     * padding and all — while it looks empty to the user. Every framework template
     * indents. An empty row must not draw its own separator (the same rule as an empty
     * bubble action bar).
     *
     * Non-whitespace TEXT counts as content, not just an element child: a hand-written
     * row holding a bare token count (`<aparte-composer-toolbar>1 240 tokens</…>`) is
     * not empty, and hiding it would be a twenty-minute mystery for whoever wrote it.
     */
    private _syncEmpty(): void {
        // A child hidden by the library's own convention shows nothing: `<aparte-context>`
        // sets `data-empty` on itself until the first usage arrives, and a consumer sets
        // `hidden`. Counting it kept a 13px band with a border above the composer's
        // edge, over nothing (the chat-site review, 2026-09-05).
        const visibleChild = Array.from(this.children).some((c) => !c.hasAttribute('hidden') && !c.hasAttribute('data-empty'));
        // Text counts when it is the row's OWN — a text node directly under it — not the
        // text inside a hidden child, which `textContent` would have folded in.
        const ownText = Array.from(this.childNodes).some((n) => n.nodeType === Node.TEXT_NODE && (n.textContent ?? '').trim() !== '');
        const hasContent = visibleChild || ownText;
        if (hasContent === !this.hasAttribute('data-empty')) return;
        if (hasContent) this.removeAttribute('data-empty');
        else this.setAttribute('data-empty', '');
    }
}

/** Define `<aparte-composer-toolbar>`, unless another copy of core already has. */
export function defineComposerToolbar(): void {
    deferHydrationOf(AparteComposerToolbar);
    if (!customElements.get('aparte-composer-toolbar')) customElements.define('aparte-composer-toolbar', AparteComposerToolbar);
}
