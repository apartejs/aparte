/**
 * No browser element is a menu: this one is buttons driven by `utils/menu.ts` (keys, type-ahead,
 * closing, placing), in a `popover` so nothing around clips it. It stays where it was asked for,
 * so it wears the chat's colours and needs no layer. A `sub` entry is a step in the same menu.
 */
import type { ActionMenuAsk } from '../config/action-provider.js';
import type { MadeByActionMenu, MenuBody, MenuBodyAsk, MenuEntry, OpenCause, Point, RoleAsk, RoleProps } from './contract.js';
import { focused } from './focus.js';
import { button } from './button.js';
import { entryOf, keepsOpen } from './entries.js';
import { face, keysOf, make, PLAIN, put, styled, wear, type Draw, type View } from './native-dom.js';
import { mount, type RoleHandle, type RoleKind, type RoleOptions } from './engine.js';
import { Opening } from './opening.js';
import { fillMenu } from './fill.js';
import { page } from './page.js';
import { PART } from './web.js';
import { menuSession, type AparteMenuSelectDetail } from '../utils/menu.js';
import { placeFloating } from '../utils/place-floating.js';

const GAP = 4;
const MARGIN = 8;
type Shown = MenuBody & { label: string };

const stepOf = (entries: readonly MenuEntry[] | null, id: string | null): (MenuEntry & { kind: 'sub' }) | null => {
    const e = id === null ? null : entryOf(entries, id);
    return e?.kind === 'sub' ? e : null;
};

export function menuPanel(draw: Draw, host: HTMLElement, trigger: HTMLElement | null, get: () => Shown, at: () => Point | null): { sync(): void; destroy(): void; readonly layer: HTMLElement | null } {
    const menu = make('div');
    let shown = false;
    let dead = false;
    let cause: OpenCause = 'outside';
    let step: string | null = null;
    let last = false;
    let drawnEntries: unknown;
    let drawnAt: Point | null = null;

    const item = (e: MenuEntry): HTMLElement[] => {
        const cls = (part: string, own: string, props?: unknown): string => wear(draw, 'menu', part, own, props, host);
        if (e.kind === 'separator') { const line = make('div', cls('separator', 'aparte-n-separator')); line.setAttribute('role', 'separator'); return [line]; }
        if (e.kind === 'group') return [make('span', cls('group', PLAIN.menu.group), e.label), ...e.entries.flatMap(item)];
        const el = make('button', cls('item', `${PLAIN.menu.item}${e.kind === 'item' && e.tone === 'danger' ? ' aparte-n--danger' : ''}`, e));
        const words = make('span', e.kind === 'item' && e.description ? cls('body', PLAIN.menu.body) : '', e.label);
        if (e.kind === 'item' && e.description) words.append(make('span', cls('description', PLAIN.menu.description), e.description));
        const keys = e.kind === 'item' ? e.keys : null;
        face(el, e.icon ? draw.icon(e.icon) : '', keys ? [words, keysOf(keys, cls('keys', 'aparte-n-keys'))] : [words]);
        const checked = e.kind === 'item' ? e.checked : null;
        put(el, {
            role: checked === null ? 'menuitem' : 'menuitemcheckbox', 'aria-checked': checked === null ? null : String(checked),
            [PART]: e.id, 'data-menu-action': e.id, 'aria-haspopup': e.kind === 'sub' ? 'menu' : null, 'aria-keyshortcuts': keys,
        });
        el.disabled = e.kind === 'item' && e.disabled;
        return [el];
    };
    const fill = (): void => {
        const { entries, loadingLabel, label } = get();
        const inside = stepOf(entries, step);
        if (!inside) step = null;
        const old = [...menu.childNodes];
        const held = focused()?.closest<HTMLElement>(`[${PART}]`)?.getAttribute(PART);
        if (entries === null) {
            const line = make('div', wear(draw, 'menu', 'status', PLAIN.menu.status), loadingLabel);
            line.setAttribute('role', 'status');
            menu.append(line);
        } else menu.append(...(inside?.entries ?? entries).flatMap(item));
        put(menu, { class: wear(draw, 'menu', 'panel', PLAIN.menu.panel, get(), host), role: 'menu', 'aria-label': inside?.label ?? label, 'aria-busy': entries === null ? 'true' : null });
        menu.tabIndex = -1; // reached by Escape and Tab while the entries are coming
        // The focus goes to the new entries BEFORE the old ones leave, or its blur closes the menu.
        if (shown && old.some((n) => n.contains(focused())) || focused() === menu) {
            const all = [...menu.querySelectorAll<HTMLElement>(`[${PART}]`)].filter((e) => !old.some((o) => o.contains(e)) && !(e as HTMLButtonElement).disabled);
            (all.find((e) => e.getAttribute(PART) === held) ?? all[0] ?? menu).focus();
        }
        for (const node of old) node.remove();
        drawnEntries = entries;
    };
    const place = (): void => {
        const p = at();
        const rect = trigger?.getBoundingClientRect() ?? { top: p?.y ?? 0, bottom: p?.y ?? 0, left: p?.x ?? 0, right: p?.x ?? 0 };
        placeFloating(rect, menu, { gap: trigger ? GAP : 0, margin: MARGIN, side: 'below', align: trigger && styled(draw, 'menu') && !host.closest('aparte-views') ? 'end' : 'start', rtl: draw.rtl });
    };
    const session = menuSession(menu, {
        owns: (node) => !!trigger?.contains(node),
        onEscape: () => { cause = 'escape'; },
        onClose: () => {
            shown = false;
            step = null;
            // Hidden now, out of the page a turn later: whoever hears this click above still finds it in the chat.
            if (dead) { menu.remove(); return; }
            setTimeout(() => { if (!shown) menu.remove(); }, 0);
            const was = cause;
            cause = 'outside';
            get().onOpenChange(false, was);
            if (get().open) { sync(); return; } // refused
            get().onClosed();
        },
    });
    const show = (): void => {
        shown = true;
        cause = 'outside';
        // From a message, beside the thread and not in it: the thread takes a node that comes for a new
        // message, and scrolls to its end, which closes the menu.
        (host.closest('aparte-chat-viewport')?.parentElement ?? host).append(menu);
        fill();
        if ('popover' in menu && menu.isConnected) {
            menu.setAttribute('popover', 'manual');
            menu.style.margin = '0';
            menu.style.inset = 'auto';
            menu.hidden = false;
            try { menu.showPopover(); } catch { /* fixed, above the page */ }
        }
        const p = (drawnAt = at());
        const rect = trigger?.getBoundingClientRect() ?? { top: p?.y ?? 0, bottom: p?.y ?? 0, left: p?.x ?? 0, right: p?.x ?? 0 };
        session.open(rect, { gap: trigger ? GAP : 0, margin: MARGIN, side: trigger ? undefined : 'below', align: trigger ? 'end' : 'start', rtl: draw.rtl }, last ? 'last' : 'first', trigger, trigger ?? host);
        last = false;
        if (!menu.contains(focused())) menu.focus();
    };
    function sync(): void {
        const { open, entries } = get();
        if (!open) { if (shown) { cause = 'other'; session.close(true); } return; }
        if (!shown) { show(); return; }
        if (entries !== drawnEntries) { fill(); place(); }
        if (at() !== drawnAt) { drawnAt = at(); place(); }
    }
    menu.addEventListener('aparte-menu-select', (event) => {
        const e = event as CustomEvent<AparteMenuSelectDetail>;
        e.stopPropagation(); // this menu's own, not the page's
        e.preventDefault();  // core closes it
        const id = e.detail.item.getAttribute(PART);
        if (id === null) return;
        const { entries } = get();
        if (stepOf(entries, id)) { step = id; fill(); place(); return; }
        get().onAct(id);
    });
    menu.addEventListener('keydown', (e) => { if (e.key === 'Tab') cause = 'other'; }, true);

    const ask = (): void => { const open = !get().open; get().onOpenChange(open, 'trigger'); };
    const onKeydown = (e: KeyboardEvent): void => {
        if (e.altKey || e.ctrlKey || e.metaKey || e.isComposing || (e.key !== 'ArrowDown' && e.key !== 'ArrowUp')) return;
        e.preventDefault();
        last = e.key === 'ArrowUp';
        if (!get().open) get().onOpenChange(true, 'trigger');
        else menu.querySelector<HTMLElement>(`[${PART}]:not(:disabled)`)?.focus();
    };
    trigger?.addEventListener('click', ask);
    trigger?.addEventListener('keydown', onKeydown);
    return {
        sync,
        get layer() { return shown && !host.contains(menu) ? menu : null; },
        destroy() {
            trigger?.removeEventListener('click', ask);
            trigger?.removeEventListener('keydown', onKeydown);
            shown = false;
            dead = true;
            session.release();
            menu.remove();
        },
    };
}

/**
 * The menu of an action, in a row (`AparteAction.menu`, or an item of `mountActions`). Written
 * through this, so a chat whose actions have none does not carry the menu the browser has not.
 */
export function actionMenu(menu: ActionMenuAsk): ActionMenuAsk & MadeByActionMenu;
export function actionMenu(menu: MenuBodyAsk): MenuBodyAsk & MadeByActionMenu;
export function actionMenu(menu: object): object {
    page.panel = menuPanel;
    return menu;
}

export function nativeMenu(box: HTMLElement, first: RoleProps<HTMLElement>['menu'], draw: Draw): View<RoleProps<HTMLElement>['menu']> {
    let props = first;
    const el = first.trigger ? make('button') : null;
    const paint = (): void => {
        if (!el || !props.trigger) return;
        button(el, { ...props.trigger, pressed: null, menu: props }, draw, wear(draw, 'menu', 'trigger', 'aparte-n-btn aparte-n-btn--quiet', props, box));
        el.setAttribute(PART, 'trigger');
    };
    paint();
    if (el) box.append(el);
    const panel = menuPanel(draw, box, el, () => props, () => props.at);
    panel.sync();
    return {
        update(next) { props = next; paint(); panel.sync(); },
        destroy() { panel.destroy(); el?.remove(); },
        get layer() { return panel.layer; },
    };
}

const MENU: RoleKind<'menu'> = { role: 'menu', fill: fillMenu, native: nativeMenu,
    opens: (p, ask) => [['', p, ask]], opener: (ask) => (ask.trigger ? 'trigger' : null), stays: (p, _key, id) => keepsOpen(p, id) };
export function mountMenu(box: HTMLElement, ask: RoleAsk<HTMLElement>['menu'], options: RoleOptions): RoleHandle<'menu'> {
    return mount(new Opening(MENU, box, ask, options.owner));
}
