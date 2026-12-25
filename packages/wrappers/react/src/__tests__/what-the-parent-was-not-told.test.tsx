/**
 * What the chat adds, a question, the reply about to be written, a message of an advisor, is not reported by `onMessagesChange`
 * before its reply begins. A parent that hands a list of its own making meanwhile (`[...m]`, `rows.map(…)`) has not taken it out:
 * it never heard of it.
 */
import { useState } from 'react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { cleanup, render } from '@testing-library/react';
import { registerAllComponents, type AparteChatImperativeApi, type AparteMessage } from '@aparte/core';
import { AparteChat } from '../components/AparteChat';
import { slowBench } from './a-slow-store';
import { composerOf, read } from './what-a-person-does';
import { noAct, pick, send, wait } from './a-page-that-holds-the-list';

registerAllComponents();
beforeAll(noAct);
const undo: (() => void)[] = [];
afterEach(() => { cleanup(); for (const u of undo.splice(0)) u(); });

const parents = {
    'the very list it is told': { keep: (l: AparteMessage[]) => l, give: (l: AparteMessage[]) => l },
    'a new array ([...m])': { keep: (l: AparteMessage[]) => [...l], give: (l: AparteMessage[]) => l },
    'a list built at each render (rows.map)': { keep: (l: AparteMessage[]) => l, give: (l: AparteMessage[]) => l.map((m) => ({ ...m })) },
};
/** The key takes 40 ms to come (a vault, a token asked of a server), and the page follows the field to draw its Send button. */
async function page(kind: keyof typeof parents) {
    const w = slowBench();
    await w.open();
    w.config.setKeyProvider(async () => { await wait(40); return 'k'; });
    undo.push(() => w.client.stop());
    let chat!: AparteChatImperativeApi;
    const App = () => {
        const [id, setId] = useState<string | null>(null);
        const [list, setList] = useState<AparteMessage[]>([]);
        const [canSend, setCanSend] = useState(false);
        return <><AparteChat ref={(r) => { if (r) chat = r; }} config={w.config} conversationId={id} onConversationCreated={setId}
            messages={parents[kind].give(list)} onMessagesChange={(m) => setList(parents[kind].keep(m))}
            onComposerChange={({ state }) => setCanSend(state.value.trim() !== '')} /><button disabled={!canSend}>Send</button></>;
    };
    const { container } = render(<App />);
    await wait();
    const reply = await send(w, container, 'q1');
    reply.say('r1');
    reply.end();
    await wait(80);
    expect(read(container)).toEqual(['q1', 'r1']);
    return { ...w, container, chat: () => chat, disk: async (): Promise<string[]> => { const [id] = [...w.disk.keys()]; await pick(null); await wait(80); return w.kept(id!); } };
}

describe.each(Object.keys(parents) as (keyof typeof parents)[])('a parent that hands back %s', (kind) => {
    it('a second message: it stays, and so does its reply', async () => {
        const p = await page(kind);
        const reply = await send(p, p.container, 'q2');
        reply.say('r2');
        reply.end();
        await wait(80);
        const shown = read(p.container);
        expect({ shown, disk: await p.disk() }).toEqual({ shown: ['q1', 'r1', 'q2', 'r2'], disk: ['q1', 'r1', 'q2', 'r2'] });
    });
    it('the question is edited: the new reply is there', async () => {
        const p = await page(kind);
        const el = p.container.querySelector<HTMLElement>('[data-aparte-chat]')!, first = el.querySelector('aparte-chat-bubble')!.getAttribute('message-id')!;
        el.dispatchEvent(new CustomEvent('aparte-edit', { bubbles: true, composed: true, detail: { messageId: first, content: 'q2', targetId: el.id } }));
        await vi.waitFor(() => expect(p.replies).toHaveLength(2));
        p.replies[1]!.say('r2');
        p.replies[1]!.end();
        await wait(80);
        const shown = read(p.container);
        expect({ shown, disk: await p.disk() }).toEqual({ shown: ['q2', 'r2'], disk: ['q2', 'r2'] });
    });
    it('an advisor writes (`appendMessage`, as the guide says), then the person types a letter: the advisor\'s message stays', async () => {
        const p = await page(kind);
        p.chat().appendMessage({ id: 'marie', role: 'assistant', author: { name: 'Marie', type: 'human' }, content: 'I take over', timestamp: 9 } as AparteMessage);
        await wait(60);
        composerOf(p.container).setValue('t');
        await wait(60);
        const shown = read(p.container);
        composerOf(p.container).setValue('');
        expect({ shown, disk: await p.disk() }).toEqual({ shown: ['q1', 'r1', 'I take over'], disk: ['q1', 'r1', 'I take over'] });
    });
});

describe.each(Object.keys(parents) as (keyof typeof parents)[])('a loop of the app\'s own, as the guide writes it, and a parent that hands back %s', (kind) => {
    it('the question stays, and so does the reply, whose first word takes 60 ms', async () => {
        let chat!: AparteChatImperativeApi;
        async function* words(): AsyncIterable<string> { await wait(60); yield 'the '; yield 'reply'; }
        const App = () => {
            const [list, setList] = useState<AparteMessage[]>([]);
            const [canSend, setCanSend] = useState(false);
            return <><AparteChat ref={(r) => { if (r) chat = r; }} messages={parents[kind].give(list)} onMessagesChange={(m) => setList(parents[kind].keep(m))}
                onComposerChange={({ state }) => setCanSend(state.value.trim() !== '')}
                onMessageSent={() => {
                    chat.appendMessage({ id: 'r', role: 'assistant', content: '', timestamp: Date.now() });
                    void chat.injectTokenStream('r', words());
                }} /><button disabled={!canSend}>Send</button></>;
        };
        const { container } = render(<App />);
        await wait();
        composerOf(container).setValue('q');
        await wait(20);
        composerOf(container).submit();
        await wait(200);
        expect(read(container)).toEqual(['q', 'the reply']);
    });
});
