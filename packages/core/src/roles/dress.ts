/**
 * What core and the plugins still draw themselves: a button whose name is not the word it shows,
 * HTML written in the middle of a text, a list whose focus stays elsewhere. A role cannot say
 * those. They wear what the roles around them wear: the classes of the role when the chat's kit
 * draws it with classes, else the ones the kit gives apart (`classes`), else the plain drawing's.
 */
import { resolveConfig } from '../config/config-context.js';
import { aparteGlobalConfig, type AparteConfig } from '../config/aparte-config.js';
import { ROLE_CONTRACT, type MenuEntry, type RoleAsk, type RoleProps, type Size } from './contract.js';
import { fillButton } from './fill.js';
import { PLAIN, plainButton, wear } from './native-dom.js';
import type { AparteKit } from './web.js';

/** The kit a chat is drawn with: its own config's, else the page's. */
export function kitFor(at: Element | AparteConfig): AparteKit | null {
    // A widget of a 1.x copy may have attached its own config here: it knows nothing of kits.
    const own = ('nodeType' in at ? resolveConfig(at) : at as Partial<AparteConfig>).getKit?.();
    return own !== undefined ? own : aparteGlobalConfig.getKit() ?? null;
}

type ButtonLook = Partial<Omit<RoleAsk<HTMLElement>['button'], 'label' | 'onAct'>>;
const none = (): void => {};
const ROW: MenuEntry = { kind: 'item', id: '', label: '', description: null, icon: null, tone: 'neutral', disabled: false, checked: null, keepOpen: false, keys: null };
const dialogOf = (size: Size): RoleProps<HTMLElement>['dialog'] => ({
    kind: 'dialog', title: '', description: null, closeLabel: '', size, content: null, actions: [], open: true, onOpenChange: none, onClosed: none, onAct: none,
});

/**
 * The classes for a button, or a part of a menu or of a dialog, that you draw yourself, so it
 * matches the ones the chat's kit draws. Ask for a role first (`mountButton()`): this is for what
 * a role cannot say. Another kit has other classes: ask again on `aparte-config-change`.
 *
 * @param at Your element, or the config of the chat you draw for.
 * @param look What a button would ask for, quiet unless you say otherwise; an icon alone says both
 *   `icon` and `iconOnly`. For a dialog, its `size`.
 */
export function roleClass(at: Element | AparteConfig, role: 'button', part: 'root', look?: ButtonLook): string;
export function roleClass(at: Element | AparteConfig, role: 'menu', part: 'panel' | 'item' | 'body' | 'description' | 'group' | 'status' | 'chevron' | 'badge'): string;
export function roleClass(at: Element | AparteConfig, role: 'dialog', part: 'root' | 'header' | 'title' | 'close', look?: { size?: Size }): string;
export function roleClass(at: Element | AparteConfig, role: 'button' | 'menu' | 'dialog', part: string, look: ButtonLook = {}): string {
    const button = fillButton({ emphasis: 'quiet', ...look, label: '', onAct: none });
    const own = role === 'button' ? plainButton(button) : (PLAIN[role] as Record<string, string>)[part] ?? '';
    const plain = role === 'dialog' && part === 'root' ? `${own} ${own}--${button.size}` : own;
    const kit = kitFor(at);
    // Written for another contract, a kit draws nothing here either.
    const classes = kit?.contract !== ROLE_CONTRACT ? null : typeof kit.roles[role] === 'object' ? kit.roles : kit.classes;
    if (!classes?.[role]) return plain;
    const told = role === 'button' ? button : role === 'dialog' ? dialogOf(button.size) : part === 'item' ? ROW : { label: '' };
    return wear({ classes, rtl: false, icon: () => '' }, role, part, plain, told, 'nodeType' in at ? at as HTMLElement : document.createElement('span'));
}

/**
 * Another kit, on a button already drawn: the classes in front of its own class (`own`) are the
 * last kit's and go. Its own class stays, with what an app added after it.
 */
export function redress(el: Element, own: string, classes: string): void {
    const worn = el.className;
    const now = `${classes} ${worn.slice(worn.indexOf(own))}`;
    if (now !== worn) el.className = now;
}
