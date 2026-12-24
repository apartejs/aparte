/**
 * Finding what a person presses, whoever drew it. A test of the chat's own behaviour says "the
 * row's ⋯", "Rename", "Cancel": the accessible name, or the part's id, and never the class of the
 * button that happened to be there.
 */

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

const nameOf = (el: Element): string => el.getAttribute('aria-label') ?? el.textContent!.trim();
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
