import type { ActionItem, RoleAsk, RoleProps } from './contract.js';
import { face, keysOf, labelled, make, newId, put, wear, type Draw, type View } from './native-dom.js';
import { Live, mount, type RoleHandle, type RoleKind, type RoleOptions } from './engine.js';
import { fillButton } from './fill.js';
import { PART } from './web.js';

type Like = Pick<ActionItem, 'label' | 'icon' | 'iconOnly' | 'disabled' | 'pressed'> & { menu: { open: boolean } | null; expanded?: boolean | null; description?: string | null; keys?: string | null; badge?: string | null };

/** The second line of a button describes it: read after its name, and not in it. */
const notes = new WeakMap<Element, string>();

/** Everything a button says, on a browser's button that stays the same element. */
export function button(el: HTMLButtonElement, p: Like, draw: Draw, className: string): void {
    const svg = p.icon ? draw.icon(p.icon) : '';
    const only = p.iconOnly && !!svg;
    const words: (string | HTMLElement)[] = [];
    if (!only) {
        const label = p.badge || p.description ? labelled(p.label, p.badge, wear(draw, 'button', 'badge', 'aparte-n-badge')) : [p.label];
        if (p.description) {
            const box = make('span', wear(draw, 'button', 'label', 'aparte-n-body'));
            const note = make('span', wear(draw, 'button', 'description', 'aparte-n-note'), p.description);
            if (!notes.has(el)) notes.set(el, newId());
            note.id = notes.get(el)!;
            box.append(...label, note);
            words.push(box);
        } else words.push(...label);
        if (p.keys) words.push(keysOf(p.keys, wear(draw, 'button', 'keys', 'aparte-n-keys')));
    }
    face(el, svg, words, `${only ? '' : p.label}\n${p.description ?? ''}\n${p.keys ?? ''}\n${p.badge ?? ''}`);
    put(el, {
        class: className, title: only ? p.label : null,
        'aria-label': only ? p.label : p.description ? [p.label, p.badge].filter(Boolean).join(' ') : null,
        'aria-describedby': !only && p.description ? notes.get(el) : null,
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
        const p = props;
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
