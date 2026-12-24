import type { ActionItem, MenuBody, MenuBodyAsk, RoleAsk, RoleProps } from './contract.js';
import { focused } from './focus.js';
import { button, drawable } from './button.js';
import { keepsOpen } from './entries.js';
import type { menuPanel } from './menu.js';
import { page, warnOnce } from './page.js';
import { make, order, put, wear, type Draw, type View } from './native-dom.js';
import { mount, type RoleHandle, type RoleKind, type RoleOptions } from './engine.js';
import { Opening } from './opening.js';
import { fillActions } from './fill.js';
import { PART } from './web.js';

/**
 * A row of actions: native buttons, one tab stop, the arrows between them (ARIA toolbar). A
 * button is kept from one update to the next as long as its action is there. A disabled one is
 * passed over; if every one is, the row keeps a tab stop anyway.
 */
export function nativeActions(box: HTMLElement, first: RoleProps<HTMLElement>['actions'], draw: Draw): View<RoleProps<HTMLElement>['actions']> {
    let props = first;
    const drawn = new Map<string, { el: HTMLButtonElement; item: ActionItem; menu: ReturnType<typeof menuPanel> | null }>();
    // An element that declares its own role (an app's frame) keeps it, and its name.
    const ownsRole = !box.hasAttribute('role');
    const ownsLabel = ownsRole && !box.hasAttribute('aria-label');
    const rootClass = wear(draw, 'actions', 'root', 'aparte-n-row', first, box).split(' ').filter((c) => c && !box.classList.contains(c));
    box.classList.add(...rootClass);

    const free = (): HTMLButtonElement[] => props.items.filter((i) => !i.disabled).map((i) => drawn.get(i.id)!.el);
    const setStop = (stop: HTMLButtonElement | undefined): void => {
        for (const { el } of drawn.values()) {
            const wanted = el === stop ? 0 : -1;
            if (el.tabIndex !== wanted || !el.hasAttribute('tabindex')) el.tabIndex = wanted;
        }
    };
    const onKeydown = (e: KeyboardEvent): void => {
        if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.key) || (e.target as Element).closest('[role="menu"]')) return;
        const list = free();
        const from = list.indexOf(focused() as HTMLButtonElement);
        if (!list.length || (from === -1 && e.key.startsWith('Arrow'))) return;
        const rtl = (box.closest('[dir]')?.getAttribute('dir') ?? document.documentElement.dir) === 'rtl';
        const next = e.key === 'Home' ? 0 : e.key === 'End' ? list.length - 1
            : (from + (e.key === (rtl ? 'ArrowLeft' : 'ArrowRight') ? 1 : -1) + list.length) % list.length;
        e.preventDefault();
        setStop(list[next]);
        list[next]!.focus();
    };
    const paint = (asked: ActionItem): void => {
        const item = drawable(asked, draw);
        let one = drawn.get(item.id);
        if (!one) {
            const el = make('button');
            put(el, { [PART]: item.id, 'data-action': item.id });
            drawn.set(item.id, (one = { el, item, menu: null }));
            el.addEventListener('click', () => { if (!drawn.get(item.id)?.menu) props.onAct(item.id); });
        }
        one.item = item;
        // No menu was brought: the button says and does what a plain one does, rather than nothing.
        button(one.el, page.panel ? item : { ...item, menu: null }, draw, wear(draw, 'actions', 'item', [
            'aparte-n-btn aparte-n-btn--quiet aparte-n-btn--sm', item.iconOnly && 'aparte-n-btn--icon', item.tone !== 'neutral' && `aparte-n--${item.tone}`].filter(Boolean).join(' '), item, box));
        if (!!item.menu !== !!one.menu) {
            one.menu?.destroy();
            const it = one;
            if (item.menu && !page.panel) warnOnce(`the action "${item.id}" has a menu: write it with actionMenu({ … }), from @aparte/core. Its button acts meanwhile`);
            one.menu = item.menu && page.panel ? page.panel(draw, box, one.el, () => ({ ...it.item.menu!, label: it.item.label }), () => null) : null;
        }
    };
    const redraw = (): void => {
        if (ownsRole) put(box, { role: 'toolbar', ...(ownsLabel ? { 'aria-label': props.label } : {}) });
        const ids = new Set(props.items.map((i) => i.id));
        for (const [id, one] of drawn) if (!ids.has(id)) { one.menu?.destroy(); one.el.remove(); drawn.delete(id); }
        props.items.forEach(paint);
        order(box, props.items.map((i) => drawn.get(i.id)!.el));
        const list = free();
        setStop(list.find((el) => el.tabIndex === 0 && el.hasAttribute('tabindex')) ?? list[0] ?? drawn.values().next().value?.el);
        for (const one of drawn.values()) one.menu?.sync();
    };
    // The one the focus came to is the one Tab comes back to.
    const onFocus = (e: FocusEvent): void => { const el = free().find((b) => b === e.target); if (el) setStop(el); };
    box.addEventListener('keydown', onKeydown);
    box.addEventListener('focusin', onFocus);
    redraw();
    return {
        update(next) { props = next; redraw(); },
        get layer() { return [...drawn.values()].find((one) => one.menu?.layer)?.menu!.layer ?? null; },
        destroy() {
            box.removeEventListener('keydown', onKeydown);
            box.removeEventListener('focusin', onFocus);
            for (const { el, menu } of drawn.values()) { menu?.destroy(); el.remove(); }
            box.classList.remove(...rootClass);
            if (ownsRole) put(box, { role: null, ...(ownsLabel ? { 'aria-label': null } : {}) });
        },
    };
}

const itemOf = (p: RoleProps<HTMLElement>['actions'], id: unknown): ActionItem | undefined => p.items.find((i) => i.id === id);
const ACTIONS: RoleKind<'actions'> = { role: 'actions', fill: fillActions, native: nativeActions,
    toggles: (p, id) => (itemOf(p, id)?.pressed ?? null) !== null,
    opens: (p, ask) => p.items.flatMap((i): [string, MenuBody, MenuBodyAsk][] => (i.menu ? [[i.id, i.menu, ask.items.find((a) => a.id === i.id)!.menu!]] : [])),
    opener: (_ask, key) => key, stays: (p, key, id) => keepsOpen(itemOf(p, key)?.menu, id) };
export function mountActions(box: HTMLElement, ask: RoleAsk<HTMLElement>['actions'], options: RoleOptions): RoleHandle<'actions'> {
    return mount(new Opening(ACTIONS, box, ask, options.owner));
}
