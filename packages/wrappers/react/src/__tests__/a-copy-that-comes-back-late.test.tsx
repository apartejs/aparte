/**
 * An app that saves each list it is told on its server, and shows what the server answers. The answer is a copy, and comes back a
 * little late: the person has asked something else meanwhile, or opened another conversation and come back. Nothing that came since
 * is taken out. Nor where the rows of the app keep the words alone, with neither `status` nor `isStreaming`.
 */
import { useState } from 'react';
import { flushSync } from 'react-dom';
import { afterEach, beforeAll, expect, it, vi } from 'vitest';
import { cleanup, render } from '@testing-library/react';
import { registerAllComponents, type AparteChatImperativeApi, type AparteMessage } from '@aparte/core';
import { AparteChat } from '../components/AparteChat';
import { said, slowBench } from './a-slow-store';
import { composerOf, read } from './what-a-person-does';
import { noAct, pick, putWhole, send, wait } from './a-page-that-holds-the-list';

registerAllComponents();
beforeAll(noAct);
const undo: (() => void)[] = [];
afterEach(() => { cleanup(); for (const u of undo.splice(0)) u(); });
type Set = (list: AparteMessage[]) => void;
async function page(answer: (told: AparteMessage[], set: Set) => void) {
    const w = slowBench();
    putWhole(w, 'c1', 'one', 'ONE');
    putWhole(w, 'c2', 'two', 'TWO');
    await w.open();
    w.config.setQueueWhileStreaming(true);
    undo.push(() => w.client.stop());
    const App = () => {
        const [list, setList] = useState<AparteMessage[]>([]);
        return <AparteChat config={w.config} conversationId="c1" messages={list} onMessagesChange={(told) => answer(told, setList)} />;
    };
    const { container } = render(<App />);
    await wait(200);
    return { ...w, container, disk: async (): Promise<string[]> => { await pick(null); await wait(350); return w.kept('c1').map((t) => t.trim()); } };
}
const late = (ms: number) => (told: AparteMessage[], set: Set): void => { const copy = structuredClone(told); setTimeout(() => set(copy), ms); };

it.each([['shows the answer alone', late(150)], ['shows its own list, then the answer', (told: AparteMessage[], set: Set) => { set(told); late(150)(told, set); }]] as const)('an app that %s: a question sent meanwhile stays, and its reply is whole', async (_how, answer) => {
    const p = await page(answer);
    const first = await send(p, p.container, 'q1');
    first.say('r1');
    composerOf(p.container).setValue('q2');
    await wait(5);
    (composerOf(p.container) as unknown as { queue(): void }).queue();
    await wait(10);
    first.end();
    await vi.waitFor(() => expect(p.replies).toHaveLength(2));
    for (const word of ['a ', 'b ', 'c ', 'd ', 'e ', 'f ', 'g ', 'h ', 'i ', 'j ']) { p.replies[1]!.say(word); await wait(25); }
    p.replies[1]!.end();
    await wait(300);
    const all = ['one', 'ONE', 'q1', 'r1', 'q2', 'a b c d e f g h i j'];
    expect({ shown: read(p.container), disk: await p.disk() }).toEqual({ shown: all, disk: all });
});

it('the answer about half a reply lands once the conversation was left and opened again: the rest stays', async () => {
    let on = 0;
    const p = await page((told, set) => { on++; late(said(told.at(-1)) === 'half' ? 300 : 10)(told, (list) => { on--; set(list); }); });
    const reply = await send(p, p.container, 'q1');
    reply.say('half');
    await wait(30);
    reply.say(' and the rest');
    reply.end();
    await wait(40);
    await pick('c2');
    await pick('c1');
    await vi.waitFor(() => expect(on).toBe(0));
    await wait(60);
    expect({ shown: read(p.container), disk: await p.disk() }).toEqual({ shown: ['one', 'ONE', 'q1', 'half and the rest'], disk: ['one', 'ONE', 'q1', 'half and the rest'] });
});

it('rows that keep the words alone, drawn between two words and the frame that tells them: no word is lost', async () => {
    let chat!: AparteChatImperativeApi, draw!: () => void;
    const App = () => {
        const [rows, setRows] = useState<AparteMessage[]>([]);
        const [, set] = useState(0);
        draw = () => set((n) => n + 1);
        return <AparteChat ref={(r) => { if (r) chat = r; }} messages={rows.map(({ id, role, content, segments, timestamp }) => ({ id, role, content, segments, timestamp }))} onMessagesChange={setRows} />;
    };
    render(<App />);
    await wait();
    chat.appendMessage({ id: 'u', role: 'user', content: 'go', timestamp: 1 });
    chat.appendMessage({ id: 'r', role: 'assistant', content: '', timestamp: 2, status: 'streaming' });
    chat.addSegment({ id: 's', type: 'text', content: 'one ' });
    await wait(60);
    chat.appendToSegment('s', 'two ');
    flushSync(() => draw());
    await Promise.resolve();
    chat.appendToSegment('s', 'three');
    await wait(60);
    expect(said((chat.getMessages() as AparteMessage[]).find((m) => m.id === 'r'))).toBe('one two three');
});
