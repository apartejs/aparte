/**
 * The keyboard for a panel whose options are buttons: a single-choice question
 * (`.aparte-elic-option--command`) and an approval (`.aparte-approval-option`).
 *
 * Two keys, one handler, because both panels are the same act (a click that settles):
 *
 *  - **1 to 9** press the n-th option, and only while an option has the focus. The panel
 *    deliberately focuses its own container while the person is typing in the composer
 *    (so Enter is never "Approve"), and a digit typed then belongs to the sentence, not to
 *    the list: "I have 2…" must not pick option 2.
 *  - **Escape** is "Skip" on a question, and on an approval the option whose tone is
 *    `deny` — only when there is exactly one, because with two a key cannot know which
 *    refusal was meant. Once it acted the key is cancelled and goes no further: the launcher
 *    closes on an Escape nobody handled, and an app's own dialog on any it hears.
 *
 * And **Enter held down** presses nothing: on a button each repeat of it is a click, and one question
 * leaves its place to the next under the same finger.
 *
 * Inert in a text field (the "Other" field, the instruction), on a repeated key, with a
 * modifier, and during IME composition — a digit or Escape there means something else.
 */
import { answersEscape, mustAnswerFirst } from '../utils/escape-key.js';
import { eventOrigin } from '../utils/event-target.js';
import { numbered, OPTION, press } from './pieces.js';

const TEXT_FIELD = 'input:not([type="checkbox"]):not([type="radio"]):not([type="button"]), textarea, select, [contenteditable]:not([contenteditable="false"])';

/** Typed in a field, whoever draws it: a library may keep its input in a shadow root, and the key then seems to come from the component. */
const typed = (e: KeyboardEvent): boolean => !!(eventOrigin(e) as Element).closest(TEXT_FIELD);
const modified = (e: KeyboardEvent): boolean => e.ctrlKey || e.metaKey || e.altKey || e.shiftKey;

/**
 * Listen on `panel` for the keys above, before it is filled: its options then wear their number.
 * Returns the function that stops listening (the panel is removed on close, so a caller may
 * ignore it).
 */
export function bindOptionKeys(panel: HTMLElement): () => void {
    numbered.add(panel);
    const onKeyDown = (e: KeyboardEvent): void => {
        if (e.defaultPrevented || e.repeat || e.isComposing || e.keyCode === 229 || modified(e)) return;
        // A panel put aside (`data-collapsed`) is not the thing the person is looking at.
        if (panel.hasAttribute('data-collapsed')) return;
        const target = e.target instanceof Element ? e.target : null;
        if (!target || typed(e)) return;

        if (/^[1-9]$/.test(e.key)) {
            // Only from an option: the panel's own container has the focus while the person types.
            if (!target.closest(OPTION)) return;
            const option = panel.querySelectorAll<HTMLElement>(OPTION)[Number(e.key) - 1];
            if (!option) return;
            e.preventDefault();
            press(option);
            return;
        }

        if (e.key === 'Escape') {
            if (!escape()) return;
            e.preventDefault();
            e.stopPropagation();
        }
    };
    const escape = (): boolean => {
        const skip = panel.querySelector<HTMLElement>('.aparte-elic-skip');
        const denies = panel.querySelectorAll<HTMLElement>('.aparte-approval-option--deny');
        const answer = skip ?? (denies.length === 1 ? denies[0]! : null);
        if (answer) press(answer);
        return !!answer;
    };
    answersEscape(panel, (e) => {
        if (e.repeat || modified(e) || panel.hasAttribute('data-collapsed') || typed(e)) return false;
        return mustAnswerFirst(e, panel) && escape();
    });
    // Before whatever the kit draws hears it: some buttons act on the key itself.
    const onHeld = (e: KeyboardEvent): void => {
        if (!e.repeat || e.key !== 'Enter' || typed(e)) return;
        e.preventDefault();
        e.stopPropagation();
    };
    panel.addEventListener('keydown', onHeld, true);
    panel.addEventListener('keydown', onKeyDown);
    return () => { panel.removeEventListener('keydown', onHeld, true); panel.removeEventListener('keydown', onKeyDown); };
}
