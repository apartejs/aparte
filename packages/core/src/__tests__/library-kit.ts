/**
 * A library of components that look nothing like the browser's: a button is a `<div>`, a field sits
 * in a frame of its own. A test that finds its parts by what they say (`role-hooks.ts`) then holds
 * whoever draws them. For the plugins' tests: core's own make their component to the case they try.
 */
import { defineKit } from '../kit.js';
import type { AparteKit, RoleMount, RoleProps, RoleSlot } from '../roles/index.js';

type Props = RoleProps<HTMLElement>;
/** How many of each role were mounted since `drawn` was emptied: a part told again is not a new one. */
export const mounts: Record<string, number> = {};

const of = <R extends keyof Props>(role: R, draw: (root: HTMLElement, slot: RoleSlot) => (props: Props[R]) => void): RoleMount<R> => ((box: HTMLElement, props: Props[R], slot: RoleSlot) => {
    mounts[role] = (mounts[role] ?? 0) + 1;
    const root = document.createElement('div');
    box.append(root);
    const write = draw(root, slot);
    const update = (next: Props[R]): void => { write(next); slot.ready(); };
    update(props);
    return { update, destroy: () => root.remove() };
}) as RoleMount<R>;

interface Pressed { label: string; disabled: boolean; icon: string | null; iconOnly: boolean }
/** Says, does and refuses what a button does, on an element that is none. */
function press(el: HTMLElement, id: string, p: Pressed, act: () => void): void {
    el.setAttribute('role', 'button');
    el.setAttribute('data-aparte-part', id);
    el.tabIndex = 0;
    el.setAttribute('aria-disabled', String(p.disabled));
    if (p.iconOnly && p.icon) { el.setAttribute('aria-label', p.label); el.replaceChildren(document.createElement('i')); } else { el.removeAttribute('aria-label'); el.textContent = p.label; }
    el.onclick = () => { if (!p.disabled) act(); };
}
const roles: AparteKit['roles'] = {
    button: of('button', (root) => (p) => { press(root, 'root', p, p.onAct); if (p.expanded !== null) root.setAttribute('aria-expanded', String(p.expanded)); }),
    actions: of('actions', (root) => {
        const drawn = new Map<string, HTMLElement>();
        root.setAttribute('role', 'toolbar');
        return (p) => {
            root.setAttribute('aria-label', p.label);
            for (const [id, el] of drawn) if (!p.items.some((i) => i.id === id)) { el.remove(); drawn.delete(id); }
            for (const i of p.items) {
                if (!drawn.has(i.id)) drawn.set(i.id, root.appendChild(document.createElement('div')));
                press(drawn.get(i.id)!, i.id, i, () => p.onAct(i.id));
            }
        };
    }),
    field: of('field', (root) => {
        const label = root.appendChild(document.createElement('label'));
        let input: HTMLInputElement | HTMLTextAreaElement | undefined;
        return (p) => {
            input ??= root.appendChild(document.createElement(p.multiline ? 'textarea' : 'input'));
            input.id ||= `library-${++ids}`;
            input.setAttribute('data-aparte-part', 'input');
            label.htmlFor = input.id;
            label.textContent = p.label;
            if (input.value !== p.value) input.value = p.value;
            input.oninput = () => p.onValue(input!.value);
        };
    }),
    tabs: of('tabs', (root) => {
        const drawn = new Map<string, HTMLElement>();
        root.setAttribute('role', 'tablist');
        return (p) => {
            root.setAttribute('aria-label', p.label);
            for (const [id, el] of drawn) if (!p.items.some((i) => i.id === id)) { el.remove(); drawn.delete(id); }
            for (const i of p.items) {
                if (!drawn.has(i.id)) drawn.set(i.id, root.appendChild(document.createElement('div')));
                const el = drawn.get(i.id)!;
                el.id = i.tabId;
                el.tabIndex = i.id === p.value ? 0 : -1;
                for (const [name, value] of Object.entries({ role: 'tab', 'data-aparte-part': i.id, 'aria-controls': i.panelId, 'aria-selected': String(i.id === p.value), 'aria-disabled': String(i.disabled) })) el.setAttribute(name, value);
                el.textContent = i.label;
                el.onclick = () => { if (!i.disabled) p.onValue(i.id); };
            }
        };
    }),
};
let ids = 0;

/** With the classes it gives to what stays drawn by aparté, if any. */
export const libraryKit = (classes?: AparteKit['classes']): AparteKit => defineKit({ contract: 1, name: 'library', roles, ...(classes ? { classes } : {}) });
