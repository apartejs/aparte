/**
 * As `saves-that-cross`: the app shows what its server answers to each save, and the answer about c1 lands once c2 is open. c2
 * keeps its words, however the app is written: its conversations all begin with the same greeting, its chat is keyed by its
 * conversation, or it writes in its list afterwards. And so does a session of the app shown in its place.
 */
import { useState } from 'react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { cleanup, render } from '@testing-library/react';
import { createChatSession, registerAllComponents, type AparteChatSession, type AparteConversation, type AparteMessage } from '@aparte/core';
import { AparteChat } from '../components/AparteChat';
import { said, slowBench } from './a-slow-store';
import { read } from './what-a-person-does';
import { noAct, pick, putWhole, send, wait, type Bench } from './a-page-that-holds-the-list';

registerAllComponents();
beforeAll(noAct);
const undo: (() => void)[] = [];
afterEach(() => { cleanup(); for (const u of undo.splice(0)) u(); });

const greeting = { id: 'welcome', role: 'assistant', content: 'Hello!', status: 'completed', timestamp: 0 } as AparteMessage;
function greets(w: Bench, id: string): void {
    const c = JSON.parse(w.disk.get(id)!) as AparteConversation;
    c.messages.unshift(greeting);
    c.tree!.messages[0]!.parentId = greeting.id;
    c.tree!.messages.unshift({ message: greeting, parentId: null });
    w.disk.set(id, JSON.stringify(c));
}
/** `given`: a session shown in place of c1, instead of c2. */
async function page({ keyed = false, greeted = false, given = undefined as ((w: Bench) => AparteChatSession) | undefined } = {}) {
    const w = slowBench();
    putWhole(w, 'c1', 'one', 'ONE');
    putWhole(w, 'c2', 'two', 'TWO');
    if (greeted) { greets(w, 'c1'); greets(w, 'c2'); }
    await w.open();
    undo.push(() => w.client.stop());
    let go!: (id: string) => void, show!: (session: AparteChatSession) => void, set!: (change: (l: AparteMessage[]) => AparteMessage[]) => void;
    let told = '', onTheirWay = 0;
    const App = () => {
        const [id, setId] = useState('c1');
        const [list, setList] = useState<AparteMessage[]>([]);
        const [session, setSession] = useState<AparteChatSession>();
        go = setId; set = setList; show = setSession;
        return <AparteChat key={keyed ? id : 'one'} config={w.config} {...(session ? { session } : { conversationId: id })} messages={list} onMessagesChange={(now) => {
            const copy = structuredClone(now), slow = said(now.at(-1)) === 'r1';
            told = `${said(now.at(-1))} ${now.at(-1)?.status}`;
            onTheirWay++;
            setTimeout(() => { onTheirWay--; setList(copy); }, slow ? 150 : 20);
        }} />;
    };
    const { container } = render(<App />);
    await wait(60);
    const reply = await send(w, container, 'q1');
    reply.say('r1');
    reply.end();
    await vi.waitFor(() => expect(told).toBe('r1 completed'));
    await wait(10);
    if (given) show(given(w)); else go('c2');
    // Every answer has landed.
    await wait(80);
    await vi.waitFor(() => expect(onTheirWay).toBe(0));
    await wait(80);
    return { w, container, write: async (change: (l: AparteMessage[]) => AparteMessage[]) => { set(change); await wait(60); }, disk: async (): Promise<string[]> => { await pick(null); await wait(60); return w.kept('c2'); } };
}

describe('the answer about c1 lands in c2', () => {
    it('as it is: c2 keeps its words', async () => {
        const p = await page();
        expect({ shown: read(p.container), c2: await p.disk() }).toEqual({ shown: ['two', 'TWO'], c2: ['two', 'TWO'] });
    });
    it('every conversation begins with the same greeting: the same', async () => {
        const p = await page({ greeted: true });
        expect({ shown: read(p.container), c2: await p.disk() }).toEqual({ shown: ['Hello!', 'two', 'TWO'], c2: ['Hello!', 'two', 'TWO'] });
    });
    it('the chat is keyed by its conversation (`key={id}`): the same', async () => {
        const p = await page({ keyed: true });
        expect({ shown: read(p.container), c2: await p.disk() }).toEqual({ shown: ['two', 'TWO'], c2: ['two', 'TWO'] });
    });
    it('then the app adds a notice to the list it holds: the same, and the notice', async () => {
        const p = await page();
        await p.write((l) => [...l, { id: 'n', role: 'assistant', content: 'a notice', timestamp: 9 } as AparteMessage]);
        expect({ shown: read(p.container), c2: (await p.disk()).slice(0, 2) }).toEqual({ shown: ['two', 'TWO', 'a notice'], c2: ['two', 'TWO'] });
    });
    it('a session of the app is shown in its place: it keeps its words', async () => {
        let session!: AparteChatSession;
        const p = await page({ given: (w) => (session = createChatSession({ config: w.config, initial: [{ id: 's1', role: 'user', content: 'on its own', timestamp: 1 }] })) });
        undo.push(() => session.dispose());
        expect({ shown: read(p.container), session: session.getMessages().map(said) }).toEqual({ shown: ['on its own'], session: ['on its own'] });
    });
});
