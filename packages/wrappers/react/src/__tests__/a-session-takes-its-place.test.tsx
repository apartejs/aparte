/**
 * The page of our docs with a session, `useChatSession({ conversation })` given to `<AparteChat session>`, twice: a panel, then a
 * full page on the same conversation, in the same render or with both there for a moment (a page transition). What the panel left
 * is there: the question is asked, a payment nobody saw end is asked about, the words received are read.
 */
import { useState } from 'react';
import { afterEach, expect, it, vi } from 'vitest';
import { act, cleanup, render } from '@testing-library/react';
import { registerAllComponents, sessionOf } from '@aparte/core';
import { AparteChat } from '../components/AparteChat';
import { useChatSession } from '../hooks/useChatSession';
import { slowBench } from './a-slow-store';
import { read, send, wait } from './what-a-person-does';

registerAllComponents();
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

const space = async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const w = slowBench(), ran: string[] = [];
    for (const name of ['pay', 'slow']) w.config.registerTool({ name, description: name, inputSchema: { type: 'object', properties: {} }, needsApproval: true }, async (call) => { ran.push(call.id); if (name === 'slow') await new Promise((r) => { setTimeout(r, 3000); }); return { toolCallId: call.id, content: 'paid' }; });
    await w.manager.init();
    let set!: (panel: boolean, full: boolean) => void;
    const Panel = ({ onId }: { onId(id: string): void }) => { const session = useChatSession({ config: w.config, conversation: { manager: w.manager, onCreated: onId } }); return <AparteChat id="panel" config={w.config} session={session} />; };
    const Full = ({ id }: { id: string }) => { const session = useChatSession({ config: w.config, conversation: { manager: w.manager, id } }); return <AparteChat id="full" config={w.config} session={session} />; };
    const App = () => {
        const [on, setOn] = useState({ panel: true, full: false }), [id, setId] = useState<string | null>(null);
        set = (panel, full) => setOn({ panel, full });
        return <>{on.panel ? <Panel onId={setId} /> : null}{on.full && id ? <Full id={id} /> : null}</>;
    };
    const { container } = render(<App />);
    await wait();
    const asks = (id: string): string[] => sessionOf(container.querySelector(id)!)?.getSnapshot().waiting.map((x) => x.id) ?? [];
    return { w, ran, container, show: (panel: boolean, full: boolean) => act(() => set(panel, full)), asks };
};
const swap = async (s: Awaited<ReturnType<typeof space>>, both: number): Promise<void> => {
    if (both) { s.show(true, true); await wait(both); }
    s.show(false, true);
    await wait(250);
};

it.each([['a question open', 'pay', 0], ['a question open', 'pay', 100], ['a payment at work', 'slow', 0], ['a payment at work', 'slow', 100]] as const)('%s (%s), both there for %i ms: the full page asks about it', async (_what, tool, both) => {
    const s = await space();
    const reply = await send(s.w, s.container.querySelector('#panel')!, 'buy');
    await act(async () => { reply.say('I pay. '); reply.tool('c1', tool); reply.end(); });
    await vi.waitFor(() => expect(s.asks('#panel')).toEqual(['c1']));
    await wait(60);
    if (tool === 'slow') {
        await act(async () => { void sessionOf(s.container.querySelector('#panel')!)!.answer('c1', { action: 'accept' }); });
        await vi.waitFor(() => expect(s.ran).toEqual(['c1']));
        await wait(60);
    }
    await swap(s, both);
    expect({ asks: s.asks('#full'), ran: s.ran.length }).toEqual({ asks: ['c1'], ran: tool === 'slow' ? 1 : 0 });
});

it.each([0, 100])('a reply was being written, both there for %i ms: the words received are on the full page', async (both) => {
    const s = await space();
    const reply = await send(s.w, s.container.querySelector('#panel')!, 'tell me');
    await act(async () => { reply.say('one two '); });
    await wait(60);
    await swap(s, both);
    expect(read(s.container.querySelector('#full')!).map((t) => t.trim())).toEqual(['tell me', 'one two']);
});
