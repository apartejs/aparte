/** Longer than a double click, as systems count one by default. */
const HOLD_MS = 500;

/**
 * What has just appeared under the pointer takes no pointer for a moment.
 *
 * One question leaves its place to the next in a few milliseconds, its first option exactly under
 * the pointer that answered the one before: the second half of a double click said yes to a tool
 * nobody had read a word about. The same goes for a click meant for what the panel came to cover,
 * and for the composer's button, which becomes the answer. Nobody reads a question in half a second,
 * so no click made before that is an answer to it.
 *
 * Two things hold it. The click is refused here, whatever draws the button and whatever the page's
 * stylesheet says. And `data-arriving`, which core's sheet reads as `pointer-events: none`, lets a
 * browser test that clicks at once wait for the button instead of losing its click. The keyboard, a
 * screen reader and a script press the element, not a point of the page: they answer at once.
 */
export function holdPointer(box: HTMLElement): void {
    let early = true;
    box.setAttribute('data-arriving', '');
    // From the frame that draws it: a slow page shows it well after it was made, and the half second
    // was partly over, or all of it, before there was anything to read.
    requestAnimationFrame(() => setTimeout(() => { early = false; box.removeAttribute('data-arriving'); }, HOLD_MS));
    // An early press would take the focus from where opening the panel put it.
    box.addEventListener('mousedown', (e) => { if (early) e.preventDefault(); });
    // A system can be set to a slower double click, for a slower hand. `detail` counts the clicks of
    // a series: the first one that lands here, when it is not the first of its own, began elsewhere.
    const onClick = (e: MouseEvent): void => {
        if (!early) box.removeEventListener('click', onClick, true);
        if (early ? !e.isTrusted || !e.detail : e.detail < 2) return;
        e.preventDefault();
        e.stopPropagation();
    };
    box.addEventListener('click', onClick, true);
}
