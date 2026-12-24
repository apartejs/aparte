/** A page in StrictMode (every React app in development): a question left open is asked when the page comes back. */
import { StrictMode } from 'react';
import { afterEach, expect, it, vi } from 'vitest';
import { act, cleanup, render } from '@testing-library/react';
import { AparteConfig, AparteConversationManager, registerAllComponents, sessionOf, type AparteConversation } from '@aparte/core';
import { AparteChat } from '../components/AparteChat';
import { useAparteClient } from '../hooks/useAparteClient';

registerAllComponents();
afterEach(() => { cleanup(); vi.restoreAllMocks(); });
const wait = (ms = 40): Promise<void> => act(() => new Promise<void>((r) => { setTimeout(r, ms); }));

const row = JSON.stringify({
    id: 'c', title: 'c', createdAt: 1, updatedAt: 1, schemaVersion: 2,
    messages: [{ id: 'u', role: 'user', content: 'pay', timestamp: 1 }, { id: 'r', role: 'assistant', content: '', timestamp: 2, status: 'completed', model: { providerId: 'p', modelId: 'm' },
        segments: [{ id: 'tool-c1', type: 'tool_call', toolCall: { id: 'c1', name: 'pay', input: {} }, messageId: 'r', index: 0, status: 'awaiting-approval' }] }],
});

it.each([
    ['the app holds the client, no StrictMode', false, false],
    ['the page holds the client, no StrictMode', true, false],
    ['the app holds the client, StrictMode', false, true],
    ['the page holds the client, StrictMode', true, true],
] as const)('%s: a question left open is asked', async (_who, inThePage, strict) => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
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
    const app = inThePage ? <PageWithItsClient /> : <><Client /><Page /></>;
    const { container } = render(strict ? <StrictMode>{app}</StrictMode> : app);
    await wait(120);
    const chat = container.querySelector('#chat')!;
    const asks = sessionOf(chat)?.getSnapshot().waiting.map((x) => x.id) ?? [];
    const panel = chat.querySelector('[data-aparte-panel]')?.textContent?.replace(/\s+/g, ' ').trim() ?? '';
    expect({ asks, panel: panel.includes('Allow') }).toEqual({ asks: ['c1'], panel: true });
});
