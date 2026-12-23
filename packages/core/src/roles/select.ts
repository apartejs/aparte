import type { RoleAsk, RoleProps } from './contract.js';
import { make, newId, put, wear, type Draw, type View } from './native-dom.js';
import { Live, mount, type RoleHandle, type RoleKind, type RoleOptions } from './engine.js';
import { fillSelect } from './fill.js';
import { PART } from './web.js';

/** The browser's own `<select>`: no search field (typing jumps to an option), no fold: every group is said open when the reader comes to it. */
export function nativeSelect(box: HTMLElement, first: RoleProps<HTMLElement>['select'], draw: Draw): View<RoleProps<HTMLElement>['select']> {
    let props = first;
    let drawn: unknown;
    let told = false;
    const w = (part: string, own: string): string => wear(draw, 'select', part, own, props, box);
    const el = make('select');
    const root = make('div');
    const label = make('label', w('label', 'aparte-n-label'));
    el.id = newId();
    label.htmlFor = el.id;
    put(el, { [PART]: 'trigger' });
    const option = (value: string, text: string, disabled = false): HTMLOptionElement => { const o = make('option', '', text); o.value = value; o.disabled = disabled; return o; };
    const paint = (): void => {
        put(root, { class: w('root', 'aparte-n-field') });
        const parent = props.hideLabel ? box : root;
        if (el.parentNode !== parent) { parent.append(el); if (parent === root) { root.prepend(label); box.append(root); } else root.remove(); }
        label.textContent = props.label;
        if (drawn !== props.groups) {
            drawn = props.groups;
            const none = option('', props.placeholder, true);
            none.hidden = true;
            el.replaceChildren(none, ...props.groups.flatMap((g): HTMLElement[] => {
                const options = g.options.map((o) => option(o.value, o.description ? `${o.label} (${o.description})` : o.label, o.disabled));
                if (g.label === null) return options;
                const group = make('optgroup');
                group.label = g.label;
                group.append(...options);
                return [group];
            }));
        } else if (el.options[0] && el.options[0].textContent !== props.placeholder) el.options[0].textContent = props.placeholder;
        el.value = props.value ?? '';
        if (el.selectedIndex === -1) el.value = '';
        el.disabled = props.disabled;
        put(el, { class: w('input', props.emphasis === 'quiet' ? 'aparte-n-input aparte-n-input--quiet' : 'aparte-n-input'), 'aria-label': props.hideLabel ? props.label : null });
    };
    el.addEventListener('change', () => { props.onValue(el.value); });
    el.addEventListener('focus', () => { if (told) return; told = true; for (const g of props.groups) if (!g.open) props.onGroupOpen(g.id); });
    paint();
    return { update(next) { props = next; paint(); }, destroy() { el.remove(); root.remove(); } };
}

const SELECT: RoleKind<'select'> = { role: 'select', fill: fillSelect, native: nativeSelect };
export function mountSelect(box: HTMLElement, ask: RoleAsk<HTMLElement>['select'], options: RoleOptions): RoleHandle<'select'> {
    return mount(new Live(SELECT, box, ask, options.owner));
}
