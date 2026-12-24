/**
 * Every chat of a page is a session, for whoever asks: the same messages, the same reply, the same
 * questions, whether they come from the page's own events or from code.
 *
 * @vitest-environment jsdom
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AparteClient } from '../aparte-client.js';
import { sessionOf } from '../session-of.js';
import { aparteGlobalConfig } from '../../config/aparte-config.js';
import { Disk, saved, settle } from '../../conversations/__tests__/saved-pages.js';
import { chatIdOf } from '../../interop/chat-events.js';
import { chatPage, closePages, configFor, said } from './chat-page.js';

afterEach(() => { closePages(); vi.restoreAllMocks(); });

describe('sessionOf', () => {
    it('is there before anything is sent, one per chat, and the same each time', async () => {
        const a = await chatPage({ kept: false });
        const session = sessionOf(a.chat)!;
        expect(session.getSnapshot()).toMatchObject({ status: 'idle', messageIds: [], conversationId: null });
        expect(sessionOf(a.viewport)).toBe(session);
        expect(sessionOf(a.chat.querySelector('aparte-composer'))).toBe(session);
        const b = await chatPage({ kept: false, id: 'b', config: a.config, client: false });
        expect(sessionOf(b.chat)).toBeTruthy();
        expect(sessionOf(b.chat)).not.toBe(session);
    });

    it('an event sends, code answers, code sends: one thread, three requests', async () => {
        const { chat, send, requests, replies, ran, shown } = await chatPage({ kept: false });
        const session = sessionOf(chat)!;
        const first = await send('pay');
        expect(session.getSnapshot().status).toBe('running');
        first.tool('c1');
        first.end();
        await vi.waitFor(() => expect(session.getSnapshot().waiting).toHaveLength(1));
        expect(await session.answer('c1', { action: 'accept' })).toBe(true);
        await vi.waitFor(() => expect(replies).toHaveLength(2));
        replies[1]!.say('done');
        replies[1]!.end();
        await vi.waitFor(() => expect(session.getSnapshot().status).toBe('idle'));
        expect(ran).toEqual(['c1']);
        const again = session.send('again');
        await vi.waitFor(() => expect(replies).toHaveLength(3));
        replies[2]!.say('yes');
        replies[2]!.end();
        expect((await again).outcome).toBe('ended');
        expect(shown()).toEqual(['pay', 'done', 'again', 'yes']);
        expect(said(session.getMessages())).toEqual(shown());
        expect(requests).toHaveLength(3);
    });

    it('answers the panel’s question in its place: the panel closes', async () => {
        const { chat, send } = await chatPage({ kept: false });
        const reply = await send('pay');
        reply.tool('c1');
        reply.end();
        await vi.waitFor(() => expect(chat.querySelector('[data-aparte-panel]')).toBeTruthy());
        await sessionOf(chat)!.answer('c1', { action: 'decline', reason: 'no' });
        await vi.waitFor(() => expect(chat.querySelector('[data-aparte-panel]')).toBeNull());
    });

    it('a message sent by code creates the conversation and is saved, as one from the composer', async () => {
        const { chat, replies, disk, controller } = await chatPage();
        const session = sessionOf(chat)!;
        const told = vi.fn();
        session.subscribe(told);
        const turn = session.send('hi');
        await vi.waitFor(() => expect(replies).toHaveLength(1));
        replies[0]!.say('hello');
        replies[0]!.end();
        await turn;
        await vi.waitFor(() => expect([...disk.rows.keys()]).toHaveLength(1));
        await settle(20);
        const id = controller.activeId!;
        expect(disk.said(id)).toEqual(['hi', 'hello']);
        expect(session.getSnapshot().conversationId).toBe(id);
        expect(told).toHaveBeenCalled();
    });

    it('knows the conversation the first message creates, and tells who listens', async () => {
        const { chat, send, controller } = await chatPage();
        const session = sessionOf(chat)!;
        const seen: (string | null)[] = [];
        session.subscribe(() => seen.push(session.getSnapshot().conversationId));
        (await send('hi')).end();
        await settle(20);
        expect(session.getSnapshot().conversationId).toBe(controller.activeId);
        expect(seen).toContain(controller.activeId);
    });

    it('another conversation is another session, on screen and on the disk', async () => {
        const disk = new Disk();
        disk.rows.set('X', saved('X', 'before'));
        const { chat, controller, send, replies, shown } = await chatPage({ disk });
        const first = sessionOf(chat)!;
        (await send('one')).end();
        await settle(20);
        await controller.setConversationId('X');
        const second = sessionOf(chat)!;
        expect(second).not.toBe(first);
        expect(second.getSnapshot().conversationId).toBe('X');
        await controller.setConversationId(null);
        const third = sessionOf(chat)!;
        expect([first, second]).not.toContain(third);
        const turn = third.send('new');
        await vi.waitFor(() => expect(replies).toHaveLength(2));
        replies[1]!.say('fresh');
        replies[1]!.end();
        await turn;
        await settle(20);
        expect(shown()).toEqual(['new', 'fresh']);
        expect(disk.said(controller.activeId!)).toEqual(['new', 'fresh']);
        expect(said(first.getMessages())[0]).toBe('one');
    });

    it('from what a tool holds while its conversation is out of sight: that conversation’s, and the chat’s id', async () => {
        const page = await chatPage();
        const seen: (Element | undefined)[] = [];
        page.config.registerTool({ name: 'look', description: 'Look', inputSchema: { type: 'object', properties: {} } }, async (call, _signal, context) => {
            seen.push(context?.target);
            return { toolCallId: call.id, content: 'seen' };
        });
        const reply = await page.send('one');
        const left = sessionOf(page.chat)!;
        await page.controller.setConversationId(null);
        reply.tool('c1', {}, 'look');
        reply.end();
        await vi.waitFor(() => expect(seen).toHaveLength(1));
        expect(sessionOf(seen[0])).toBe(left);
        expect(chatIdOf(seen[0])).toBe('a');
        expect(sessionOf(page.chat)).not.toBe(left);
    });

    it('null where no client answers, and for a chat mounted before the client starts: there once it did', async () => {
        const { chat, config } = await chatPage({ kept: false, client: false });
        expect(sessionOf(chat)).toBeNull();
        expect(sessionOf(null)).toBeNull();
        expect(sessionOf(document.body)).toBeNull();
        const client = new AparteClient({ config });
        client.start();
        expect(sessionOf(chat)).toBeTruthy();
        const before = sessionOf(chat);
        client.stop();
        expect(sessionOf(chat)).toBeNull();
        const next = new AparteClient({ config });
        next.start();
        expect(sessionOf(chat)).not.toBe(before);
        next.stop();
    });

    it('two clients, two configs: each chat has the session of its own, whichever started first', async () => {
        const widget = await chatPage({ kept: false, id: 'widget' });
        const page = new AparteClient({ config: aparteGlobalConfig });
        page.start();
        const other = await chatPage({ kept: false, id: 'other' });
        expect(sessionOf(widget.chat)!.config).toBe(widget.config);
        expect(sessionOf(other.chat)!.config).toBe(other.config);
        const bare = document.createElement('aparte-chat');
        bare.id = 'bare';
        document.body.append(bare);
        expect(sessionOf(bare)!.config).toBe(aparteGlobalConfig);
        page.stop();
    });

    it('the chat of a widget on a 1.x core: null, and no error', async () => {
        const { chat, config } = await chatPage({ kept: false, client: false });
        const list = (window as unknown as Record<symbol, Set<unknown>>)[Symbol.for('aparte.clients')]!;
        const old = { config, page: false };
        list.add(old);
        expect(sessionOf(chat)).toBeNull();
        list.delete(old);
    });

    it('a chat on the config of a client kept to another chat: null, and the console says what to write', async () => {
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
        const requests: never[] = [], replies: never[] = [];
        const config = configFor(requests, replies);
        const { chat } = await chatPage({ kept: false, config, client: { scopeToTargetId: 'elsewhere' } });
        expect(sessionOf(chat)).toBeNull();
        expect(warn.mock.calls.flat().join(' ')).toContain("scopeToTargetId: 'a'");
    });
});

describe('who cut the reply', () => {
    it('Stop says the person did: on the live message and on the disk', async () => {
        const { chat, send, disk, controller } = await chatPage();
        const reply = await send('hi');
        reply.say('half');
        await settle(20);
        window.dispatchEvent(new CustomEvent('aparte-abort', { detail: { targetId: 'a' } }));
        await settle(20);
        expect(sessionOf(chat)!.getMessages()[1]).toMatchObject({ status: 'completed', interrupted: 'user' });
        expect(disk.messages(controller.activeId!)[1]).toMatchObject({ interrupted: 'user' });
        expect(chat.querySelector('.aparte-finish-note:not([hidden])'), 'nobody is told of what they did').toBeNull();
    });

    it('opening another conversation, where nothing goes on out of sight, says the page did: on the disk, and on the session that is left', async () => {
        const { chat, send, disk, controller } = await chatPage({ backgroundReplies: false });
        const reply = await send('hi');
        reply.say('half');
        await settle(20);
        const first = controller.activeId!, left = sessionOf(chat)!;
        await controller.setConversationId(null);
        await settle(20);
        expect(reply.cut).toBe(true);
        expect(left.getMessages()[1]).toMatchObject({ status: 'completed', interrupted: 'page' });
        expect(disk.messages(first)[1]).toMatchObject({ interrupted: 'page' });
    });
});

describe('what waits its turn', () => {
    it('is the composer’s to send where there is one: an app that holds a send back holds this one too', async () => {
        const { chat, send, requests, config } = await chatPage({ kept: false });
        config.setQueueWhileStreaming(true);
        const composer = chat.querySelector('aparte-composer') as unknown as { setValue(v: string): void; queue(): void; value: string };
        const reply = await send('one');
        composer.setValue('two');
        composer.queue();
        expect(sessionOf(chat)!.getSnapshot().queue).toMatchObject([{ content: 'two' }]);
        const hold = (event: Event): void => event.preventDefault();
        window.addEventListener('aparte-before-send', hold);
        reply.end();
        await settle(30);
        window.removeEventListener('aparte-before-send', hold);
        expect(requests).toHaveLength(1);
        expect(composer.value).toBe('two');
    });

    it('sent by code during a reply, it waits and goes next; sent by the page’s own event, it cuts the reply', async () => {
        const { chat, send, replies, shown } = await chatPage({ kept: false });
        const first = await send('one');
        first.say('whole');
        expect(await sessionOf(chat)!.send('two')).toMatchObject({ outcome: 'queued' });
        expect(first.cut).toBe(false);
        first.end();
        await vi.waitFor(() => expect(replies).toHaveLength(2));
        replies[1]!.say('begun');
        await settle(5);
        await send('three');
        expect(replies[1]!.cut).toBe(true);
        expect(shown()).toEqual(['one', 'whole', 'two', 'begun', 'three', '']);
    });
});
