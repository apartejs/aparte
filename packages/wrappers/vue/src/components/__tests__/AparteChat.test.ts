import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { mount } from '@vue/test-utils';
import AparteChat from '../AparteChat.vue';
import { registerAllComponents, resolveConfig, aparteGlobalConfig, AparteConfig } from '@aparte/core';
import type { AparteMessage } from '@aparte/core';
import { AparteConversationManager } from '@aparte/core';
import type { AparteConversation, AparteStorageAdapter } from '@aparte/core';

/**
 * The smallest thing the conversation lifecycle needs: somewhere to put a
 * conversation. Without a manager on the resolved config the controller runs in
 * degraded mode — the optimistic user bubble still appears and NOTHING is created —
 * so `conversationCreated` can only be asserted with one registered.
 */
async function memoryManager(): Promise<AparteConversationManager> {
    const store = new Map<string, AparteConversation>();
    const adapter: AparteStorageAdapter = {
        async loadAll() { return [...store.values()]; },
        async save(c) { store.set(c.id, c); },
        async delete(id) { store.delete(id); },
    };
    const manager = new AparteConversationManager(adapter);
    await manager.init();
    return manager;
}

// Ensure all backend components are registered
registerAllComponents();

// Mock scrollToBottom on HTMLElement since it's a custom element method
if (typeof window !== 'undefined' && typeof HTMLElement !== 'undefined' && !Object.prototype.hasOwnProperty.call(HTMLElement.prototype, 'scrollToBottom')) {
    Object.defineProperty(HTMLElement.prototype, 'scrollToBottom', {
        value: vi.fn(),
        writable: true,
        configurable: true
    });
}

/**
 * jsdom implements no `URL.revokeObjectURL`, and core's revoker is written to skip
 * when there is none — so the attachment tests have to install one, and take it back
 * out afterwards rather than leave the page half-implemented for the next test.
 */
function stubRevokeObjectURL() {
    const revoke = vi.fn();
    (URL as unknown as { revokeObjectURL?: (u: string) => void }).revokeObjectURL = revoke;
    return revoke;
}
afterEach(() => { delete (URL as unknown as { revokeObjectURL?: (u: string) => void }).revokeObjectURL; });

describe('AparteChat.vue in controlled mode', () => {
    it('ignores a stale echo of its own list: an older emit coming back does not undo a newer one', async () => {
        // See the React twin: a parent that lands late hands back an EARLIER emit.
        const emitted: AparteMessage[][] = [];
        const initial: AparteMessage[] = [{ id: 'u1', role: 'user', content: 'v0', timestamp: 1 }];
        const wrapper = mount(AparteChat, { props: { messages: initial, onMessagesChange: (m: AparteMessage[]) => { emitted.push(m); } } });
        const api = wrapper.vm as unknown as { updateMessage: (id: string, u: Partial<AparteMessage>) => void; getMessages: () => AparteMessage[] };
        await new Promise((r) => setTimeout(r, 0));
        api.updateMessage('u1', { content: 'v1' });
        api.updateMessage('u1', { content: 'v2' });
        expect(emitted).toHaveLength(2);

        await wrapper.setProps({ messages: emitted[0]! });
        expect(api.getMessages()[0]!.content).toBe('v2');

        const own: AparteMessage[] = [{ id: 'p1', role: 'user', content: 'from the parent', timestamp: 2 }];
        await wrapper.setProps({ messages: own });
        expect(api.getMessages().map((m) => m.id)).toEqual(['p1']);
        wrapper.unmount();
    });

    it('applies a list the parent restores, even one the chat reported earlier (a reopened conversation)', async () => {
        const emitted: AparteMessage[][] = [];
        const initial: AparteMessage[] = [{ id: 'u1', role: 'user', content: 'v0', timestamp: 1 }];
        const wrapper = mount(AparteChat, { props: { messages: initial, onMessagesChange: (m: AparteMessage[]) => { emitted.push(m); } } });
        const api = wrapper.vm as unknown as { updateMessage: (id: string, u: Partial<AparteMessage>) => void; getMessages: () => AparteMessage[] };
        await new Promise((r) => setTimeout(r, 0));
        api.updateMessage('u1', { content: 'v1' });
        const saved = emitted[0]!;
        await wrapper.setProps({ messages: saved });
        await wrapper.setProps({ messages: [] });
        expect(api.getMessages()).toEqual([]);
        await wrapper.setProps({ messages: saved });
        expect(api.getMessages().map((m) => m.content)).toEqual(['v1']);
        wrapper.unmount();
    });
});

describe('AparteChat.vue', () => {
    const mockMessages: AparteMessage[] = [
        { id: '1', role: 'user', content: 'Hello', timestamp: Date.now() },
        { id: '2', role: 'assistant', content: 'Hi there!', timestamp: Date.now() + 1000 }
    ];

    beforeEach(() => {
        vi.clearAllMocks();
    });

    it('renders correctly with messages', async () => {
        const wrapper = mount(AparteChat, {
            props: {
                messages: mockMessages
            }
        });

        // Wait for the OBSERVATION, not for 50ms. What this test wants is "the
        // elements are there"; asserting that inside `waitFor` says so directly and
        // cannot go red because a CI runner was busy.
        await vi.waitFor(() => {
            expect(wrapper.find('aparte-chat-viewport').exists()).toBe(true);
            expect(wrapper.find('aparte-chat-status').exists()).toBe(true);
        });

        // Find bubbles using vanilla querySelector as backup
        const bubbles = wrapper.element.querySelectorAll('aparte-chat-bubble');
        expect(bubbles.length).toBe(2);
        expect(bubbles[0].getAttribute('message-id')).toBe('1');
        expect(bubbles[1].getAttribute('message-id')).toBe('2');
    });

    it('exposes getViewport() (cross-wrapper accessor)', async () => {
        const wrapper = mount(AparteChat, { props: { messages: [] } });
        await new Promise(resolve => setTimeout(resolve, 0));
        const vm = wrapper.vm as unknown as { getViewport(): HTMLElement | null };
        const viewport = vm.getViewport();
        expect(viewport).not.toBeNull();
        expect(viewport!.tagName.toLowerCase()).toBe('aparte-chat-viewport');
    });

    it('adds --auto-center + data-aparte-empty only while centerWhenEmpty and empty', async () => {
        const wrapper = mount(AparteChat, { props: { messages: [], centerWhenEmpty: true } });
        const box = wrapper.element as HTMLElement;
        expect(box.classList.contains('aparte-chat-container--auto-center')).toBe(true);
        expect(box.getAttribute('data-aparte-empty')).toBe('');
        await wrapper.setProps({ messages: mockMessages });
        expect(box.getAttribute('data-aparte-empty')).toBeNull();
    });

    it('overlayComposer puts overlay-composer on the shell; off by default', () => {
        const on = mount(AparteChat, { props: { messages: [], overlayComposer: true } });
        expect((on.element as HTMLElement).hasAttribute('overlay-composer')).toBe(true);
        const off = mount(AparteChat, { props: { messages: [] } });
        expect((off.element as HTMLElement).hasAttribute('overlay-composer')).toBe(false);
    });

    it('never opts in when centerWhenEmpty is off (default)', () => {
        const wrapper = mount(AparteChat, { props: { messages: [] } });
        const box = wrapper.element as HTMLElement;
        expect(box.classList.contains('aparte-chat-container--auto-center')).toBe(false);
        expect(box.getAttribute('data-aparte-empty')).toBeNull();
    });

    it('updates when isTyping prop changes', async () => {
        const wrapper = mount(AparteChat, {
            props: {
                messages: [],
                isTyping: false
            }
        });

        const status = wrapper.find('aparte-chat-status');
        expect(status.attributes('visible')).toBeFalsy();

        await wrapper.setProps({ isTyping: true });
        expect(status.attributes('visible')).toBe('');
        // The word comes from the locale (it was 'Assistant is thinking...' in every language).
        expect(status.attributes('text')).toBe('Typing');
    });

    it('emits typingChange when the host toggles the typing indicator (parity with React onTypingChange)', async () => {
        const wrapper = mount(AparteChat, {
            props: { messages: [{ id: '1', role: 'assistant', content: '', timestamp: 0 }], isTyping: true },
        });
        await new Promise(resolve => setTimeout(resolve, 0));
        // updateLastMessage(..., { append: true }) makes the host flip typing off.
        wrapper.vm.updateLastMessage('token', { append: true });
        expect(wrapper.emitted('typingChange')).toBeTruthy();
        expect(wrapper.emitted('typingChange')!.at(-1)![0]).toBe(false);
    });

    it('emits messageSent when the composer dispatches aparte-send', async () => {
        const wrapper = mount(AparteChat, {
            props: {
                messages: []
            }
        });

        const composer = wrapper.element.querySelector('aparte-composer')!;
        const detail = { content: 'New message', timestamp: Date.now() };
        const event = new CustomEvent('aparte-send', { detail, bubbles: true, composed: true });

        composer.dispatchEvent(event);
        await new Promise(resolve => setTimeout(resolve, 0));

        // Once, with the detail and then the event.
        expect(wrapper.emitted('messageSent')).toEqual([[detail, event]]);
    });

    it('emits action for a bubbling aparte-action DOM event', async () => {
        const wrapper = mount(AparteChat, { props: { messages: mockMessages } });
        await new Promise(resolve => setTimeout(resolve, 0));

        // A custom bubble action (registerBubbleAction) dispatches aparte-action, which
        // bubbles to the root — the wrapper re-emits it typed.
        const bubble = wrapper.element.querySelector('aparte-chat-bubble')!;
        bubble.dispatchEvent(new CustomEvent('aparte-action', {
            detail: { actionId: 'share', messageId: '1', role: 'user' },
            bubbles: true, composed: true,
        }));
        await new Promise(resolve => setTimeout(resolve, 0));

        expect(wrapper.emitted('action')).toBeTruthy();
        expect((wrapper.emitted('action')![0][0] as any).actionId).toBe('share');
    });

    it('renders custom composer slot content in place of the default shell', () => {
        const wrapper = mount(AparteChat, {
            props: { messages: [] },
            slots: { composer: '<div class="my-custom-composer">custom</div>' }
        });

        const composer = wrapper.element.querySelector('aparte-composer')!;
        expect(composer.querySelector('.my-custom-composer')).not.toBeNull();
        expect(composer.querySelector('.aparte-composer-shell')).toBeNull();
    });

    // Parity across the four wrappers: an empty assistant message with NO status is
    // a reply on its way (core's `isAwaitingReply`), so the bubble renders in-flight.
    it('marks an empty assistant message (no status) as awaiting a reply', () => {
        const wrapper = mount(AparteChat, {
            props: { messages: [{ id: 'a1', role: 'assistant', content: '', timestamp: 0 }] },
        });
        const bubble = wrapper.element.querySelector('aparte-chat-bubble[message-id="a1"]')!;
        expect(bubble.getAttribute('streaming')).toBe('');
    });

    // Attachments are opt-in across core and all four wrappers: the picker is only
    // honest when the host consumes `detail.files` (an AparteClient does; a
    // hand-rolled loop must). Same three assertions in every wrapper's suite so a
    // divergence in one of them fails the gate.
    it('mounts no attachment primitives by default', () => {
        const wrapper = mount(AparteChat, { props: { messages: [] } });
        expect(wrapper.element.querySelector('aparte-composer-add-attachment')).toBeNull();
        expect(wrapper.element.querySelector('aparte-composer-attachments')).toBeNull();
    });

    // Parity with core's <aparte-chat>, whose default composition ships the presenter.
    it('renders the elicitation presenter inside the host by default, before the composer', () => {
        const wrapper = mount(AparteChat, { props: { messages: [] } });
        const host = wrapper.element as HTMLElement;
        const presenter = host.querySelector(':scope > aparte-elicitation');
        expect(presenter).not.toBeNull();
        expect(presenter!.nextElementSibling!.tagName.toLowerCase()).toBe('aparte-composer');
    });

    it('omits the presenter with :elicitation="false"', () => {
        const wrapper = mount(AparteChat, { props: { messages: [], elicitation: false } });
        expect(wrapper.element.querySelector('aparte-elicitation')).toBeNull();
    });

    // Vue's attribute fallthrough on a single-root component — stated in the docs, so pinned.
    it('lets class and style fall through to the root element', () => {
        const wrapper = mount(AparteChat, { props: { messages: [] }, attrs: { class: 'flex-1 min-h-0', style: 'min-height: 0px' } });
        const host = wrapper.element as HTMLElement;
        expect(host.hasAttribute('data-aparte-chat')).toBe(true);
        expect(host.classList.contains('aparte-chat-container')).toBe(true);
        expect(host.classList.contains('flex-1')).toBe(true);
        expect(host.style.minHeight).toBe('0px');
    });

    it('mounts the picker and the chips strip with attachments', () => {
        const wrapper = mount(AparteChat, { props: { messages: [], attachments: true } });
        const root = wrapper.element as HTMLElement;
        expect(root.querySelector('.aparte-composer-shell > aparte-composer-attachments')).not.toBeNull();
        const row = root.querySelector('.aparte-composer-row')!;
        expect(row.firstElementChild!.tagName.toLowerCase()).toBe('aparte-composer-add-attachment');
    });

    it('leaves a custom composer alone even with attachments', () => {
        const wrapper = mount(AparteChat, {
            props: { messages: [], attachments: true },
            slots: { composer: '<div class="my-custom-composer">custom</div>' },
        });
        expect(wrapper.element.querySelector('.my-custom-composer')).not.toBeNull();
        expect(wrapper.element.querySelector('aparte-composer-add-attachment')).toBeNull();
    });

    it('renders a custom bubble via the `bubble` scoped slot in place of the native one', () => {
        const wrapper = mount(AparteChat, {
            props: { messages: [
                { id: '1', role: 'user', content: 'Hi', timestamp: 0 },
                { id: '2', role: 'assistant', content: 'Yo', timestamp: 1 },
            ] },
            slots: { bubble: `<template #bubble="{ message }"><div class="my-bubble" :data-id="message.id">{{ message.content }}</div></template>` },
        });
        const root = wrapper.element as HTMLElement;
        expect(root.querySelectorAll('aparte-chat-bubble').length).toBe(0);
        const custom = root.querySelectorAll('.my-bubble');
        expect(custom.length).toBe(2);
        expect(custom[0].getAttribute('data-id')).toBe('1');
        expect(custom[0].textContent).toBe('Hi');
    });

    it('re-renders the custom bubble when message content changes (streaming channel)', async () => {
        const wrapper = mount(AparteChat, {
            props: { messages: [{ id: '1', role: 'assistant', content: 'Hel', timestamp: 0 }] },
            slots: { bubble: `<template #bubble="{ message }"><div class="my-bubble">{{ message.content }}</div></template>` },
        });
        expect(wrapper.element.querySelector('.my-bubble')?.textContent).toBe('Hel');
        await wrapper.setProps({ messages: [{ id: '1', role: 'assistant', content: 'Hello world', timestamp: 0 }] });
        expect(wrapper.element.querySelector('.my-bubble')?.textContent).toBe('Hello world');
    });

    it('projects above-composer and the toolbar into the default shell', () => {
        const wrapper = mount(AparteChat, {
            props: { messages: [] },
            slots: {
                'above-composer': '<div class="above-banner">banner</div>',
                toolbar: '<span class="mode">mode</span><span class="model" style="margin-inline-start:auto">model</span>',
            },
        });

        const root = wrapper.element as HTMLElement;
        const banner = root.querySelector('.above-banner')!;
        const composer = root.querySelector('aparte-composer')!;
        expect(banner).not.toBeNull();
        // above-composer renders before the composer element.
        expect(banner.compareDocumentPosition(composer) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();

        // Core's element holds the row, and the DOM order IS the placement -- the
        // wrapper contributes no left/center/right of its own.
        const toolbar = composer.querySelector('aparte-composer-toolbar')!;
        expect(toolbar).not.toBeNull();
        expect([...toolbar.children].map((c) => c.className)).toEqual(['mode', 'model']);
    });

    it('projects empty-state while there are no messages, and drops it on the first', async () => {
        // Every example fills this slot and NOTHING proved it — not one unit test in
        // any of the four wrappers, and no browser assertion either. Its contract is two
        // halves ("Replaced by the message list on the first message") and the second is
        // the one that silently rots: a welcome block still showing under a live
        // conversation is the visible bug.
        const wrapper = mount(AparteChat, {
            props: { messages: [] },
            slots: { 'empty-state': '<div class="welcome-block">welcome</div>' },
        });
        expect((wrapper.element as HTMLElement).querySelector('.welcome-block')).not.toBeNull();

        await wrapper.setProps({ messages: [{ id: '1', role: 'user', content: 'hi', timestamp: 0 }] });
        expect((wrapper.element as HTMLElement).querySelector('.welcome-block')).toBeNull();
    });

    it('renders no toolbar element at all when the slot is unused', () => {
        const wrapper = mount(AparteChat, { props: { messages: [] } });
        const composer = (wrapper.element as HTMLElement).querySelector('aparte-composer')!;
        expect(composer.querySelector('aparte-composer-toolbar')).toBeNull();
    });

    it('omits the footer row entirely when no footer slot is provided', () => {
        const wrapper = mount(AparteChat, { props: { messages: [] } });
        const composer = wrapper.element.querySelector('aparte-composer')!;
        expect(composer.querySelector('.aparte-composer-footer')).toBeNull();
    });

    it('applies placeholder and disabled as attributes on the composer (getter-only core props)', async () => {
        const wrapper = mount(AparteChat, { props: { messages: [], placeholder: 'Ask aparté…', disabled: true } });
        const composer = wrapper.element.querySelector('aparte-composer')!;
        // `.attr` binding must land on the attribute the getter reads — a plain
        // property-set would throw on the getter-only accessor and never apply.
        expect(composer.getAttribute('placeholder')).toBe('Ask aparté…');
        expect(composer.hasAttribute('disabled')).toBe(true);
        await wrapper.setProps({ disabled: false });
        expect(composer.hasAttribute('disabled')).toBe(false);
    });

    it('exposes scrollToBottom method', () => {
        const wrapper = mount(AparteChat, {
            props: {
                messages: []
            }
        });

        expect(wrapper.vm.scrollToBottom).toBeDefined();
        wrapper.vm.scrollToBottom();
    });

    // `clearMessages(options)` — the bridge used to be zero-arity, so the caller's
    // explicit "don't revoke" arrived as `undefined` and the viewport revoked anyway:
    // every attachment still on screen came back broken. TypeScript cannot see it (a
    // 0-arg function is assignable to a 1-optional-arg signature), so only a run can.
    it('forwards clearMessages options — `revokeAttachments: false` keeps the object URLs', async () => {
        const revoke = stubRevokeObjectURL();
        const wrapper = mount(AparteChat, { props: { messages: [] } });
        await new Promise(resolve => setTimeout(resolve, 0));

        wrapper.vm.appendMessage({
            id: 'att-1', role: 'user', content: 'look', timestamp: 1,
            attachments: [{ id: 'f1', name: 'a.png', type: 'image/png', url: 'blob:fake-url' }],
        });
        wrapper.vm.clearMessages({ revokeAttachments: false });

        expect(revoke).not.toHaveBeenCalled();
    });

    it('clearMessages() with no options still revokes (the documented default)', async () => {
        const revoke = stubRevokeObjectURL();
        const wrapper = mount(AparteChat, { props: { messages: [] } });
        await new Promise(resolve => setTimeout(resolve, 0));

        wrapper.vm.appendMessage({
            id: 'att-2', role: 'user', content: 'look', timestamp: 1,
            attachments: [{ id: 'f2', name: 'b.png', type: 'image/png', url: 'blob:fake-url-2' }],
        });
        wrapper.vm.clearMessages();

        expect(revoke).toHaveBeenCalledWith('blob:fake-url-2');
    });

    it('forwards a per-instance config so components inside resolve it', async () => {
        const cfg = new AparteConfig();
        const wrapper = mount(AparteChat, { props: { messages: [], config: cfg } });
        await new Promise(resolve => setTimeout(resolve, 0));
        expect(resolveConfig(wrapper.element as HTMLElement)).toBe(cfg);
    });

    it('resolves `aparteGlobalConfig` when no config prop is passed', async () => {
        const wrapper = mount(AparteChat, { props: { messages: [] } });
        await new Promise(resolve => setTimeout(resolve, 0));
        expect(resolveConfig(wrapper.element as HTMLElement)).toBe(aparteGlobalConfig);
    });

    it('derives an SSR-stable host id from useId (not a random UUID)', async () => {
        const wrapper = mount(AparteChat, { props: { messages: [] } });
        await new Promise(resolve => setTimeout(resolve, 0));
        const host = wrapper.element as HTMLElement;
        expect(host.id).toMatch(/^aparte-chat-/);
        // Regression guard: crypto.randomUUID() at setup caused hydration mismatch (#9).
        expect(host.id).not.toMatch(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i);
    });

    // ── The three callbacks nothing asserted ─────────────────────────────
    //
    // `messageAppended` and `conversationCreated` were asserted by no test on any of
    // the four wrappers, and `messagesChange` only inside one Angular streaming
    // scenario. The parity guard proves each is declared and dispatched; only a test
    // proves the payload that arrives is the one the JSDoc promises.

    it('emits messageAppended with the appended message, and not messagesChange', async () => {
        const wrapper = mount(AparteChat, { props: { messages: [] } });
        await new Promise(resolve => setTimeout(resolve, 0));

        wrapper.vm.appendMessage({ id: 'u1', role: 'user', content: 'hello', timestamp: 1 });

        expect(wrapper.emitted('messageAppended')).toHaveLength(1);
        expect(wrapper.emitted('messageAppended')![0][0]).toMatchObject({ id: 'u1', content: 'hello' });
        // The silence is the contract: echoing the local list back on an append would
        // overwrite a `v-model:messages` parent's authoritative one and drop the
        // message it pushed in the same tick.
        expect(wrapper.emitted('messagesChange')).toBeUndefined();
    });

    it('emits messagesChange (and update:messages) with the whole path on an update', async () => {
        const wrapper = mount(AparteChat, { props: { messages: [] } });
        await new Promise(resolve => setTimeout(resolve, 0));

        wrapper.vm.appendMessage({ id: 'u1', role: 'user', content: 'draft', timestamp: 1 });
        wrapper.vm.updateMessage('u1', { content: 'edited' });

        const emitted = wrapper.emitted('messagesChange');
        expect(emitted).toHaveLength(1);
        expect((emitted![0][0] as AparteMessage[]).map(m => m.id)).toEqual(['u1']);
        expect((emitted![0][0] as AparteMessage[])[0]!.content).toBe('edited');
        // Same payload on the v-model channel — that is what makes `v-model:messages` work.
        expect(wrapper.emitted('update:messages')).toHaveLength(1);
    });

    it('emits conversationCreated on the first send once a manager is registered', async () => {
        const cfg = new AparteConfig();
        cfg.setConversationManager(await memoryManager());
        const wrapper = mount(AparteChat, { props: { messages: [], config: cfg } });
        await new Promise(resolve => setTimeout(resolve, 0));

        wrapper.element.querySelector('aparte-composer')!.dispatchEvent(
            new CustomEvent('aparte-send', {
                detail: { content: 'first message' },
                bubbles: true, composed: true,
            }),
        );

        // Creation is async (the adapter is): wait for the event, not for a delay.
        await vi.waitFor(() => expect(wrapper.emitted('conversationCreated')).toHaveLength(1));
        expect(typeof wrapper.emitted('conversationCreated')![0][0]).toBe('string');
    });
});

describe('AparteChat while a conversation is on its way', () => {
    it('draws the wait, is not empty, and disables the composer while `loading`', async () => {
        const wrapper = mount(AparteChat, { props: { messages: [], centerWhenEmpty: true, loading: true } });
        const box = wrapper.element as HTMLElement;
        expect(box.getAttribute('data-aparte-empty')).toBeNull();
        expect(box.querySelector('aparte-chat-viewport')?.getAttribute('loading')).toBe('');
        expect(box.querySelector('.aparte-viewport-loading')).not.toBeNull();
        expect(box.querySelector('.aparte-viewport-loading-status')?.textContent).toBe('Loading the conversation');
        expect(box.querySelector('aparte-composer')?.hasAttribute('disabled')).toBe(true);

        await wrapper.setProps({ loading: false });
        expect(box.getAttribute('data-aparte-empty')).toBe('');
        expect(box.querySelector('aparte-chat-viewport')?.hasAttribute('loading')).toBe(false);
        expect(box.querySelector('.aparte-viewport-loading')).toBeNull();
        expect(box.querySelector('aparte-composer')?.hasAttribute('disabled')).toBe(false);
    });

    it('says the wait and the typing line in the language the config switches to', async () => {
        const config = new AparteConfig();
        const wrapper = mount(AparteChat, { props: { messages: [], config, loading: true } });
        config.setLocale({ ...config.getLocale(), loadingConversation: 'Chargement de la conversation', typing: 'Réflexion en cours' });
        await wrapper.vm.$nextTick();
        const box = wrapper.element as HTMLElement;
        expect(box.querySelector('.aparte-viewport-loading-status')?.textContent).toBe('Chargement de la conversation');
        expect(box.querySelector('aparte-chat-status')?.getAttribute('text')).toBe('Réflexion en cours');
    });

    it('keeps a disabled the consumer set once the wait ends', async () => {
        const wrapper = mount(AparteChat, { props: { messages: [], disabled: true, loading: true } });
        await wrapper.setProps({ loading: false });
        expect((wrapper.element as HTMLElement).querySelector('aparte-composer')?.hasAttribute('disabled')).toBe(true);
    });
});

describe('typeToFocus', () => {
    it('writes nothing for the default and the value for the two others', async () => {
        const wrapper = mount(AparteChat, { props: { messages: [] } });
        const composer = wrapper.element.querySelector('aparte-composer')!;
        expect(composer.hasAttribute('type-to-focus')).toBe(false);

        await wrapper.setProps({ typeToFocus: 'page' });
        expect(composer.getAttribute('type-to-focus')).toBe('page');

        await wrapper.setProps({ typeToFocus: 'off' });
        expect(composer.getAttribute('type-to-focus')).toBe('off');

        await wrapper.setProps({ typeToFocus: 'chat' });
        expect(composer.hasAttribute('type-to-focus')).toBe(false);
        wrapper.unmount();
    });

    it('passes editLastKey to the composer as edit-last-key="off", and takes it back when on', async () => {
        const wrapper = mount(AparteChat, { props: { messages: [] } });
        const composer = wrapper.element.querySelector('aparte-composer')!;
        expect(composer.hasAttribute('edit-last-key')).toBe(false);
        await wrapper.setProps({ editLastKey: 'off' });
        expect(composer.getAttribute('edit-last-key')).toBe('off');
        await wrapper.setProps({ editLastKey: 'on' });
        expect(composer.hasAttribute('edit-last-key')).toBe(false);
        wrapper.unmount();
    });

    it('passes stopKey to the composer as stop-key, and takes it back when unset', async () => {
        const wrapper = mount(AparteChat, { props: { messages: [] } });
        const composer = wrapper.element.querySelector('aparte-composer')!;
        expect(composer.hasAttribute('stop-key')).toBe(false);
        await wrapper.setProps({ stopKey: 'Escape' });
        expect(composer.getAttribute('stop-key')).toBe('Escape');
        await wrapper.setProps({ stopKey: undefined });
        expect(composer.hasAttribute('stop-key')).toBe(false);
        wrapper.unmount();
    });
});
