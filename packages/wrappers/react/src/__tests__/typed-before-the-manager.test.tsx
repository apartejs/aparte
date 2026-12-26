/**
 * The page is opened on the address of a conversation, its manager is registered once the store has answered, and the person types
 * meanwhile. The conversation they were waiting for opens, and what they typed stays; another one asked for meanwhile wins.
 */
import { useEffect } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { act, cleanup, render } from '@testing-library/react';
import { registerAllComponents } from '@aparte/core';
import { AparteChat } from '../components/AparteChat';
import { useConversationManager } from '../hooks/useConversationManager';
import { slowBench } from './a-slow-store';
import { composerOf, pick, read, send, wait } from './what-a-person-does';

registerAllComponents();
const undo: (() => void)[] = [];
afterEach(() => { cleanup(); for (const u of undo.splice(0)) u(); });

async function opened(id: string | null) {
    const w = slowBench();
    w.put('c1', 'one', 'ONE');
    w.put('c2', 'two', 'TWO');
    w.client.start();
    undo.push(() => w.client.stop());
    const answer = w.hold('list');
    const App = () => {
        const history = useConversationManager();
        useEffect(() => { void history.init(w.manager.adapter, w.config); }, []);
        return <AparteChat config={w.config} conversationId={id} />;
    };
    const { container } = render(<App />);
    await wait();
    return { ...w, container, answer: async () => { await act(async () => { answer(); }); await wait(80); } };
}

describe('the manager is registered once the store has answered', () => {
    it('the conversation of the address opens, and what was typed meanwhile stays', async () => {
        const p = await opened('c1');
        composerOf(p.container).setValue('three paragraphs');
        await p.answer();
        expect({ shown: read(p.container), field: composerOf(p.container).value }).toEqual({ shown: ['one', 'ONE'], field: 'three paragraphs' });
    });

    it('the manager registered first, and a change of the config while it reads its list: the same', async () => {
        const w = slowBench();
        w.put('c1', 'one', 'ONE');
        w.client.start();
        undo.push(() => w.client.stop());
        const answer = w.hold('list'), ready = w.manager.init();
        w.config.setConversationManager(w.manager);
        const { container } = render(<AparteChat config={w.config} conversationId="c1" />);
        await wait();
        composerOf(container).setValue('three paragraphs');
        act(() => { w.config.setRequireModelSelection(true); });
        await act(async () => { answer(); await ready; });
        await wait();
        expect({ shown: read(container), field: composerOf(container).value }).toEqual({ shown: ['one', 'ONE'], field: 'three paragraphs' });
    });

    it('a message sent before it comes stays where it was said', async () => {
        const p = await opened('c1');
        const reply = await send(p, p.container, 'q0');
        reply.say('r0');
        reply.end();
        await wait();
        await p.answer();
        expect(read(p.container)).toEqual(['q0', 'r0']);
    });

    it('a first message sent before it comes has its conversation, kept with its answer', async () => {
        const p = await opened(null);
        const reply = await send(p, p.container, 'q0');
        expect(p.config.getConversationManager()?.activeId).toBeTruthy();
        reply.say('r0');
        reply.end();
        await wait();
        await p.answer();
        expect(read(p.container)).toEqual(['q0', 'r0']);
        const made = [...p.disk.keys()].find((id) => id !== 'c1' && id !== 'c2')!;
        expect(p.kept(made)).toEqual(['q0', 'r0']);
    });

    it('another list asked for: the conversations on screen open and are kept until it is there', async () => {
        const w = slowBench();
        w.put('c1', 'one', 'ONE');
        w.put('c2', 'two', 'TWO');
        w.client.start();
        undo.push(() => w.client.stop());
        let history!: ReturnType<typeof useConversationManager>;
        const App = () => {
            history = useConversationManager();
            useEffect(() => { void history.init(w.manager.adapter, w.config); }, []);
            return <AparteChat config={w.config} conversationId="c1" />;
        };
        const { container } = render(<App />);
        await wait(80);
        let refuse!: (why: Error) => void;
        const refused = { ...w.manager.adapter, loadAll: () => new Promise<never>((_, no) => { refuse = no; }) };
        let asked!: Promise<unknown>;
        act(() => { asked = history.init(refused, w.config).catch((why: Error) => why.message); });
        await pick('c2');
        expect(read(container)).toEqual(['two', 'TWO']);
        const reply = await send(w, container, 'q1');
        reply.say('r1');
        reply.end();
        await wait();
        refuse(new Error('refused'));
        expect(await asked).toBe('refused');
        expect(w.kept('c2')).toEqual(['two', 'TWO', 'q1', 'r1']);
    });

    it('"New chat" clicked before it comes: a new chat it is, the conversation of the address does not open over it', async () => {
        const p = await opened('c1');
        await pick(null);
        composerOf(p.container).setValue('a new subject');
        await p.answer();
        expect({ shown: read(p.container), field: composerOf(p.container).value }).toEqual({ shown: [], field: 'a new subject' });
    });

    it('a new chat, no address: what was typed stays, and nothing opens', async () => {
        const p = await opened(null);
        composerOf(p.container).setValue('three paragraphs');
        await p.answer();
        expect({ shown: read(p.container), field: composerOf(p.container).value }).toEqual({ shown: [], field: 'three paragraphs' });
        await pick('c2');
        expect(read(p.container)).toEqual(['two', 'TWO']);
    });
});

it.each([['a new chat', undefined, []], ['another conversation', 'c2', ['two', 'TWO']]])('the page opened on a conversation, a message sent before the list came, then %s through the prop: that is what is shown', async (_what, next, shown) => {
    const w = slowBench();
    w.put('c1', 'one', 'ONE');
    w.put('c2', 'two', 'TWO');
    const answer = w.hold('list'), ready = w.manager.init();
    w.config.setConversationManager(w.manager);
    w.client.start();
    undo.push(() => w.client.stop());
    const { container, rerender } = render(<AparteChat config={w.config} conversationId="c1" />);
    await wait();
    const reply = await send(w, container, 'q1');
    reply.say('r1');
    reply.end();
    await wait();
    rerender(<AparteChat config={w.config} conversationId={next} />);
    await wait();
    answer();
    await act(() => ready);
    await wait();
    expect(read(container)).toEqual(shown);
});
