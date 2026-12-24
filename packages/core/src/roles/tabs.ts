import type { RoleAsk, RoleProps } from './contract.js';
import { face, make, order, put, wear, type Draw, type View } from './native-dom.js';
import { focused } from './focus.js';
import { Live, mount, type RoleHandle, type RoleKind, type RoleOptions } from './engine.js';
import { fillTabs } from './fill.js';
import { PART } from './web.js';

export function nativeTabs(box: HTMLElement, first: RoleProps<HTMLElement>['tabs'], draw: Draw): View<RoleProps<HTMLElement>['tabs']> {
    let props = first;
    const root = make('div');
    root.setAttribute('role', 'tablist');
    const tabs = new Map<string, HTMLButtonElement>();
    const paint = (): void => {
        put(root, { class: wear(draw, 'tabs', 'root', 'aparte-n-tabs', props, box), 'aria-label': props.label });
        const ids = new Set(props.items.map((i) => i.id));
        for (const [id, el] of tabs) if (!ids.has(id)) { el.remove(); tabs.delete(id); }
        for (const i of props.items) {
            let el = tabs.get(i.id);
            if (!el) { tabs.set(i.id, (el = make('button'))); el.setAttribute(PART, i.id); el.addEventListener('click', () => props.onValue(i.id)); }
            const selected = i.id === props.value;
            face(el, i.done ? draw.icon('check') : '', [i.label]);
            put(el, { class: wear(draw, 'tabs', 'tab', 'aparte-n-tab', { ...i, selected }, box), role: 'tab', 'aria-label': i.done && props.doneLabel ? `${i.label}, ${props.doneLabel}` : null, id: i.tabId, 'aria-controls': i.panelId, 'aria-selected': String(selected), 'data-answered': i.done });
            el.tabIndex = selected ? 0 : -1;
            el.disabled = i.disabled;
        }
        order(root, props.items.map((i) => tabs.get(i.id)!));
    };
    root.addEventListener('keydown', (e) => {
        const list = props.items.filter((i) => !i.disabled);
        const at = list.findIndex((i) => tabs.get(i.id) === focused());
        const to = { ArrowRight: draw.rtl ? at - 1 : at + 1, ArrowLeft: draw.rtl ? at + 1 : at - 1, Home: 0, End: list.length - 1 }[e.key];
        if (to === undefined || at < 0) return;
        e.preventDefault();
        const next = list[(to + list.length) % list.length]!;
        props.onValue(next.id);
        tabs.get(props.value)?.focus(); // the one core shows, which may not be the one asked
    });
    paint();
    box.append(root);
    return { update(next) { props = next; paint(); }, destroy: () => root.remove() };
}

const TABS: RoleKind<'tabs'> = { role: 'tabs', fill: fillTabs, native: nativeTabs };
export function mountTabs(box: HTMLElement, ask: RoleAsk<HTMLElement>['tabs'], options: RoleOptions): RoleHandle<'tabs'> {
    return mount(new Live(TABS, box, ask, options.owner));
}
