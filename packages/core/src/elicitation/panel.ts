/**
 * buildElicitationPanel — turns an {@link AparteElicitationSchema} into a DOM panel
 * that the presenter mounts into the composer. Zero-dependency; covers all four
 * schema kinds (enum, boolean, string, object). The presenter reads `getContent`
 * on submit and `isComplete` to gate the send button (via `onChange`).
 */

import type {
    AparteElicitationSchema,
    AparteElicitationField,
    AparteElicitationEnumField,
    AparteElicitationBooleanField,
    AparteElicitationStringField,
} from './types.js';
import { uuid } from '../utils/uuid.js';
import { contextConfig } from '../config/config-context.js';
import { mountChoice } from '../roles/choice.js';
import { mountField } from '../roles/field.js';
import { mountTabs } from '../roles/tabs.js';
import { PART } from '../roles/web.js';
import { holdPointer } from './hold-pointer.js';
import { el, Making, said, scrollsAlone, type Piece } from './pieces.js';

export interface BuiltElicitationPanel {
    readonly el: HTMLElement;
    /**
     * The corner where the presenter puts its escape from the WHOLE request.
     *
     * Top-right, away from anything that answers a question — and the position is the
     * whole point. Beside the button that advances through the form, "Skip" would read
     * as "skip THIS question", while it declines everything (MCP's `decline`,
     * including questions already answered).
     *
     * The panel has no action row of its own: the composer's button carries submit.
     */
    readonly dismiss: HTMLElement;
    /** The current response content, shaped to match the schema. */
    getContent(): unknown;
    /** True when every required field has a usable value. */
    isComplete(): boolean;
    /** Focus the first input (called after mount). */
    focus(): void;
    /**
     * What the composer's one button means for this panel: `'submit'`, or `'none'`
     * when the panel has no act for it and it should not be drawn.
     *
     * The chips ARE the navigation through a form's questions, forwards and back: a
     * click on a choice selects, a tab switches question, one button submits the lot.
     * So the button means submit throughout, enabled once every question has an
     * answer, which is what `canProceed()` reports.
     *
     * `'none'` is for the shape where the button has no meaning at all: a single
     * question whose options settle on the click. Assignable to the composer's
     * `AparteComposerPanelMode` and deliberately spelled out rather than imported —
     * this layer describes what the PANEL has, and knows nothing about the element
     * that presents it.
     */
    mode(): 'submit' | 'none';
    /** Whether that button is enabled: every required question answered. */
    canProceed(): boolean;
    /** Kept for the presenter's contract; a form does nothing here — submitting is the presenter's. */
    proceed(): void;
    /**
     * Settled from INSIDE the panel: an option was clicked and that click is the
     * whole answer. The value is the content, shaped like `getContent()`.
     *
     * The same contract as `BuiltApprovalPanel.onSettle`, presented by the same path —
     * because it is the same act. A single-choice question is one
     * gesture, not a value you pick and then submit: WCAG's SC 3.2.2 and its F36
     * failure are about auto-submitting a form when an INPUT is set, which is why
     * these options are buttons rather than radios that fire on change.
     *
     * Only ever called for that shape. A form, a multi-select and a text field all
     * collect a value and resolve through the composer's button.
     */
    onSettle(cb: (content: unknown) => void): void;
    /**
     * Re-apply every string this panel took from the locale, in place.
     *
     * Bound by the same rule as a segment renderer's `relabel`: text and attributes
     * only, no node added or removed. A panel cannot be rebuilt on a language switch
     * — the reader may be halfway through typing an answer, or three questions into
     * a form — so the strings move and the DOM does not.
     *
     * Only the DEFAULTS move. A label the app supplied (`trueLabel`, a field's
     * `title`) is the app's copy and is left alone.
     */
    relabel(): void;
}

interface BuiltField {
    readonly el: HTMLElement;
    getValue(): unknown;
    isComplete(): boolean;
    focus(): void;
    /**
     * Whether this field has an act for the composer's button at all.
     *
     * Absent means yes, which is every field that collects a VALUE: you fill it in,
     * then you submit. A field that SETTLES — a single choice, rendered as buttons —
     * answers on the click and has nothing for that button until its free-text
     * escape is opened, at which point there is text to submit and this turns true.
     *
     * Read only by the single-field shape. A form always submits, and the fields in
     * one are built without a `settle` so this is never defined there.
     */
    offersSubmit?(): boolean;
}

/** What a field is built with. */
interface At {
    make: Making;
    /** Where it goes. Its box is there before a role is asked in it, so a kit draws in the page. */
    parent: HTMLElement;
    /** The question it answers when it has no title of its own: the panel's message, or its key in a form. */
    question: string;
    /** That question is on the screen already. */
    asked: boolean;
    onChange(): void;
    /** Only for a question asked on its own: the click on a choice is the whole answer. */
    settle?: ((value: unknown) => void) | undefined;
}
interface Option { value: string; label(): string; description?: string | undefined; recommended?: boolean | undefined }

/** The free answer among several: no value of a request is this. */
const OTHER = '__other__';

/** The field's box, its title and its description; and `name`, what its control is called. */
function open(at: At, field: AparteElicitationField, kind: string): { wrap: HTMLElement; name: string } {
    const wrap = el('div', `aparte-elic-field aparte-elic-${kind}`);
    at.parent.append(wrap);
    // A question asked on its own is the panel's message, and an adapter may set it as the
    // field's title too: one question, said once.
    const title = field.title || (at.asked ? '' : at.question);
    if (title && !(at.asked && title.trim() === at.question.trim())) wrap.append(said(el('p', 'aparte-elic-title', title)));
    if (field.description) wrap.append(said(el('p', 'aparte-elic-desc', field.description)));
    return { wrap, name: field.title || at.question || field.description || '' };
}

/** The person's own words, in a field that comes when it is first asked for. */
function freeText(at: At, parent: HTMLElement): { text(): string; show(on: boolean, focus: boolean): void } {
    const { make } = at;
    let text = '';
    let piece: Piece<'field'> | null = null;
    return {
        text: () => text.trim(),
        show(on, focus) {
            if (on) piece ??= make.role(mountField, parent, 'aparte-elic-other-input', () => ({
                label: make.t('elicitationOtherLabel'), hideLabel: true, placeholder: make.t('elicitationOtherPlaceholder'),
                value: text, onValue: (value) => { text = value; at.onChange(); },
            }));
            if (piece) piece.box.hidden = !on;
            if (on && focus) piece!.handle.focus('input');
        },
    };
}

/**
 * ONE CHOICE IS ONE ACT, so its options are buttons and the click is the answer.
 *
 * WCAG SC 3.2.2 and its F36 failure forbid submitting when an INPUT is given a value; a button
 * is an explicit activation, which is what F36 says to rely on instead. So this shape is never
 * a form's (it collects, and submits together), a multi-select's (it accumulates) or a
 * question's with a `default` (a button cannot be pre-selected; a radio can).
 */
function commands(at: At, wrap: HTMLElement, name: string, options: Option[], allowOther: boolean, settle: (value: unknown) => void): BuiltField {
    const { make } = at;
    const list = el('div', 'aparte-elic-options');
    list.setAttribute('role', 'group');
    if (name) list.setAttribute('aria-label', name);
    wrap.append(list);
    const pieces = options.map((o) => make.option(list, `aparte-elic-option aparte-elic-option--command${o.recommended ? ' aparte-elic-option--recommended' : ''}`,
        () => ({ label: o.label(), description: o.description ?? null, badge: o.recommended ? make.t('elicitationRecommended') : null }), () => settle(o.value)));
    let opened = false;
    const other = freeText(at, list);
    if (allowOther) {
        // The one option that is no answer but a request to write one: it gives the composer's button its act back.
        const more = make.option(list, 'aparte-elic-option aparte-elic-option--command aparte-elic-option--other',
            () => ({ label: make.t('elicitationOther'), expanded: opened }),
            () => { opened = true; more.redraw(); other.show(true, true); at.onChange(); });
        pieces.push(more);
    }
    return {
        el: wrap,
        // Every other option has answered by the time anything reads this: what is left is the free text.
        getValue: () => other.text(),
        isComplete: () => opened && other.text() !== '',
        focus: () => pieces[0]?.handle.focus(),
        offersSubmit: () => opened,
    };
}

interface Choices extends BuiltField { getValue(): string[] }

/** Options picked, then sent: a form's, several at once, or one with a `default`. */
function choices(at: At, wrap: HTMLElement, name: string, options: Option[], allowOther: boolean, multiple: boolean, defaults: readonly string[]): Choices {
    const { make } = at;
    let picked: readonly string[] = defaults.filter((v) => options.some((o) => o.value === v));
    /*
     * Arrow keys SELECT as they move among radios, so a choice made by one is not consent:
     * sending the focus to the free text on it would carry a keyboard reader out of the group
     * (SC 3.2.2). The field opens; the focus waits for a real activation. The key is the only
     * truthful discriminator: a browser sends a `click` with the arrow that selects a radio.
     * Heard on the box, before whatever the kit draws in it.
     */
    let arrowed = false;
    const piece = make.role(mountChoice, wrap, 'aparte-elic-options', () => ({
        label: name || make.t('elicitationAnswerLabel'), hideLabel: true, multiple, value: picked,
        options: [
            ...options.map((o) => ({ value: o.value, label: o.label(), description: o.description ?? null, badge: o.recommended ? make.t('elicitationRecommended') : null })),
            ...(allowOther ? [{ value: OTHER, label: make.t('elicitationOther') }] : []),
        ],
        onValue: (value) => {
            const was = picked.includes(OTHER);
            picked = value;
            piece.redraw();
            // Only "Other…" itself moves the focus: ticking another box beside it is not asking to write.
            const on = picked.includes(OTHER);
            if (on !== was) other.show(on, !arrowed);
            arrowed = false; // the next choice may be a click with nothing before it, a screen reader's
            at.onChange();
        },
    }));
    piece.box.addEventListener('keydown', (e) => { arrowed = e.key.startsWith('Arrow'); }, true);
    for (const type of ['keyup', 'pointerdown']) piece.box.addEventListener(type, () => { arrowed = false; }, true);
    const other = freeText(at, wrap);
    const getValue = (): string[] => {
        const free = picked.includes(OTHER) ? other.text() : '';
        return [...options.map((o) => o.value).filter((v) => picked.includes(v)), ...(free ? [free] : [])];
    };
    return { el: wrap, getValue, isComplete: () => getValue().length > 0, focus: () => piece.handle.focus(multiple ? undefined : picked[0]) };
}

function buildEnumField(field: AparteElicitationEnumField, at: At): BuiltField {
    const { wrap, name } = open(at, field, 'enum');
    // The field wins when it says something — that is the APP calling `requestUserInput`
    // directly. Otherwise it is the host's policy, never the model's.
    const allowOther = field.allowOther ?? contextConfig().getElicitationOptions().allowOther;
    const defaults = Array.isArray(field.default) ? field.default : field.default != null ? [field.default] : [];
    const options = field.options.map((o): Option => ({ ...o, label: () => o.label ?? o.value }));
    if (at.settle && !field.multiple && defaults.length === 0) return commands(at, wrap, name, options, allowOther, at.settle);
    const built = choices(at, wrap, name, options, allowOther, field.multiple ?? false, defaults);
    return field.multiple ? built : { ...built, getValue: () => built.getValue()[0] ?? '' };
}

function buildBooleanField(field: AparteElicitationBooleanField, at: At): BuiltField {
    const { wrap, name } = open(at, field, 'boolean');
    // A label the app gave is its copy: only ours follow the language.
    const options: Option[] = [
        { value: 'true', label: () => field.trueLabel ?? at.make.t('elicitationYes') },
        { value: 'false', label: () => field.falseLabel ?? at.make.t('elicitationNo') },
    ];
    const { settle } = at;
    if (settle && field.default == null) return commands(at, wrap, name, options, false, (value) => settle(value === 'true'));
    const built = choices(at, wrap, name, options, false, false, field.default == null ? [] : [String(field.default)]);
    return { ...built, getValue: () => built.getValue()[0] === 'true' };
}

function buildStringField(field: AparteElicitationStringField, at: At): BuiltField {
    const { wrap, name } = open(at, field, 'string');
    let value = field.default ?? '';
    const piece = at.make.role(mountField, wrap, 'aparte-elic-text', () => ({
        label: name || at.make.t('elicitationAnswerLabel'), hideLabel: true, multiline: field.multiline ?? false,
        placeholder: field.placeholder ?? null, maxLength: field.maxLength ?? null, value,
        onValue: (text) => { value = text; at.onChange(); },
    }));
    return {
        el: wrap,
        getValue: () => value,
        isComplete: () => (!(field.required ?? true) && value.trim() === '') || value.trim().length >= (field.minLength ?? 1),
        focus: () => piece.handle.focus('input'),
    };
}

/**
 * The four schema kinds, exhaustively. A consumer's field wins, and `null` from it means "not
 * this one" — which is what lets an app replace only the choices and keep the built-in text
 * input. It gets no `settle`: an app that wants the pick-then-submit shape registers one.
 */
function buildField(field: AparteElicitationField, at: At, key?: string): BuiltField {
    const custom = contextConfig().getElicitationFieldRenderer()?.(field, { key, notifyChange: at.onChange });
    if (custom) {
        if (!at.asked && !field.title && !custom.el.querySelector('.aparte-elic-title')) custom.el.prepend(said(el('p', 'aparte-elic-title', at.question)));
        at.parent.append(custom.el);
        return { el: custom.el, getValue: () => custom.getValue(), isComplete: () => custom.isComplete(), focus: () => custom.focus?.() };
    }
    switch (field.type) {
        case 'enum': return buildEnumField(field, at);
        case 'boolean': return buildBooleanField(field, at);
        case 'string': return buildStringField(field, at);
    }
}

// ─── panel ─────────────────────────────────────────────────────────────────

/**
 * Builds the panel of a question.
 *
 * @param root The panel's element, when it is in the page already: a kit draws where it is. Left
 *   out, one is made; put it in the page, then call `focus()`.
 */
export function buildElicitationPanel(
    message: string | (() => string),
    schema: AparteElicitationSchema,
    onChange: () => void,
    root: HTMLElement = el('div'),
): BuiltElicitationPanel {
    const make = new Making(root);
    root.classList.add('aparte-elic-panel');
    // Resolved once: a question here comes from the tool that asked, so the MODEL wrote it.
    const asked = typeof message === 'function' ? message() : message;
    const ask = asked ? said(el('p', 'aparte-elic-message', asked)) : null;
    if (ask) root.append(ask);

    // The presenter registers its callback after this returns. A double click answers once,
    // whoever presents it: this builder is public.
    let settleCb: ((content: unknown) => void) | null = null;
    let settled = false;
    const settle = (content: unknown): void => {
        if (settled) return;
        settled = true;
        settleCb?.(content);
    };

    // The QUESTIONS scroll; the message, the steps and the corner do not.
    const body = el('div', 'aparte-elic-body');
    const dismiss = el('div', 'aparte-elic-dismiss');
    root.append(body, dismiss);
    const shared = {
        el: root, dismiss,
        onSettle: (cb: (content: unknown) => void): void => { settleCb = cb; },
        proceed: () => {},
        relabel: () => make.relabel(),
    };
    /** Every shape ends here. */
    const ready = (built: Omit<BuiltElicitationPanel, keyof typeof shared>): BuiltElicitationPanel => {
        holdPointer(root, root.children);
        if (ask) scrollsAlone(ask);
        // Built before it was in the page, it is there now: the roles find the kit of its chat.
        return { ...shared, ...built, focus: () => { make.redraw(); built.focus(); } };
    };

    if (schema.type !== 'object') {
        // The panel's message IS the question. The ONE place `settle` is handed out, and the
        // host can withhold it (`answerOnClick: false`).
        const field = buildField(schema, {
            make, parent: body, question: asked, asked: true, onChange,
            settle: contextConfig().getElicitationOptions().answerOnClick ? settle : undefined,
        });
        return ready({
            getContent: () => field.getValue(),
            isComplete: () => field.isComplete(),
            focus: () => field.focus(),
            mode: () => ((field.offersSubmit?.() ?? true) ? 'submit' : 'none'),
            canProceed: () => field.isComplete(),
        });
    }

    const entries = Object.entries(schema.properties);
    const requiredKeys = new Set(schema.required ?? entries.map(([k]) => k));
    let steps: Piece<'tabs'> | null = null;
    // Which step is answered is said BEFORE the presenter reads `isComplete()` again.
    const notify = (): void => { steps?.redraw(); onChange(); };
    const fields = entries.map(([key, field]) => ({
        key, required: requiredKeys.has(key), header: field.header?.trim(),
        field: buildField(field, { make, parent: body, question: key, asked: false, onChange: notify }, key),
    }));
    const isComplete = (): boolean => fields.every((f) => !f.required || f.field.isComplete());
    let current = 0;
    const form = {
        getContent: () => Object.fromEntries(fields.map((f) => [f.key, f.field.getValue()])),
        isComplete,
        focus: () => fields[current]?.field.focus(),
        // A form never settles from inside: it is collected and submitted together, and answering
        // its last question on the click would be WCAG's F36 word for word.
        mode: () => 'submit' as const,
        canProceed: isComplete,
    };

    /*
     * ONE QUESTION AT A TIME, past the first: a tab a question, which is also how you go back,
     * and one button, which submits the lot. No "Next": it needed a disabled state, a hidden one,
     * and a rule about which of two buttons was the real one. `layout: 'stacked'` keeps MCP's
     * case, a form that collects structured data in one go.
     */
    if (fields.length < 2 || contextConfig().getElicitationOptions().layout !== 'stepped') return ready(form);

    root.classList.add('aparte-elic-panel--stepped');
    // Two panels can share a page (two chats): an id names one element.
    const scope = `aparte-elic-${uuid()}`;
    const show = (): void => fields.forEach((f, i) => { f.field.el.hidden = i !== current; });
    fields.forEach((f, i) => {
        f.field.el.id = `${scope}-panel-${i}`;
        f.field.el.setAttribute('role', 'tabpanel');
        f.field.el.setAttribute('aria-labelledby', `${scope}-tab-${i}`);
    });
    show();
    // Above what scrolls: it is navigation.
    const tabs = make.role(mountTabs, root, 'aparte-elic-steps', () => ({
        label: asked || make.t('elicitationAnswerLabel'), value: String(current), doneLabel: make.t('elicitationAnswered'),
        // The position when the model gave no short label: honest, and it never truncates a sentence.
        items: fields.map((f, i) => ({ id: String(i), label: f.header || String(i + 1), done: f.field.isComplete(), tabId: `${scope}-tab-${i}`, panelId: `${scope}-panel-${i}` })),
        onValue: (id) => { current = Number(id); show(); tabs.redraw(); },
    }), body);
    steps = tabs;
    /*
     * An arrow stays among the tabs; a press goes on into the question. Not by the click alone:
     * some libraries change tab as the pointer goes DOWN, the panel changes height under it, and
     * the click lands elsewhere. So the pointer coming up says it, on a tab or once it has moved
     * to another; a click with no count is Enter, or a screen reader.
     */
    const enter = (): void => fields[current]!.field.focus();
    tabs.box.addEventListener('click', (e) => { if (e.detail === 0) enter(); });
    tabs.box.addEventListener('pointerdown', (e) => {
        if (e.button || !(e.target as Element).closest(`[${PART}]`)) return;
        const before = current;
        const over = new AbortController();
        const up = (event: Event): void => {
            over.abort();
            // After the click this release makes, which is what changes the tab of a plain button.
            if (event.type === 'pointerup') setTimeout(() => { if (current !== before || tabs.box.contains(event.target as Node)) enter(); }, 0);
        };
        for (const type of ['pointerup', 'pointercancel']) addEventListener(type, up, { signal: over.signal });
    }, true);
    return ready(form);
}
