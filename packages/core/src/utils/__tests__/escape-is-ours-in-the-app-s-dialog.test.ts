// @vitest-environment jsdom
/**
 * The chat is in a dialog of the app, whose library hears Escape in the capture phase: Radix and
 * those built on Zag on `document`, Mantine on `window`. What is open in the chat answers first,
 * and the next Escape is the dialog's.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import '../../index.js';
import type { AparteChatBubble } from '../../components/bubble/aparte-chat-bubble.js';
import type { AparteLauncher } from '../../components/launcher/aparte-launcher.js';
import { bindOptionKeys } from '../../elicitation/option-keys.js';
import { enhanceMenu } from '../menu.js';
import { showToast } from '../toast.js';

let chat: HTMLElement;
const turn = (ms = 0): Promise<void> => new Promise((r) => { setTimeout(r, ms); });
/** An Escape where the focus is. */
const escape = (more: KeyboardEventInit = {}): KeyboardEvent => {
    const key = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, composed: true, cancelable: true, ...more });
    (document.activeElement ?? document.body).dispatchEvent(key);
    return key;
};

beforeEach(() => {
    document.body.innerHTML = '<div role="dialog"><button id="elsewhere">Elsewhere</button><div data-aparte-chat></div></div>';
    chat = document.querySelector<HTMLElement>('[data-aparte-chat]')!;
});
afterEach(() => { document.body.replaceChildren(); });

/** Opens something of the chat, and says whether it is still open. */
const OPENED: Record<string, () => (() => boolean) | Promise<() => boolean>> = {
    'a menu': () => {
        chat.innerHTML = '<button>Open</button><div role="menu" hidden><button role="menuitem">A</button></div>';
        const [trigger, menu] = [chat.querySelector('button')!, chat.querySelector<HTMLElement>('[role=menu]')!];
        enhanceMenu(trigger, menu);
        trigger.click();
        menu.querySelector('button')!.focus();
        return () => !menu.hidden;
    },
    'a list': () => {
        chat.innerHTML = '<aparte-select><aparte-option value="a">A</aparte-option></aparte-select>';
        const list = chat.firstElementChild as HTMLElement;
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
    'a conversation being renamed': async () => {
        const list = document.createElement('aparte-conversation-list') as HTMLElement & { conversations: object[] };
        chat.append(list);
        list.conversations = [{ id: 'c', title: 'First', createdAt: 1, updatedAt: 1 }];
        await turn();
        (list as unknown as { _startRename(row: Element, conv: object): void })._startRename(list.querySelector('[data-conv-id]')!, list.conversations[0]!);
        await turn();
        list.querySelector<HTMLInputElement>('[data-rename-id]')!.focus();
        return () => list.querySelector('[data-rename-id]') !== null;
    },
    'an approval': () => {
        chat.innerHTML = '<div><button class="aparte-approval-option aparte-approval-option--deny">Reject</button></div>';
        const panel = chat.firstElementChild as HTMLElement;
        panel.querySelector('button')!.addEventListener('click', () => { panel.replaceChildren(); });
        bindOptionKeys(panel);
        panel.querySelector('button')!.focus();
        return () => panel.childElementCount > 0;
    },
    'the launcher': () => {
        const launcher = document.createElement('aparte-launcher') as AparteLauncher;
        launcher.innerHTML = '<button id="inside">x</button>';
        chat.append(launcher);
        launcher.open = true;
        document.getElementById('inside')!.focus();
        return () => launcher.open;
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
        const open = await OPENED['a menu']!();
        await turn();
        escape({ isComposing: true });
        expect(open()).toBe(true);
    });
});

describe('what the app has in a menu of ours', () => {
    const search = (): { menu: HTMLElement; cleared: ReturnType<typeof vi.fn> } => {
        chat.innerHTML = '<button>Open</button><div role="menu" hidden><input role="combobox" aria-expanded="true"></div>';
        const [trigger, menu] = [chat.querySelector('button')!, chat.querySelector<HTMLElement>('[role=menu]')!];
        enhanceMenu(trigger, menu);
        const cleared = vi.fn((e: Event) => e.stopPropagation());
        menu.querySelector('input')!.addEventListener('keydown', cleared);
        trigger.click();
        menu.querySelector('input')!.focus();
        return { menu, cleared };
    };
    it.each([['in a dialog of the app', true], ['on a page without one', false]])('keeps the key while it is open: %s', (_where, dialog) => {
        if (!dialog) document.querySelector('[role=dialog]')!.removeAttribute('role');
        const { menu, cleared } = search();
        escape();
        expect(cleared).toHaveBeenCalled();
        expect(menu.hidden).toBe(false);
    });
});
