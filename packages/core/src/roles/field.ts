import type { RoleAsk, RoleProps } from './contract.js';
import { make, newId, order, put, wear, type Draw, type View } from './native-dom.js';
import { Live, mount, type RoleHandle, type RoleKind, type RoleOptions } from './engine.js';
import { fillField } from './fill.js';
import { safe, type Fn } from './page.js';
import { PART } from './web.js';
import { answersEscape, isComposing } from '../utils/escape-key.js';

export function nativeField(box: HTMLElement, first: RoleProps<HTMLElement>['field'], draw: Draw): View<RoleProps<HTMLElement>['field']> {
    let props = first;
    const w = (part: string, own: string): string => wear(draw, 'field', part, own, props, box);
    const el = make(first.multiline ? 'textarea' : 'input') as HTMLInputElement;
    const root = make('div');
    const label = make('label', w('label', 'aparte-n-label'));
    const help = make('span', w('help', 'aparte-n-note'));
    const error = make('span', w('error', 'aparte-n-error'));
    if (!first.multiline) el.type = 'text';
    el.id = newId();
    label.htmlFor = el.id;
    help.id = `${el.id}h`;
    error.id = `${el.id}e`;
    /** Moving or taking away the element that has the focus blurs it: the person did not leave. */
    let moving = false;
    const paint = (): void => {
        moving = true;
        put(root, { class: w('root', 'aparte-n-field') });
        // Nothing but the input: it stands alone in its box, and wears what the box gives.
        const alone = props.hideLabel && !props.help && !props.error;
        const wanted = [!props.hideLabel && label, el, props.help && help, props.error && error].filter((x): x is HTMLElement => !!x);
        const parent = alone && !root.isConnected ? box : root;
        if (parent === root && root.parentNode !== box) box.append(root);
        if (el.parentNode !== parent || root.isConnected) { for (const x of [label, help, error]) if (!wanted.includes(x)) x.remove(); order(parent, wanted); }
        label.textContent = props.label;
        help.textContent = props.help;
        error.textContent = props.error;
        put(el, {
            class: w('input', 'aparte-n-input'), 'aria-label': props.hideLabel ? props.label : null, placeholder: props.placeholder,
            maxlength: props.maxLength === null ? null : String(props.maxLength), 'aria-invalid': props.error ? 'true' : null,
            'aria-describedby': [props.help && help.id, props.error && error.id].filter(Boolean).join(' ') || null, [PART]: 'input',
        });
        el.disabled = props.disabled;
        if (el.value !== props.value) el.value = props.value;
        moving = false;
    };
    el.addEventListener('input', () => props.onValue(el.value));
    el.addEventListener('keydown', (e) => {
        if (e.isComposing || e.keyCode === 229 || e.defaultPrevented) return;
        if (e.key === 'Enter' && props.onEnter) { e.preventDefault(); props.onValue(el.value); props.onEnter(); }
        else if (e.key === 'Escape' && props.onEscape) { e.preventDefault(); e.stopPropagation(); props.onEscape(); }
    });
    el.addEventListener('blur', () => { if (moving) return; props.onValue(el.value); props.onLeave(); });
    paint();
    return { update(next) { props = next; paint(); }, destroy() { moving = true; el.remove(); root.remove(); } };
}

const FIELD: RoleKind<'field'> = { role: 'field', fill: fillField, native: nativeField };
/** What is typed is kept here, so an ask that does not repeat it changes nothing; a word being composed is not touched. */
class FieldRole extends Live<'field'> {
    private typed: string | null = null;
    private asked: string | null = null;
    private composing = false;
    private behind = false;
    /** Left in the middle of a word: said once the word is whole. */
    private leaving: Fn | null = null;

    constructor(box: HTMLElement, ask: RoleAsk<HTMLElement>['field'], owner: Element) {
        super(FIELD, box, ask, owner);
        // From the box, for whatever draws the field: a kit hears the key too late in an app's dialog.
        answersEscape(box, () => {
            const { onEscape } = this.props;
            if (!onEscape || this.gone || this.composing) return false;
            onEscape();
            return true;
        });
        // Several lines: the kit is told nobody listens, and Enter writes one. The keys that answer are ours.
        box.addEventListener('keydown', (e) => {
            const { multiline, onEnter } = this.ask;
            if (e.key !== 'Enter' || !(e.ctrlKey || e.metaKey) || !multiline || !onEnter || isComposing(e) || this.composing || e.defaultPrevented || this.gone) return;
            e.preventDefault();
            safe(onEnter as Fn);
        });
        box.addEventListener('compositionstart', () => { this.composing = true; });
        box.addEventListener('compositionend', () => setTimeout(() => {
            this.composing = false;
            if (this.behind) this.sync();
            const leave = this.leaving;
            this.leaving = null;
            if (leave && !this.gone) safe(leave);
        }, 0));
    }
    protected override complete(props: RoleProps<HTMLElement>['field']): void {
        if (props.value !== this.asked && props.value !== this.typed) this.typed = props.value;
        this.asked = props.value;
        props.value = this.typed ?? props.value;
        if (props.multiline) props.onEnter = null;
    }
    /** Another drawing takes its place: the word is over, and its end will not be told. */
    override undraw(): void {
        super.undraw();
        this.composing = this.behind = false;
    }
    override sync(force = false): void {
        this.behind = this.composing;
        if (!this.composing) super.sync(force);
    }
    protected override heard(_key: string, name: string, app: Fn, args: unknown[]): void {
        if (name !== 'onValue') {
            if (!this.composing) safe(app); else if (name === 'onLeave') this.leaving = app;
            return;
        }
        if (args[0] === this.typed) return;
        this.typed = args[0] as string;
        const was = this.props;
        safe(app, ...args);
        // Told what it shows: the next value is compared with this one, whatever the framework.
        if (this.props === was) this.sync(true);
    }
}
export function mountField(box: HTMLElement, ask: RoleAsk<HTMLElement>['field'], options: RoleOptions): RoleHandle<'field'> {
    return mount(new FieldRole(box, ask, options.owner));
}
