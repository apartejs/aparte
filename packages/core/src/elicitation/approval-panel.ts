/**
 * buildApprovalPanel — the panel for a decision, as opposed to a value.
 *
 * A sibling of `buildElicitationPanel` rather than three more parameters on it, and
 * the split follows the contracts: that function's is "a schema in, a value out", and
 * an approval has no schema and returns no value. What they share is the composer
 * slot, which is the presenter's business, not the builder's.
 *
 * Two shapes it does NOT reuse, each for a reason:
 *
 *  - Not radios plus the composer's send button. A question is one act with one
 *    primary button, which is why the elicitation panel has no action row of its own.
 *    A decision has two primary actions of OPPOSITE polarity, and one button cannot
 *    carry both — so the options are buttons that settle on the first click.
 *    Approving is the most frequent interaction in the whole feature; spending two
 *    gestures on it to reuse a button would be the tail wagging the dog.
 *  - Not a fixed Approve/Reject pair. The options arrive WITH the request, because
 *    only the requester can write "and always for git commands" or know that this
 *    workspace has somewhere to remember it.
 *
 * The composer's button is not idle: opening the instruction field hands it the
 * `'submit'` mode for that text, through the `setPanelSubmitEnabled` API that already
 * exists for the last question of a form.
 */

import type { AparteApprovalOption, AparteApprovalAnswer } from './types.js';
import type { AparteToolInputLine } from '../types/tools.js';
import { contextConfig } from '../config/config-context.js';
import { showHidden } from '../utils/hidden-text.js';
import { holdPointer } from './hold-pointer.js';
import { optionBody } from './panel.js';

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

/** Ids for the arguments heading, so two panels on one page cannot share one. */
let labelSeq = 0;

function el<K extends keyof HTMLElementTagNameMap>(tag: K, className?: string, text?: string): HTMLElementTagNameMap[K] {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text != null) node.textContent = text;
    return node;
}

/** A command as code, then the rest as a name and its value: what will run, then what it is given. */
function argumentLines(lines: readonly AparteToolInputLine[]): HTMLElement {
    const box = el('div', 'aparte-approval-args');
    const value = (line: AparteToolInputLine): Node => {
        const text = showHidden(line.value, true);
        return line.code ? el('code', undefined, text) : document.createTextNode(text);
    };
    box.append(...lines.filter((line) => line.name === undefined).map(value));
    const named = lines.filter((line) => line.name !== undefined);
    if (named.length > 0) {
        const list = el('dl', 'aparte-approval-fields');
        for (const line of named) {
            const said = Object.assign(el('dd'), { dir: 'auto' });
            said.append(value(line));
            list.append(Object.assign(el('dt', undefined, showHidden(line.name ?? '', true)), { dir: 'auto' }), said);
        }
        box.append(list);
    }
    return box;
}

/** Ids for the question an approval's options point at. */
let askSeq = 0;

export function buildApprovalPanel(
    message: string | (() => string),
    options: readonly AparteApprovalOption[],
    onChange: () => void,
    details?: string,
    allowOther = true,
    preview?: HTMLElement | string,
    lines?: readonly AparteToolInputLine[],
): BuiltApprovalPanel {
    const cfg = contextConfig();
    const panel = el('div', 'aparte-elic-panel aparte-approval-panel');
    // Everything but the corner goes in a body that SCROLLS, as the question panel's does.
    // The panel is capped at half the viewport and does not scroll itself, so with the
    // parts as its direct flex children the arguments — the shrinkable one — were what
    // gave way: 13px of a 30px block with three options in a 560px window. The thing
    // being approved is the last thing that may disappear.
    const body = el('div', 'aparte-elic-body');
    panel.appendChild(body);

    // Whoever asks: core's own question has spelled out what cannot be seen, one from the app has not.
    const askText = (): string => showHidden(typeof message === 'function' ? message() : message, true);
    // `textContent`, never innerHTML: the message names a tool the MODEL chose and can
    // carry its arguments. The string arm of a render hook is a model-to-DOM XSS.
    const ask = askText() ? Object.assign(el('p', 'aparte-elic-message', askText()), { dir: 'auto' }) : null;
    if (ask) body.appendChild(ask);

    /*
     * What is being decided, under the question.
     *
     * The panel used to say "Run delete_file?" and stop there — the arguments, which
     * are the whole of what a person approves, sat in the transcript row behind a
     * closed disclosure. The guide had been promising the opposite ("name and
     * arguments, since the arguments are what is being approved") the entire time.
     *
     * One line for each argument when the request has them (`detailLines`), else a `<pre>`.
     * Filled with `textContent`, never innerHTML: this is model-authored
     * text, on the one control in the library whose whole purpose is to stop a model
     * doing something. The sheet caps its height and lets it scroll, so a long input
     * cannot push the options off a panel that is already capped at half the viewport.
     *
     * A heading, because an unlabelled block of JSON under a question reads as part of
     * the question. `aria-labelledby` ties the two, so a screen reader announces the
     * region by the same word a sighted reader sees.
     */
    let argsLabel: HTMLElement | null = null;
    if (details || lines?.length) {
        argsLabel = el('div', 'aparte-approval-args-label', cfg.t('approvalArgsLabel'));
        argsLabel.id = 'aparte-approval-args-' + (++labelSeq);
        const pre = lines?.length ? argumentLines(lines) : el('pre', 'aparte-approval-args');
        if (!lines?.length) pre.textContent = showHidden(details ?? '', true);
        pre.setAttribute('role', 'group');
        pre.setAttribute('aria-labelledby', argsLabel.id);
        // The block scrolls, and in WebKit a scrollable box that is not focusable
        // cannot be scrolled from the keyboard at all (the same defect the transcript
        // had). It sits BEFORE the options, and `focus()` still lands on the first
        // option, so approving stays one gesture and reading the call is Shift+Tab.
        pre.tabIndex = 0;
        body.append(argsLabel, pre);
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
        if (typeof preview === 'string') slot.innerHTML = cfg.sanitizeHtml(preview);  // safe-text: the app's preview markup, through the config's sanitizer
        else slot.appendChild(preview);
        body.appendChild(slot);
    }

    const dismiss = el('div', 'aparte-elic-dismiss');
    panel.appendChild(dismiss);

    let settle: ((answer: AparteApprovalAnswer) => void) | null = null;
    let done = false;
    const fire = (answer: AparteApprovalAnswer): void => {
        if (done) return;
        done = true;
        settle?.(answer);
    };

    // ── the options ──────────────────────────────────────────────────────────
    const row = el('div', 'aparte-approval-options');
    row.setAttribute('role', 'group');
    row.setAttribute('aria-label', cfg.t('approvalOptionsLabel'));
    // The group's name says what it is; the question says what is being decided.
    if (ask) { ask.id ||= `aparte-approval-ask-${++askSeq}`; row.setAttribute('aria-describedby', ask.id); }
    /** Kept so `relabel` can reach each button and the label that owns it. */
    const labelled: Array<{ button: HTMLButtonElement; option: AparteApprovalOption }> = [];
    const textOf = (option: AparteApprovalOption): string =>
        typeof option.label === 'function' ? option.label() : option.label;
    const descriptionOf = (option: AparteApprovalOption): string | undefined =>
        typeof option.description === 'function' ? option.description() : option.description;
    /**
     * Label over description, the question panel's own body — so "Always allow this
     * command" can say `git status` under it and "Always allow any git command" can
     * say `git *`, which is the whole difference between the two.
     */
    const bodyOf = (option: AparteApprovalOption): HTMLElement => optionBody(showHidden(textOf(option), true), showHidden(descriptionOf(option) ?? '', true) || undefined);
    /*
     * The button recipe, and nothing else. An option used to carry a 2px coloured edge
     * down its inline start — green for affirm, red for deny — and that was custom CSS
     * doing a job the recipe already does: a coloured rule is an ALERT's vocabulary, not
     * a control's, and at 2px it read as an artefact rather than as a signal.
     *
     * Colouring the fills instead was measured and is no better. Solid success on the
     * dark palette gives 2.19:1 against its own label, which is unreadable, and tinting
     * every option puts two greens beside one red — the traffic light this stacked list
     * exists to avoid, on the highest-stakes control in the library. What separates the
     * options is their WORDING, which is the only thing that can distinguish "Approve"
     * from "Approve, and always for this tool" anyway.
     *
     * `--affirm` / `--deny` stay on the element and carry no CSS: they name the MEANING,
     * which is what a consumer restyling this panel selects on.
     */
    for (const option of options) {
        const tone = option.tone ?? 'affirm';
        const button = el('button', `aparte-btn aparte-btn--block aparte-btn--surface aparte-approval-option aparte-approval-option--${tone}`);
        button.type = 'button';
        button.appendChild(bodyOf(option));
        // First click settles. No confirm-then-submit: the decision IS the click.
        button.addEventListener('click', () => fire({ option: option.value }));
        row.appendChild(button);
        labelled.push({ button, option });
    }
    body.appendChild(row);

    // ── "or tell it what to do instead" ──────────────────────────────────────
    /*
     * A refusal that carries an instruction, which is possible at all only because a
     * refusal now hands the model a turn to read it in. Before that the sentence went
     * into a history nobody sent, so the user had to retype it as a message the model
     * then read out of order.
     *
     * It is a field and not an option because the host writes its options and this
     * text is the user's. It resolves through the COMPOSER's button rather than one of
     * its own — submitting written text is exactly the act that button already means.
     */
    // Left out when the request says the answer has to be one of the options.
    const instruction = allowOther ? el('textarea', 'aparte-approval-instruction') : null;
    if (instruction) {
        instruction.rows = 1;
        instruction.placeholder = cfg.t('approvalInstructionPlaceholder');
        instruction.setAttribute('aria-label', cfg.t('approvalInstructionPlaceholder'));
        instruction.addEventListener('input', onChange);
        body.appendChild(instruction);
    }

    const typed = (): string => instruction?.value.trim() ?? '';
    holdPointer(panel, panel.children);

    return {
        el: panel,
        dismiss,
        onSettle: (cb) => { settle = cb; },
        getContent: () => ({ instruction: typed() }),
        isComplete: () => typed().length > 0,
        focus: () => {
            // The first option, not the textarea: the common case is a decision, and
            // landing in a text box invites typing an answer to a yes/no question.
            panel.querySelector<HTMLButtonElement>('.aparte-approval-option')?.focus();
        },
        relabel: () => {
            const now = contextConfig();
            const label = now.t('approvalInstructionPlaceholder');
            if (instruction) {
                instruction.placeholder = label;
                instruction.setAttribute('aria-label', label);
            }
            row.setAttribute('aria-label', now.t('approvalOptionsLabel'));
            // The question, which was the half I left behind the first time.
            if (ask) ask.textContent = askText();
            if (argsLabel) argsLabel.textContent = now.t('approvalArgsLabel');
            // In place, per the relabel contract: the buttons keep their listeners and —
            // the part that matters — their FOCUS. This is the one control a keyboard
            // user may be sitting on when the language changes. The body is replaced,
            // the button is not.
            for (const { button, option } of labelled) button.replaceChildren(bodyOf(option));
        },
    };
}
