/**
 * The dialog wiring: three attributes, one delegated listener, no element.
 *
 * The kit's dialog is the browser's `<dialog>` wearing `.aparte-dialog`
 * (`styles/surface/dialog.css`): `showModal()` gives the top layer, the focus trap,
 * Escape and the focus return, so there is no behaviour left for a custom element to
 * own — and wrapping the host's content in one would move children a framework
 * renders, which a light-DOM element must not do. What the browser
 * does NOT give is a way to open a dialog from a button without a line of script, or
 * to close it from the backdrop. That is what this installs, once per document:
 *
 * - a click on `[data-aparte-dialog-open="id"]` calls `showModal()` on the dialog
 *   with that id;
 * - a click on `[data-aparte-dialog-close]` inside a dialog closes it — the
 *   attribute's value, if any, becomes the dialog's `returnValue`;
 * - a click on the backdrop (the `<dialog>` itself, outside its box) closes an
 *   `.aparte-dialog`, unless it carries `data-aparte-dialog-static`;
 * - while an `.aparte-dialog` is open, `<html>` carries `data-aparte-dialog-shown`, which
 *   the stylesheet reads to hold the page behind it.
 *
 * Installed by the browser entry at import, like the default renderers; exported for
 * a host that builds the page before importing core, and idempotent.
 */

import { eventOrigin } from '../utils/event-target.js';
import { inRenderedContent } from '../utils/rendered-content.js';

const INSTALLED = Symbol.for('aparte.dialogTriggers');
/** Its own mark: a page may already carry the triggers of an older core, which sets no attribute. */
const LOCKED = Symbol.for('aparte.dialogLock');
const SHOWN = 'data-aparte-dialog-shown';

/**
 * Where the last gesture pressed and where it released. A `click` fires on the nearest
 * common ancestor of the two, so selecting text in the dialog's body and letting go a
 * few pixels past the box targets the `<dialog>` ITSELF — indistinguishable, from the
 * click alone, from a deliberate press on the backdrop. Every engine does it, in both
 * directions (press outside → release inside targets the backdrop too).
 *
 * So the backdrop dismissal asks for both ends on the backdrop. The cost is that a
 * programmatic `dialog.click()` does not close the dialog: it never pressed anything.
 * That is the right trade — `close()` is the API for closing a dialog.
 */
let pressTarget: EventTarget | null = null;
let releaseTarget: EventTarget | null = null;

function onPointerDown(event: Event): void {
    pressTarget = eventOrigin(event);
    releaseTarget = null;
}

function onPointerUp(event: Event): void {
    releaseTarget = eventOrigin(event);
}

/**
 * The nearest element matching `selector` on the click's way up, across every shadow root it
 * crossed. From inside an app's shadow root, `event.target` is the shadow HOST by the time it
 * reaches the document, so an opener in there was never found; from where the click began,
 * `closest()` stops at the root it began in, so a web-component button (its label, its icon,
 * each in the component's own shadow root) was not found either. The composed path holds both.
 */
function closestOnPath(event: Event, selector: string): HTMLElement | null {
    const path = event.composedPath?.() ?? [];
    for (const node of path) {
        if (node instanceof Element && node.matches(selector)) return node as HTMLElement;
    }
    // A path read after the dispatch is empty: the target, as the document saw it.
    const target = event.target as Element | null;
    return path.length === 0 && target?.closest ? target.closest<HTMLElement>(selector) : null;
}

function onClick(event: Event): void {
    const target = eventOrigin(event) as HTMLElement | null;
    if (!target) return;

    const opener = closestOnPath(event, '[data-aparte-dialog-open]');
    // An opener inside a reply is text the model wrote, not a control the app placed: its
    // markup may not carry the attribute, and if a custom sanitizer lets it through it
    // still opens nothing. The closer gets the same rule below: a chat can itself sit in
    // a `<dialog>`, so "a dialog the click is already inside" proves nothing about who
    // wrote the control. The backdrop stays: it is the `<dialog>` element, never content.
    if (opener && !inRenderedContent(opener)) {
        const id = opener.getAttribute('data-aparte-dialog-open');
        // Looked up where the opener is: its shadow root, or the document.
        const root = opener.getRootNode() as Document | ShadowRoot;
        const dialog = id ? (typeof root.getElementById === 'function' ? root.getElementById(id) : document.getElementById(id)) : null;
        if (dialog instanceof HTMLDialogElement && !dialog.open) {
            event.preventDefault();
            dialog.showModal();
        }
        return;
    }

    const closer = closestOnPath(event, '[data-aparte-dialog-close]');
    if (closer && !inRenderedContent(closer)) {
        const dialog = closer.closest('dialog');
        if (dialog instanceof HTMLDialogElement && dialog.open) {
            event.preventDefault();
            // The attribute's value, EMPTY INCLUDED: `close('')` resets `returnValue`,
            // `close(undefined)` leaves it — so a bare Cancel after a Save used to report
            // "saved" a second time. The selector matched, so the attribute is there.
            dialog.close(closer.getAttribute('data-aparte-dialog-close') ?? '');
        }
        return;
    }

    // The backdrop: a click whose target is the <dialog> element itself lands outside
    // its box, since the box is what its children cover. Only for the kit's own class,
    // so a host's dialogs keep whatever they do — and only when the gesture BEGAN and
    // ENDED there, so a selection dragged out of the box is not read as a dismissal.
    // A dialog a role drew answers for itself: who asked for it decides, and may keep it open.
    if (target instanceof HTMLDialogElement && target.open && target.classList.contains('aparte-dialog') && !target.hasAttribute('data-aparte-dialog-static') && !target.closest('[data-aparte-role]')) {
        const deliberate = pressTarget === target && releaseTarget === target;
        pressTarget = null;
        releaseTarget = null;
        if (deliberate) target.close();
    }
}

/**
 * Say on `<html>` that a kit dialog is open. The stylesheet used to ask the page itself, with
 * `body:has(.aparte-dialog[open])`, and the browser then searched the whole document again at
 * every word streamed into a chat. `open` changes twice in a dialog's life, so that is what is
 * watched; what enters and leaves the page is watched only while a dialog is open, for one that
 * is taken away without being closed.
 */
function lockBehindDialogs(doc: Document): void {
    const marked = doc as Document & { [LOCKED]?: true };
    if (marked[LOCKED] || typeof MutationObserver === 'undefined') return;
    marked[LOCKED] = true;

    let watching = false;
    const say = (): void => {
        const shown = doc.querySelector('.aparte-dialog[open]') !== null;
        doc.documentElement.toggleAttribute(SHOWN, shown);
        if (shown && !watching) gone.observe(doc, { childList: true, subtree: true });
        else if (!shown) gone.disconnect();
        watching = shown;
    };
    const gone = new MutationObserver(say);
    new MutationObserver((records) => {
        if (records.some(({ target }) => (target as Element).matches('.aparte-dialog'))) say();
    }).observe(doc, { attributes: true, attributeFilter: ['open'], subtree: true });
    say();
}

/**
 * Wire `data-aparte-dialog-open` / `-close`, the backdrop click and the hold on the page behind
 * on this document.
 * Called once by `@aparte/core` at import; safe to call again.
 */
export function installDialogTriggersOnce(doc: Document = document): void {
    lockBehindDialogs(doc);
    const marked = doc as Document & { [INSTALLED]?: true };
    if (marked[INSTALLED]) return;
    marked[INSTALLED] = true;
    // Capture, so a host that stops the gesture from propagating still lets the two ends
    // be recorded — the alternative is a backdrop that silently stops dismissing.
    doc.addEventListener('pointerdown', onPointerDown, true);
    doc.addEventListener('pointerup', onPointerUp, true);
    doc.addEventListener('click', onClick);
}
