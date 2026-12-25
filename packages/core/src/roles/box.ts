/** The place of a button: it keeps the class, the marks and the place the button had, and the chat's kit draws in it. */
import { make } from './native-dom.js';
import { PART } from './web.js';

/** The button drawn in a box. */
export const drawnIn = (box: Element): HTMLElement | null => box.querySelector<HTMLElement>(`[${PART}="root"]`);

/**
 * The class was on the button itself: a script that presses what wears it still answers. A
 * pointer does not, beside a button that is narrower than its box: nothing is drawn there.
 */
export function answersScripts<T extends HTMLElement>(box: T): T {
    box.addEventListener('click', (e) => { if (e.target === box && !(e.isTrusted && e.detail)) drawnIn(box)?.click(); });
    return box;
}
export const buttonBox = (className: string, tag: 'span' | 'div' = 'span'): HTMLElement => answersScripts(make(tag, className));
