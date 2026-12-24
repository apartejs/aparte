// @vitest-environment jsdom
/**
 * The chat is in a dialog of the app, whose library hears Escape in the capture phase: Radix and
 * those built on Zag on `document`, Mantine on `window`. What is open in the chat answers first,
 * whatever draws it, and the next Escape is the dialog's.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { aparteGlobalConfig } from '../../config/aparte-config.js';
import { component, forget, kit, turn } from '../../roles/__tests__/fake-kit.js';
import { mountDialog, mountField, mountMenu } from '../../roles/index.js';
import type { AparteChatBubble } from '../../components/bubble/aparte-chat-bubble.js';
import type { AparteLauncher } from '../../components/launcher/aparte-launcher.js';
import { bindOptionKeys } from '../../elicitation/option-keys.js';
import { answersEscape } from '../escape-key.js';
import { enhanceMenu } from '../menu.js';
import { showToast } from '../toast.js';

let app: HTMLElement;
let chat: HTMLElement;
const box = (): HTMLElement => chat.appendChild(document.createElement('div'));
/** An Escape where the focus is. */
const escape = (more: KeyboardEventInit = {}): KeyboardEvent => {
    const key = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, composed: true, cancelable: true, ...more });
    (document.activeElement ?? document.body).dispatchEvent(key);
    return key;
};

beforeEach(() => {
    forget();
    document.body.innerHTML = '<div role="dialog"><button id="elsewhere">Elsewhere</button><div data-aparte-chat></div></div>';
    app = document.body.firstElementChild as HTMLElement;
    chat = app.lastElementChild as HTMLElement;
});
afterEach(() => { aparteGlobalConfig.setKit(null); document.body.replaceChildren(); });

/** Opens something of the chat, and says whether it is still open. */
const OPENED: Record<string, () => (() => boolean) | Promise<() => boolean>> = {
    'a menu': () => {
        const onOpenChange = vi.fn();
        mountMenu(box(), { label: 'M', trigger: { label: 'T' }, entries: [{ id: 'a', label: 'A' }], onAct() {}, onOpenChange }, { owner: chat });
        chat.querySelector('button')!.click();
        return () => { const said = onOpenChange.mock.lastCall!; if (!said[0]) expect(said[1]).toBe('escape'); return said[0] as boolean; };
    },
    'a question': () => {
        const at = box();
        mountDialog(at, { kind: 'alert', title: 'Sure?', closeLabel: 'No', actions: [{ id: 'no', label: 'No', safe: true }] }, { owner: chat });
        return () => at.querySelector('dialog') !== null;
    },
    'a dialog with a field of the app': () => {
        const at = box();
        const content = document.createElement('div');
        content.innerHTML = '<input>';
        mountDialog(at, { title: 'Settings', closeLabel: 'Close', content }, { owner: chat });
        return () => at.querySelector('dialog') !== null;
    },
    'a field': () => {
        const onEscape = vi.fn();
        mountField(box(), { label: 'Title', value: 'x', onValue() {}, onEscape }, { owner: chat });
        chat.querySelector('input')!.focus();
        return () => onEscape.mock.calls.length === 0;
    },
    'a field a kit draws, which does nothing of the key': () => {
        aparteGlobalConfig.setKit(kit({ roles: { field: component('field') as never } }));
        const onEscape = vi.fn();
        mountField(box(), { label: 'Title', value: 'x', onValue() {}, onEscape }, { owner: chat });
        chat.querySelector('input')!.focus();
        return () => onEscape.mock.calls.length === 0;
    },
    'a list': () => {
        const at = box();
        at.innerHTML = '<aparte-select><aparte-option value="a">A</aparte-option></aparte-select>';
        const list = at.firstElementChild as HTMLElement;
        list.querySelector<HTMLElement>('.aparte-select-trigger')!.click();
        list.querySelector<HTMLElement>('.aparte-select-trigger')!.focus();
        return () => list.hasAttribute('open');
    },
    'a message being edited': () => {
        const bubble = document.createElement('aparte-chat-bubble') as AparteChatBubble;
        bubble.setAttribute('data-role', 'user');
        bubble.setAttribute('message-id', 'm');
        chat.append(bubble);
        bubble.setContent('Hello');
        (bubble as unknown as { _enterEditMode(): void })._enterEditMode();
        return () => bubble.querySelector('aparte-composer-input') !== null;
    },
    'a notice': async () => {
        showToast('Saved', { target: chat });
        await turn(150); // its region settles first
        const toast = document.querySelector<HTMLElement>('.aparte-toasts .aparte-alert')!;
        toast.querySelector('button')!.focus();
        return () => toast.isConnected;
    },
};

describe.each([['document', () => document], ['window', () => window]] as const)('in a dialog of the app that listens on %s', (_name, on) => {
    let closed: number;
    const hears = (e: Event): void => { if ((e as KeyboardEvent).key === 'Escape') closed++; };
    beforeEach(() => { closed = 0; on().addEventListener('keydown', hears, true); });
    afterEach(() => { on().removeEventListener('keydown', hears, true); });

    it.each(Object.keys(OPENED))('Escape closes %s, and the next one is the dialog\'s', async (what) => {
        const open = await OPENED[what]!();
        await turn();
        expect(open()).toBe(true);
        const key = escape();
        await turn();
        expect(open()).toBe(false);
        expect(closed).toBe(0);
        expect(key.defaultPrevented).toBe(true);
        document.getElementById('elsewhere')!.focus();
        expect(escape().defaultPrevented).toBe(false);
        expect(closed).toBe(1);
    });

    it('an Escape that ends the composition of a word is nobody\'s', async () => {
        const open = await OPENED['a field']!();
        await turn();
        escape({ isComposing: true });
        expect(open()).toBe(true);
    });
});

it('an element defined alone, without the chat\'s, brings the listener', () => {
    const PAGE = Symbol.for('aparte.escape');
    const page = globalThis as unknown as Record<symbol, unknown>;
    const was = page[PAGE];
    delete page[PAGE];
    const add = vi.spyOn(window, 'addEventListener');
    answersEscape(document.createElement('div'), () => false);
    answersEscape(document.createElement('div'), () => false);
    expect(add.mock.calls.filter(([name]) => name === 'keydown')).toHaveLength(1);
    add.mockRestore();
    page[PAGE] = was;
});

describe('what holds more than ours', () => {
    it.each([
        ['a list', '<input role="combobox" aria-expanded="true">'],
        ['a menu, from the button that opened it', '<button aria-haspopup="menu" aria-expanded="true">x</button>'],
        ['a menu, from inside', '<div role="menu"><button role="menuitem">x</button></div>'],
    ])('leaves the key to %s the app has open inside', async (_what, html) => {
        const at = box();
        const content = document.createElement('div');
        content.innerHTML = html;
        const heard = vi.fn((e: Event) => e.preventDefault());
        content.addEventListener('keydown', heard);
        mountDialog(at, { title: 'Settings', closeLabel: 'Close', content }, { owner: chat });
        await turn();
        content.querySelector<HTMLElement>('input, button')!.focus();
        escape();
        expect(heard).toHaveBeenCalled();
        expect(at.querySelector('dialog')).not.toBeNull();
    });

    it('answers from the button of a section that is unfolded: that is not something open', async () => {
        const at = box();
        const content = document.createElement('div');
        content.innerHTML = '<button aria-expanded="true">Details</button>';
        const outside = vi.fn();
        document.addEventListener('keydown', outside, true);
        mountDialog(at, { title: 'Settings', closeLabel: 'Close', content }, { owner: chat });
        await turn();
        content.querySelector('button')!.focus();
        escape();
        document.removeEventListener('keydown', outside, true);
        expect(at.querySelector('dialog')).toBeNull();
        expect(outside).not.toHaveBeenCalled();
    });

    it('a panel of options refuses on Escape alone, not with another key held', () => {
        const panel = box();
        panel.innerHTML = '<button class="aparte-approval-option--deny">Deny</button>';
        const denied = vi.fn();
        panel.firstElementChild!.addEventListener('click', denied);
        bindOptionKeys(panel);
        panel.querySelector('button')!.focus();
        escape({ shiftKey: true });
        expect(denied).not.toHaveBeenCalled();
        escape();
        expect(denied).toHaveBeenCalledOnce();
    });

    it('a menu of the app leaves the key to what the app has in it, on a page without a dialog', () => {
        document.body.innerHTML = '<button>Open</button><div role="menu" hidden><input type="search"></div>';
        const [trigger, menu] = [document.querySelector('button')!, document.querySelector<HTMLElement>('[role=menu]')!];
        const stop = enhanceMenu(trigger, menu);
        const cleared = vi.fn((e: Event) => e.stopPropagation());
        menu.querySelector('input')!.addEventListener('keydown', cleared);
        trigger.click();
        menu.querySelector('input')!.focus();
        escape();
        expect(cleared).toHaveBeenCalled();
        expect(menu.hidden).toBe(false);
        stop();
    });

    it('is not asked before a component of a kit open in its layer', async () => {
        const launcher = document.createElement('aparte-launcher') as AparteLauncher;
        chat.append(launcher);
        launcher.open = true;
        const layer = launcher.appendChild(document.createElement('div'));
        layer.setAttribute('data-aparte-layer', '');
        const heard = vi.fn((e: Event) => { e.preventDefault(); e.stopPropagation(); });
        layer.innerHTML = '<div role="menu" tabindex="-1"></div>';
        layer.firstElementChild!.addEventListener('keydown', heard);
        (layer.firstElementChild as HTMLElement).focus();
        escape();
        expect(heard).toHaveBeenCalled();
        expect(launcher.open).toBe(true);
    });
});
