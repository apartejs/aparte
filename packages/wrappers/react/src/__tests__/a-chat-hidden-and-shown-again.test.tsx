/**
 * React lets go of a component's effects and runs them again without unmounting it: an `<Activity>` hidden
 * then shown, and StrictMode in development. The chat it takes back is the one it had: its conversation, the
 * text being typed, and in StrictMode the reply being written.
 */
import { Activity, StrictMode, useEffect, useState } from 'react';
import { flushSync } from 'react-dom';
import { afterEach, expect, it, vi } from 'vitest';
import { act, cleanup, render } from '@testing-library/react';
import { AparteClient, createChatSession, registerAllComponents } from '@aparte/core';
import { AparteChat } from '../components/AparteChat';
import { said, sessionBench, type Reply } from './a-session-bench';

registerAllComponents();
const undo: (() => void)[] = [];
afterEach(() => { cleanup(); for (const u of undo.splice(0)) u(); });
const wait = (ms = 40): Promise<void> => act(() => new Promise<void>((r) => { setTimeout(r, ms); }));
type Composer = HTMLElement & { value: string; setValue(v: string): void; submit(): void };
const composerOf = (chat: ParentNode) => chat.querySelector<Composer>('aparte-composer')!;
const read = (chat: ParentNode) => [...chat.querySelectorAll('aparte-chat-bubble')].map((b) => [...b.querySelectorAll('.aparte-segments, .aparte-content')].map((e) => e.textContent?.trim()).join(''));

async function world() {
    const w = sessionBench();
    await w.manager.init();
    w.config.setConversationManager(w.manager);
    const client = new AparteClient({ config: w.config });
    client.start();
    undo.push(() => client.stop());
    const send = async (chat: ParentNode, text: string): Promise<Reply> => {
        const n = w.replies.length;
        composerOf(chat).setValue(text);
        composerOf(chat).submit();
        await vi.waitFor(() => expect(w.replies).toHaveLength(n + 1));
        return w.replies.at(-1)!;
    };
    return { ...w, send };
}

// `Activity` came with React 19.2: on an older one there is nothing to hide a chat with.
const hides = typeof Activity !== 'undefined';

it.runIf(hides)('hidden and shown again, with nothing told of its conversation: the same one, and the draft', async () => {
    const w = await world();
    let show!: (on: boolean) => void;
    const App = () => {
        const [on, set] = useState(true);
        show = set;
        return <Activity mode={on ? 'visible' : 'hidden'}><AparteChat config={w.config} /></Activity>;
    };
    const { container } = render(<App />);
    await wait();
    const reply = await w.send(container, 'q1');
    reply.say('r1');
    reply.end();
    await wait();
    composerOf(container).setValue('not sent yet');
    act(() => show(false));
    await wait();
    act(() => show(true));
    await wait();
    expect(read(container)).toEqual(['q1', 'r1']);
    expect(composerOf(container).value).toBe('not sent yet');
    (await w.send(container, 'q2')).end();
    await wait();
    expect(w.manager.conversations).toHaveLength(1);
    expect(w.manager.conversations[0]!.messages.slice(0, 3).map(said)).toEqual(['q1', 'r1', 'q2']);
});

it.runIf(hides)('the same with its conversation id bound, a reply cut as it was hidden', async () => {
    const w = await world();
    let show!: (on: boolean) => void;
    const App = () => {
        const [on, set] = useState(true);
        const [id, setId] = useState<string | null>(null);
        show = set;
        return <Activity mode={on ? 'visible' : 'hidden'}><AparteChat config={w.config} conversationId={id} onConversationCreated={setId} /></Activity>;
    };
    const { container } = render(<App />);
    await wait();
    (await w.send(container, 'q1')).say('half');
    await wait();
    composerOf(container).setValue('not sent yet');
    act(() => show(false));
    await wait();
    act(() => show(true));
    await wait();
    // An unmounted chat stops its reply; what came is kept, and says so.
    expect(read(container)).toEqual(['q1', 'half']);
    expect(composerOf(container).value).toBe('not sent yet');
    expect(w.manager.conversations).toHaveLength(1);
});

it('StrictMode: two chats that change places while one answers, the reply goes on', async () => {
    const w = await world();
    let place!: (order: string[]) => void;
    const App = () => {
        const [order, set] = useState(['a', 'b']);
        place = set;
        return <>{order.map((key) => <AparteChat key={key} id={`chat-${key}`} config={w.config} />)}</>;
    };
    const { container } = render(<StrictMode><App /></StrictMode>);
    await wait();
    const reply = await w.send(container.querySelector('#chat-a')!, 'q1');
    reply.say('half');
    await wait();
    act(() => flushSync(() => place(['b', 'a'])));
    await wait();
    expect(reply.cut).toBe(false);
    reply.say(' whole');
    reply.end();
    await wait();
    expect(read(container.querySelector('#chat-a')!)).toEqual(['q1', 'half whole']);
});

it.runIf(hides)('hidden with a message that waited for the reply: it is back in the field, unsent', async () => {
    const w = await world();
    w.config.setQueueWhileStreaming(true);
    let show!: (on: boolean) => void;
    const App = () => {
        const [on, set] = useState(true);
        show = set;
        return <Activity mode={on ? 'visible' : 'hidden'}><AparteChat config={w.config} /></Activity>;
    };
    const { container } = render(<App />);
    await wait();
    (await w.send(container, 'q1')).say('half');
    await wait();
    const composer = composerOf(container) as Composer & { queue(): void };
    composer.setValue('q2');
    composer.queue();
    act(() => show(false));
    await wait();
    act(() => show(true));
    await wait();
    expect(composer.value).toBe('q2');
    expect(w.replies).toHaveLength(1);
});

it.each([false, true])('drawn elsewhere during its reply (StrictMode: %s): the half that came is there, and the model reads it', async (strict) => {
    const w = await world();
    const { id } = await w.manager.createNew('c1');
    let full!: (on: boolean) => void;
    const App = () => {
        const [on, set] = useState(false);
        full = set;
        const chat = <AparteChat config={w.config} conversationId={id} />;
        return on ? <main>{chat}</main> : <aside>{chat}</aside>;
    };
    const { container } = render(strict ? <StrictMode><App /></StrictMode> : <App />);
    await wait();
    (await w.send(container, 'q1')).say('half');
    await wait();
    act(() => full(true));
    await wait();
    expect(read(container)).toEqual(['q1', 'half']);
    (await w.send(container, 'q2')).end();
    await wait();
    expect(JSON.stringify(w.requests.at(-1)!.messages)).toContain('half');
});

it("a session the app closes in an effect of its own does not empty the parent's list", async () => {
    const w = await world();
    const told: string[][] = [];
    let show!: (on: boolean) => void;
    const Own = () => {
        const [session] = useState(() => createChatSession({ config: w.config }));
        useEffect(() => () => session.dispose(), []);
        return <AparteChat session={session} onMessagesChange={(list) => { told.push(list.map(said)); }} />;
    };
    const App = () => {
        const [on, set] = useState(true);
        show = set;
        return on ? <Own /> : null;
    };
    const { container } = render(<App />);
    await wait();
    const reply = await w.send(container, 'q1');
    reply.say('r1');
    reply.end();
    await wait();
    act(() => show(false));
    await wait();
    expect(told.at(-1)).toEqual(['q1', 'r1']);
});
