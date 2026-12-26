/**
 * Who answers Escape, when the chat is in a dialog of the app.
 *
 * Several libraries hear the key there before anything inside the dialog does: Radix and those built
 * on Zag listen on `document` in the capture phase, Mantine on `window`. Stopping the key on the menu
 * it was meant for comes too late, and the dialog closed with the chat in it.
 *
 * So there is one listener, on `window`, in the capture phase, set as core loads: before an app
 * opens anything. It walks the key's own path, from the element that has the focus outwards, and the
 * nearest one of ours that is open answers. Outside a dialog of the app it does nothing at all: each
 * element answers the key it hears, as ever.
 */

/** Answers, or says that this Escape is not its own. */
type Answer = (event: KeyboardEvent) => boolean;
interface Registry { answers: WeakMap<EventTarget, Answer>; heard: Document | null }

/** One for the page, however many copies of core it loads. */
const PAGE = Symbol.for('aparte.escape');
const registry = (): Registry =>
    ((globalThis as unknown as Record<symbol, Registry | undefined>)[PAGE] ??= { answers: new WeakMap(), heard: null });

/** What opens: its trigger or its search box while it is open, or itself. A section that unfolds is not. */
const OPENED = '[role="combobox"][aria-expanded="true"], [aria-haspopup][aria-expanded="true"], [role="menu"], [role="listbox"], [role="dialog"], [role="alertdialog"], dialog';

/** Something is open between the key and `el`, by what it says of itself. */
function opensInside(event: KeyboardEvent, el: EventTarget): boolean {
    for (const at of event.composedPath()) {
        if (at === el) return false;
        if (at instanceof Element && at.matches(OPENED)) return true;
    }
    return false;
}

/** Whether a dialog that is not ours is around `el`, through the shadow roots it is in. */
function inADialogOfTheApp(el: Element): boolean {
    const root = el.getRootNode();
    for (let at: Element | null = el.parentElement ?? (root instanceof ShadowRoot ? root.host : null); at;) {
        const dialog = at.closest('dialog, [role="dialog"], [role="alertdialog"]');
        // The launcher's card is one, and it waits its turn.
        const ours: Element | null | undefined = dialog?.closest('aparte-launcher');
        if (dialog && !ours) return true;
        const above = (ours ?? at).getRootNode();
        at = ours?.parentElement ?? (above instanceof ShadowRoot ? above.host : null);
    }
    return false;
}

/**
 * In a dialog of the app, an Escape pressed inside `el` is offered to `answer` before that dialog hears
 * it. `answer` closes what is open and returns true, or returns false and the key goes on.
 *
 * `holds`: `el` holds more than what it closes (a panel, a menu the app wrote): while something open
 * inside it says so, the key is for that. `anywhere`: `el` may stand outside the dialog that hears the
 * key (a notice, in a region of its own).
 */
export function answersEscape(el: Element, answer: Answer, { holds = false, anywhere = false } = {}): void {
    registry().answers.set(el, (event) => (anywhere || inADialogOfTheApp(el)) && !(holds && opensInside(event, el)) && answer(event));
}

function onKey(event: KeyboardEvent): void {
    // One that cancels a word being composed is the composition's: Safari sends it afterwards, with 229 and no `isComposing`.
    if (event.key !== 'Escape' || event.defaultPrevented || event.isComposing || event.keyCode === 229) return;
    const { answers } = registry();
    for (const at of event.composedPath()) {
        if (!answers.get(at)?.(event)) continue;
        event.preventDefault();
        event.stopImmediatePropagation();
        return;
    }
}

if (typeof window !== 'undefined' && typeof document !== 'undefined' && registry().heard !== document) {
    registry().heard = document;
    window.addEventListener('keydown', onKey, true);
}
