import type { RoleAsk, RoleProps } from './contract.js';
import { face, hide, keysOf, labelled, make, newId, order, put, wear, type Draw, type View } from './native-dom.js';
import { Live, mount, type RoleHandle, type RoleKind, type RoleOptions } from './engine.js';
import { fillChoice } from './fill.js';
import { PART } from './web.js';

export function nativeChoice(box: HTMLElement, first: RoleProps<HTMLElement>['choice'], draw: Draw): View<RoleProps<HTMLElement>['choice']> {
    let props = first;
    const w = (part: string, own: string, arg: unknown = props): string => wear(draw, 'choice', part, own, arg, box);
    const root = make('div');
    const name = newId();
    const label = make('span', w('label', 'aparte-n-label'));
    const error = make('span', w('error', 'aparte-n-error'));
    label.id = `${name}l`;
    error.id = `${name}e`;
    root.append(label);
    const rows = new Map<string, { row: HTMLLabelElement; input: HTMLInputElement; text: HTMLElement }>();
    const paint = (): void => {
        put(root, {
            class: w('root', 'aparte-n-choice'), role: props.multiple ? 'group' : 'radiogroup', 'aria-describedby': props.error ? error.id : null,
            'aria-labelledby': props.hideLabel ? null : label.id, 'aria-label': props.hideLabel ? props.label : null, 'aria-invalid': props.error ? 'true' : null,
        });
        label.textContent = props.label;
        hide(label, props.hideLabel);
        error.textContent = props.error;
        const ids = new Set(props.options.map((o) => o.value));
        for (const [key, r] of rows) if (!ids.has(key)) { r.row.remove(); rows.delete(key); }
        for (const o of props.options) {
            let r = rows.get(o.value);
            if (!r) {
                const input = make('input');
                input.name = name;
                input.setAttribute(PART, o.value);
                input.addEventListener('change', () => {
                    const next = props.multiple ? props.options.map((x) => x.value).filter((v) => (v === o.value ? input.checked : props.value.includes(v))) : [o.value];
                    props.onValue(next);
                });
                rows.set(o.value, (r = { row: make('label'), input, text: make('span', w('body', 'aparte-n-body')) }));
                r.row.append(input, r.text);
            }
            const selected = props.value.includes(o.value);
            put(r.row, { class: w('option', 'aparte-n-option', { ...o, selected }) });
            r.input.type = props.multiple ? 'checkbox' : 'radio';
            put(r.input, { class: w('input', 'aparte-n-check'), 'aria-keyshortcuts': o.keys });
            r.input.checked = selected;
            r.input.disabled = props.disabled || o.disabled;
            face(r.text, '', [...labelled(o.label, o.badge, w('badge', 'aparte-n-badge')), ...(o.description ? [make('span', w('description', 'aparte-n-note'), o.description)] : []), ...(o.keys ? [keysOf(o.keys, w('keys', 'aparte-n-keys'))] : [])], `${o.label}\n${o.description}\n${o.keys}\n${o.badge}`);
        }
        order(root, [label, ...props.options.map((o) => rows.get(o.value)!.row), ...(props.error ? [error] : [])]);
        if (!props.error) error.remove();
    };
    paint();
    box.append(root);
    return { update(next) { props = next; paint(); }, destroy: () => root.remove() };
}

const CHOICE: RoleKind<'choice'> = { role: 'choice', fill: fillChoice, native: nativeChoice };
export function mountChoice(box: HTMLElement, ask: RoleAsk<HTMLElement>['choice'], options: RoleOptions): RoleHandle<'choice'> {
    return mount(new Live(CHOICE, box, ask, options.owner));
}
