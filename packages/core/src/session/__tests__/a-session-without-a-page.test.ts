/**
 * The public session in plain Node: what an app holds, reads and drives, with no element anywhere.
 *
 * @vitest-environment node
 */
import { describe, expect, it, vi } from 'vitest';
import { AparteLogicConfig } from '../../config/logic-config.js';
import type { AparteChatRequest, AparteStreamEvent } from '../../types/chat.js';
import type { AparteMessage } from '../../types/models.js';
import type { AparteChatSession, AparteSessionOptions } from '../../types/session.js';
import { createChatSession } from '../create-chat-session.js';

type Turn = AparteStreamEvent[] | (() => ReadableStream);
const says = (delta: string): AparteStreamEvent => ({ type: 'text', delta }) as AparteStreamEvent;
const settle = (ms = 5): Promise<void> => new Promise((r) => { setTimeout(r, ms); });

/** A reply the test writes. */
function open() {
    let out!: ReadableStreamDefaultController;
    const reply = {
        cut: false,
        turn: () => new ReadableStream({ start(c) { out = c; }, cancel() { reply.cut = true; } }),
        say: (text: string) => out.enqueue(says(text)),
        end: () => { out.enqueue({ type: 'done' }); out.close(); },
    };
    return reply;
}
function chat(turns: Turn[], options: Partial<AparteSessionOptions> = {}) {
    const config = new AparteLogicConfig();
    config.registerAIProvider({
        id: 'p', getMetadata: () => ({ id: 'p', name: 'P' }), getModels: () => [{ id: 'm', name: 'M' }], chat: async () => '',
        continueRequest: (request: AparteChatRequest, partial: string) => ({ ...request, messages: [...request.messages, { role: 'assistant', content: partial }] }),
    } as never);
    config.setModelConfig({ defaultProvider: 'p', defaultModel: 'm' });
    const requests: AparteChatRequest[] = [];
    config.setTransport({
        chat: async (_provider: unknown, request: AparteChatRequest) => {
            requests.push(request);
            const turn = turns[requests.length - 1] ?? [];
            if (typeof turn === 'function') return turn();
            return new ReadableStream({ start(c) { for (const event of [...turn, { type: 'done' }]) c.enqueue(event); c.close(); } });
        },
    } as never);
    return { session: createChatSession({ config, ...options }), requests };
}
const words = (m: AparteMessage | undefined): string => (m?.segments ?? []).map((s) => (s as { content?: string }).content ?? '').join('');
const texts = (s: AparteChatSession): unknown[] => s.getMessages().map((m) => (m.role === 'user' ? m.content : words(m)));

describe('a session with no page', () => {
    it('has neither document nor window', () => {
        expect(typeof document).toBe('undefined');
        expect(typeof window).toBe('undefined');
    });

    it('sends, and says how it ended', async () => {
        const { session } = chat([[says('hello')]]);
        const heard: string[] = [];
        for (const type of ['sent', 'message-start', 'message-done'] as const) session.on(type, ({ messageId }) => heard.push(`${type} ${session.getMessage(messageId)!.role}`));
        const { outcome, messageId } = await session.send('hi');
        expect(outcome).toBe('ended');
        expect(session.getMessage(messageId!)).toMatchObject({ role: 'assistant', status: 'completed' });
        expect(texts(session)).toEqual(['hi', 'hello']);
        expect(heard).toEqual(['sent user', 'message-start assistant', 'message-done assistant']);
    });

    it('regenerates beside the reply, moves between versions, and can() says so', async () => {
        const { session } = chat([[says('A')], [says('B')]]);
        await session.send('q');
        const a = session.getMessages()[1]!.id;
        expect(session.can(a)).toEqual({ retry: true, edit: false, continue: false, versions: { index: 0, count: 1 } });
        const { messageId } = await session.retry(a);
        expect(texts(session)).toEqual(['q', 'B']);
        expect(session.can(messageId!).versions).toEqual({ index: 1, count: 2 });
        expect(session.switchVersion(messageId!, 'prev')).toBe(true);
        expect(texts(session)).toEqual(['q', 'A']);
        expect(session.switchVersion(a, 'prev')).toBe(false);
    });

    it('an edit makes another version: the first question and its answer stay', async () => {
        const { session, requests } = chat([[says('A')], [says('B')]]);
        await session.send('q1');
        const q = session.getMessages()[0]!.id;
        expect(session.can(q).edit).toBe(true);
        expect((await session.edit(q, 'q2')).outcome).toBe('ended');
        expect(texts(session)).toEqual(['q2', 'B']);
        expect(requests[1]!.messages.map((m) => m.content)).toEqual(['q2']);
        const shown = session.getMessages()[0]!.id;
        expect(session.can(shown).versions).toEqual({ index: 1, count: 2 });
        session.switchVersion(shown, 'prev');
        expect(texts(session)).toEqual(['q1', 'A']);
    });

    it('an edit in place, when asked for: the first version goes', async () => {
        const { session } = chat([[says('A')], [says('B')]]);
        await session.send('q1');
        await session.edit(session.getMessages()[0]!.id, 'q2', { mode: 'replace' });
        expect(texts(session)).toEqual(['q2', 'B']);
        expect(session.exportTree().messages).toHaveLength(2);
    });

    it('carries on a reply that was cut, in the same message; refuses where can() says no', async () => {
        const { session } = chat([() => new ReadableStream({ start(c) { c.enqueue(says('Once upon')); c.enqueue({ type: 'done', finishReason: 'length' }); c.close(); } }), [says(' a time.')]]);
        await session.send('a tale');
        const { id } = session.getMessages()[1]!;
        expect(session.can(id).continue).toBe(true);
        expect(await session.continue(id)).toEqual({ outcome: 'ended', messageId: id });
        expect(texts(session)).toEqual(['a tale', 'Once upon a time.']);
        expect(await session.continue(id)).toEqual({ outcome: 'refused', messageId: null });
    });

    it('the snapshot holds still while a text arrives; the message moves; onDelta tells each piece', async () => {
        const one = open();
        const { session } = chat([one.turn]);
        const turn = session.send('q');
        await settle();
        const id = session.getSnapshot().runningId!;
        one.say('a');
        await settle();
        const still = session.getSnapshot(), before = session.getMessage(id);
        const structure = vi.fn(), message = vi.fn(), pieces: string[] = [];
        session.subscribe(structure);
        session.subscribeMessage(id, message);
        session.onDelta((delta) => pieces.push(delta.append));
        for (let i = 0; i < 100; i++) one.say('b');
        await settle();
        expect(session.getSnapshot()).toBe(still);
        expect(structure).not.toHaveBeenCalled();
        expect(message).toHaveBeenCalled();
        expect(words(before)).toBe('a');
        expect(pieces.join('')).toBe('b'.repeat(100));
        one.end();
        await turn;
        expect(session.getSnapshot()).toMatchObject({ status: 'idle', runningId: null });
        expect(session.getSnapshot().messageIds).toBe(still.messageIds);
    });

    it('a message sent during a reply waits its turn, and they leave in order', async () => {
        const one = open();
        const { session } = chat([one.turn, [says('two!')], [says('three!')]]);
        const first = session.send('one');
        await settle();
        const queued = await session.send('two');
        expect(queued.outcome).toBe('queued');
        await session.send('three');
        expect(session.getSnapshot().queue).toMatchObject([{ id: queued.messageId, content: 'two' }, { content: 'three' }]);
        one.say('one!');
        one.end();
        await first;
        await vi.waitFor(() => expect(texts(session)).toEqual(['one', 'one!', 'two', 'two!', 'three', 'three!']));
        expect(session.getSnapshot().queue).toEqual([]);
    });

    it('takes one waiting message back by its id, whole', async () => {
        const one = open();
        const { session } = chat([one.turn, [says('three!')]]);
        const first = session.send('one');
        await settle();
        const { messageId } = await session.send({ content: 'two', meta: { a: 1 } });
        await session.send('three');
        expect(session.takeQueued(messageId!)).toMatchObject([{ content: 'two', meta: { a: 1 } }]);
        one.end();
        await first;
        await vi.waitFor(() => expect(texts(session)).toEqual(['one', '', 'three', 'three!']));
    });

    it('Stop holds what waits: nothing leaves behind the person’s back; sendQueued lets it go', async () => {
        const one = open();
        const { session, requests } = chat([one.turn, [says('two!')]]);
        const first = session.send('one');
        await settle();
        one.say('one');
        await settle();
        await session.send('two');
        session.stop();
        await first;
        await settle(20);
        expect(one.cut).toBe(true);
        expect(requests).toHaveLength(1);
        expect(session.getSnapshot()).toMatchObject({ status: 'idle', queueHeld: true, queue: [{ content: 'two' }] });
        expect(session.getMessages()[1]).toMatchObject({ interrupted: 'user', status: 'completed' });
        await session.sendQueued();
        expect(texts(session)).toEqual(['one', 'one', 'two', 'two!']);
    });

    it('whenBusy: `replace` cuts the reply, `refuse` moves nothing', async () => {
        const [a, b] = [open(), open()];
        const one = chat([a.turn, [says('new')]], { whenBusy: 'replace' });
        void one.session.send('one');
        await settle();
        a.say('old');
        await settle();
        await one.session.send('two');
        expect(a.cut).toBe(true);
        expect(texts(one.session)).toEqual(['one', 'old', 'two', 'new']);
        const two = chat([b.turn], { whenBusy: 'refuse' });
        void two.session.send('one');
        await settle();
        expect(await two.session.send('two')).toEqual({ outcome: 'refused', messageId: null });
        expect(texts(two.session)).toEqual(['one', '']);
        two.session.stop();
    });

    it('a list given by the app replaces everything: the reply stops, what waited goes', async () => {
        const one = open();
        const { session } = chat([one.turn]);
        const turn = session.send('q');
        await settle();
        await session.send('waiting');
        session.setMessages([{ id: 'x', role: 'user', content: 'another', timestamp: 1 }]);
        await turn;
        expect(texts(session)).toEqual(['another']);
        expect(session.getSnapshot().queue).toEqual([]);
        expect(one.cut).toBe(true);
    });

    it('dispose cuts the request, tells nobody, and refuses what comes after', async () => {
        const one = open();
        const { session } = chat([one.turn]);
        const turn = session.send('q');
        await settle();
        const told = vi.fn();
        session.subscribe(told);
        session.on('message-aborted', told);
        session.dispose();
        await turn;
        await settle();
        expect(one.cut).toBe(true);
        expect(told).not.toHaveBeenCalled();
        expect(session.disposed).toBe(true);
        expect(await session.send('again')).toEqual({ outcome: 'refused', messageId: null });
    });

    it('activate: let go and taken again in one breath closes nothing (StrictMode); let go for good, it closes', async () => {
        const one = open();
        const { session } = chat([one.turn]);
        void session.send('q');
        await settle();
        session.activate()();
        const release = session.activate();
        await settle(10);
        expect(one.cut).toBe(false);
        release();
        await settle(10);
        expect(one.cut).toBe(true);
    });

    it('is no plain object, and its methods work on their own', async () => {
        const { session } = chat([[says('hello')]]);
        expect(Object.getPrototypeOf(session)).not.toBe(Object.prototype);
        expect(Object.prototype.toString.call(session)).not.toBe('[object Object]');
        const { send, getMessages } = session;
        await send('hi');
        expect(getMessages()).toHaveLength(2);
    });

    it('reads a file by what it can do, or by the port the app gave', async () => {
        const image = Object.assign(new Blob([new Uint8Array([1, 2, 3])], { type: 'image/png' }), { name: 'dot.png' }) as unknown as File;
        const one = chat([[says('ok')]]);
        await one.session.send({ content: 'look', files: [image] });
        expect(one.requests[0]!.messages.at(-1)!.content).toContainEqual({ type: 'image', image: 'data:image/png;base64,AQID', mimeType: 'image/png' });
        const read = vi.fn(async () => 'data:image/png;base64,xyz');
        const two = chat([[says('ok')], [says('ok')]], { ports: { readFile: read } });
        const photo = { name: 'photo.png', type: 'image/png', uri: 'file:///photo.png' };
        await two.session.send({ content: 'look', files: [photo] });
        expect(two.requests[0]!.messages.at(-1)!.content).toContainEqual({ type: 'image', image: 'data:image/png;base64,xyz', mimeType: 'image/png' });
        expect(two.session.getMessages()[0]!.attachments).toMatchObject([{ name: 'photo.png', url: 'file:///photo.png' }]);
        // Sent again with a retry: read again from its address.
        await two.session.retry(two.session.getMessages()[1]!.id);
        expect(read).toHaveBeenLastCalledWith(expect.objectContaining({ uri: 'file:///photo.png' }), 'dataUrl');
        expect(read).toHaveBeenCalledTimes(2);
    });
});
