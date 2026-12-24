// @vitest-environment jsdom
/**
 * The conversation that is open is read again behind the person's back, at the end of a reply for one, which is when they type the
 * next message. It is the same conversation: what is being typed stays.
 */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import '../../index.js';
import { sessionOf } from '../../index.js';
import { AparteChatHost } from '../aparte-chat-host.js';
import { AparteClient } from '../../client/aparte-client.js';
import { configFor, type Reply } from '../../client/__tests__/chat-page.js';
import { AparteConversationManager } from '../../conversations/conversation-manager.js';
import { Disk, openPage, says, settle, words } from '../../conversations/__tests__/saved-pages.js';
import type { AparteChatViewport } from '../../components/viewport/aparte-chat-viewport.js';
import type { AparteComposer } from '../../components/composer/aparte-composer.js';
import type { AparteChatRequest } from '../../types/chat.js';
import type { AparteMessage } from '../../types/models.js';

const undo: (() => void)[] = [];
beforeEach(() => { vi.spyOn(console, 'warn').mockImplementation(() => {}); });
afterEach(() => { for (const u of undo.splice(0).reverse()) u(); document.body.innerHTML = ''; vi.restoreAllMocks(); });

/** A chat as the four wrappers mount it. */
async function wrapped(disk: Disk) {
    const requests: AparteChatRequest[] = [], replies: Reply[] = [], ran: string[] = [];
    const config = configFor(requests, replies, ran);
    const manager = new AparteConversationManager(disk.adapter() as never);
    await manager.init();
    config.setConversationManager(manager);
    const client = new AparteClient({ config });
    client.start();
    undo.push(() => client.stop());
    const el = document.createElement('div');
    el.id = 'w';
    el.setAttribute('data-aparte-chat', '');
    const viewport = document.createElement('aparte-chat-viewport') as AparteChatViewport;
    (el as unknown as { viewport: unknown }).viewport = viewport;
    const composer = document.createElement('aparte-composer') as AparteComposer;
    composer.setAttribute('target', el.id);
    el.append(viewport, composer, document.createElement('aparte-elicitation'));
    document.body.append(el);
    const state = { list: [] as AparteMessage[] };
    const host = new AparteChatHost({
        hostId: el.id, host: el, viewport, setMessages: (l: AparteMessage[]) => { state.list = l; }, getMessages: () => state.list,
        afterRender: (run: () => void) => { queueMicrotask(run); }, onMessagesChange: () => { /* nobody holds it */ },
        resetComposer: () => (composer as unknown as { reset?: () => void }).reset?.(),
    } as never, { config } as never);
    undo.push(host.bind());
    await settle(20);
    const send = async (content: string): Promise<Reply> => {
        const n = replies.length;
        el.dispatchEvent(new CustomEvent('aparte-send', { bubbles: true, composed: true, detail: { content, targetId: el.id } }));
        await vi.waitFor(() => expect(replies).toHaveLength(n + 1));
        return replies.at(-1)!;
    };
    return { el, host, composer, send, ran, shown: () => host.getMessages().map((m) => (m.role === 'user' ? m.content : words(m))) };
}

it('a yes given too late (another tab had answered), a message at once: what is typed during its reply is still in the field once it ends', async () => {
    const disk = new Disk();
    const w = await wrapped(disk);
    const reply = await w.send('buy it');
    reply.say('I pay. ');
    reply.tool('c1');
    reply.end();
    await vi.waitFor(() => expect(sessionOf(w.el)!.getSnapshot().waiting).toHaveLength(1));
    await settle(40);
    const there = await openPage(disk, [[says('Paid.')]], { link: { id: w.host.getConversationId()! } });
    await there.until((now) => now.waiting.length === 1);
    await there.session.answer('c1', { action: 'accept' });
    await there.until((now) => now.status === 'idle');
    await there.link.save();
    void sessionOf(w.el)!.answer('c1', { action: 'accept' });
    const next = await w.send('thanks');
    next.say('You are ');
    await settle(40);
    w.composer.setValue('and one more thing');
    next.say('welcome.');
    next.end();
    await vi.waitFor(() => expect(w.shown()).toEqual(['buy it', 'I pay. Paid.', 'thanks', 'You are welcome.']));
    await settle(40);
    expect(w.composer.value).toBe('and one more thing');
});

it('the conversation that is open is chosen again, at rest: what is typed stays', async () => {
    const w = await wrapped(new Disk());
    const reply = await w.send('hello');
    reply.say('hi');
    reply.end();
    await settle(40);
    w.composer.setValue('half a sentence');
    window.dispatchEvent(new CustomEvent('aparte-conversation-select', { detail: { id: w.host.getConversationId() } }));
    await settle(40);
    expect(w.shown()).toEqual(['hello', 'hi']);
    expect(w.composer.value).toBe('half a sentence');
});
