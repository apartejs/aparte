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
    afterEach(() => { document.body.innerHTML = ''; aparteGlobalConfig.setQueueWhileStreaming(false); });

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
});
