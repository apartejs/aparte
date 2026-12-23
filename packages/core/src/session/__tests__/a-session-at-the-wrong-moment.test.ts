/**
 * What an app does while a reply is ending, or before it began. Each of these left a session stuck,
 * or a message in the wrong list.
 *
 * @vitest-environment node
 */
import { describe, expect, it, vi } from 'vitest';
import type { AparteChatRequest, AparteStreamEvent } from '../../types/chat.js';
import type { AparteMessage } from '../../types/models.js';
import { chat, open, says, settle, texts } from './a-chat-in-node.js';

const user = (id: string, content: string): AparteMessage => ({ id, role: 'user', content, timestamp: 1 });
/** A key the test hands over. */
function vault() {
    const waiting: ((key: string) => void)[] = [];
    let slow = false;
    return { slow: () => { slow = true; }, give: () => waiting.splice(0).forEach((g) => g('k')), keyResolver: () => (slow ? new Promise<string>((r) => { waiting.push(r); }) : 'k') };
}

describe('a session, at the wrong moment', () => {
    it.each([['stop()', 0], ['setMessages([])', 1], ['importTree()', 2]])('%s then a send, in one breath: the message goes once the reply has ended', async (_name, how) => {
        const one = open();
        const { session, requests } = chat([one.turn, [says('fresh')]]);
        const turn = session.send('q');
        await settle();
        [() => session.stop(), () => session.setMessages([]), () => session.importTree({ headId: null, messages: [] })][how]!();
        await session.send('hello');
        await turn;
        await vi.waitFor(() => expect(texts(session).slice(-2)).toEqual(['hello', 'fresh']));
        expect(requests).toHaveLength(2);
        expect(session.getSnapshot()).toMatchObject({ status: 'idle', queue: [], queueHeld: false });
    });

    it('a send from the listener of an error, or of a stop: it goes too', async () => {
        for (const type of ['message-error', 'message-aborted'] as const) {
            const one = open();
            const { session } = chat([one.turn, [says('fresh')]]);
            session.on(type, () => { void session.send('again'); });
            const turn = session.send('q');
            await settle();
            if (type === 'message-error') one.fail(new Error('net')); else session.stop();
            await turn;
            await vi.waitFor(() => expect(texts(session).slice(-2)).toEqual(['again', 'fresh']));
        }
    });

    it('an error holds what waited; another message lets it go, first', async () => {
        const one = open();
        const { session } = chat([one.turn, [says('two!')], [says('three!')]]);
        const turn = session.send('one');
        await settle();
        await session.send('two');
        one.fail(new Error('net'));
        await turn;
        await settle(20);
        expect(session.getSnapshot()).toMatchObject({ queueHeld: true, queue: [{ content: 'two' }] });
        expect((await session.send('three')).outcome).toBe('queued');
        await vi.waitFor(() => expect(texts(session).slice(2)).toEqual(['two', 'two!', 'three', 'three!']));
    });

    it('a queued message whose send is refused stays in the queue', async () => {
        const one = open();
        const { session, config } = chat([one.turn], { ports: { warn: () => {} } });
        const turn = session.send('q');
        await settle();
        await session.send('second');
        config.setRequireModelSelection(true);
        config.setModelConfig({ defaultProvider: undefined, defaultModel: undefined } as never);
        one.end();
        await turn;
        await settle(20);
        expect(session.getSnapshot()).toMatchObject({ queueHeld: true, queue: [{ content: 'second' }] });
    });

    it('`sendQueued` during a reply says that what waits is on its way', async () => {
        const one = open();
        const { session } = chat([one.turn, [says('two!')]]);
        const turn = session.send('one');
        await settle();
        const { messageId } = await session.send('two');
        expect(await session.sendQueued()).toEqual({ outcome: 'queued', messageId });
        one.end();
        await turn;
        await vi.waitFor(() => expect(texts(session)).toHaveLength(4));
    });

    it('Continue tells the new words, and not the first ones again', async () => {
        const cut: AparteStreamEvent[] = [says('Once upon'), { type: 'done', finishReason: 'length' } as AparteStreamEvent];
        const { session } = chat([() => new ReadableStream({ start(c) { for (const e of cut) c.enqueue(e); c.close(); } }), [says(' a time.')]]);
        const pieces: string[] = [];
        session.onDelta((d) => pieces.push(`${d.append}|${d.length}`));
        await session.send('a tale');
        await session.continue(session.getMessages()[1]!.id);
        expect(pieces).toEqual(['Once upon|9', ' a time.|17']);
    });

    it('a Continue stopped before it began leaves the reply as it was cut', async () => {
        const key = vault();
        const { session } = chat([[says(' more')]], {
            keyResolver: key.keyResolver,
            initial: [user('q', 'q'), { id: 'a', role: 'assistant', content: '', status: 'completed', interrupted: 'page', timestamp: 2, segments: [{ id: 's', type: 'text', content: 'Once' }] } as AparteMessage],
        });
        expect(texts(session)).toEqual(['q', 'Once']);
        key.slow();
        const turn = session.continue('a');
        await settle();
        session.stop();
        key.give();
        await turn;
        expect(session.getMessage('a')!.interrupted).toBe('page');
        expect(session.can('a').continue).toBe(true);
    });

    it('`replace`: a message whose file is slow to read does not answer over the one sent after it', async () => {
        let read!: (text: string) => void;
        const { session, requests } = chat([[says('to B')]], { whenBusy: 'replace', ports: { readFile: () => new Promise((r) => { read = r; }) } });
        const a = session.send({ content: 'A', files: [{ name: 'p.png', type: 'image/png', uri: 'file:///p.png' }] });
        await settle();
        await session.send('B');
        read('data:image/png;base64,xyz');
        await a;
        expect(requests).toHaveLength(1);
        expect(texts(session)).toEqual(['A', '', 'B', 'to B']);
    });

    it('a list given while a key is read: nothing of the action before it is in the list', async () => {
        const key = vault();
        const { session, requests } = chat([[says('A')]], { keyResolver: key.keyResolver });
        await session.send('q');
        key.slow();
        const edit = session.edit(session.getMessages()[0]!.id, 'q2');
        await settle();
        session.setMessages([user('x', 'another')]);
        key.give();
        await edit;
        expect(texts(session)).toEqual(['another']);
        expect(requests).toHaveLength(1);
    });

    it('a question removed while its key is read: no request leaves for it', async () => {
        const key = vault();
        key.slow();
        const { session, requests } = chat([[says('A')]], { keyResolver: key.keyResolver });
        const started = vi.fn();
        session.on('message-start', started);
        const turn = session.send('q');
        await settle();
        expect(session.getSnapshot().runningId).toBe(session.getMessages()[1]!.id);
        session.removeFrom(session.getMessages()[0]!.id);
        key.give();
        await turn;
        expect(session.getMessages()).toEqual([]);
        expect(requests).toHaveLength(0);
        expect(started).not.toHaveBeenCalled();
    });

    it('`removeFrom` stops the reply that goes with what is removed, and no other', async () => {
        const one = open();
        const { session } = chat([[says('A')], one.turn]);
        await session.send('q1');
        const turn = session.send('q2');
        await settle();
        session.removeFrom(session.getMessages()[2]!.id);
        await turn;
        expect(one.cut).toBe(true);
        expect(texts(session)).toEqual(['q1', 'A']);
    });

    it('an interceptor or a key resolver that throws ends the reply with its error, on a send, a retry and an edit', async () => {
        let broken = true;
        const heard = vi.fn();
        const { session } = chat([[says('A')]], { requestInterceptor: (r: AparteChatRequest) => { if (broken) throw new Error('no context'); return r; } });
        session.on('message-error', heard);
        expect((await session.send('q')).outcome).toBe('ended');
        expect(session.getMessages()[1]).toMatchObject({ status: 'error' });
        await session.retry(session.getMessages()[1]!.id);
        await session.edit(session.getMessages()[0]!.id, 'q2');
        expect(session.getMessages()).toMatchObject([{ content: 'q2' }, { status: 'error' }]);
        expect(heard).toHaveBeenCalledTimes(3);
        broken = false;
        await session.retry(session.getMessages()[1]!.id);
        expect(texts(session)).toEqual(['q2', 'A']);
    });

    it('with no provider, the send says so and names no reply', async () => {
        const { session, config } = chat([]);
        config.setModelConfig({ defaultProvider: 'gone', defaultModel: 'x' });
        const heard = vi.fn();
        session.on('message-error', heard);
        expect(await session.send('q')).toEqual({ outcome: 'ended', messageId: null });
        expect(heard).toHaveBeenCalledTimes(1);
        expect(texts(session)).toEqual(['q']);
    });

    it('a `schedule` of the app’s own decides when readers are told, at once included', async () => {
        const later: (() => void)[] = [];
        const paced = chat([[says('A')]], { ports: { schedule: (publish) => { later.push(publish); return () => { later.length = 0; }; } } });
        const told = vi.fn();
        paced.session.subscribe(told);
        await paced.session.send('q');
        expect(told).not.toHaveBeenCalled();
        expect(later).toHaveLength(1);
        later.splice(0).forEach((publish) => publish());
        expect(told).toHaveBeenCalledTimes(1);

        const now = chat([[says('A')]], { ports: { schedule: (publish) => { publish(); return () => {}; } } });
        const each = vi.fn();
        now.session.subscribe(each);
        await now.session.send('q');
        expect(each.mock.calls.length).toBeGreaterThan(3);
    });

    it('whoever reads one message hears that the chat is free again', async () => {
        const { session } = chat([[says('A')]]);
        const seen: boolean[] = [];
        session.on('message-start', ({ messageId }) => { session.subscribeMessage(messageId, () => seen.push(session.can(messageId).retry)); });
        await session.send('q');
        await settle();
        expect(seen.at(-1)).toBe(true);
    });

    it('over: the snapshot says so, and versions stay where they are', async () => {
        const one = open();
        const { session } = chat([[says('A')], [says('B')], one.turn]);
        await session.send('q');
        const { messageId } = await session.retry(session.getMessages()[1]!.id);
        void session.send('more');
        await settle();
        expect(session.switchVersion(messageId!, 'prev')).toBe(false);
        expect(session.getSnapshot().status).toBe('running');
        session.dispose();
        expect(session.getSnapshot()).toMatchObject({ status: 'idle', runningId: null });
        expect(session.getSnapshot()).toBe(session.getSnapshot());
        await settle();
        expect(session.switchVersion(messageId!, 'prev')).toBe(false);
        expect(await session.edit(session.getMessages()[0]!.id, 'x')).toEqual({ outcome: 'refused', messageId: null });
    });

    it('can() leaves alone what a person wrote after the reply', () => {
        const { session } = chat([], { initial: [user('q', 'q'), { id: 'a', role: 'assistant', content: 'A', timestamp: 2 }, { id: 'n', role: 'assistant', kind: 'notice', content: 'Marie joined', timestamp: 3 } as AparteMessage] });
        expect(session.can('q')).toMatchObject({ retry: false, edit: false });
        expect(session.can('a')).toMatchObject({ retry: false });
    });

    it('writes that name their message: append, update, segments', () => {
        const { session } = chat([]);
        session.append({ id: 'm', role: 'assistant', content: '', timestamp: 1 });
        session.addSegment('m', { id: 's', type: 'text', content: 'one' } as never);
        session.updateSegment('m', 's', { content: 'two' } as never);
        session.update('m', { status: 'completed' });
        expect(session.getMessage('m')).toMatchObject({ status: 'completed', segments: [{ id: 's', content: 'two' }] });
        session.removeSegment('m', 's');
        expect(session.getMessage('m')!.segments).toEqual([]);
        const heard = vi.fn();
        const off = session.subscribeMessages(heard);
        off();
        session.append(user('u', 'x'));
        expect(heard).not.toHaveBeenCalled();
    });

    it('a sent file a store turned into JSON is not sent again, and the turn goes; one kept as an address is', async () => {
        const image = Object.assign(new Blob([new Uint8Array([1, 2, 3])], { type: 'image/png' }), { name: 'dot.png' }) as unknown as File;
        const first = chat([[says('A')]]);
        await first.session.send({ content: 'look', files: [image] });
        const saved = JSON.parse(JSON.stringify(first.session.exportTree())) as ReturnType<typeof first.session.exportTree>;
        const warn = vi.fn();
        const second = chat([[says('B')], [says('C')]], { initial: saved, ports: { warn } });
        await second.session.retry(second.session.getMessages()[1]!.id);
        expect(texts(second.session)).toEqual(['look', 'B']);
        expect(warn).toHaveBeenCalledWith(expect.stringContaining('is not sent again'));
        const asked = second.session.getMessages()[0]!;
        second.session.update(asked.id, { attachments: [{ ...asked.attachments![0]!, blob: undefined, url: 'data:image/png;base64,AQID' } as never] });
        await second.session.retry(second.session.getMessages()[1]!.id);
        expect(second.requests[1]!.messages.at(-1)!.content).toContainEqual({ type: 'image', image: 'data:image/png;base64,AQID', mimeType: 'image/png' });
    });

    it('a `Blob` with no type of its own is sent under the one the message kept', async () => {
        const { session, requests } = chat([[says('A')]], { initial: [{ ...user('q', 'look'), attachments: [{ id: 'f', name: 'dot.png', type: 'image/png', url: '', blob: new Blob([new Uint8Array([1])]) }] } as AparteMessage, { id: 'a', role: 'assistant', content: 'x', timestamp: 2 }] });
        await session.retry('a');
        expect(requests[0]!.messages.at(-1)!.content).toContainEqual({ type: 'image', image: 'data:image/png;base64,AQ==', mimeType: 'image/png' });
    });
});
