/**
 * A page's component holds the client (`useAparteClient`) and draws the chat. On a mount React runs the chat's effects before its
 * parent's: a conversation the manager holds in memory already is opened, and says so, before the client listens. What waits in
 * it is asked all the same.
 */
import { useState } from 'react';
import { afterEach, expect, it, vi } from 'vitest';
import { act, cleanup, render } from '@testing-library/react';
import { AparteConfig, AparteConversationManager, registerAllComponents, sessionOf, type AparteConversation } from '@aparte/core';
import { AparteChat } from '../components/AparteChat';
import { useAparteClient } from '../hooks/useAparteClient';

registerAllComponents();
afterEach(() => { cleanup(); vi.restoreAllMocks(); });
const wait = (ms = 40): Promise<void> => act(() => new Promise<void>((r) => { setTimeout(r, ms); }));

it.each([['the app holds the client', false], ['the page holds the client', true]] as const)('%s: a question left open is asked when the page comes back', async (_who, inThePage) => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const row = JSON.stringify({
        id: 'c', title: 'c', createdAt: 1, updatedAt: 1, schemaVersion: 2,
        messages: [{ id: 'u', role: 'user', content: 'pay', timestamp: 1 }, { id: 'r', role: 'assistant', content: '', timestamp: 2, status: 'completed', model: { providerId: 'p', modelId: 'm' },
            segments: [{ id: 'tool-c1', type: 'tool_call', toolCall: { id: 'c1', name: 'pay', input: {} }, messageId: 'r', index: 0, status: 'awaiting-approval' }] }],
    });
    const manager = new AparteConversationManager({ loadAll: async () => [JSON.parse(row) as AparteConversation], save: async () => { /* none */ }, delete: async () => { /* none */ } });
    await manager.init();
    const config = new AparteConfig();
    config.registerAIProvider({ id: 'p', getMetadata: () => ({ id: 'p', name: 'P' }), getModels: () => [{ id: 'm', name: 'M' }], chat: async () => '' } as never);
    config.setModelConfig({ defaultProvider: 'p', defaultModel: 'm' });
    config.setTransport({ chat: async () => new ReadableStream({ start(c) { c.close(); } }) } as never);
    config.setConversationManager(manager);
    config.registerTool({ name: 'pay', description: 'Pay', inputSchema: { type: 'object', properties: {} }, needsApproval: true }, async (call) => ({ toolCallId: call.id, content: 'paid' }));
    const Client = () => { useAparteClient({ config }); return null; };
    const Page = () => <AparteChat id="chat" config={config} conversationId="c" />;
    const PageWithItsClient = () => { useAparteClient({ config }); return <Page />; };
    let show!: (on: boolean) => void;
    const App = () => { const [on, set] = useState(true); show = set; return <>{inThePage ? null : <Client />}{on ? (inThePage ? <PageWithItsClient /> : <Page />) : null}</>; };
    const { container } = render(<App />);
    await wait(80);
    const asks = (): string[] => sessionOf(container.querySelector('#chat')!)?.getSnapshot().waiting.map((x) => x.id) ?? [];
    const first = asks();
    act(() => show(false));
    await wait(60);
    act(() => show(true));
    await wait(80);
    expect({ first, again: asks() }).toEqual({ first: ['c1'], again: ['c1'] });
});
