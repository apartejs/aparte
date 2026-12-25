/**
 * Who answers Escape.
 *
 * An app may put the chat in its own dialog, and several libraries hear the key there before
 * anything inside it does: Radix and those built on Zag listen on `document` in the capture phase,
 * Mantine on `window`. Stopping the key on the menu it was meant for comes too late, and the dialog
 * closed with the chat in it.
 *
 * So there is one listener, on `window`, in the capture phase, set as core loads: before an app
 * opens anything. It walks the key's own path, from the element that has the focus outwards, and
 * the nearest one of ours that is open answers. Nobody of ours: the key goes on, untouched.
 */
import { hasPageEvents } from './page-events.js';

/** Answers, or says that this Escape is not its own. */
type Answer = (event: KeyboardEvent) => boolean;
interface Registry { answers: WeakMap<EventTarget, Answer>; heard: Document | null }

/** One for the page, however many copies of core it loads. */
const PAGE = Symbol.for('aparte.escape');
const registry = (): Registry =>
    ((globalThis as unknown as Record<symbol, Registry | undefined>)[PAGE] ??= { answers: new WeakMap(), heard: null });

/** What a kit floats. Written here too: the roles import this file. */
const LAYER = 'data-aparte-layer';

/**
 * For an element of a kit that opens something: an Escape pressed inside `el` is offered to `answer`
 * before the app's own dialog hears it. `answer` closes what is open and returns true, or returns
 * false and the key goes on.
 */
export function answersEscape(el: EventTarget, answer: Answer): void {
    // For an app that defines one element, and never called what defines a chat's.
    listenForEscape();
    registry().answers.set(el, answer);
}

/** An Escape that cancels a word being composed is the composition's: Safari sends it afterwards, with 229 and no `isComposing`. */
export const isComposing = (event: KeyboardEvent): boolean => event.isComposing || event.keyCode === 229;

/** What opens: its trigger or its search box while it is open, or itself. A section that unfolds is not. */
const OPENED = '[role="combobox"][aria-expanded="true"], [aria-haspopup][aria-expanded="true"], [role="menu"], [role="listbox"], [role="dialog"], [role="alertdialog"], dialog';

/** Something is open between the key and `el`, by what it says of itself. */
export function opensInside(event: KeyboardEvent, el: Element): boolean {
    for (const at of event.composedPath()) {
        if (at === el) return false;
        if (at instanceof Element && at.matches(OPENED)) return true;
    }
    return false;
}

/**
 * For what holds more than ours (a dialog with the app's content, a panel): whether to answer before
 * what is inside has heard the key. Only in somebody else's dialog, which would take it first, and
 * never while something is open inside: that Escape closes it.
 */
export function mustAnswerFirst(event: KeyboardEvent, el: Element): boolean {
    if (opensInside(event, el)) return false;
    const root = el.getRootNode();
    const around = el.parentElement ?? (root instanceof ShadowRoot ? root.host : null);
    for (let at: Element | null = around; at;) {
        const dialog = at.closest('dialog, [role="dialog"], [role="alertdialog"]');
        // The launcher's card is one, and it waits its turn.
        const ours: Element | null | undefined = dialog?.closest('aparte-launcher');
        if (dialog && !ours) return true;
        const above = (ours ?? at).getRootNode();
        at = ours?.parentElement ?? (above instanceof ShadowRoot ? above.host : null);
    }
    return false;
}

function onKey(event: KeyboardEvent): void {
    if (event.key !== 'Escape' || event.defaultPrevented || isComposing(event)) return;
    const { answers } = registry();
    for (const at of event.composedPath()) {
        if (answers.get(at)?.(event)) {
            event.preventDefault();
            event.stopImmediatePropagation();
            return;
        }
        // A component of a kit is open there: its library answers, and what is around it waits its turn.
        if (at instanceof Element && at.hasAttribute(LAYER)) return;
    }
}

/** Called with the definition of a chat's elements. Once a page: a test runner may give this process several. */
export function listenForEscape(): void {
    const page = registry();
    if (!hasPageEvents() || page.heard === document) return;
    page.heard = document;
    window.addEventListener('keydown', onKey, true);
}
