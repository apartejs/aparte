/** Finding the focus, and giving it. No role, no kit: elements only. */
import { PART } from './web.js';

export const FOCUSABLE = 'a[href], button, input, select, textarea, summary, [tabindex], [contenteditable]:not([contenteditable="false"])';

/** The focused element, through shadow roots; `null` when the focus is nowhere. */
export function focused(): HTMLElement | null {
    let at = document.activeElement;
    while (at?.shadowRoot?.activeElement) at = at.shadowRoot.activeElement;
    return !at || at === document.body || at === document.documentElement ? null : (at as HTMLElement);
}

/** The element, or the host of the shadow root it is in, and so on: the first one `test` takes. */
export function outward(el: Element | null, test: (el: Element) => boolean): Element | null {
    for (let at = el; at; at = (at.getRootNode() as Partial<ShadowRoot>).host ?? null) if (test(at)) return at;
    return null;
}

export function usable(el: Element): boolean {
    return !(el as HTMLButtonElement).disabled && !el.closest('[hidden], [inert]')
        && (el as HTMLInputElement).type !== 'hidden' && el.isConnected;
}

/** Drawn: a part an app's sheet hides (`display: none`) takes no focus, and the arrows pass over it. */
export const shown = (el: Element): boolean => getComputedStyle(el).display !== 'none';

/** The element itself, or the first thing in it that takes the focus. A row's own tab stop comes first. */
export function focusIn(el: Element, except?: Element): HTMLElement | null {
    if (el.matches(FOCUSABLE) && usable(el)) return el as HTMLElement;
    const all = [...el.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((e) => usable(e) && !except?.contains(e));
    return all.find((e) => e.getAttribute('tabindex') === '0') ?? all.find((e) => e.tabIndex >= 0) ?? all.find((e) => e.closest(`[${PART}]`))
        // A part that is a custom element keeps what takes the focus to itself.
        ?? [el, ...el.querySelectorAll(`[${PART}]`)].find((e): e is HTMLElement => e.localName.includes('-') && e.hasAttribute(PART) && usable(e)) ?? null;
}

export function give(el: HTMLElement | null, select = false): boolean {
    if (!el) return false;
    const landed = (): boolean => outward(focused(), (e) => e === el) !== null;
    el.focus({ preventScroll: true });
    // Its shadow root was not asked to pass the focus on (`delegatesFocus`).
    if (!landed()) for (const e of el.shadowRoot?.querySelectorAll<HTMLElement>(FOCUSABLE) ?? []) if (usable(e)) { e.focus({ preventScroll: true }); break; }
    const at = focused();
    if (select && landed() && at && 'select' in at) (at as HTMLInputElement).select();
    return landed();
}
