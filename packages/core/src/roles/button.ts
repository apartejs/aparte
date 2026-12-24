import type { ActionItem, RoleAsk, RoleProps } from './contract.js';
import { face, keysOf, labelled, make, put, wear, type Draw, type View } from './native-dom.js';
import { Live, mount, type RoleHandle, type RoleKind, type RoleOptions } from './engine.js';
import { fillButton } from './fill.js';
import { PART } from './web.js';

type Like = Pick<ActionItem, 'label' | 'icon' | 'iconOnly' | 'disabled' | 'pressed'> & { menu: { open: boolean } | null; expanded?: boolean | null; description?: string | null; keys?: string | null; badge?: string | null };

/** An icon nobody registered is no icon: the button writes its words, and its class says so. */
export const drawable = <T extends Pick<ActionItem, 'icon' | 'iconOnly'>>(p: T, draw: Draw): T =>
    (p.iconOnly && !(p.icon && draw.icon(p.icon)) ? { ...p, icon: null, iconOnly: false } : p);

/** Everything a button says, on a browser's button that stays the same element. */
export function button(el: HTMLButtonElement, p: Like, draw: Draw, className: string): void {
    const svg = p.icon ? draw.icon(p.icon) : '';
    const only = p.iconOnly && !!svg;
    const words: (string | HTMLElement)[] = [];
    if (!only) {
        const label = p.badge || p.description ? labelled(p.label, p.badge, wear(draw, 'button', 'badge', 'aparte-n-badge')) : [p.label];
        if (p.description) {
            const box = make('span', wear(draw, 'button', 'label', 'aparte-n-body'));
            box.append(...label, make('span', wear(draw, 'button', 'description', 'aparte-n-note'), p.description));
            words.push(box);
        } else words.push(...label);
        if (p.keys) words.push(keysOf(p.keys, wear(draw, 'button', 'keys', 'aparte-n-keys')));
    }
    face(el, svg, words, `${only ? '' : p.label}\n${p.description ?? ''}\n${p.keys ?? ''}\n${p.badge ?? ''}`);
    put(el, {
        class: className, 'aria-label': only ? p.label : null, title: only ? p.label : null,
        'aria-pressed': p.pressed === null ? null : String(p.pressed),
        'aria-haspopup': p.menu ? 'menu' : null, 'aria-expanded': p.menu ? String(p.menu.open) : p.expanded == null ? null : String(p.expanded),
        'aria-keyshortcuts': p.keys ?? null,
    });
    if (el.disabled !== p.disabled) el.disabled = p.disabled;
}

export function nativeButton(box: HTMLElement, first: RoleProps<HTMLElement>['button'], draw: Draw): View<RoleProps<HTMLElement>['button']> {
    let props = first;
    const el = make('button');
    const paint = (): void => {
        const p = drawable(props, draw);
        button(el, { ...p, menu: null }, draw, wear(draw, 'button', 'root', [
            'aparte-n-btn', `aparte-n-btn--${p.emphasis}`, `aparte-n-btn--${p.size}`, p.iconOnly && 'aparte-n-btn--icon',
            p.shape !== 'auto' && `aparte-n-btn--${p.shape}`, p.tone !== 'neutral' && `aparte-n--${p.tone}`].filter(Boolean).join(' '), p, box));
    };
    paint();
    el.setAttribute(PART, 'root');
    el.addEventListener('click', () => props.onAct());
    box.append(el);
    return { update(next) { props = next; paint(); }, destroy: () => el.remove() };
}

const BUTTON: RoleKind<'button'> = { role: 'button', fill: fillButton, native: nativeButton, toggles: (p) => p.pressed !== null };
export function mountButton(box: HTMLElement, ask: RoleAsk<HTMLElement>['button'], options: RoleOptions): RoleHandle<'button'> {
    return mount(new Live(BUTTON, box, ask, options.owner));
}
