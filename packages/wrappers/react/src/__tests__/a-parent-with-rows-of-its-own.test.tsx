/**
 * The parent keeps ROWS of its own (its database's shape) and hands `rows.map(toMessage)`: a new array at each of its renders,
 * nothing late. The person opens another conversation; the parent renders again for a reason of its own (a clock, a title).
 */
import { useState } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { act, cleanup, render } from '@testing-library/react';
import { registerAllComponents, type AparteMessage } from '@aparte/core';
import { AparteChat } from '../components/AparteChat';
import { slowBench } from './a-slow-store';
import { pick, read, send, wait } from './what-a-person-does';

registerAllComponents();
const undo: (() => void)[] = [];
afterEach(() => { cleanup(); for (const u of undo.splice(0)) u(); });

describe.each([['the messages come with the list', false], ['the messages are read as it opens', true]] as const)('%s', (_how, split) => {
    it.each([['a reply was written in the first', true], ['nothing was said', false]] as const)('%s, then another conversation, then any render of the parent: it keeps its words', async (_what, said) => {
        const w = slowBench({ split });
        w.put('c1', 'one', 'ONE');
        w.put('c2', 'two', 'TWO');
        await w.open();
        undo.push(() => w.client.stop());
        let tick!: (n: (t: number) => number) => void;
        const App = () => {
            const [rows, setRows] = useState<{ body: string }[]>([]);
            const [, set] = useState(0);
            tick = set;
            const list = rows.map((r) => JSON.parse(r.body) as AparteMessage);
            return <AparteChat config={w.config} conversationId="c1" messages={list} onMessagesChange={(now) => setRows(now.map((m) => ({ body: JSON.stringify(m) })))} />;
        };
        const { container } = render(<App />);
        await wait();
        if (said) {
            const reply = await send(w, container, 'q1');
            reply.say('r1');
            reply.end();
            await wait(60);
        }
        await pick('c2');
        await wait(60);
        const opened = read(container);
        act(() => tick((n) => n + 1));
        await wait(60);
        const after = read(container);
        await pick(null);
        await wait();
        expect({ opened, after, c2: w.kept('c2') }).toEqual({ opened: ['two', 'TWO'], after: ['two', 'TWO'], c2: ['two', 'TWO'] });
    });
});
