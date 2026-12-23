/**
 * What waits for a reply belongs to the chat: a page that draws its composer again loses nothing.
 *
 * @vitest-environment jsdom
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import '../../index.js';
import type { AparteChat } from '../../components/chat/aparte-chat.js';
import type { AparteChatViewport } from '../../components/viewport/aparte-chat-viewport.js';
import type { AparteComposer } from '../../components/composer/aparte-composer.js';
import { aparteGlobalConfig } from '../../config/aparte-config.js';
import { AparteConversationController } from '../../conversations/conversation-controller.js';
import { AparteConversationManager } from '../../conversations/conversation-manager.js';

const composerOf = (chat: Element): AparteComposer => chat.querySelector('aparte-composer') as AparteComposer;
const lifecycle = (type: string): void => { window.dispatchEvent(new CustomEvent(type, { detail: { targetId: 'a', messageId: 'r1' } })); };
const waiting = (composer: AparteComposer): string[] => composer.queued.map((q) => q.content);

/** A chat whose reply is being written, and what it sends. */
async function replying() {
    document.body.innerHTML = '<aparte-chat id="a"></aparte-chat>';
    const chat = document.querySelector('aparte-chat') as AparteChat;
    await vi.waitFor(() => expect(composerOf(chat)).toBeTruthy());
    const viewport = chat.querySelector('aparte-chat-viewport') as AparteChatViewport;
    viewport.appendMessage({ id: 'q1', role: 'user', content: 'hello', timestamp: 1 });
    viewport.appendMessage({ id: 'r1', role: 'assistant', content: '', timestamp: 2, status: 'streaming' });
    lifecycle('aparte-message-start');
    const sent: string[] = [];
    chat.addEventListener('aparte-send', (e) => sent.push((e as CustomEvent<{ content: string }>).detail.content));
    return { chat, sent };
}
/** Another composer, as a page that draws its field again makes one. */
function another(): AparteComposer {
    const composer = document.createElement('aparte-composer') as AparteComposer;
    composer.innerHTML = '<div class="aparte-composer-shell"><div class="aparte-composer-row"><textarea></textarea></div></div>';
    return composer;
}

describe('a composer replaced during a reply', () => {
    beforeEach(() => aparteGlobalConfig.setQueueWhileStreaming(true));
    let off = (): void => {};
    afterEach(() => { off(); document.body.innerHTML = ''; aparteGlobalConfig.setQueueWhileStreaming(false); });

    it('the new one shows what waits, and sends it when the reply ends', async () => {
        const { chat, sent } = await replying();
        const old = composerOf(chat);
        old.setValue('and the tests');
        old.queue();
        expect(waiting(old)).toEqual(['and the tests']);

        const next = another();
        old.replaceWith(next);
        await new Promise((r) => { setTimeout(r, 0); });
        expect(waiting(next)).toEqual(['and the tests']);
        expect(next.querySelector('.aparte-composer-queue__text')?.textContent).toBe('and the tests');

        lifecycle('aparte-message-done');
        await vi.waitFor(() => expect(sent).toEqual(['and the tests']));
        expect(waiting(next)).toEqual([]);
    });

    it('two composers of one chat send each message once, in order', async () => {
        const { chat, sent } = await replying();
        chat.append(another());
        const composer = composerOf(chat);
        for (const text of ['one', 'two']) { composer.setValue(text); composer.queue(); }
        lifecycle('aparte-message-done');
        await vi.waitFor(() => expect(sent).toEqual(['one']));
        await new Promise((r) => { setTimeout(r, 0); });
        expect(sent).toEqual(['one']);
        expect(waiting(composer)).toEqual(['two']);
    });

    it("the composer of a chat inside this one does not hold this one's queue", async () => {
        document.body.innerHTML = '<div id="a" data-aparte-chat><aparte-chat-viewport></aparte-chat-viewport><div id="inner" data-aparte-chat><aparte-chat-viewport></aparte-chat-viewport></div></div>';
        const [outer, inner] = [document.getElementById('a')!, document.getElementById('inner')!];
        const composer = another();
        inner.append(another());
        outer.append(composer);
        const sent: string[] = [];
        outer.addEventListener('aparte-send', (e) => sent.push((e as CustomEvent<{ content: string }>).detail.content));
        lifecycle('aparte-message-start');
        composer.setValue('later');
        composer.queue();
        lifecycle('aparte-message-done');
        await vi.waitFor(() => expect(sent).toEqual(['later']));
    });

    it('moved to another chat, it shows what waits there, and no more what waited here', async () => {
        const { chat } = await replying();
        const composer = composerOf(chat);
        composer.setValue('for a');
        composer.queue();
        const other = document.createElement('aparte-chat');
        other.id = 'b';
        document.body.append(other);
        await vi.waitFor(() => expect(composerOf(other)).toBeTruthy());
        composerOf(other).replaceWith(composer);
        await vi.waitFor(() => expect(composer.querySelector<HTMLElement>('.aparte-composer-queue')!.hidden).toBe(true));
        expect(waiting(composer)).toEqual([]);
    });

    it('with no composer when its conversation is left, what waited goes with the conversation', async () => {
        const { chat, sent } = await replying();
        const manager = new AparteConversationManager({ loadAll: async () => [], save: async () => {}, delete: async () => {} });
        aparteGlobalConfig.setConversationManager(manager);
        await manager.init();
        const viewport = chat.querySelector('aparte-chat-viewport') as AparteChatViewport;
        const controller = new AparteConversationController({
            hostId: 'a', host: chat,
            getMessages: () => viewport.getMessages(), setMessages: (m) => viewport.setMessages(m),
            appendMessage: (m) => viewport.appendMessage(m), clearMessages: (o) => viewport.clearAll(o),
        });
        off = controller.bind();
        const [one, two] = [await manager.createNew('one'), await manager.createNew('two')];
        await controller.setConversationId(one.id);
        lifecycle('aparte-message-start');
        const composer = composerOf(chat);
        composer.setValue('for one');
        composer.queue();
        composer.remove();
        await controller.setConversationId(two.id);
        const next = another();
        chat.append(next);
        await new Promise((r) => { setTimeout(r, 0); });
        expect(waiting(next)).toEqual([]);
        lifecycle('aparte-message-done');
        await new Promise((r) => { setTimeout(r, 0); });
        expect(sent).toEqual([]);
        await controller.setConversationId(one.id);
        expect(next.value).toBe('for one');
    });
});
