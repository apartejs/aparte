/**
 * `showToast` — a short message in a corner of the page, which goes away on its own.
 *
 * For what has nowhere else to be said: why an action did not happen (a conversation dragged to a
 * project while its reply still runs), that something was saved. It is the kit's alert
 * (`.aparte-alert`, its tones), stacked in a fixed corner that never moves the layout under the
 * pointer, announced to assistive technology (`role="status"`, `role="alert"` for `danger`),
 * closed by its button or Escape, and gone after `timeout` — paused while it is hovered or holds
 * the focus, so it can be read and reached (WCAG 2.2.1).
 *
 * Not for what a person must act on: a dialog asks, a toast tells.
 */
import { resolveConfig } from '../config/config-context.js';
import { activeElementIn } from './event-target.js';
import { answersEscape } from './escape-key.js';

/** A toast's colour, as the kit's alert tones: `danger` is also announced at once. */
export type AparteToastTone = 'info' | 'success' | 'warning' | 'danger' | 'neutral';

export interface AparteToastOptions {
    /** Its tone (default `'info'`). `'danger'` is announced as an alert, interrupting. */
    tone?: AparteToastTone;
    /** Milliseconds before it goes on its own (default 5000); `0` keeps it until it is closed. */
    timeout?: number;
    /**
     * The element the message is about, usually the chat. The toast then goes in that element's
     * tree (the shadow root it is in, where the kit's sheet was loaded) and wears its theme, its
     * skin and its palette (the `data-aparte-theme`, the `data-aparte-skin` and the
     * `data-aparte-palette` of its nearest ancestor that has one). Without it, the page's.
     */
    target?: Element;
    /**
     * Its corner. `'bottom'` (the default) is the page's, above the message box when one is there.
     * `'top'` is the top of `target`, or of the page without one: for what is said about the chat
     * while the eye is on it.
     */
    corner?: AparteToastCorner;
}

/** Where a toast goes: the bottom corner of the page, or the top of what it is about. */
export type AparteToastCorner = 'bottom' | 'top';

export interface AparteToast {
    /** The toast's own element, an `.aparte-alert`. */
    readonly element: HTMLElement;
    /** Take it away now. Closing twice does nothing. */
    close(): void;
}

const DEFAULT_TIMEOUT = 5000;
/** How long a live region just made waits before it is spoken into. */
const REGION_SETTLES_MS = 50;

/** Under the pointer now: an engine that cannot say reads as not. */
const hovered = (el: Element): boolean => {
    try {
        return el.matches(':hover');
    } catch {
        return false;
    }
};
const isModal = (dialog: Element): boolean => {
    try {
        return dialog.matches(':modal');
    } catch {
        return false;
    }
};
const NOTHING: AparteToast = { element: null as unknown as HTMLElement, close: () => {} };

/**
 * The toasts a region just made holds back, in the order they were shown. A live region is not
 * heard at once: what goes in it in the same task may not be announced. Every toast shown before
 * the region is in place waits for it, the first and the ones after it, so they keep their order.
 */
const settling = new WeakMap<Element, Array<() => void>>();

/** Where a toast's corner goes: a place, the modal dialog it lives in if any, and a slot to take. */
interface Home {
    at: Element | ShadowRoot;
    dialog: HTMLDialogElement | null;
    slot?: string;
}

/**
 * Where a toast goes. The page's body, or the shadow root its target is in. While a modal dialog
 * is open there, inside it: a modal dialog makes everything outside it inert and draws it under
 * its backdrop, so a toast shown from an action in a dialog could be neither read nor reached,
 * nor heard. The topmost one is the one that holds the focus.
 */
function homeOf(target: Element | undefined): Home {
    const root = target?.getRootNode();
    const base: Element | ShadowRoot = root instanceof ShadowRoot ? root : document.body;
    const around = modalAroundFocus();
    if (around) return placeIn(around.dialog, around.focused, base);
    let top: HTMLDialogElement | null = null;
    for (const dialog of base.querySelectorAll('dialog[open]')) if (isModal(dialog)) top = dialog as HTMLDialogElement;
    return top ? { at: top, dialog: top } : { at: base, dialog: null };
}

/**
 * Where a dialog's toasts go: in the dialog, unless it is drawn in a component's own shadow root
 * (a design system's dialog element), where the kit's stylesheet does not reach: the toast was
 * drawn there bare. Then in the page's own tree, at a place the dialog draws through its slots:
 * beside the focused control slotted from the page, or in the first element it slots.
 */
function placeIn(dialog: HTMLDialogElement, focused: Element | null, base: Element | ShadowRoot): Home {
    const own = dialog.getRootNode();
    if (!(own instanceof ShadowRoot) || own === base) return { at: dialog, dialog };
    const outside = (el: Element): boolean => el.getRootNode() !== own;
    const parent = focused && outside(focused) ? focused.parentElement : null;
    if (parent) {
        // A child of the component itself is drawn where its slot says: the corner takes the same.
        const slot = parent === own.host ? focused!.getAttribute('slot') ?? undefined : undefined;
        return { at: parent, dialog, ...(slot ? { slot } : {}) };
    }
    for (const slot of dialog.querySelectorAll('slot')) {
        const slotted = slot.assignedElements({ flatten: true }).find(outside);
        if (slotted) return { at: slotted, dialog };
    }
    return { at: dialog, dialog };
}

/**
 * The modal dialog the focus is drawn in, across shadow roots, and that focus: a dialog a
 * component draws in its shadow root, with a button slotted from the page, holds a focus whose own
 * tree has no dialog. From the deepest focused element, up through the slot it is assigned to,
 * its parent, or the host of its shadow root.
 */
function modalAroundFocus(): { dialog: HTMLDialogElement; focused: Element | null } | null {
    let focused: Element | null = document.activeElement;
    while (focused?.shadowRoot?.activeElement) focused = focused.shadowRoot.activeElement;
    for (let at: Node | null = focused; at; ) {
        if (at instanceof HTMLDialogElement && isModal(at)) return { dialog: at, focused };
        const slot: Node | null | undefined = (at as Partial<Element>).assignedSlot;
        const host: Node | null = at.nodeType === Node.DOCUMENT_FRAGMENT_NODE ? (at as ShadowRoot).host ?? null : null;
        at = slot ?? at.parentNode ?? host;
    }
    return null;
}

/** What a toast leaves free: the message box, and the button that opens a chat. */
const KEPT_CLEAR = '.aparte-composer-shell, .aparte-launcher__button';
/** Between a toast and what it leaves free. */
const CLEARANCE = 8;

/**
 * Put the corner where nothing it must leave free is under it. Measured each time a toast is
 * shown: the box grows with what is written in it. A corner the app placed itself, by its own
 * rule, does not read what is measured here.
 */
function place(stack: HTMLElement, corner: AparteToastCorner, home: Home, target: Element | undefined): void {
    const set = (name: string, px: number): void => stack.style.setProperty(name, `${Math.max(0, Math.round(px))}px`);
    set('--aparte-toasts-clear', 0);
    const view = stack.ownerDocument.defaultView;
    if (home.dialog || !view) return;
    if (corner === 'top') {
        const about = target?.getBoundingClientRect();
        if (!about?.width) return;
        const end = getComputedStyle(stack).direction === 'rtl' ? about.left : stack.ownerDocument.documentElement.clientWidth - about.right;
        set('--aparte-toasts-clear', about.top);
        set('--aparte-toasts-aside', end);
        return;
    }
    const own = stack.getBoundingClientRect();
    let clear = 0;
    for (const kept of (stack.getRootNode() as ParentNode).querySelectorAll(KEPT_CLEAR)) {
        const box = kept.getBoundingClientRect();
        const under = box.height > 0 && box.top < own.bottom && box.bottom > own.top && box.left < own.right && box.right > own.left;
        if (under) clear = Math.max(clear, own.bottom - box.top + CLEARANCE);
    }
    // Not off the top of the page: a box as tall as a phone's screen is under it anyway.
    if (own.top - clear >= 0) set('--aparte-toasts-clear', clear);
}

/** The corner the toasts stack in, at `home`: one per place, made the first time one is shown. */
function stackIn(home: Home, target: Element | undefined, corner: AparteToastCorner = 'bottom'): HTMLElement {
    const { at } = home;
    // Among its children: `:scope` names nothing on a shadow root.
    const found = [...at.children].find((child): child is HTMLElement =>
        child.classList.contains('aparte-toasts') && child.classList.contains('aparte-toasts--top') === (corner === 'top') && (child.getAttribute('slot') ?? undefined) === home.slot);
    if (found) return found;
    const doc = at.ownerDocument ?? document;
    const stack = doc.createElement('div');
    stack.className = corner === 'top' ? 'aparte-toasts aparte-toasts--top' : 'aparte-toasts';
    if (home.slot) stack.setAttribute('slot', home.slot);
    stack.setAttribute('role', 'region');
    // Polite: a toast waits for what is being read to end, except an alert, which says so itself.
    stack.setAttribute('aria-live', 'polite');
    stack.setAttribute('aria-label', resolveConfig(at instanceof ShadowRoot ? at.host : at).t('notifications') || 'Notifications');
    at.append(stack);
    const waiting: Array<() => void> = [];
    settling.set(stack, waiting);
    setTimeout(() => {
        settling.delete(stack);
        for (const show of waiting) show();
    }, REGION_SETTLES_MS);
    // A dialog closes with its toasts in it: what is still to be read goes back to the page.
    if (home.dialog) {
        const { dialog } = home;
        dialog.addEventListener('close', () => {
            const left = [...stack.children];
            stack.remove();
            if (left.length === 0) return;
            // Where a toast shown now would go: its target's place, or the page's.
            const to = homeOf(target);
            const back = stackIn(to, target, corner);
            back.append(...left);
            place(back, corner, to, target);
        }, { once: true });
    }
    return stack;
}

/**
 * Show `text` in a toast. Returns a handle to close it before its time.
 *
 * @example
 * import { showToast } from '@aparte/core';
 *
 * showToast('A reply is still running: move it once it is done.', { tone: 'warning' });
 */
export function showToast(text: string, options: AparteToastOptions = {}): AparteToast {
    // A server render has no page to show it on.
    if (typeof document === 'undefined' || !document.body) return NOTHING;
    const tone = options.tone ?? 'info';
    const timeout = options.timeout ?? DEFAULT_TIMEOUT;
    const corner = options.corner ?? 'bottom';
    const config = resolveConfig(options.target ?? document.body);

    const toast = document.createElement('div');
    toast.className = `aparte-alert aparte-alert--${tone}`;
    toast.setAttribute('role', tone === 'danger' ? 'alert' : 'status');
    const theme = options.target?.closest('[data-aparte-theme]');
    const skin = options.target?.closest('[data-aparte-skin]');
    const palette = options.target?.closest('[data-aparte-palette]');
    if (theme) toast.setAttribute('data-aparte-theme', theme.getAttribute('data-aparte-theme')!);
    // A theme set inside a skin puts the palette back: on one element, the skin would win.
    if (skin && (!theme || theme.contains(skin))) toast.setAttribute('data-aparte-skin', skin.getAttribute('data-aparte-skin')!);
    if (palette) toast.setAttribute('data-aparte-palette', palette.getAttribute('data-aparte-palette')!);
    const body = document.createElement('div');
    body.className = 'aparte-alert__body';
    const message = document.createElement('p');
    message.className = 'aparte-alert__message';
    message.textContent = text;
    body.append(message);
    const dismiss = document.createElement('button');
    dismiss.type = 'button';
    dismiss.className = 'aparte-alert__dismiss';
    dismiss.setAttribute('aria-label', config.t('dismissNotification') || 'Dismiss');
    dismiss.innerHTML = config.getIcon('close');  // safe-text: the icon provider's SVG markup, not text
    toast.append(body, dismiss);

    let closed = false;
    let timer: ReturnType<typeof setTimeout> | null = null;
    let left = timeout;
    let runningSince = 0;
    /** Where the focus was before it came into the toast: where it goes back when the toast goes. */
    let cameFrom: HTMLElement | null = null;
    const stop = (): void => {
        if (timer === null) return;
        clearTimeout(timer);
        timer = null;
        left -= Date.now() - runningSince;
    };
    const start = (): void => {
        if (closed || timeout === 0 || timer !== null) return;
        runningSince = Date.now();
        timer = setTimeout(close, Math.max(0, left));
    };
    function close(): void {
        if (closed) return;
        closed = true;
        if (timer !== null) clearTimeout(timer);
        // Removed with the focus in it, the toast took the focused element away and the focus fell
        // to <body>: it goes back where it came from, when that is still on the page.
        const held = toast.contains(activeElementIn(toast));
        toast.remove();
        if (held && cameFrom?.isConnected) cameFrom.focus();
    }

    // Read, or reached from the keyboard: it stays while it is hovered or holds the focus.
    toast.addEventListener('mouseenter', stop);
    toast.addEventListener('mouseleave', () => { if (!toast.contains(activeElementIn(toast))) start(); });
    toast.addEventListener('focusin', (e) => {
        const from = e.relatedTarget as HTMLElement | null;
        if (from && !toast.contains(from)) cameFrom = from;
        stop();
    });
    toast.addEventListener('focusout', (e) => {
        if (!toast.contains(e.relatedTarget as Node | null) && !hovered(toast)) start();
    });
    answersEscape(toast, () => { close(); return true; });
    toast.addEventListener('keydown', (e) => {
        if (e.key !== 'Escape') return;
        e.preventDefault();
        e.stopPropagation();
        close();
    });
    dismiss.addEventListener('click', close);

    // Its place is found when it is shown, not when it was asked for: a toast waits for its
    // region to settle, and the dialog it was meant for may close meanwhile (the Save that
    // closes its dialog shows its toast in the same click). Its corner then went with the
    // dialog, and the toast was put in a corner no longer on the page.
    const show = (): void => {
        if (closed) return;
        const home = homeOf(options.target);
        const stack = stackIn(home, options.target, corner);
        const waiting = settling.get(stack);
        if (waiting) {
            waiting.push(show);
            return;
        }
        stack.append(toast);
        place(stack, corner, home, options.target);
        start();
    };
    show();
    return { element: toast, close };
}
