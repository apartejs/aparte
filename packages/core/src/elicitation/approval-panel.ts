/**
 * buildApprovalPanel — the panel for a decision, as opposed to a value.
 *
 * A sibling of `buildElicitationPanel` rather than three more parameters on it, and
 * the split follows the contracts: that function's is "a schema in, a value out", and
 * an approval has no schema and returns no value. What they share is the composer
 * slot, which is the presenter's business, and the pieces both are made of.
 *
 * Two shapes it does NOT reuse, each for a reason:
 *
 *  - Not radios plus the composer's send button. A decision has two primary actions of
 *    OPPOSITE polarity, and one button cannot carry both — so the options are buttons that
 *    settle on the first click, and approving, the most frequent gesture, stays one.
 *  - Not a fixed Allow/Deny pair. The options arrive WITH the request, because
 *    only the requester can write "and always for git commands" or know that this
 *    workspace has somewhere to remember it.
 *
 * The composer's button is not idle: writing an instruction hands it the `'submit'` mode
 * for that text.
 */

import type { AparteApprovalOption, AparteApprovalAnswer } from './types.js';
import type { AparteToolInputLine } from '../types/tools.js';
import { contextConfig } from '../config/config-context.js';
import { mountField } from '../roles/field.js';
import { showHidden } from '../utils/hidden-text.js';
import { el, Making, said } from './pieces.js';

/** What the presenter drives. A superset of the question panel's useful half. */
export interface BuiltApprovalPanel {
    readonly el: HTMLElement;
    /** The corner escape — see `BuiltElicitationPanel.dismiss` for why a corner. */
    readonly dismiss: HTMLElement;
    /** Settled from inside the panel: an option was clicked. */
    onSettle(cb: (answer: AparteApprovalAnswer) => void): void;
    /** The instruction typed so far, for the composer's submit path. */
    getContent(): AparteApprovalAnswer;
    /** True once there is an instruction worth sending. */
    isComplete(): boolean;
    focus(): void;
    /** Re-apply every string taken from the locale, in place. */
    relabel(): void;
}

/** Ids for what names or describes something else here: two panels can share a page. */
let ids = 0;
/** What the app wrote, or says now. A person decides on it: what draws nothing, or turns the text around, is written out. */
const shown = (text: string | (() => string) | undefined): string => showHidden(typeof text === 'function' ? text() : text ?? '', true);

/**
 * Says on a box that scrolls that it holds more below (`data-more`), so its last lines are seen to be missing:
 * cut on an empty line, a command looked whole, and the line under it ran.
 */
function tellsOfMore(box: HTMLElement): void {
    const look = (): void => { box.toggleAttribute('data-more', box.scrollHeight - box.scrollTop - box.clientHeight > 1); };
    box.addEventListener('scroll', look, { passive: true });
    if (typeof ResizeObserver !== 'undefined') new ResizeObserver(look).observe(box);
}

/** A command as code, then the rest as a name and its value: what will run, then what it is given. */
function argumentLines(lines: readonly AparteToolInputLine[]): HTMLElement {
    const box = el('div', 'aparte-approval-args');
    const value = (line: AparteToolInputLine): Node => (line.code ? el('code', undefined, shown(line.value)) : document.createTextNode(shown(line.value)));
    box.append(...lines.filter((line) => line.name === undefined).map(value));
    const named = lines.filter((line) => line.name !== undefined);
    if (named.length > 0) {
        const list = el('dl', 'aparte-approval-fields');
        for (const line of named) {
            const given = said(el('dd'));
            given.append(value(line));
            list.append(said(el('dt', undefined, shown(line.name))), given);
        }
        box.append(list);
    }
    return box;
}

/**
 * Builds the panel of a decision.
 *
 * @param root The panel's element, when it is in the page already: a kit draws where it is. Left
 *   out, one is made; put it in the page, then call `focus()`.
 */
export function buildApprovalPanel(
    message: string | (() => string),
    options: readonly AparteApprovalOption[],
    onChange: () => void,
    details?: string,
    allowOther = true,
    preview?: HTMLElement | string,
    lines?: readonly AparteToolInputLine[],
    root: HTMLElement = el('div'),
): BuiltApprovalPanel {
    const make = new Making(root);
    root.classList.add('aparte-elic-panel', 'aparte-approval-panel');

    // `textContent`, never innerHTML: the message names a tool the MODEL chose and can
    // carry its arguments. The string arm of a render hook is a model-to-DOM XSS.
    const ask = shown(message) ? said(el('p', 'aparte-elic-message')) : null;
    if (ask) {
        ask.id = `aparte-approval-ask-${++ids}`;
        make.words(() => { ask.textContent = shown(message); });
        root.append(ask);
    }
    // One box scrolls, so nothing in it gives way in a small window: least of all the
    // arguments, the thing being approved.
    const body = el('div', 'aparte-elic-body');
    const dismiss = el('div', 'aparte-elic-dismiss');
    root.append(body, dismiss);

    /*
     * What is being decided, under the question: the arguments are the whole of what a person
     * approves. A `<pre>` filled with `textContent`, never innerHTML: this is model-authored
     * text, on the one control in the library whose whole purpose is to stop a model doing
     * something. A heading, because an unlabelled block of JSON under a question reads as part of
     * the question, and `aria-labelledby` says the same word to a screen reader.
     *
     * One line for each argument when the request has them (`detailLines`).
     *
     * It takes the focus: in WebKit a scrollable box that cannot is not scrolled from the
     * keyboard. It sits BEFORE the options, and `focus()` lands on the first option, so approving
     * stays one gesture and reading the call is Shift+Tab.
     */
    if (details || lines?.length) {
        const label = el('div', 'aparte-approval-args-label');
        label.id = `aparte-approval-args-${++ids}`;
        make.words(() => { label.textContent = make.t('approvalArgsLabel'); });
        const pre = lines?.length ? argumentLines(lines) : el('pre', 'aparte-approval-args', shown(details));
        pre.setAttribute('role', 'group');
        pre.setAttribute('aria-labelledby', label.id);
        pre.tabIndex = 0;
        tellsOfMore(pre);
        body.append(label, pre);
    }

    /*
     * What the call WOULD do, drawn, between the arguments and the options — a diff for an
     * edit, say, where the arguments are two strings a person cannot read as a change. An
     * element goes in as it is; a string goes through the config's sanitizer, as every
     * app-authored string the library inserts as HTML does. The tool's own display makes
     * it (`approvalPreview`), never the model.
     */
    if (preview !== undefined && preview !== '') {
        const slot = el('div', 'aparte-approval-preview');
        if (typeof preview === 'string') slot.innerHTML = contextConfig().sanitizeHtml(preview, { from: 'app' });  // safe-text: the app's preview markup, through the config's sanitizer
        else slot.append(preview);
        tellsOfMore(slot);
        body.append(slot);
    }

    let settle: ((answer: AparteApprovalAnswer) => void) | null = null;
    let done = false;

    // ── the options ──────────────────────────────────────────────────────────
    const row = el('div', 'aparte-approval-options');
    row.setAttribute('role', 'group');
    make.words(() => row.setAttribute('aria-label', make.t('approvalOptionsLabel')));
    // The group's name says what it is; the question says what is being decided.
    if (ask) row.setAttribute('aria-describedby', ask.id);
    body.append(row);
    /*
     * First click settles, with no confirm-then-submit: the decision IS the click.
     *
     * No tone is asked of the kit: a solid success fill gives 2.19:1 against its own label on the
     * dark palette, and a tint on every option puts two greens beside one red, on the
     * highest-stakes control in the library. What separates the options is their WORDING.
     * `--affirm` / `--deny` stay on the box and carry no CSS: they name the MEANING, which is
     * what an app restyling this panel selects on.
     */
    const pieces = options.map((option) => make.option(row, `aparte-approval-option aparte-approval-option--${option.tone ?? 'affirm'}`,
        () => ({ label: shown(option.label), description: shown(option.description) || null }), () => {
            if (done) return;
            done = true;
            settle?.({ option: option.value });
        }));

    // ── "or tell it what to do instead" ──────────────────────────────────────
    /*
     * A refusal that carries an instruction, which the model reads in the turn a refusal hands
     * it. It is a field and not an option because the host writes its options and this text is
     * the user's. It resolves through the COMPOSER's button rather than one of its own —
     * submitting written text is exactly the act that button already means. Several lines, and
     * Enter sends all the same: the presenter hears the key.
     */
    let typed = '';
    // Left out when the request says the answer has to be one of the options.
    if (allowOther) make.role(mountField, body, 'aparte-approval-instruction', () => ({
        label: make.t('approvalInstructionPlaceholder'), hideLabel: true, placeholder: make.t('approvalInstructionPlaceholder'),
        multiline: true, value: typed, onValue: (text) => { typed = text; onChange(); },
    }));

    return {
        el: root,
        dismiss,
        onSettle: (cb) => { settle = cb; },
        getContent: () => ({ instruction: typed.trim() }),
        isComplete: () => typed.trim().length > 0,
        // The first option, not the field: the common case is a decision, and landing in a text
        // box invites typing an answer to a yes/no question.
        ...make.filled(ask, body, () => pieces[0]?.handle.focus()),
    };
}
