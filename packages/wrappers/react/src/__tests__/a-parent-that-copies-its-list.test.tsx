/**
 * An app that makes its list again at each of its renders (`rows.map(…)`, `structuredClone`, a store that copies): the list it
 * gives says nothing new of what the chat is doing. The question just sent stays, and the reply loses no word.
 */
import { useState } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { act, cleanup, render } from '@testing-library/react';
import { registerAllComponents, type AparteMessage } from '@aparte/core';
import { AparteChat } from '../components/AparteChat';
import { slowBench } from './a-slow-store';
import { composerOf, read, wait } from './what-a-person-does';

registerAllComponents();
const undo: (() => void)[] = [];
afterEach(() => { cleanup(); for (const u of undo.splice(0)) u(); });

describe.each([['a new array of the same messages', (m: AparteMessage) => m], ['a copy of each message', (m: AparteMessage) => ({ ...m })], ['a copy of everything in them', (m: AparteMessage) => structuredClone(m)]] as const)('%s', (_how, copy) => {
    async function open(late: number) {
        const w = slowBench();
        w.client.start();
        undo.push(() => w.client.stop());
        let tick!: (n: (t: number) => number) => void;
        const App = () => {
            const [rows, setRows] = useState<AparteMessage[]>([]);
            const [, set] = useState(0);
            tick = set;
            const told = (now: AparteMessage[]) => { const saved = now.map(copy); if (late) setTimeout(() => setRows(saved), late); else setRows(saved); };
            return <AparteChat config={w.config} messages={rows.map(copy)} onMessagesChange={told} />;
        };
        const { container } = render(<App />);
        await wait();
        return { w, container, tick: () => act(() => tick((n) => n + 1)) };
    }

    it('the app renders between the question and the first word: the question stays', async () => {
        const { w, container, tick } = await open(0);
        const composer = composerOf(container);
        act(() => { composer.setValue('q1'); composer.submit(); });
        tick();
        await wait();
        tick();
        await wait();
        expect(w.replies).toHaveLength(1);
        w.replies[0]!.say('r1');
        await wait();
        w.replies[0]!.end();
        await wait(60);
        tick();
        await wait();
        expect(read(container)).toEqual(['q1', 'r1']);
    });

    it.each([0, 25])('its answer %i ms late: no word of the reply is lost', async (late) => {
        const { w, container } = await open(late);
        const composer = composerOf(container);
        act(() => { composer.setValue('q1'); composer.submit(); });
        await wait();
        const words = Array.from({ length: 40 }, (_, i) => `w${i} `);
        for (const word of words) { act(() => w.replies[0]!.say(word)); await wait(3); }
        w.replies[0]!.end();
        await wait(120);
        expect(read(container)).toEqual(['q1', words.join('').trim()]);
    });

    it('and what the app itself takes out, or edits, is its word', async () => {
        const w = slowBench();
        let set!: (m: AparteMessage[]) => void;
        const first: AparteMessage[] = [{ id: 'u', role: 'user', content: 'one', timestamp: 1 }, { id: 'a', role: 'assistant', content: 'ONE', timestamp: 2, status: 'completed' }];
        const App = () => { const [rows, setRows] = useState(first); set = setRows; return <AparteChat config={w.config} messages={rows.map(copy)} onMessagesChange={setRows} />; };
        const { container } = render(<App />);
        await wait();
        act(() => set([first[0]!, { ...first[1]!, content: 'edited' }]));
        await wait();
        expect(read(container)).toEqual(['one', 'edited']);
        act(() => set([first[0]!]));
        await wait();
        expect(read(container)).toEqual(['one']);
        act(() => set([]));
        await wait();
        expect(read(container)).toEqual([]);
    });
});
