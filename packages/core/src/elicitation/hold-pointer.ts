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
 * `pointer-events` rather than a check in each button's listener: it stands for all of them,
 * whatever draws them, and a browser test that clicks at once waits for the button instead of
 * losing its click. The keyboard and a screen reader are not concerned: they press the element,
 * not a point of the page, and nothing they use says the button is off.
 *
 * `parts` of `box` are what is held. For a panel they are its children, so an early press falls on
 * the panel itself, which keeps the focus where opening it put it.
 */
export function holdPointer(box: HTMLElement, parts: Iterable<Element> = [box]): void {
    const held = Array.from(parts) as HTMLElement[];
    const set = (value: string): void => { for (const part of held) part.style.pointerEvents = value; };
    let early = true;
    set('none');
    // From the frame that draws it: a slow page shows it well after it was made, and the half second
    // was partly over, or all of it, before there was anything to read.
    requestAnimationFrame(() => setTimeout(() => { early = false; set(''); }, HOLD_MS));
    box.addEventListener('mousedown', (e) => { if (early) e.preventDefault(); });
    // A system can be set to a slower double click, for a slower hand. `detail` counts the clicks of
    // a series: the first one that lands here, when it is not the first of its own, began elsewhere.
    const onClick = (e: MouseEvent): void => {
        if (!early) box.removeEventListener('click', onClick, true);
        // Early, a pointer still reaches what a kit gives a `pointer-events` of its own, as Material
        // does its tabs. A script's click passes: a unit test makes it, and no hand slipped.
        if (early ? !e.isTrusted || !e.detail : e.detail < 2) return;
        e.preventDefault();
        e.stopPropagation();
    };
    box.addEventListener('click', onClick, true);
}
