/**
 * The parent hands back a copy once its save is over, and one save takes longer than the next ones: the last list of the conversation
 * left lands in the one just opened, and takes nothing of it.
 */
import { useState } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render } from '@testing-library/react';
import { registerAllComponents, type AparteConversation, type AparteMessage } from '@aparte/core';
import { AparteChat } from '../components/AparteChat';
import { said, slowBench } from './a-slow-store';
import { pick, read, send, wait } from './what-a-person-does';

registerAllComponents();
const undo: (() => void)[] = [];
afterEach(() => { cleanup(); for (const u of undo.splice(0)) u(); });

function putWhole(w: ReturnType<typeof slowBench>, id: string, ...texts: string[]): void {
    w.put(id, ...texts);
    const c = JSON.parse(w.disk.get(id)!) as AparteConversation;
    c.tree = { headId: c.messages.at(-1)!.id, messages: c.messages.map((message, i) => ({ message, parentId: i === 0 ? null : c.messages[i - 1]!.id })) } as never;
    w.disk.set(id, JSON.stringify(c));
}

describe.each([['the messages come with the list', false], ['the messages are read as it opens', true]] as const)('%s', (_a, split) => {
    it.each([['its last list, slower to save', 'last'], ['the empty list, slower to save', 'empty'], ['the same time for all, the reply still being written', 'during']] as const)('%s', async (_b, which) => {
        const w = slowBench({ split });
        putWhole(w, 'c1', 'one', 'ONE');
        putWhole(w, 'c2', 'two', 'TWO');
        await w.open();
        undo.push(() => w.client.stop());
        const App = () => {
            const [list, setList] = useState<AparteMessage[]>([]);
            return <AparteChat config={w.config} conversationId="c1" messages={list} onMessagesChange={(now) => {
                const words = now.map(said);
                const copy = structuredClone(now);
                const slow = which === 'last' ? words.at(-1) === 'r1' : which === 'empty' ? words.length === 0 : false;
                setTimeout(() => setList(copy), slow ? 120 : 20);
            }} />;
        };
        const { container } = render(<App />);
        await wait(60);
        const reply = await send(w, container, 'q1');
        reply.say('r1');
        if (which !== 'during') reply.end();
        await wait(30);
        await pick('c2');
        await wait(200);
        const shown = read(container);
        await pick(null);
        await wait(60);
        expect({ shown, c2: w.kept('c2') }).toEqual({ shown: ['two', 'TWO'], c2: ['two', 'TWO'] });
    });
});
