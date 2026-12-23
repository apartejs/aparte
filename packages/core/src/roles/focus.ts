/** Finding the focus, and giving it. No role, no kit: elements only. */
export const FOCUSABLE = 'a[href], button, input, select, textarea, summary, [tabindex], [contenteditable]:not([contenteditable="false"])';

/** The focused element, through shadow roots; `null` when the focus is nowhere. */
export function focused(): HTMLElement | null {
    let at = document.activeElement;
    while (at?.shadowRoot?.activeElement) at = at.shadowRoot.activeElement;
    return !at || at === document.body || at === document.documentElement ? null : (at as HTMLElement);
}

export function usable(el: Element): boolean {
    return !(el as HTMLButtonElement).disabled && !el.closest('[hidden], [inert]')
        && (el as HTMLInputElement).type !== 'hidden' && el.isConnected;
}

/** The element itself, or the first thing in it that takes the focus. A row's own tab stop comes first. */
export function focusIn(el: Element, except?: Element): HTMLElement | null {
    if (el.matches(FOCUSABLE) && usable(el)) return el as HTMLElement;
    const all = [...el.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((e) => usable(e) && !except?.contains(e));
    return all.find((e) => e.getAttribute('tabindex') === '0') ?? all.find((e) => e.tabIndex >= 0) ?? all.find((e) => e.closest('[data-aparte-part]')) ?? null;
}

export function give(el: HTMLElement | null, select = false): boolean {
    if (!el) return false;
    el.focus({ preventScroll: true });
    if (select && 'select' in el) (el as HTMLInputElement).select();
    return focused() === el;
}
