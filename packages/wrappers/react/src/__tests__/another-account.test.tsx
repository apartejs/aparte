/**
 * The page of the documentation. The person changes account, or the app reads its list again: `init()` is called once more, and
 * "it replaces the manager" (its own comment). The conversation that is open stays on the screen: what is said in it is kept
 * where it is, as it is when the chat is given another config.
 */
import { useEffect, useState } from 'react';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { cleanup, render } from '@testing-library/react';
import { registerAllComponents } from '@aparte/core';
import { AparteChat } from '../components/AparteChat';
import { useConversationManager } from '../hooks/useConversationManager';
import { slowBench } from './a-slow-store';
import { read } from './what-a-person-does';
import { noAct, pick, putWhole, send, wait } from './a-page-that-holds-the-list';

registerAllComponents();
beforeAll(noAct);
const undo: (() => void)[] = [];
afterEach(() => { cleanup(); for (const u of undo.splice(0)) u(); });

async function page({ split, same }: { split: boolean; same: boolean }) {
    const mine = slowBench({ split }), theirs = same ? mine : slowBench({ split });
    putWhole(mine, 'c1', 'one', 'ONE');
    if (!same) putWhole(theirs, 'd1', 'deux', 'DEUX');
    mine.client.start();
    undo.push(() => mine.client.stop());
    let change!: (n: number) => void;
    const App = () => {
        const history = useConversationManager();
        const [n, set] = useState(0);
        change = set;
        useEffect(() => { void history.init((n === 0 ? mine : theirs).manager.adapter, mine.config); }, [n]);
        return <AparteChat config={mine.config} />;
    };
    const { container } = render(<App />);
    await wait(60);
    await pick('c1');
    await wait();
    expect(read(container)).toEqual(['one', 'ONE']);
    return { mine, theirs, container, change: async () => { change(1); await wait(80); }, everywhere: () => [...mine.disk.values(), ...theirs.disk.values()].join(' ') };
}

describe.each([['the messages come with the list', false], ['the messages are read as it opens', true]] as const)('%s', (_how, split) => {
    it('another account during a reply: what was being written is kept with its question', async () => {
        const p = await page({ split, same: false });
        const reply = await send(p.mine, p.container, 'q1');
        reply.say('half');
        await wait();
        await p.change();
        if (!reply.cut) { reply.say(' and the rest'); reply.end(); }
        await wait(60);
        await pick('d1');
        await wait(60);
        expect({ shown: read(p.container), kept: p.everywhere().includes('half') }).toEqual({ shown: ['deux', 'DEUX'], kept: true });
    });
    it('another account, then a message in the conversation still on the screen', async () => {
        const p = await page({ split, same: false });
        await p.change();
        const reply = await send(p.mine, p.container, 'said after');
        reply.say('answered after');
        reply.end();
        await wait(60);
        const shown = read(p.container);
        await pick('d1');
        await wait(60);
        expect({ shown, question: p.everywhere().includes('said after'), answer: p.everywhere().includes('answered after') })
            .toEqual({ shown: ['one', 'ONE', 'said after', 'answered after'], question: true, answer: true });
    });
    it('the same store read again during a reply', async () => {
        const p = await page({ split, same: true });
        const reply = await send(p.mine, p.container, 'q1');
        reply.say('half');
        await wait();
        await p.change();
        if (!reply.cut) { reply.say(' and the rest'); reply.end(); }
        await wait(60);
        await pick(null);
        await wait(60);
        expect(p.mine.kept('c1').join(' | ')).toMatch(/^one \| ONE \| q1 \| half/);
    });
});
