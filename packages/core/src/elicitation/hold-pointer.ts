/** Longer than a double click, as systems count one by default. */
const HOLD_MS = 500;

/**
 * A panel that has just appeared takes no pointer for a moment.
 *
 * One question leaves its place to the next in a few milliseconds, its first option exactly under
 * the pointer that answered the one before: the second half of a double click said yes to a tool
 * nobody had read a word about. The same goes for a click meant for what the panel came to cover.
 * Nobody reads a question in half a second, so no click made before that is an answer to it.
 *
 * `pointer-events` rather than a check in each button's listener: it stands for the whole panel,
 * whatever draws its buttons, and a browser test that clicks at once waits for the button instead
 * of losing its click. The keyboard and a screen reader are not concerned: they press the element,
 * not a point of the page, and nothing they use says the button is off.
 */
export function holdPointer(panel: HTMLElement): void {
    panel.style.pointerEvents = 'none';
    setTimeout(() => { panel.style.pointerEvents = ''; }, HOLD_MS);
    // A system can be set to a slower double click, for a slower hand. `detail` counts the clicks of
    // a series: the first one this panel sees, when it is not the first of its own, began elsewhere.
    panel.addEventListener('click', (e) => {
        if (e.detail < 2) return;
        e.preventDefault();
        e.stopPropagation();
    }, { capture: true, once: true });
}
