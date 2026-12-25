/**
 * A chat that opens another conversation in the middle of a reply: both conversations are on the disk,
 * each with its own words, and the page hears the end of the reply it left. The save used to read "the
 * chat on screen", which was already the next one.
 *
 * @vitest-environment jsdom
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import '../../index.js';
import { AparteClient } from '../../client/aparte-client.js';
import type { AparteChat } from '../../components/chat/aparte-chat.js';
import { AparteConfig } from '../../config/aparte-config.js';
import { attachConfig } from '../../config/config-context.js';
import { chatStoreNear } from '../../utils/chat-boundary.js';
import { AparteConversationController } from '../conversation-controller.js';
import { AparteConversationManager } from '../conversation-manager.js';
import { Disk, open, saved, settle, words } from './saved-pages.js';

const undo: (() => void)[] = [];
afterEach(() => { for (const u of undo.splice(0).reverse()) u(); document.body.innerHTML = ''; });

async function page(disk = new Disk(), { slow = 0 } = {}) {
    disk.slow = slow;
    const manager = new AparteConversationManager(disk.adapter() as never, { backgroundReplies: false });
    await manager.init();
    const config = new AparteConfig();
    config.registerAIProvider({ id: 'p', getMetadata: () => ({ id: 'p', name: 'P' }), getModels: () => [{ id: 'm', name: 'M' }], chat: async () => '' } as never);
    config.setModelConfig({ defaultProvider: 'p', defaultModel: 'm' });
    config.setConversationManager(manager);
    const replies: ReturnType<typeof open>[] = [];
    config.setTransport({ chat: async () => { const reply = open(); replies.push(reply); return reply.turn(); } } as never);
    const chat = document.createElement('aparte-chat') as AparteChat;
    chat.id = 'a';
    document.body.append(chat);
    attachConfig(chat, config);
    const viewport = chat.viewport!;
    const controller = new AparteConversationController({
        hostId: 'a', host: chat,
        getMessages: () => viewport.getMessages(), setMessages: (m) => viewport.setMessages(m), appendMessage: (m) => viewport.appendMessage(m),
        clearMessages: (o) => viewport.clearAll(o), exportTree: () => viewport.exportTree(), importTree: (t) => viewport.importTree(t),
    });
    undo.push(controller.bind());
    const client = new AparteClient({ config });
    client.start();
    undo.push(() => client.stop());
    const heard: string[] = [];
    for (const type of ['start', 'done', 'aborted', 'error']) {
        const listen = (): void => { heard.push(type); };
        window.addEventListener(`aparte-message-${type}`, listen);
        undo.push(() => window.removeEventListener(`aparte-message-${type}`, listen));
    }
    const send = async (content: string): Promise<ReturnType<typeof open>> => {
        const before = replies.length;
        chat.dispatchEvent(new CustomEvent('aparte-send', { bubbles: true, composed: true, detail: { content, targetId: 'a' } }));
        await vi.waitFor(() => expect(replies).toHaveLength(before + 1));
        await settle();
        return replies.at(-1)!;
    };
    const shown = (): unknown[] => viewport.getMessages().map((m) => (m.role === 'user' ? m.content : words(m)));
    return { disk, chat, viewport, controller, heard, send, shown };
}

describe('a chat that leaves a conversation in the middle of a reply, where nothing goes on out of sight', () => {
    it('for a new one: both are on the disk, the first cut by the page, and its end is heard', async () => {
        const { disk, controller, heard, send, shown } = await page();
        const one = await send('one');
        one.say('half');
        await settle(30);
        const first = controller.activeId!;
        await controller.setConversationId(null);
        expect(shown()).toEqual([]);
        await settle(30);
        const two = await send('two');
        two.say('whole');
        two.end();
        await settle(30);
        const second = controller.activeId!;
        expect(second).not.toBe(first);
        expect(disk.said(first)).toEqual(['one', 'half']);
        expect(disk.messages(first)[1]).toMatchObject({ status: 'completed', interrupted: 'page' });
        expect(disk.said(second)).toEqual(['two', 'whole']);
        expect(heard).toEqual(['start', 'aborted', 'start', 'done']);
        expect(one.cut).toBe(true);
    });

    it.each([0, 15])('for one that exists, on a store that takes %d ms: neither loses a word', async (slow) => {
        const disk = new Disk();
        disk.rows.set('X', saved('X', 'before'));
        const { controller, send, shown } = await page(disk, { slow });
        const one = await send('one');
        one.say('half');
        await settle(80);
        const first = controller.activeId!;
        await controller.setConversationId('X');
        expect(shown()).toEqual(['before']);
        const two = await send('two');
        two.say('whole');
        two.end();
        // Written when the store is done with it: a loaded machine takes longer than the store does.
        await vi.waitFor(() => expect(disk.said('X')).toEqual(['before', 'two', 'whole']), { timeout: 5_000 });
        expect(disk.said(first)).toEqual(['one', 'half']);
        expect(disk.messages(first)[1]).toMatchObject({ interrupted: 'page' });
        expect(disk.said('X')).toEqual(['before', 'two', 'whole']);
        // And back: what was left is there, as it was cut.
        await controller.setConversationId(first);
        expect(shown()).toEqual(['one', 'half']);
    });

    it('each conversation shown has messages of its own, and the one that is left keeps its words', async () => {
        const { chat, controller, send } = await page();
        const one = await send('one');
        one.say('half');
        await settle(10);
        const left = chatStoreNear(chat)!;
        await controller.setConversationId(null);
        expect(chatStoreNear(chat)).not.toBe(left);
        await settle(10);
        expect(left.getMessages().map((m) => (m.role === 'user' ? m.content : words(m)))).toEqual(['one', 'half']);
        expect(left.streamingId).toBeNull();
    });
});
