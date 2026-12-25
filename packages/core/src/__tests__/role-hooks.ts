/**
 * Finding what a person presses, whoever drew it. A test of the chat's own behaviour says "the
 * row's ⋯", "Rename", "Cancel": the accessible name, or the part's id, and never the class of the
 * button that happened to be there. For jsdom: a browser test has `getByRole`.
 */
import { mountedRoles } from '../kit.js';

export type DrawnRole = 'button' | 'checkbox' | 'combobox' | 'menuitem' | 'radio' | 'tab' | 'textbox';
const DRAWN: Record<DrawnRole, string> = {
    button: 'button:not([role]), [role="button"]',
    checkbox: 'input[type="checkbox"], [role="checkbox"]',
    combobox: 'select, [role="combobox"]',
    menuitem: '[role^="menuitem"]',
    radio: 'input[type="radio"], [role="radio"]',
    tab: '[role="tab"]',
    textbox: 'textarea, input:not([type]), input[type="text"], [role="textbox"]',
};
const tidy = (text: string): string => text.replace(/\s+/g, ' ').trim();
const words = (node: Node): string => {
    if (node.nodeType === Node.TEXT_NODE) return node.textContent ?? '';
    if (!(node instanceof Element) || node.matches('[aria-hidden="true"], [hidden], kbd, svg, input, textarea, select')) return '';
    return [...node.childNodes].map(words).join(' ');
};
/** The name a screen reader gives it: what `aria-labelledby` points at, `aria-label`, its `<label>`, else its words. */
export function nameOf(el: Element): string {
    const root = el.getRootNode() as Document | ShadowRoot;
    const by = (el.getAttribute('aria-labelledby') ?? '').split(/\s+/).map((id) => (id ? root.getElementById(id) : null));
    const given = tidy(by.map((at) => (at ? at.getAttribute('aria-label') ?? words(at) : '')).join(' ')) || tidy(el.getAttribute('aria-label') ?? '');
    return given || tidy(words((el as HTMLInputElement).labels?.[0] ?? el));
}
/** What is written in it, piece by piece: its label, the word beside it, its second line. Not the key that presses it. */
export function lines(el: Element): string[] {
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    const out: string[] = [];
    for (let n = walker.nextNode(); n; n = walker.nextNode()) if (tidy(n.textContent!) && !n.parentElement!.closest('kbd')) out.push(tidy(n.textContent!));
    return out;
}
/** Every part of this role a person can reach in `root`, in the page's order: not one that is hidden, `inert` or `aria-hidden`. */
export const reachable = (root: ParentNode, role: DrawnRole): HTMLElement[] =>
    [...root.querySelectorAll<HTMLElement>(DRAWN[role])].filter((el) => !el.closest('[hidden], [inert], [aria-hidden="true"], [style*="display: none"]'));
/** The names of every part of this role a person can reach: what is offered here, and what is not. */
export const namesOf = (root: ParentNode, role: DrawnRole): string[] => reachable(root, role).map(nameOf);
/** The one part of this role with this name. None, or two: it throws, and says the names it saw. */
export function byName<E extends HTMLElement = HTMLButtonElement>(root: ParentNode, role: DrawnRole, name: string | RegExp): E {
    const all = reachable(root, role), found = all.filter((el) => named(el, name));
    if (found.length !== 1) throw new Error(`${found.length ? `${found.length} ${role}s` : `no ${role}`} named ${String(name)}. Here: ${all.map((el) => JSON.stringify(nameOf(el))).join(', ') || 'none'}`);
    return found[0] as E;
}
/** Typed as a person types: the value, then the event. A value alone is lost, since core keeps what is typed. */
export function write(field: HTMLElement, text: string): void {
    (field as HTMLInputElement).value = text;
    field.dispatchEvent(new Event('input', { bubbles: true }));
}
/** No part outlives its box: what went away released what it had asked for. */
export function nothingLeft(): void {
    const { stray } = mountedRoles();
    if (stray.length > 0) throw new Error(`left without its box: ${stray.map(({ role }) => role).join(', ')}`);
}

/** A piece the drawing names: the ⋯ of a row is its `trigger`, a message's action its id, Send its `root`. */
export function part(root: ParentNode, id: string): HTMLElement {
    const found = root.querySelector<HTMLElement>(`[data-aparte-part="${id}"]`) ?? root.querySelector<HTMLElement>(BEFORE_THE_ROLES[id] ?? `[data-action="${id}"]`);
    if (!found) throw new Error(`no part "${id}" here`);
    return found;
}
/** What the same piece was before a role drew it. */
const BEFORE_THE_ROLES: Record<string, string> = {
    trigger: '.aparte-conv-item__more',
    root: '.aparte-cs-button',
    input: 'input',
};

const named = (el: Element, name: string | RegExp): boolean => (typeof name === 'string' ? nameOf(el) === name : name.test(nameOf(el)));

/** The menu on screen in `root`, or `null`. */
export const menuIn = (root: ParentNode): HTMLElement | null =>
    [...root.querySelectorAll<HTMLElement>('[role="menu"]')].find((menu) => !menu.hidden) ?? null;
/** The question on screen in `root`, or `null`. */
export const questionIn = (root: ParentNode): HTMLElement | null =>
    root.querySelector<HTMLElement>('[role="alertdialog"], [role="dialog"]');

/** Presses the ⋯ of a conversation's row, and answers with its menu. */
export function openMenu(row: Element): HTMLElement {
    part(row, 'trigger').click();
    const menu = menuIn(row);
    if (!menu) throw new Error('the ⋯ opened no menu');
    return menu;
}
export const itemsOf = (menu: ParentNode): HTMLElement[] => [...menu.querySelectorAll<HTMLElement>('[role^="menuitem"]')];
/** An entry of a menu by its name: "Delete". */
export function item(menu: ParentNode, name: string | RegExp): HTMLElement {
    const found = itemsOf(menu).find((el) => named(el, name));
    if (!found) throw new Error(`no entry ${name} in [${itemsOf(menu).map(nameOf).join(', ')}]`);
    return found;
}
export function choose(menu: HTMLElement, name: string | RegExp): void { item(menu, name).click(); }

/** A button of the question by its name: "Cancel". */
export function answerOf(root: ParentNode, name: string | RegExp): HTMLElement {
    const question = questionIn(root);
    const found = question && [...question.querySelectorAll<HTMLElement>('button')].find((el) => named(el, name));
    if (!found) throw new Error(question ? `the question has no ${name}` : 'no question is asked');
    return found;
}
/** Answers it. */
export function answer(root: ParentNode, name: string | RegExp): void { answerOf(root, name).click(); }
/** The name of what has the focus. */
export const focusName = (): string => (document.activeElement && document.activeElement !== document.body ? nameOf(document.activeElement) : 'nothing');
