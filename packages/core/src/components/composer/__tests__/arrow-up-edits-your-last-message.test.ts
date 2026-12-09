// @vitest-environment jsdom
/**
 * ↑ in an empty composer opens your last message for editing, where editing is on — what Slack
 * does, and what ChatGPT is reported to do. It follows the `edit` bubble action: a chat that
 * never turned editing on gets nothing new, and `edit-last-key="off"` turns the key off.
 */
import { describe, it, expect, afterEach } from 'vitest';
import '../aparte-composer.js';
import '../aparte-composer-input.js';
import '../../viewport/aparte-chat-viewport.js';
import '../../bubble/aparte-chat-bubble.js';
import '../../chat/aparte-chat.js';
import { aparteGlobalConfig } from '../../../config/index.js';
import type { AparteMessage } from '../../../types/index.js';
import type { AparteComposer } from '../aparte-composer.js';

interface Viewport extends HTMLElement { setMessages(m: AparteMessage[]): void }

const said = (id: string, content: string, extra: Partial<AparteMessage> = {}): AparteMessage =>
    ({ id, role: 'user', content, timestamp: 1, ...extra });
const answered = (id: string, content: string): AparteMessage => ({ id, role: 'assistant', content, timestamp: 1 });
const CONVERSATION = [said('u1', 'First question'), answered('a1', 'First answer'), said('u2', 'Second question'), answered('a2', 'Second answer')];

function mount(messages: AparteMessage[] = CONVERSATION): { chat: HTMLElement; composer: AparteComposer; editor: HTMLElement } {
    const chat = document.createElement('div');
    chat.setAttribute('data-aparte-chat', '');
    chat.id = 'chat-a';
    chat.innerHTML = '<aparte-chat-viewport></aparte-chat-viewport><aparte-composer><aparte-composer-input></aparte-composer-input></aparte-composer>';
    document.body.appendChild(chat);
    (chat.querySelector('aparte-chat-viewport') as Viewport).setMessages(messages);
    const composer = chat.querySelector('aparte-composer') as AparteComposer;
    return { chat, composer, editor: composer.querySelector('.aparte-ci-editor') as HTMLElement };
}

const press = (target: HTMLElement, init: KeyboardEventInit = {}): KeyboardEvent => {
    const event = new KeyboardEvent('keydown', { key: 'ArrowUp', bubbles: true, cancelable: true, ...init });
    target.dispatchEvent(event);
    return event;
};
const editing = (root: ParentNode): string[] =>
    [...root.querySelectorAll('aparte-chat-bubble')].filter((b) => b.querySelector('.aparte-message[data-editing]')).map((b) => b.getAttribute('message-id') ?? '');

afterEach(() => {
    window.dispatchEvent(new CustomEvent('aparte-message-aborted', { detail: {} }));
    document.body.innerHTML = '';
    aparteGlobalConfig.reset();
});

describe('ArrowUp in an empty composer', () => {
    it('opens your last message for editing where editing is on, and takes the key', () => {
        aparteGlobalConfig.setBubbleActions({ edit: true });
        const { chat, editor } = mount();
        const event = press(editor);
        expect(editing(chat)).toEqual(['u2']);
        expect(event.defaultPrevented).toBe(true);
        expect(document.activeElement?.closest('aparte-chat-bubble')?.getAttribute('message-id')).toBe('u2');
    });

    it('works the same under <aparte-chat>', async () => {
        aparteGlobalConfig.setBubbleActions({ edit: true });
        const chat = document.createElement('aparte-chat');
        document.body.appendChild(chat);
        await Promise.resolve();
        (chat.querySelector('aparte-chat-viewport') as Viewport).setMessages(CONVERSATION);
        press(chat.querySelector('aparte-composer .aparte-ci-editor') as HTMLElement);
        expect(editing(chat)).toEqual(['u2']);
    });

    it('skips a message another person wrote', () => {
        aparteGlobalConfig.setBubbleActions({ edit: true });
        const { chat, editor } = mount([...CONVERSATION, said('u3', 'Hi from Marie', { author: { name: 'Marie', type: 'human' } })]);
        press(editor);
        expect(editing(chat)).toEqual(['u2']);
    });

    it('gives the field back when the edit is cancelled', () => {
        aparteGlobalConfig.setBubbleActions({ edit: true });
        const { editor } = mount();
        editor.focus();
        press(editor);
        const bubbleEditor = document.activeElement as HTMLElement;
        bubbleEditor.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
        expect(document.activeElement).toBe(editor);
    });
});

describe('ArrowUp leaves the key alone', () => {
    it('where editing is off, the default', () => {
        const { chat, editor } = mount();
        expect(press(editor).defaultPrevented).toBe(false);
        expect(editing(chat)).toEqual([]);
    });

    it('when the draft holds text', () => {
        aparteGlobalConfig.setBubbleActions({ edit: true });
        const { chat, composer, editor } = mount();
        composer.querySelector<HTMLElement & { setValue(v: string): void }>('aparte-composer-input')!.setValue('draft');
        expect(press(editor).defaultPrevented).toBe(false);
        expect(editing(chat)).toEqual([]);
    });

    it('while a word is being composed (IME)', () => {
        aparteGlobalConfig.setBubbleActions({ edit: true });
        const { chat, editor } = mount();
        press(editor, { isComposing: true });
        expect(editing(chat)).toEqual([]);
    });

    it('with a modifier, which extends a selection or moves by paragraph', () => {
        aparteGlobalConfig.setBubbleActions({ edit: true });
        const { chat, editor } = mount();
        press(editor, { shiftKey: true });
        press(editor, { altKey: true });
        press(editor, { ctrlKey: true });
        press(editor, { metaKey: true });
        expect(editing(chat)).toEqual([]);
    });

    it('when something inside took it first (a menu moving its highlight)', () => {
        aparteGlobalConfig.setBubbleActions({ edit: true });
        const { chat, editor } = mount();
        editor.addEventListener('keydown', (e) => e.preventDefault(), { capture: true });
        press(editor);
        expect(editing(chat)).toEqual([]);
    });

    it('while a reply is being written', () => {
        aparteGlobalConfig.setBubbleActions({ edit: true });
        const { chat, editor } = mount();
        window.dispatchEvent(new CustomEvent('aparte-message-start', { detail: { targetId: 'chat-a', messageId: 'r' } }));
        expect(press(editor).defaultPrevented).toBe(false);
        expect(editing(chat)).toEqual([]);
    });

    it('with edit-last-key="off"', () => {
        aparteGlobalConfig.setBubbleActions({ edit: true });
        const { chat, composer, editor } = mount();
        composer.setAttribute('edit-last-key', 'off');
        expect(press(editor).defaultPrevented).toBe(false);
        expect(editing(chat)).toEqual([]);
    });

    it('with edit-last-key="off" on <aparte-chat>, which forwards it to its composer', async () => {
        aparteGlobalConfig.setBubbleActions({ edit: true });
        const chat = document.createElement('aparte-chat');
        chat.setAttribute('edit-last-key', 'off');
        document.body.appendChild(chat);
        await Promise.resolve();
        (chat.querySelector('aparte-chat-viewport') as Viewport).setMessages(CONVERSATION);
        expect(chat.querySelector('aparte-composer')!.getAttribute('edit-last-key')).toBe('off');
        press(chat.querySelector('aparte-composer .aparte-ci-editor') as HTMLElement);
        expect(editing(chat)).toEqual([]);
        chat.removeAttribute('edit-last-key');
        expect(chat.querySelector('aparte-composer')!.hasAttribute('edit-last-key')).toBe(false);
    });

    it('when there is no message of yours', () => {
        aparteGlobalConfig.setBubbleActions({ edit: true });
        const { editor } = mount([answered('a0', 'Hello, how can I help?')]);
        expect(press(editor).defaultPrevented).toBe(false);
    });
});

describe('AparteChatBubble.startEdit()', () => {
    it('opens the editor where the edit action is on, and says whether it did', () => {
        const { chat } = mount();
        const bubble = chat.querySelector('aparte-chat-bubble[message-id="u2"]') as HTMLElement & { startEdit(): boolean };
        expect(bubble.startEdit()).toBe(false);
        aparteGlobalConfig.setBubbleActions({ edit: true });
        expect(bubble.startEdit()).toBe(true);
        expect(editing(chat)).toEqual(['u2']);
    });
});
