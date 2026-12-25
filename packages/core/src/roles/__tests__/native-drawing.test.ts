// @vitest-environment jsdom
/** What a role is when no kit draws it: the browser's element, its name, its state, and the same element from one ask to the next. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { aparteGlobalConfig } from '../../config/aparte-config.js';
import { aparteKit } from '../../../../plugins/kit/src/kit.js';
import { letGo } from '../engine.js';
import {
    actionMenu, mountActions, mountButton, mountChoice, mountDialog, mountField, mountMenu, mountSelect, mountTabs, type AparteKit,
} from '../index.js';
import { page } from '../page.js';

let chat: HTMLElement;
const box = (): HTMLElement => chat.appendChild(document.createElement('div'));
const one = <T extends HTMLElement = HTMLElement>(selector: string): T => chat.querySelector<T>(selector)!;
const none = (): void => {};

beforeEach(() => {
    document.body.innerHTML = '<div data-aparte-chat></div>';
    chat = document.body.firstElementChild as HTMLElement;
    aparteGlobalConfig.setKit(null);
    // jsdom has the element and not its methods.
    HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) { this.setAttribute('open', ''); };
    HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) { this.removeAttribute('open'); };
});
afterEach(() => { for (const owner of [...page.owners.keys()]) letGo(owner); });

describe('a button', () => {
    it('is named by its label and its badge, never by the key that presses it', () => {
        mountButton(box(), { label: 'Allow', badge: 'Recommended', keys: '1', onAct: none }, { owner: chat });
        const el = one<HTMLButtonElement>('button');
        const named = el.cloneNode(true) as HTMLElement;
        named.querySelectorAll('[aria-hidden="true"]').forEach((n) => n.remove());
        expect(named.textContent).toBe('Allow Recommended');
        expect(el.querySelector('kbd')!.textContent).toBe('1');
        expect(el.getAttribute('aria-keyshortcuts')).toBe('1');
        expect(el.type).toBe('button');
    });
    it('with an icon alone, keeps its name and shows it', () => {
        mountButton(box(), { label: 'Copy', icon: 'copy', iconOnly: true, onAct: none }, { owner: chat });
        expect(one('button').getAttribute('aria-label')).toBe('Copy');
        expect(one('button').title).toBe('Copy');
        expect(one('button').querySelector('svg')).not.toBeNull();
    });
    it('says it is pressed, opens or is disabled, on the same element', () => {
        const ask = { label: 'A', onAct: none };
        const h = mountButton(box(), ask, { owner: chat });
        const el = one<HTMLButtonElement>('button');
        expect([el.hasAttribute('aria-pressed'), el.hasAttribute('aria-expanded')]).toEqual([false, false]);
        h.update({ ...ask, pressed: true, expanded: false, disabled: true });
        expect([el.getAttribute('aria-pressed'), el.getAttribute('aria-expanded'), el.disabled]).toEqual(['true', 'false', true]);
        expect(one('button')).toBe(el);
    });
});

describe('a button of two lines', () => {
    it('is named by the first, and described by the second, through its changes', () => {
        const h = mountButton(box(), { label: 'Run', badge: 'Suggested', description: 'Costs one credit', onAct: none }, { owner: chat });
        const button = one('button');
        const said = (): unknown => [button.getAttribute('aria-label'), document.getElementById(button.getAttribute('aria-describedby') ?? '')?.textContent];
        expect(said()).toEqual(['Run Suggested', 'Costs one credit']);
        h.update({ label: 'Run', description: 'Costs two credits', onAct: none });
        expect(said()).toEqual(['Run', 'Costs two credits']);
        h.update({ label: 'Run', onAct: none });
        expect([button.getAttribute('aria-label'), button.getAttribute('aria-describedby')]).toEqual([null, null]);
    });
});

describe('a row of actions', () => {
    it('is a named toolbar with one tab stop, and keeps each button from one ask to the next', () => {
        const ask = (first: string) => ({ label: 'Message', items: [{ id: 'a', label: first }, { id: 'b', label: 'B', pressed: true }, { id: 'c', label: 'C', disabled: true }], onAct: none });
        const h = mountActions(box(), ask('A'), { owner: chat });
        const row = one('[role="toolbar"]');
        expect(row.getAttribute('aria-label')).toBe('Message');
        const before = [...row.querySelectorAll('button')];
        expect(before.map((b) => b.tabIndex)).toEqual([0, -1, -1]);
        expect(before[1]!.getAttribute('aria-pressed')).toBe('true');
        h.update(ask('A2'));
        expect([...row.querySelectorAll('button')]).toEqual(before);
        expect(before[0]!.textContent).toBe('A2');
    });

    it('the arrows pass over a button the app\'s sheet hides, in a row and among tabs: a hidden tab is chosen by nobody', () => {
        const press = (el: HTMLElement, key: string): void => { el.focus(); el.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true })); };
        mountActions(box(), { label: 'Message', items: [{ id: 'a', label: 'A' }, { id: 'b', label: 'B' }, { id: 'c', label: 'C' }], onAct: none }, { owner: chat });
        const [a, b, c] = [...chat.querySelectorAll<HTMLButtonElement>('button')];
        b!.style.display = 'none';
        press(a!, 'ArrowRight');
        expect(document.activeElement).toBe(c);
        c!.style.display = 'none';
        press(a!, 'ArrowRight');
        expect(document.activeElement).toBe(a);
        expect([a, b, c].map((one) => one!.tabIndex)).toEqual([0, -1, -1]);

        const chosen = vi.fn();
        mountTabs(box(), { label: 'View', value: 'code', items: [{ id: 'code', label: 'Code' }, { id: 'preview', label: 'Preview' }], onValue: chosen }, { owner: chat });
        const [code, preview] = [...chat.querySelectorAll<HTMLElement>('[role="tab"]')];
        preview!.style.display = 'none';
        press(code!, 'ArrowRight');
        expect(chosen).not.toHaveBeenCalledWith('preview');
        expect(document.activeElement).toBe(code);
    });
});

describe('a menu', () => {
    const entries = [
        { id: 'a', label: 'Rename', description: 'its title' }, { kind: 'separator' as const },
        { kind: 'group' as const, label: 'Move', entries: [{ id: 'on', label: 'Work', checked: true }, { id: 'off', label: 'Home', checked: false }] },
    ];
    it('is named, its trigger says it is open, and an entry says it is chosen', () => {
        const h = mountMenu(box(), { label: 'Actions', trigger: { label: 'More' }, entries, open: false, onAct: none }, { owner: chat });
        const trigger = one('button');
        expect([trigger.getAttribute('aria-haspopup'), trigger.getAttribute('aria-expanded')]).toEqual(['menu', 'false']);
        h.update({ label: 'Actions', trigger: { label: 'More' }, entries, open: true, onAct: none });
        expect(one('button')).toBe(trigger);
        expect(trigger.getAttribute('aria-expanded')).toBe('true');
        expect(one('[role="menu"]').getAttribute('aria-label')).toBe('Actions');
        expect([...chat.querySelectorAll('[role="menuitemcheckbox"]')].map((e) => e.getAttribute('aria-checked'))).toEqual(['true', 'false']);
    });
    it('still loading, it says so', () => {
        mountMenu(box(), { label: 'M', entries: null, loadingLabel: 'Loading…', open: true, onAct: none }, { owner: chat });
        expect(one('[role="menu"]').getAttribute('aria-busy')).toBe('true');
        expect(one('[role="status"]').textContent).toBe('Loading…');
    });
});

describe('a dialog', () => {
    it('is named and described; a question is an alertdialog whose safe answer has the focus', () => {
        mountDialog(box(), { kind: 'alert', title: 'Delete?', description: 'For good.', closeLabel: 'Close', actions: [{ id: 'yes', label: 'Delete', tone: 'danger' }, { id: 'no', label: 'Cancel' }] }, { owner: chat });
        const el = one('dialog');
        expect(el.getAttribute('role')).toBe('alertdialog');
        expect(document.getElementById(el.getAttribute('aria-labelledby')!)!.textContent).toBe('Delete?');
        expect(document.getElementById(el.getAttribute('aria-describedby')!)!.textContent).toBe('For good.');
        expect(document.activeElement!.textContent).toBe('Cancel');
    });
});

describe('a field', () => {
    it('is named, says what is wrong, and stays the same element', () => {
        const ask = { label: 'Name', value: 'x', onValue: none };
        const h = mountField(box(), ask, { owner: chat });
        const el = one<HTMLInputElement>('input');
        expect(el.labels![0]!.textContent).toBe('Name');
        h.update({ ...ask, error: 'Too short', hideLabel: true });
        expect(one('input')).toBe(el);
        expect([el.getAttribute('aria-label'), el.getAttribute('aria-invalid')]).toEqual(['Name', 'true']);
        expect(document.getElementById(el.getAttribute('aria-describedby')!)!.textContent).toBe('Too short');
    });
    const press = (key: string): { prevented: boolean; around: boolean } => {
        const around = vi.fn();
        chat.addEventListener('keydown', around);
        const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true });
        one('input').dispatchEvent(event);
        chat.removeEventListener('keydown', around);
        return { prevented: event.defaultPrevented, around: around.mock.calls.length > 0 };
    };
    it('an Escape it answers to is cancelled and stopped: an app\'s dialog around stays open', () => {
        const escape = vi.fn();
        mountField(box(), { label: 'N', onValue: none, onEscape: escape }, { owner: chat });
        expect(press('Escape')).toEqual({ prevented: true, around: false });
        expect(escape).toHaveBeenCalledTimes(1);
    });
    it('a key nobody listens to goes on', () => {
        mountField(box(), { label: 'N', onValue: none }, { owner: chat });
        expect(press('Escape')).toEqual({ prevented: false, around: true });
        expect(press('Enter')).toEqual({ prevented: false, around: true });
    });
});

describe('a choice', () => {
    it('is one group with a name, reads its badge, and shows what is chosen', () => {
        const ask = { label: 'Pace', value: ['b'], options: [{ value: 'a', label: 'Slow', badge: 'Recommended', keys: '1' }, { value: 'b', label: 'Fast' }], onValue: none };
        const h = mountChoice(box(), ask, { owner: chat });
        const [a, b] = [...chat.querySelectorAll('input')];
        expect(one('[role="radiogroup"]').getAttribute('aria-labelledby')).toBe(one('[role="radiogroup"] span').id);
        expect([a!.checked, b!.checked]).toEqual([false, true]);
        const named = a!.labels![0]!.cloneNode(true) as HTMLElement;
        named.querySelectorAll('[aria-hidden="true"]').forEach((n) => n.remove());
        expect(named.textContent).toBe('Slow Recommended');
        expect(a!.getAttribute('aria-keyshortcuts')).toBe('1');
        h.update({ ...ask, value: ['a'] });
        expect([...chat.querySelectorAll('input')]).toEqual([a, b]);
        expect(a!.checked).toBe(true);
    });
});

describe('a list', () => {
    const ask = { label: 'Model', value: 'b', groups: [{ id: 'g', label: 'Ours', options: [{ value: 'a', label: 'A' }, { value: 'b', label: 'B' }] }], onValue: none };
    it('is the browser\'s own, named, on its value', () => {
        const h = mountSelect(box(), ask, { owner: chat });
        const el = one<HTMLSelectElement>('select');
        expect([el.labels![0]!.textContent, el.value, one<HTMLOptGroupElement>('optgroup').label]).toEqual(['Model', 'b', 'Ours']);
        h.update({ ...ask, value: 'a' });
        expect([one('select'), el.value]).toEqual([el, 'a']);
    });
    it('quiet, draws no frame', () => {
        const h = mountSelect(box(), ask, { owner: chat });
        expect(one('select').classList.contains('aparte-n-input--quiet')).toBe(false);
        h.update({ ...ask, emphasis: 'quiet' });
        expect(one('select').classList.contains('aparte-n-input--quiet')).toBe(true);
    });
});

describe('tabs', () => {
    it('one is selected and is the tab stop, on the same elements', () => {
        const ask = (value: string) => ({ label: 'Steps', value, items: [{ id: 'a', label: 'A', done: true }, { id: 'b', label: 'B' }], onValue: none });
        const h = mountTabs(box(), ask('a'), { owner: chat });
        const tabs = [...chat.querySelectorAll<HTMLElement>('[role="tab"]')];
        h.update(ask('b'));
        expect([...chat.querySelectorAll('[role="tab"]')]).toEqual(tabs);
        expect(tabs.map((t) => [t.getAttribute('aria-selected'), t.tabIndex])).toEqual([['false', -1], ['true', 0]]);
        expect(one('[role="tablist"]').getAttribute('aria-label')).toBe('Steps');
    });
});

describe('the classes of a kit', () => {
    /** Every part of `RoleClasses`, but the three that cannot show: `select.draw`, the chevron of a sub-menu we draw as a step, and the badge of a list that stays ours. */
    const PARTS = {
        button: ['root', 'label', 'badge', 'description', 'keys'], actions: ['root', 'item'],
        menu: ['trigger', 'panel', 'item', 'body', 'description', 'group', 'separator', 'status'],
        dialog: ['root', 'header', 'title', 'close', 'body', 'description', 'footer', 'action'],
        field: ['root', 'label', 'input', 'help', 'error'],
        choice: ['root', 'label', 'option', 'input', 'body', 'description', 'badge', 'keys', 'error'],
        select: ['root', 'label', 'input'], tabs: ['root', 'tab'],
    };
    it('are all worn, and none of core\'s own beside them', () => {
        const roles = Object.fromEntries(Object.entries(PARTS).map(([role, parts]) => [role, Object.fromEntries(parts.map((p) => [p, `x-${role}-${p}`]))])) as AparteKit['roles'];
        aparteGlobalConfig.setKit({ contract: 1, name: 'classes', roles });
        const at = { owner: chat };
        mountButton(box(), { label: 'A', description: 'd', badge: 'b', keys: '1', onAct: none }, at);
        mountActions(box(), { label: 'A', items: [{ id: 'a', label: 'A', menu: actionMenu({ entries: [], onAct: none }) }], onAct: none }, at);
        const seen = new Set<string>();
        const read = (): void => { for (const el of chat.querySelectorAll('[class]')) for (const c of el.classList) seen.add(c); };
        for (const entries of [null, [{ id: 'a', label: 'A', description: 'd' }, { kind: 'separator' as const }, { kind: 'group' as const, label: 'G', entries: [] }]]) {
            const h = mountMenu(box(), { label: 'M', trigger: { label: 'T' }, entries, open: true, onAct: none }, at);
            read();
            h.destroy();
        }
        mountField(box(), { label: 'F', help: 'h', error: 'e', onValue: none }, at);
        mountChoice(box(), { label: 'C', error: 'e', value: [], options: [{ value: 'a', label: 'A', description: 'd', badge: 'b', keys: '1' }], onValue: none }, at);
        mountSelect(box(), { label: 'S', value: null, groups: [], onValue: none }, at);
        mountTabs(box(), { label: 'T', value: 'a', items: [{ id: 'a', label: 'A' }], onValue: none }, at);
        mountDialog(box(), { title: 'D', description: 'd', closeLabel: 'x', actions: [{ id: 'a', label: 'A' }] }, at);
        read();
        const wanted = Object.entries(PARTS).flatMap(([role, parts]) => parts.map((p) => `x-${role}-${p}`));
        expect(wanted.filter((c) => !seen.has(c)), 'given and not worn').toEqual([]);
        expect([...seen].filter((c) => c.startsWith('aparte-n-')), 'ours, though a kit draws').toEqual([]);
    });
});

describe('what a person does on the native drawing, and what core does to it', () => {
    const rect = (el: Element): void => { el.getBoundingClientRect = () => ({ left: 100, top: 100, right: 400, bottom: 300 } as DOMRect); };
    const press = (el: Element, type: string, x: number, y: number): boolean => el.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true, clientX: x, clientY: y }));

    it('a dialog closes on its veil, not on its padding, nor on a selection let go outside', () => {
        const asked = vi.fn();
        mountDialog(box(), { title: 'D', closeLabel: 'x', open: true, onOpenChange: asked }, { owner: chat });
        const el = one('dialog');
        rect(el);
        press(el, 'pointerdown', 110, 110); press(el, 'click', 110, 110);
        expect(asked, 'its own padding').not.toHaveBeenCalled();
        press(one('h2'), 'pointerdown', 120, 120); press(el, 'click', 20, 20);
        expect(asked, 'pressed inside, let go outside').not.toHaveBeenCalled();
        press(el, 'pointerdown', 20, 20); press(el, 'click', 20, 20);
        expect(asked).toHaveBeenCalledWith(false, 'outside');
    });

    it('a dialog something else closed asks, and is shown again when the answer is no', () => {
        const asked = vi.fn();
        mountDialog(box(), { title: 'D', closeLabel: 'x', open: true, onOpenChange: asked }, { owner: chat });
        const el = one<HTMLDialogElement>('dialog');
        el.close();
        el.dispatchEvent(new Event('close'));
        expect(asked).toHaveBeenCalledWith(false, 'other');
        expect(el.open).toBe(true);
    });

    it('a dialog another kit draws from now on was not closed', () => {
        const asked = vi.fn();
        mountDialog(box(), { title: 'D', closeLabel: 'x', open: true, onOpenChange: asked }, { owner: chat });
        const old = one('dialog');
        aparteGlobalConfig.setKit({ contract: 1, name: 'c', roles: { dialog: { root: 'mine' } } });
        old.dispatchEvent(new Event('close')); // a browser's comes a turn after close(), off the page too
        expect(asked).not.toHaveBeenCalled();
        expect(one<HTMLDialogElement>('dialog.mine').open).toBe(true);
    });

    it('a kit dialog a role drew is not closed behind its back by the dialog wiring', async () => {
        const { installDialogTriggersOnce } = await import('../../interop/dialog-triggers.js');
        installDialogTriggersOnce();
        aparteGlobalConfig.setKit({ contract: 1, name: 'c', roles: { dialog: { root: 'aparte-dialog' } } });
        mountDialog(box(), { title: 'D', closeLabel: 'x', open: true }, { owner: chat });
        const el = one<HTMLDialogElement>('dialog');
        rect(el);
        for (const type of ['pointerdown', 'pointerup', 'click']) press(el, type, 20, 20);
        expect(el.open).toBe(true);
    });

    it('a field core moves or draws again was not left by the person', () => {
        const left = vi.fn();
        // What Chromium does and jsdom does not: a focused element about to be moved is blurred.
        const { append, remove } = Element.prototype;
        const blurred = (el: Element): void => { if (el.contains(document.activeElement)) document.activeElement!.dispatchEvent(new FocusEvent('blur')); };
        Element.prototype.append = function (...nodes) { for (const n of nodes) if (n instanceof Element && n.isConnected) blurred(n); append.apply(this, nodes); };
        Element.prototype.remove = function () { blurred(this); remove.call(this); };
        const insert = vi.spyOn(Node.prototype, 'insertBefore').mockImplementation(function (this: Node, node: Node, before: Node | null) { if (node instanceof Element && node.isConnected) blurred(node); insert.mockRestore(); return this.insertBefore(node, before) as never; });
        try {
            const h = mountField(box(), { label: 'N', hideLabel: true, onValue: none, onLeave: left }, { owner: chat });
            one('input').focus();
            h.update({ label: 'N', hideLabel: true, error: 'Taken', onValue: none, onLeave: left });
            aparteGlobalConfig.setKit({ contract: 1, name: 'c', roles: { field: { input: 'x' } } });
            expect(left).not.toHaveBeenCalled();
            expect(document.activeElement).toBe(one('input'));
        } finally {
            Element.prototype.append = append;
            Element.prototype.remove = remove;
            insert.mockRestore();
        }
    });

    it('a field left in the middle of a word says so once the word is whole', async () => {
        const left = vi.fn();
        const b = box();
        mountField(b, { label: 'N', onValue: none, onLeave: left }, { owner: chat });
        b.dispatchEvent(new Event('compositionstart'));
        one('input').dispatchEvent(new FocusEvent('blur'));
        expect(left).not.toHaveBeenCalled();
        b.dispatchEvent(new Event('compositionend'));
        await new Promise((r) => setTimeout(r, 5));
        expect(left).toHaveBeenCalledTimes(1);
    });

    it('what core hides is hidden whatever the kit\'s class displays', () => {
        mountDialog(box(), { kind: 'alert', title: 'D', closeLabel: 'x' }, { owner: chat });
        mountChoice(box(), { label: 'C', hideLabel: true, value: [], options: [], onValue: none }, { owner: chat });
        const hidden = [...chat.querySelectorAll<HTMLElement>('[hidden]')];
        expect(hidden.length).toBeGreaterThanOrEqual(4);
        expect(hidden.every((el) => el.style.display === 'none')).toBe(true);
    });

    it('an icon nobody registered leaves the words, never an empty button', () => {
        mountButton(box(), { label: 'Share', icon: 'nobody', iconOnly: true, onAct: none }, { owner: chat });
        mountActions(box(), { label: 'R', items: [{ id: 'x', label: 'Export', icon: 'nobody' }], onAct: none }, { owner: chat });
        const drawn = (icon: string): [string | null, boolean][] => [...chat.querySelectorAll('button')].map((b) => [b.textContent, b.classList.contains(icon)]);
        expect(drawn('aparte-n-btn--icon')).toEqual([['Share', false], ['Export', false]]);
        aparteGlobalConfig.setKit(aparteKit);
        expect(drawn('aparte-btn--icon'), 'nor in our kit a square too small for them').toEqual([['Share', false], ['Export', false]]);
    });
});
