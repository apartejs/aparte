/**
 * What the chat draws for each prop and snippet, and what it leaves alone.
 *
 * The same assertions as in the other wrappers' suites, so that a divergence in one of them fails.
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, cleanup } from '@testing-library/svelte';
import { tick } from 'svelte';
import { registerAllComponents, resolveConfig, aparteGlobalConfig, AparteConfig, type AparteChatImperativeApi, type AparteMessage } from '@aparte/core';
import AparteChat from '../../runes/AparteChat.svelte';
import ComposerHost from './ComposerHost.svelte';
import SnippetsHost from './SnippetsHost.svelte';

registerAllComponents();
afterEach(cleanup);

const two: AparteMessage[] = [
    { id: '1', role: 'user', content: 'Hello', timestamp: 1 },
    { id: '2', role: 'assistant', content: 'Hi there!', timestamp: 2 },
];
const root = (container: Element): HTMLElement => container.querySelector<HTMLElement>('[data-aparte-chat]')!;

describe('the messages', () => {
    it('are a bubble each, in order', () => {
        const { container } = render(AparteChat, { messages: two });
        expect([...container.querySelectorAll('aparte-chat-bubble')].map((b) => b.getAttribute('message-id'))).toEqual(['1', '2']);
    });

    it('an empty one of the assistant, with no status, is a reply on its way', () => {
        const { container } = render(AparteChat, { messages: [{ id: 'a1', role: 'assistant', content: '', timestamp: 0 }] });
        expect(container.querySelector('aparte-chat-bubble[message-id="a1"]')!.getAttribute('streaming')).toBe('');
    });

    it('are drawn again by the `bubble` snippet when their content changes: a reply being written', async () => {
        const { container, rerender } = render(SnippetsHost, { messages: [{ id: '1', role: 'assistant', content: 'Hel', timestamp: 0 }] });
        expect(container.querySelector('.my-bubble')?.textContent).toBe('Hel');
        await rerender({ messages: [{ id: '1', role: 'assistant', content: 'Hello world', timestamp: 0 }] });
        expect(container.querySelector('.my-bubble')?.textContent).toBe('Hello world');
    });
});

describe('the root element', () => {
    it('takes `class` and `style` beside its own', () => {
        const host = root(render(AparteChat, { class: 'flex-1 min-h-0', style: 'min-height: 0px' }).container);
        expect([...host.classList]).toEqual(expect.arrayContaining(['aparte-chat-container', 'flex-1', 'min-h-0']));
        expect(host.style.minHeight).toBe('0px');
    });

    it('is centred by `centerWhenEmpty`, and empty until the first message', async () => {
        const { container, rerender } = render(AparteChat, { messages: [], centerWhenEmpty: true });
        expect(root(container).classList.contains('aparte-chat-container--auto-center')).toBe(true);
        expect(root(container).getAttribute('data-aparte-empty')).toBe('');
        await rerender({ messages: two });
        expect(root(container).getAttribute('data-aparte-empty')).toBeNull();
    });

    it('is neither without it', () => {
        const host = root(render(AparteChat).container);
        expect(host.classList.contains('aparte-chat-container--auto-center')).toBe(false);
        expect(host.getAttribute('data-aparte-empty')).toBeNull();
    });

    it('carries `overlay-composer` for `overlayComposer`, which is off by default', () => {
        expect(root(render(AparteChat, { overlayComposer: true }).container).hasAttribute('overlay-composer')).toBe(true);
        cleanup();
        expect(root(render(AparteChat).container).hasAttribute('overlay-composer')).toBe(false);
    });

    it('gives the elements inside the chat\'s own config, or the global one', async () => {
        const config = new AparteConfig();
        const own = render(AparteChat, { config });
        await tick();
        expect(resolveConfig(own.container.querySelector('aparte-composer')!)).toBe(config);
        cleanup();
        const shared = render(AparteChat);
        await tick();
        expect(resolveConfig(shared.container.querySelector('aparte-composer')!)).toBe(aparteGlobalConfig);
    });
});

describe('the parts around the transcript', () => {
    it('`isTyping` shows the waiting line, in the locale\'s word', async () => {
        const { container, rerender } = render(AparteChat, { isTyping: false });
        const status = container.querySelector('aparte-chat-status')!;
        expect(status.getAttribute('visible')).toBeNull();
        await rerender({ isTyping: true });
        expect(status.getAttribute('visible')).toBe('');
        expect(status.getAttribute('text')).toBe('Typing');
    });

    it('the empty state leaves with the first message', async () => {
        const { container, rerender } = render(SnippetsHost);
        expect(container.querySelector('.welcome')).not.toBeNull();
        await rerender({ messages: two });
        expect(container.querySelector('.welcome')).toBeNull();
    });

    it('`aboveComposer` comes before the composer, and the toolbar\'s own elements are its children, in order', () => {
        const { container } = render(SnippetsHost);
        const composer = container.querySelector('aparte-composer')!;
        expect(container.querySelector('.banner')!.compareDocumentPosition(composer) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
        expect([...composer.querySelector('aparte-composer-toolbar')!.children].map((c) => c.className)).toEqual(['hint', 'model']);
    });

    it('there is no toolbar element when the snippet is not given', () => {
        expect(render(AparteChat).container.querySelector('aparte-composer-toolbar')).toBeNull();
    });

    it('the presenter of questions stands before the composer, unless `elicitation` is off', () => {
        const presenter = root(render(AparteChat).container).querySelector(':scope > aparte-elicitation')!;
        expect(presenter.nextElementSibling!.tagName.toLowerCase()).toBe('aparte-composer');
        cleanup();
        expect(render(AparteChat, { elicitation: false }).container.querySelector('aparte-elicitation')).toBeNull();
    });

    // Opt-in across core and all four wrappers: the picker is only honest when the host reads `files`.
    it('the attachments\' picker and chips are drawn for `attachments` alone', () => {
        const without = render(AparteChat).container;
        expect(without.querySelector('aparte-composer-add-attachment, aparte-composer-attachments')).toBeNull();
        cleanup();
        const { container } = render(AparteChat, { attachments: true });
        expect(container.querySelector('.aparte-composer-shell > aparte-composer-attachments')).not.toBeNull();
        expect(container.querySelector('.aparte-composer-row')!.firstElementChild!.tagName.toLowerCase()).toBe('aparte-composer-add-attachment');
    });

    it('a composer of the app\'s own takes the place of ours, whole, `attachments` or not', () => {
        const composer = render(ComposerHost, { attachments: true }).container.querySelector('aparte-composer')!;
        expect(composer.querySelector('.my-custom-composer')).not.toBeNull();
        expect(composer.querySelector('.aparte-composer-shell, aparte-composer-add-attachment')).toBeNull();
    });
});

describe('a conversation on its way', () => {
    it('`loading` draws the wait, is not empty, and disables the composer', async () => {
        const { container, rerender } = render(AparteChat, { messages: [], centerWhenEmpty: true, loading: true });
        await tick();
        const box = root(container);
        expect(box.getAttribute('data-aparte-empty')).toBeNull();
        expect(box.querySelector('aparte-chat-viewport')?.getAttribute('loading')).toBe('');
        expect(box.querySelector('.aparte-viewport-loading-status')?.textContent).toBe('Loading the conversation');
        expect(box.querySelector('aparte-composer')?.hasAttribute('disabled')).toBe(true);

        await rerender({ loading: false });
        expect(box.getAttribute('data-aparte-empty')).toBe('');
        expect(box.querySelector('aparte-chat-viewport')?.hasAttribute('loading')).toBe(false);
        expect(box.querySelector('.aparte-viewport-loading')).toBeNull();
        expect(box.querySelector('aparte-composer')?.hasAttribute('disabled')).toBe(false);
    });

    it('says the wait and the waiting line in the language the config switches to', async () => {
        const config = new AparteConfig();
        const { container } = render(AparteChat, { config, loading: true });
        await tick();
        config.setLocale({ ...config.getLocale(), loadingConversation: 'Chargement de la conversation', typing: 'Réflexion en cours' });
        await tick();
        expect(container.querySelector('.aparte-viewport-loading-status')?.textContent).toBe('Chargement de la conversation');
        expect(container.querySelector('aparte-chat-status')?.getAttribute('text')).toBe('Réflexion en cours');
    });

    it('leaves a composer the app disabled as it is once the wait ends', async () => {
        const { container, rerender } = render(AparteChat, { disabled: true, loading: true });
        await rerender({ loading: false });
        expect(container.querySelector('aparte-composer')?.hasAttribute('disabled')).toBe(true);
    });
});

describe('the imperative API', () => {
    const revoked = (): ReturnType<typeof vi.fn> => {
        // jsdom has no `URL.revokeObjectURL`, and core skips it when there is none.
        const revoke = vi.fn();
        (URL as unknown as { revokeObjectURL?: unknown }).revokeObjectURL = revoke;
        return revoke;
    };
    afterEach(() => { delete (URL as unknown as { revokeObjectURL?: unknown }).revokeObjectURL; });

    it('hands out the transcript, and scrolls it', () => {
        const { component, container } = render(AparteChat);
        const chat = component as unknown as AparteChatImperativeApi;
        expect(chat.getViewport()).toBe(container.querySelector('aparte-chat-viewport'));
        expect(() => chat.scrollToBottom()).not.toThrow();
    });

    // A method that dropped its argument passed the types: a function of none is one of an optional one.
    it.each([
        ['keeps the attachments\' addresses when told to', { revokeAttachments: false }, 0],
        ['lets them go otherwise', undefined, 1],
    ])('clearMessages() %s', async (_, options, times) => {
        const revoke = revoked();
        const { component } = render(AparteChat);
        await tick();
        const chat = component as unknown as AparteChatImperativeApi;
        chat.appendMessage({ id: 'att', role: 'user', content: 'look', timestamp: 1, attachments: [{ id: 'f1', name: 'a.png', type: 'image/png', url: 'blob:fake-url' }] });
        chat.clearMessages(options);
        expect(revoke).toHaveBeenCalledTimes(times);
    });
});
