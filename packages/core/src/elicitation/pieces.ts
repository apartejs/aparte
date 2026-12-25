/**
 * What the two panels at the composer are made of: roles, each in a box of its own, asked again
 * when the language changes. A question, an approval and what presents them share it.
 */
import type { AparteConfig } from '../config/aparte-config.js';
import { contextConfig, runWithConfig } from '../config/config-context.js';
import type { AparteLocale } from '../config/locale.js';
import { mountButton } from '../roles/button.js';
import type { Role, RoleAsk } from '../roles/contract.js';
import type { RoleHandle, RoleOptions } from '../roles/engine.js';
import { page } from '../roles/page.js';
import { PART } from '../roles/web.js';
import { holdPointer } from './hold-pointer.js';

export function el<K extends keyof HTMLElementTagNameMap>(tag: K, className?: string, text?: string): HTMLElementTagNameMap[K] {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text != null) node.textContent = text;
    return node;
}

/** The model's words read in their own direction, as a message does: an English question in a right-to-left panel read "?Blue". */
export const said = <T extends HTMLElement>(node: T): T => Object.assign(node, { dir: 'auto' });

const resized = (at: HTMLElement, tell: () => void): void => { if (typeof ResizeObserver === 'function') new ResizeObserver(tell).observe(at); };
/** A long question scrolls by itself, and takes the focus while it does: in WebKit a box that cannot is not scrolled from the keyboard. */
const scrollsAlone = (text: HTMLElement): void => resized(text, () => {
    if (text.scrollHeight > text.clientHeight + 1) text.tabIndex = 0;
    else text.removeAttribute('tabindex');
});

/**
 * Gives the focus to something in `body`, which scrolls, and brings it in sight: a role takes the
 * focus without scrolling what is around it, and Enter then pressed an answer nobody could see. In
 * the middle, as a browser does, so the answers beside it show too. It may take it a moment later,
 * with a library that draws later; a person who presses something first is not moved under.
 */
export function focusInSight(body: HTMLElement, focus: () => void): void {
    const over = new AbortController();
    for (const type of ['focusin', 'pointerdown']) body.addEventListener(type, ({ target }) => {
        over.abort();
        const at = (target as Element).getBoundingClientRect(), box = body.getBoundingClientRect();
        if (type === 'focusin' && (at.top < box.top || at.bottom > box.bottom)) body.scrollTop += (at.top + at.bottom - box.top - box.bottom) / 2;
    }, { signal: over.signal });
    focus();
}

/** The boxes of the options a number can press: an answer of a single question, or of an approval. */
export const OPTION = '.aparte-elic-option--command, .aparte-approval-option';
/** The panels that hear those numbers (`bindOptionKeys()`). One an app presents itself does not, and shows none. */
export const numbered = new WeakSet<Element>();
const drawnIn = (box: Element): HTMLElement | null => box.querySelector<HTMLElement>(`[${PART}="root"]`);
/** Presses what is drawn in a box, or the element itself when an app wrote it. */
export const press = (box: HTMLElement): void => (drawnIn(box) ?? box).click();

/**
 * Whether an arrow made the change that `box` just told of: arrow keys SELECT as they move among
 * radios or tabs, so that change is not consent, and sending the focus on would carry a keyboard
 * reader out of the group (SC 3.2.2). The key is the only truthful discriminator: a browser sends
 * a `click` with the arrow that selects a radio. Heard before whatever the kit draws in the box,
 * and good for a moment after the key is up: some libraries move a turn later. Asked once a
 * change: the next one may be a click with nothing before it, a screen reader's.
 */
export function arrowsIn(box: HTMLElement): () => boolean {
    let until = 0;
    box.addEventListener('keydown', (e) => { until = /^(Arrow|Home|End)/.test(e.key) ? Infinity : 0; }, true);
    box.addEventListener('keyup', () => { if (until) until = performance.now() + 100; }, true);
    box.addEventListener('pointerdown', () => { until = 0; }, true);
    return () => { const arrowed = performance.now() < until; until = 0; return arrowed; };
}

type Ask<R extends Role> = RoleAsk<HTMLElement>[R];

export interface Piece<R extends Role> {
    readonly box: HTMLElement;
    readonly handle: RoleHandle<R>;
    /** What it says changed. */
    redraw(): void;
}

/** One panel being made: the element its roles live and die with, and the config its words come from, the app's own too. */
export class Making {
    private cfg: AparteConfig = contextConfig();
    private readonly again: (() => void)[] = [];

    constructor(readonly root: HTMLElement) {}

    t(key: keyof AparteLocale): string { return this.cfg.t(key); }

    /** `write` now, and each time the language changes. */
    words(write: () => void): void { write(); this.again.push(write); }

    /** Another language or another config: every word said again, in place. */
    relabel(): void { this.cfg = contextConfig(); this.redraw(); }

    redraw(): void { runWithConfig(this.cfg, () => { for (const write of this.again) write(); }); }
    private back(): void { if (this.root.isConnected && !page.owners.has(this.root)) this.redraw(); }

    /**
     * The panel is filled: what a question and an approval are from then on. `ask` is what is
     * asked, `body` what scrolls under it, and `first` gives the focus to its first answer.
     */
    filled(ask: HTMLElement | null, body: HTMLElement, first: () => void): { relabel(): void; focus(): void } {
        const { root } = this;
        holdPointer(root, root.children);
        if (ask) scrollsAlone(ask);
        // An app may build it ahead of showing it, or take it away and put it back: the roles of
        // what stays out of the page are let go of, and asked for again as it shows.
        resized(root, () => this.back());
        // A tab behind another one draws nothing, and measures nothing: the page says what came to it. It does not keep
        // a panel its app has dropped.
        const made = new WeakRef(this), tell = (): void => { const making = made.deref(); if (making) making.back(); else page.moved.delete(tell); };
        page.moved.add(tell);
        return {
            relabel: () => this.relabel(),
            // Built before it was in the page, it is there now: the roles find the kit of its chat.
            focus: () => { this.redraw(); focusInSight(body, first); },
        };
    }

    /** A role in a box of its own: the last of `parent`, or in front of `before`. */
    role<R extends Role>(
        mount: (box: HTMLElement, ask: Ask<R>, options: RoleOptions) => RoleHandle<R>,
        parent: HTMLElement, className: string, ask: () => Ask<R>, before: Element | null = null,
    ): Piece<R> {
        const box = el('div', className);
        parent.insertBefore(box, before); // then the ask: a kit draws where the box is, and it is not moved after
        const handle = mount(box, ask(), { owner: this.root });
        const redraw = (): void => handle.update(ask());
        this.again.push(redraw);
        return { box, handle, redraw };
    }

    button(parent: HTMLElement, className: string, ask: () => Ask<'button'>): Piece<'button'> {
        const piece = this.role(mountButton, parent, className, ask);
        // The class was on the button itself: a script that presses what wears it still answers. A
        // pointer does not, beside a button that is narrower than its row: nothing is drawn there.
        piece.box.addEventListener('click', (e) => { if (e.target === piece.box && !(e.isTrusted && e.detail)) drawnIn(piece.box)?.click(); });
        return piece;
    }

    /** An option that IS the answer: a button of the whole width, with the number that presses it where one is heard. */
    option(list: HTMLElement, className: string, ask: () => Omit<Ask<'button'>, 'onAct'>, onAct: () => void): Piece<'button'> {
        const n = list.querySelectorAll(OPTION).length + 1;
        return this.button(list, className, () => ({ shape: 'block', keys: n <= 9 && numbered.has(this.root) ? String(n) : null, ...ask(), onAct }));
    }
}
