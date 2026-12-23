// @vitest-environment jsdom
/**
 * What changes in a message that is already saved is saved too.
 *
 * The manager kept the very messages the view handed it. A view that writes into its messages in
 * place — the viewport does — was then writing into the manager's record, and at the next save the
 * manager compared a message with itself: nothing had changed, nothing was written. Continue
 * added its words on screen and the store kept the reply cut; a note the app put under a message
 * was lost on reload. The next message sent hid it, since a longer list always counts as changed.
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { AparteConversationManager } from '../conversation-manager.js';
import { AparteConversationController, type AparteChatBinding } from '../conversation-controller.js';
import { AparteClient } from '../../client/aparte-client.js';
import { AparteConfig } from '../../config/aparte-config.js';
import { attachConfig } from '../../config/config-context.js';
import { AparteDirectTransport } from '../../transport/direct-transport.js';
import type { AparteConversation } from '../types.js';
import type { AparteChatRequest, AparteMessage, AparteSegment } from '../../types/index.js';
import type { AparteChatViewport } from '../../components/viewport/aparte-chat-viewport.js';
import '../../components/viewport/aparte-chat-viewport.js';

const cleanups: (() => void)[] = [];
afterEach(() => {
    while (cleanups.length) cleanups.pop()!();
    document.body.innerHTML = '';
    vi.restoreAllMocks();
});

const user = (): AparteMessage => ({ id: 'u1', role: 'user', content: 'Tell me a story', timestamp: 1 });
const reply = (text: string): AparteMessage => ({
    id: 'a1', role: 'assistant', content: '', timestamp: 2, status: 'completed',
    segments: [{ id: 's1', type: 'text', content: text } as AparteSegment],
});
const said = (m: AparteMessage | undefined): string => (m?.segments ?? []).map((s) => (s as { content?: string }).content ?? '').join('');

/** A store that keeps a copy of what it is handed, as any real one does. */
function store(seed: AparteConversation[] = []) {
    const saves: AparteConversation[] = [];
    return {
        saves,
        last: () => saves.at(-1),
        adapter: {
            loadAll: async () => structuredClone(seed),
            save: async (c: AparteConversation) => { saves.push(structuredClone(c)); },
            delete: async () => {},
        },
    };
}

/** The vanilla wiring of the persistence guide. */
async function vanilla(stored: AparteMessage[] = [], config = new AparteConfig()) {
    const { adapter, saves, last } = store([{ id: 'c', title: 'c', createdAt: 1, updatedAt: 1, messages: stored }]);
    const manager = new AparteConversationManager(adapter);
    await manager.init();
    config.setConversationManager(manager);
    const chat = document.createElement('div');
    chat.id = 'chat';
    chat.setAttribute('data-aparte-chat', '');
    attachConfig(chat, config);
    const viewport = document.createElement('aparte-chat-viewport') as AparteChatViewport;
    (chat as unknown as { viewport: unknown }).viewport = viewport;
    chat.append(viewport);
    document.body.append(chat);
    const controller = new AparteConversationController({
        hostId: 'chat', host: chat,
        getMessages: () => viewport.getMessages(),
        setMessages: (messages) => viewport.setMessages(messages),
        appendMessage: (message) => viewport.appendMessage(message),
        clearMessages: (options) => viewport.clearAll(options),
        exportTree: () => viewport.exportTree(),
        importTree: (tree) => viewport.importTree(tree),
    }, { manager });
    controller.bind();
    cleanups.push(() => controller.unbind());
    await controller.setConversationId('c');
    return { manager, viewport, saves, last };
}

describe('the vanilla chat', () => {
    it('saves the words Continue adds to a reply', async () => {
        const config = new AparteConfig();
        const answers = ['Once upon a', ' time.'];
        config.registerAIProvider({
            id: 'p', getMetadata: () => ({ id: 'p', name: 'P' }), getModels: () => [{ id: 'm', name: 'M' }],
            chat: async () => answers.shift() ?? '',
            continueRequest: (request: AparteChatRequest, partial: string) => ({ ...request, messages: [...request.messages, { role: 'assistant', content: partial }] }),
        } as never);
        config.setModelConfig({ defaultProvider: 'p', defaultModel: 'm' });
        config.setKeyProvider(() => '');
        config.setTransport(new AparteDirectTransport({ byok: true }));
        vi.spyOn(console, 'warn').mockImplementation(() => undefined);
        const { viewport, last } = await vanilla([], config);
        const client = new AparteClient({ config });
        client.start();
        cleanups.push(() => client.stop());
        const fire = (type: string, detail: object): boolean =>
            viewport.dispatchEvent(new CustomEvent(type, { bubbles: true, composed: true, detail: { targetId: 'chat', ...detail } }));

        fire('aparte-send', { content: 'Tell me a story' });
        await vi.waitFor(() => expect(said(last()?.messages.at(-1)) || last()?.messages.at(-1)?.content).toBe('Once upon a'));
        // Cut at the length limit, which is what offers Continue.
        const id = viewport.getMessages().at(-1)!.id;
        viewport.updateMessage(id, { finishReason: 'length' });

        fire('aparte-continue', { messageId: id });
        await vi.waitFor(() => expect(said(viewport.getMessages().at(-1))).toBe('Once upon a time.'));
        await vi.waitFor(() => expect(said(last()?.messages.at(-1))).toBe('Once upon a time.'));
        expect(said(last()?.tree?.messages.at(-1)?.message)).toBe('Once upon a time.');
    });

    it('saves what the app changes in a message outside a turn, each time', async () => {
        const { viewport, last } = await vanilla([user(), reply('Hello.')]);

        viewport.updateMessage('u1', { note: 'Read by Marie' });
        await vi.waitFor(() => expect(last()?.messages[0]?.note).toBe('Read by Marie'));
        viewport.updateMessage('u1', { note: 'Read by Marie and Tom' });
        await vi.waitFor(() => expect(last()?.messages[0]?.note).toBe('Read by Marie and Tom'));
    });

    it('still writes nothing when nothing changed', async () => {
        const { manager, viewport, saves } = await vanilla([user(), reply('Hello.')]);
        viewport.updateMessage('u1', { note: 'Read' });
        await vi.waitFor(() => expect(saves).toHaveLength(1));
        const { updatedAt } = manager.active!;
        await manager.updateMessages('c', viewport.getMessages(), viewport.exportTree());
        expect(saves).toHaveLength(1);
        expect(manager.active!.updatedAt).toBe(updatedAt);
    });
});

describe('the manager', () => {
    const open = async (messages: AparteMessage[] = []) => {
        const kept = store([{ id: 'c', title: 'c', createdAt: 1, updatedAt: 1, messages }]);
        const manager = new AparteConversationManager(kept.adapter);
        await manager.init();
        return { manager, ...kept };
    };

    it('keeps its own copy of what it is handed, down to a segment\'s own fields', async () => {
        const { manager, last } = await open();
        const live = [user(), reply('Once')];
        await manager.updateMessages('c', live);
        (live[1]!.segments![0] as { content: string }).content = 'Once upon a time.';
        expect(said(manager.conversations[0]!.messages[1])).toBe('Once');
        await manager.updateMessages('c', live);
        expect(said(last()!.messages[1])).toBe('Once upon a time.');
    });

    it('and of a message appended', async () => {
        const { manager } = await open();
        const message = { ...user(), metadata: { lang: 'fr' } };
        await manager.addMessage('c', message);
        message.metadata.lang = 'en';
        expect(manager.conversations[0]!.messages[0]!.metadata).toEqual({ lang: 'fr' });
    });

    it('a message in the list and in the tree stays one object, and a file stays the file', async () => {
        const { manager } = await open();
        const file = new File(['png'], 'cat.png', { type: 'image/png' });
        const live = { ...user(), attachments: [{ id: 'f1', name: 'cat.png', type: 'image/png', size: 3, url: 'blob:x', blob: file }] } as AparteMessage;
        await manager.updateMessages('c', [live], { headId: 'u1', messages: [{ message: live, parentId: null }] });
        const { messages, tree } = manager.conversations[0]!;
        // A structured-clone store (IndexedDB) writes it once.
        expect(tree!.messages[0]!.message).toBe(messages[0]);
        expect(messages[0]!.attachments![0]!.blob).toBe(file);
        expect(messages[0]).not.toBe(live);
    });

    it('takes a payload that holds itself, as before', async () => {
        const { manager } = await open();
        const loop: Record<string, unknown> = { name: 'loop' };
        loop['self'] = loop;
        await manager.updateMessages('c', [{ ...user(), metadata: { loop } }]);
        const kept = manager.conversations[0]!.messages[0]!.metadata!['loop'] as Record<string, unknown>;
        expect(kept).not.toBe(loop);
        expect(kept['self']).toBe(kept);
    });
});

describe('a view of your own', () => {
    it('that writes into the messages it was given on load is saved too', async () => {
        const { adapter, last } = store([{ id: 'c', title: 'c', createdAt: 1, updatedAt: 1, messages: [user(), reply('Once upon a')] }]);
        const manager = new AparteConversationManager(adapter);
        await manager.init();
        const host = document.createElement('div');
        document.body.append(host);
        let messages: AparteMessage[] = [];
        const binding: AparteChatBinding = {
            hostId: 'mine', host,
            getMessages: () => messages, setMessages: (m) => { messages = m; },
            appendMessage: (m) => { messages.push(m); }, clearMessages: () => { messages = []; },
        };
        const controller = new AparteConversationController(binding, { manager });
        controller.bind();
        cleanups.push(() => controller.unbind());
        await controller.setConversationId('c');

        (messages[1]!.segments![0] as { content: string }).content += ' time.';
        host.dispatchEvent(new CustomEvent('aparte-message-done', { detail: { messageId: 'a1' } }));
        await vi.waitFor(() => expect(said(last()?.messages[1])).toBe('Once upon a time.'));
    });
});
