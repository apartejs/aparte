// @vitest-environment jsdom
/** The client goes, the chat stays: remounted with other options (what `useAparteClient` asks for), or twice in one breath (StrictMode, a hot reload). */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { AparteClient } from '../aparte-client.js';
import { sessionOf } from '../../index.js';
import { chatPage, closePages } from './chat-page.js';
import { Disk, settle } from '../../conversations/__tests__/saved-pages.js';

beforeEach(() => { vi.spyOn(console, 'warn').mockImplementation(() => {}); });
afterEach(() => { closePages(); vi.restoreAllMocks(); });
const asks = (chat: Element): string[] => sessionOf(chat)?.getSnapshot().waiting.map((w) => w.id) ?? [];

it('stopped with a question open, another client started: the question is asked again when the conversation is opened', async () => {
    const p = await chatPage();
    const reply = await p.send('buy');
    reply.say('I pay. ');
    reply.tool('c1');
    reply.end();
    await vi.waitFor(() => expect(asks(p.chat)).toEqual(['c1']));
    await settle(30);
    const id = p.controller.activeId!;
    // The component that owns the client is remounted: its chat stays.
    p.client.stop();
    const next = new AparteClient({ config: p.config });
    next.start();
    await settle(60);
    const kept = p.disk.call(id, 'c1')!;
    await p.controller.setConversationId(null);
    await settle(20);
    await p.controller.setConversationId(id);
    await settle(60);
    const later = asks(p.chat);
    next.stop();
    expect({ kept: [kept.status, kept.abortCause], later, ran: p.ran }).toEqual({ kept: ['awaiting-approval', undefined], later: ['c1'], ran: [] });
});

it('started, stopped and started in one breath over a conversation left on a question: it is asked', async () => {
    const disk = new Disk();
    const first = await chatPage({ disk });
    const reply = await first.send('buy');
    reply.tool('c1');
    reply.end();
    await vi.waitFor(() => expect(asks(first.chat)).toEqual(['c1']));
    await settle(30);
    const id = first.controller.activeId!;
    closePages();
    await settle(30);
    const again = await chatPage({ disk, client: false });
    await again.controller.setConversationId(id);
    await settle(20);
    const client = new AparteClient({ config: again.config });
    client.start();
    client.stop();
    client.start();
    await settle(60);
    const asked = asks(again.chat);
    client.stop();
    expect(asked).toEqual(['c1']);
});
