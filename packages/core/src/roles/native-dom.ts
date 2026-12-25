/** What the native drawings share. A drawing keeps its elements from one update to the next: the focus stays. */
import type { Role, RoleProps } from './contract.js';
import { warnOnce } from './page.js';
import type { RoleClasses } from './web.js';

export interface Draw {
    /** The kit's table; `null`: the browser's elements, wearing core's own small sheet. */
    readonly classes: { [R in Role]?: RoleClasses[R] | unknown } | null;
    readonly rtl: boolean;
    icon(name: string): string;
}
export interface View<P> {
    update(props: P): void;
    destroy(): void;
    /** What is open now and is not in the box. */
    readonly layer?: HTMLElement | null;
}

/** What core's own small sheet (`native.css`) calls each part: for the drawings, and for what stays ours beside them (`roleClass()`). */
export const PLAIN = {
    menu: { panel: 'aparte-n-menu', item: 'aparte-n-item', body: 'aparte-n-body', description: 'aparte-n-note', group: 'aparte-n-group', status: 'aparte-n-note', chevron: 'aparte-n-chevron', badge: 'aparte-n-badge' },
    dialog: { root: 'aparte-n-dialog', header: 'aparte-n-head', title: 'aparte-n-title', close: 'aparte-n-btn aparte-n-btn--quiet aparte-n-btn--icon' },
} as const;
export const plainButton = (p: Pick<RoleProps<HTMLElement>['button'], 'emphasis' | 'size' | 'iconOnly' | 'shape' | 'tone'>): string => [
    'aparte-n-btn', `aparte-n-btn--${p.emphasis}`, `aparte-n-btn--${p.size}`, p.iconOnly && 'aparte-n-btn--icon',
    p.shape !== 'auto' && `aparte-n-btn--${p.shape}`, p.tone !== 'neutral' && `aparte-n--${p.tone}`].filter(Boolean).join(' ');

/** The classes of one part: the kit's when it has this role, core's `aparte-n-*` when nobody does. */
export function wear(draw: Draw, role: Role, part: string, own: string, props?: unknown, box?: HTMLElement): string {
    const table = draw.classes?.[role];
    if (!table || typeof table === 'function') return own;
    let it = (table as Record<string, unknown>)[part];
    // The app's code, called while a message is drawn: what it throws would stop the reply.
    if (typeof it === 'function') try { it = (it as (p: unknown, b?: HTMLElement) => unknown)(props, box); } catch (error) {
        warnOnce(`the kit failed on the class of "${role}.${part}": it wears the browser's`, error);
        return own;
    }
    return typeof it === 'string' ? it : '';
}
export const styled = (draw: Draw, role: Role): boolean => !!draw.classes?.[role] && typeof draw.classes[role] !== 'function';

export function put(el: Element, attrs: Record<string, string | boolean | null | undefined>): void {
    for (const [name, value] of Object.entries(attrs)) {
        const text = value === true ? '' : value;
        if (text === null || text === undefined || text === false || (name === 'class' && !text)) { if (el.hasAttribute(name)) el.removeAttribute(name); }
        else if (el.getAttribute(name) !== text) el.setAttribute(name, text);
    }
}
/** Out of sight whatever the kit's class says: a `display` in a class beats the browser's `[hidden]`. */
export function hide(el: HTMLElement, hidden: boolean): void {
    el.hidden = hidden;
    el.style.display = hidden ? 'none' : '';
}
export function make<K extends keyof HTMLElementTagNameMap>(tag: K, className = '', text?: string): HTMLElementTagNameMap[K] {
    const el = document.createElement(tag);
    if (className) el.className = className;
    if (text !== undefined) el.textContent = text;
    if (tag === 'button') (el as HTMLButtonElement).type = 'button';
    return el;
}
let ids = 0;
const PREFIX = `aparte-r${Math.random().toString(36).slice(2, 6)}`;
export const newId = (): string => `${PREFIX}-${++ids}`;

const faces = new WeakMap<Element, string>();
/** An icon (the icon set's SVG) and words; written only when they changed. */
export function face(el: HTMLElement, svg: string, words: readonly (string | HTMLElement)[] = [], key = ''): void {
    const now = `${svg}\n${key || words.join('\n')}`;
    if (faces.get(el) === now) return;
    faces.set(el, now);
    el.innerHTML = svg;  // safe-text: the icon provider's SVG — markup by contract.
    el.firstElementChild?.setAttribute('aria-hidden', 'true'); // the words say it, or the name does
    el.append(...words);
}
/** What a list has no more goes, and its element with it. */
export function prune<T>(drawn: Map<string, T>, wanted: readonly string[], drop: (one: T) => void): void {
    for (const [id, one] of drawn) if (!wanted.includes(id)) { drop(one); drawn.delete(id); }
}
/** Children in this order, moving only what is out of place. */
export function order(parent: Element, wanted: readonly Element[]): void {
    wanted.forEach((el, i) => { if (parent.children[i] !== el) parent.insertBefore(el, parent.children[i] ?? null); });
}
/** A label and the word beside it. In an element of its own, so it reads in its own direction beside a description. */
export const labelled = (label: string, badge: string | null | undefined, className: string): (string | HTMLElement)[] => {
    const line = make('span', '', label);
    if (badge) line.append(' ', make('span', className, badge));
    return [line];
};
/** The number that presses it, shown; what announces it is `aria-keyshortcuts`. */
export function keysOf(keys: string, className: string): HTMLElement {
    const el = make('kbd', className, keys);
    el.setAttribute('aria-hidden', 'true');
    return el;
}
