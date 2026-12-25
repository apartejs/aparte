/**
 * The page of our docs, `useAparteClient()` beside `<AparteChat>`, twice: a panel, then a full page on the same conversation. The
 * person allowed a payment, which takes its time, and enlarges the panel. The full page asks about it: nobody saw it end.
 */
import { useState } from 'react';
import { afterEach, expect, it, vi } from 'vitest';
import { act, cleanup, render } from '@testing-library/react';
import { AparteConversationManager, registerAllComponents, sessionOf } from '@aparte/core';
import { AparteChat } from '../components/AparteChat';
import { useAparteClient } from '../hooks/useAparteClient';
import { slowBench } from './a-slow-store';
import { send, wait } from './what-a-person-does';

registerAllComponents();
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

it.each([['a question open', 'pay'], ['a payment at work', 'slow']])('%s, and the panel is enlarged: the full page asks about it', async (_what, tool) => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const w = slowBench(), ran: string[] = [];
    for (const name of ['pay', 'slow']) w.config.registerTool({ name, description: name, inputSchema: { type: 'object', properties: {} }, needsApproval: true }, async (call) => { ran.push(call.id); if (name === 'slow') await new Promise((r) => { setTimeout(r, 3000); }); return { toolCallId: call.id, content: 'paid' }; });
    await w.manager.init();
    w.config.setConversationManager(w.manager as AparteConversationManager);
    let enlarge!: () => void;
    const Panel = ({ onId }: { onId(id: string): void }) => { useAparteClient({ config: w.config }); return <AparteChat id="panel" config={w.config} onConversationCreated={onId} />; };
    const Full = ({ id }: { id: string | null }) => { useAparteClient({ config: w.config }); return <AparteChat id="full" config={w.config} conversationId={id} />; };
    const App = () => {
        const [full, setFull] = useState(false), [id, setId] = useState<string | null>(null);
        enlarge = () => setFull(true);
        return full ? <Full id={id} /> : <Panel onId={setId} />;
    };
    const { container } = render(<App />);
    await wait();
    const asks = (id: string): string[] => sessionOf(container.querySelector(id)!)?.getSnapshot().waiting.map((x) => x.id) ?? [];
    const reply = await send(w, container.querySelector('#panel')!, 'buy');
    await act(async () => { reply.say('I pay. '); reply.tool('c1', tool); reply.end(); });
    await vi.waitFor(() => expect(asks('#panel')).toEqual(['c1']));
    await wait();
    if (tool === 'slow') {
        await act(async () => { void sessionOf(container.querySelector('#panel')!)!.answer('c1', { action: 'accept' }); });
        await vi.waitFor(() => expect(ran).toEqual(['c1']));
        await wait();
    }
    act(() => enlarge());
    await wait(200);
    expect({ asked: asks('#full'), row: container.querySelector('#full [data-segment-id="tool-c1"]')?.getAttribute('data-status') }).toEqual({ asked: ['c1'], row: 'awaiting-approval' });
});
