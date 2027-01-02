// A package that compiles core from its source has not read core's own declarations: this names them.
// eslint-disable-next-line @typescript-eslint/triple-slash-reference
/// <reference path="../../env.d.ts" />
import { resolveConfig } from '../../config/index.js';
import { subscribeConfigChange } from '../../config/config-subscribe.js';
import { wordOf } from '../../config/locale.js';
import { mountButton, mountField, releaseRoles, type RoleHandle } from '../../roles/index.js';
import type { IconName } from '../../roles/contract.js';
import { chevronLeftIcon, chevronRightIcon, cursorIcon, externalLinkIcon } from '../../icons/extended.js';
import { activeElementIn } from '../../utils/event-target.js';
import { deferHydrationOf } from '../../interop/defer-hydration.js';
import styles from '../../styles/shell/browser.css?raw';

/** What an address shows: a page you have the HTML of, one a server answers with, or why there is none. */
export type AparteBrowserPage =
    | { readonly srcdoc: string; readonly title?: string }
    | { readonly src: string; readonly title?: string }
    | { readonly refused: string };

/** Something to start with, while no page is open. */
export interface AparteBrowserStart {
    readonly label: string;
    readonly description?: string;
    readonly icon?: IconName;
    act(): void;
}

/** Detail of `aparte-browser-navigate`. */
export interface AparteBrowserNavigateDetail {
    url: string;
    /** The page's, when `resolve` gave one. */
    title: string | null;
}

/** Where the agent is on the page, in the page's own pixels, from the top left of what it shows. */
export interface AparteBrowserPoint {
    readonly x: number;
    readonly y: number;
    /** A word beside it: what it is about to do. */
    readonly label?: string;
    /** It presses there. */
    readonly press?: boolean;
}

type Part = 'back' | 'forward' | 'reload' | 'address' | 'outside';

const STYLE_ID = 'aparte-browser-styles';

/** Its sheet goes on the page with the first one drawn: a chat without a browser does not carry it. */
function ensureStyles(doc: Document): void {
    if (doc.getElementById(STYLE_ID)) return;
    const style = doc.createElement('style');
    style.id = STYLE_ID;
    style.textContent = styles;
    doc.head.append(style);
}

/** What a person types, as an address: a machine of theirs without the lock, a site with it. `null`: not a page's. */
function addressOf(typed: string): string | null {
    const text = typed.trim();
    if (!text) return null;
    const local = /^(localhost|\d{1,3}(\.\d{1,3}){3}|\[[\da-f:]+\])(:\d+)?([/?#]|$)/i.test(text);
    try {
        const url = new URL(/^[a-z][a-z\d+.-]*:(?!\d+([/?#]|$))/i.test(text) ? text : `${local ? 'http' : 'https'}://${text}`);
        return url.protocol === 'http:' || url.protocol === 'https:' ? url.href : null;
    } catch {
        return null;
    }
}

/**
 * A page beside the chat: what the agent builds, running, with an address, back, forward and reload.
 *
 * Tell it what an address shows with `resolve`: the HTML of a preview you hold, or the address a
 * server of yours answers at. Without it, it shows the address itself. A site can refuse to be shown
 * in another page, and most large ones do: its own button opens it in a new tab.
 *
 * What is shown is kept apart: its scripts run, and do not reach your page. Back and forward go
 * through the addresses opened here, not the links followed inside a page, which stay the page's. Once it
 * has loaded, a page that goes elsewhere by itself leaves the address empty: where it went is not for this
 * one to know, and the address it left would vouch for it. Reload goes back to the one that was opened. One
 * that leaves while it loads is not seen to leave, and its address stays: show pages you trust.
 *
 * When the agent uses the page, `point` shows where it is, as a mouse that glides there. It only shows:
 * what types and clicks is yours, in the page itself (`contentWindow`) or in the browser you drive.
 *
 * @element aparte-browser
 *
 * @attr {string} url - The address to open. Setting it goes there.
 * @attr {boolean} data-empty - Written BY the element while it shows no page. Read-only.
 * @attr {boolean} data-loading - Written BY the element while a page comes. Read-only.
 *
 * @fires {CustomEvent<AparteBrowserNavigateDetail>} aparte-browser-navigate - A page is shown: `{ url, title }`. Bubbles.
 *
 * @example
 * <aparte-browser style="height: 22rem"></aparte-browser>
 * <script>
 *   const browser = document.querySelector('aparte-browser');
 *   browser.resolve = (url) => url.startsWith('http://localhost:5173/')
 *     ? { title: 'Preview', srcdoc: '<!doctype html><style>:root { color-scheme: light dark; font: 16px/1.5 system-ui; padding: 2rem }</style><h1>It runs.</h1>' }
 *     : { refused: 'Nothing answers at this address.' };
 *   browser.url = 'http://localhost:5173/';
 * </script>
 */
export class AparteBrowser extends HTMLElement {
    static get observedAttributes(): string[] {
        return ['url'];
    }

    private _resolve: ((url: string) => AparteBrowserPage | Promise<AparteBrowserPage>) | null = null;
    private _starts: readonly AparteBrowserStart[] = [];
    /** The addresses opened, and which one is shown. */
    private _trail: string[] = [];
    private _at = -1;
    private _typed = '';
    private _title: string | null = null;
    /** Why there is no page, when an address was asked for. */
    private _why: string | null = null;
    private _asked = 0;
    private _due = false;
    /** The next load is the one asked for here: any other is the page's own doing. */
    private _expected = false;
    /** The page went somewhere by itself. */
    private _strayed = false;

    private _bar: HTMLElement | null = null;
    private _none!: HTMLElement;
    /** What the page and the agent's pointer are in. */
    private _stage!: HTMLElement;
    private _frame: HTMLIFrameElement | null = null;
    private _pointer: HTMLElement | null = null;
    private _pointed = 0;
    private readonly _boxes = new Map<Part, HTMLElement>();
    private readonly _buttons = new Map<Element, RoleHandle<'button'>>();
    private _field: RoleHandle<'field'> | null = null;
    private _unhear: (() => void) | null = null;
    private _ready = false;

    // ─── Public API ───────────────────────────────────────────────────────

    /** What an address shows. `null`: the address itself. */
    get resolve(): ((url: string) => AparteBrowserPage | Promise<AparteBrowserPage>) | null {
        return this._resolve;
    }

    set resolve(resolve: ((url: string) => AparteBrowserPage | Promise<AparteBrowserPage>) | null) {
        const first = this._resolve === null && resolve !== null;
        this._resolve = resolve;
        // The address was there before it: it is the app that says what it shows. A function written
        // again in a render is the same answer, and reads nothing again.
        if (first && this._at >= 0) this._soon();
    }

    /** What to start with, while no page is open: a button each. */
    get starts(): readonly AparteBrowserStart[] {
        return this._starts;
    }

    set starts(starts: readonly AparteBrowserStart[]) {
        this._starts = starts ?? [];
        this._draw();
    }

    /** The address shown, or `''`. Set it to go there. */
    get url(): string {
        return this._trail[this._at] ?? '';
    }

    set url(url: string) {
        this._go(url);
    }

    /** Read the page again. */
    reload(): void {
        if (this._at >= 0) this._soon();
    }

    back(): void {
        this._step(-1);
    }

    forward(): void {
        this._step(1);
    }

    /** The window of the page shown, to send it a message; `null` while there is none. */
    get contentWindow(): Window | null {
        return this._frame?.contentWindow ?? null;
    }

    /**
     * Show where the agent is on the page. It glides there, and the promise is kept once it has: act on
     * the page then. `null` takes it away.
     */
    async point(at: AparteBrowserPoint | null): Promise<void> {
        const mine = ++this._pointed;
        if (!at) {
            this._pointer?.remove();
            this._pointer = null;
            return;
        }
        const pointer = this._pointer ??= this._makePointer();
        pointer.removeAttribute('data-press');
        pointer.lastElementChild!.textContent = at.label ?? '';
        pointer.style.translate = `${at.x}px ${at.y}px`;
        await Promise.allSettled((pointer.getAnimations?.() ?? []).map((motion) => motion.finished));
        // Sent elsewhere on its way: it does not press here.
        if (at.press && mine === this._pointed) pointer.toggleAttribute('data-press', true);
    }

    /** Go to the address. */
    override focus(): void {
        this._field?.focus();
    }

    // ─── Lifecycle ────────────────────────────────────────────────────────

    connectedCallback(): void {
        ensureStyles(this.ownerDocument);
        this._build();
        this._ready = true;
        this._unhear = subscribeConfigChange(this, () => this._draw());
        const url = this.getAttribute('url');
        // Put back in the page, a frame starts again at the address it was given.
        this._expected = this._frame !== null;
        if (this._strayed && this._expected) { this._strayed = false; if (!this._typed) this._typed = this.url; }
        if (url && this._at < 0) this._go(url);
        else if (this._at >= 0 && !this._frame) this._soon();
        this._draw();
    }

    /** Moved without leaving the page (`moveBefore`), its frame goes on as it was: nothing starts again. */
    connectedMoveCallback(): void {}

    disconnectedCallback(): void {
        this._ready = false;
        this._unhear?.();
        this._unhear = null;
        releaseRoles(this);
    }

    attributeChangedCallback(_name: string, previous: string | null, value: string | null): void {
        if (previous !== value && this._ready) this._go(value ?? '');
    }

    // ─── Going somewhere ──────────────────────────────────────────────────

    private _go(typed: string): void {
        const url = addressOf(typed);
        if (!url) return;
        if (url !== this.url) {
            this._trail = [...this._trail.slice(0, this._at + 1), url];
            this._at = this._trail.length - 1;
        }
        this._soon();
    }

    private _step(by: number): void {
        if (!this._trail[this._at + by]) return;
        this._at += by;
        this._soon();
    }

    /** Once it is in the page, and after everything said in the same turn: an address, then what it shows. */
    private _soon(): void {
        this._typed = this.url;
        if (this._due || !this._ready) return;
        this._due = true;
        this.toggleAttribute('data-loading', true);
        this._draw();
        queueMicrotask(() => {
            this._due = false;
            if (this._ready) void this._load();
        });
    }

    private async _load(): Promise<void> {
        const mine = ++this._asked;
        const url = this.url;
        let page: AparteBrowserPage;
        try {
            const answer = this._resolve ? this._resolve(url) : { src: url };
            page = answer instanceof Promise ? await answer : answer;
        } catch (error) {
            page = { refused: error instanceof Error ? error.message : String(error) };
        }
        // Another address was asked for since.
        if (mine !== this._asked) return;
        // What offered it leaves the screen with the focus on it: the page has it then.
        const held = this._none.contains(activeElementIn(this._none));
        const src = 'src' in page ? addressOf(page.src) : null;
        if ('refused' in page || ('src' in page && !src)) {
            this._why = 'refused' in page ? page.refused : url;
            this._title = null;
            this._frame?.remove();
            this._frame = null;
            this.removeAttribute('data-loading');
        } else {
            this._why = null;
            this._title = page.title ?? null;
            this._show(src, 'srcdoc' in page ? page.srcdoc : null);
        }
        this._draw();
        if (this._why === null) {
            if (held) this._frame?.focus();
            this.dispatchEvent(new CustomEvent<AparteBrowserNavigateDetail>('aparte-browser-navigate', {
                detail: { url, title: this._title }, bubbles: true, composed: true,
            }));
        }
    }

    private _show(src: string | null, srcdoc: string | null): void {
        // An address of this very page would reach it from inside: that one is kept out like a preview.
        const apart = src === null || new URL(src).origin === this.ownerDocument.defaultView?.location.origin;
        const sandbox = `allow-scripts allow-forms allow-modals allow-popups${apart ? '' : ' allow-same-origin'}`;
        let frame = this._frame;
        // What a frame may do is read when it loads: one with other rights is another frame.
        if (!frame || frame.getAttribute('sandbox') !== sandbox) {
            frame?.remove();
            frame = this.ownerDocument.createElement('iframe');
            frame.className = 'aparte-browser__page';
            frame.setAttribute('sandbox', sandbox);
            const shown = frame;
            frame.addEventListener('load', () => { if (this._frame === shown) this._loaded(); });
            this._frame = frame;
        }
        // The new one before the old one goes: a frame left with neither loads an empty page in between.
        if (srcdoc !== null) { frame.srcdoc = srcdoc; frame.removeAttribute('src'); }
        else { frame.src = src!; frame.removeAttribute('srcdoc'); }
        if (frame.parentNode !== this._stage) this._stage.prepend(frame);
        this._expected = true;
        this._strayed = false;
    }

    private _loaded(): void {
        this.removeAttribute('data-loading');
        if (this._expected) { this._expected = false; return; }
        // A link, a script, or the page read again: nothing tells them apart from here, so nothing is claimed.
        this._strayed = true;
        if (this._typed === this.url) this._typed = '';
        this._draw();
    }

    private _makePointer(): HTMLElement {
        const pointer = this.ownerDocument.createElement('div');
        pointer.className = 'aparte-browser__pointer';
        pointer.setAttribute('aria-hidden', 'true');
        pointer.innerHTML = `${cursorIcon}<span></span>`;
        this._stage.append(pointer);
        return pointer;
    }

    // ─── Drawing ──────────────────────────────────────────────────────────

    private _build(): void {
        if (this._bar) return;
        const make = (name: string): HTMLElement => {
            const el = this.ownerDocument.createElement('div');
            el.className = `aparte-browser__${name}`;
            return el;
        };
        this._bar = make('bar');
        for (const part of ['back', 'forward', 'reload', 'address', 'outside'] as const) this._boxes.set(part, make(part === 'address' ? part : 'act'));
        this._bar.append(...this._boxes.values());
        this._none = make('none');
        this._stage = make('stage');
        this.append(this._bar, this._none, this._stage);
    }

    private _button(box: HTMLElement, ask: Parameters<typeof mountButton>[1]): void {
        const had = this._buttons.get(box);
        if (had) had.update(ask);
        else this._buttons.set(box, mountButton(box, ask, { owner: this }));
    }

    private _draw(): void {
        if (!this._ready) return;
        const locale = resolveConfig(this).getLocale();
        const word = (key: Parameters<typeof wordOf>[1]): string => wordOf(locale, key);
        const quiet = { iconOnly: true, emphasis: 'quiet', size: 'sm' } as const;
        const open = this._at >= 0;
        this._button(this._boxes.get('back')!, { ...quiet, label: word('browserBack'), icon: chevronLeftIcon, disabled: this._at <= 0, onAct: () => this.back() });
        this._button(this._boxes.get('forward')!, { ...quiet, label: word('browserForward'), icon: chevronRightIcon, disabled: this._at >= this._trail.length - 1, onAct: () => this.forward() });
        this._button(this._boxes.get('reload')!, { ...quiet, label: word('browserReload'), icon: 'retry', disabled: !open, onAct: () => this.reload() });
        this._button(this._boxes.get('outside')!, {
            ...quiet, label: word('browserOutside'), icon: externalLinkIcon, disabled: !open,
            onAct: () => { this.ownerDocument.defaultView?.open(this.url, '_blank', 'noopener,noreferrer'); },
        });
        const field = {
            label: word('browserAddress'), hideLabel: true, placeholder: word('browserAddress'), size: 'sm' as const, value: this._typed,
            onValue: (value: string) => { this._typed = value; this._draw(); },
            onEnter: () => this._go(this._typed),
        };
        if (this._field) this._field.update(field);
        else this._field = mountField(this._boxes.get('address')!, field, { owner: this });
        // A page that went elsewhere goes by its own title, which a screen reader reads in it.
        if (this._strayed) this._frame?.removeAttribute('title');
        else if (this._frame) this._frame.title = this._title ?? this.url;
        const empty = this._frame === null;
        this._stage.hidden = empty;
        this.toggleAttribute('data-empty', empty);
        this._drawNone(empty, word('browserEmpty'));
    }

    private _drawNone(on: boolean, asks: string): void {
        const none = this._none;
        none.hidden = !on;
        if (!on) return;
        const text = none.querySelector('p') ?? none.appendChild(this.ownerDocument.createElement('p'));
        const said = this._why ?? asks;
        if (text.textContent !== said) text.textContent = said;
        const boxes = [...none.querySelectorAll<HTMLElement>(':scope > div')];
        this._starts.forEach((start, i) => {
            const box = boxes[i] ?? none.appendChild(this.ownerDocument.createElement('div'));
            this._button(box, { label: start.label, description: start.description ?? null, icon: start.icon ?? null, shape: 'block', emphasis: 'soft', onAct: () => start.act() });
        });
        for (const box of boxes.slice(this._starts.length)) {
            this._buttons.get(box)?.destroy();
            this._buttons.delete(box);
            box.remove();
        }
    }
}

/** Define `<aparte-browser>`, unless another copy of core already has. */
export function defineBrowser(): void {
    deferHydrationOf(AparteBrowser);
    if (!customElements.get('aparte-browser')) customElements.define('aparte-browser', AparteBrowser);
}
