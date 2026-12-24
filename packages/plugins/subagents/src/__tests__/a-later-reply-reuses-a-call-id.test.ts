/**
 * A server that sends no ids has its calls numbered anew in every reply (`aparte-call-1`). The sub-agent
 * of the second reply is drawn on the second reply's row, and the work of the first stays its own (R8).
 */
import { afterEach, expect, it, vi } from 'vitest';
import { AparteClient, AparteConfig, attachConfig, runSubAgent, type AparteChat, type AparteMessage } from '@aparte/core';
import { setupSubagents, type AparteSubagent } from '../index.js';

const undo: (() => void)[] = [];
afterEach(() => { for (const u of undo.splice(0).reverse()) u(); document.body.replaceChildren(); vi.restoreAllMocks(); });
const steps = (...events: object[]) => new ReadableStream({ start(c) { for (const e of [...events, { type: 'done' }]) c.enqueue(e); c.close(); } });
const says = (delta: string) => steps({ type: 'text', delta });
const delegate = (task: string) => steps({ type: 'tool_use', id: 'aparte-call-1', name: 'delegate', input: { task } });

interface Asked { modelId: string; messages: { role: string; content: unknown }[] }
async function page(child: (task: string) => ReadableStream) {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const config = new AparteConfig();
    config.registerAIProvider({ id: 'p', getMetadata: () => ({ id: 'p', name: 'P' }), getModels: () => [{ id: 'm', name: 'M' }], chat: async () => '' } as never);
    config.setModelConfig({ defaultProvider: 'p', defaultModel: 'm' });
    const turns = [delegate('Paris'), says('one'), delegate('Rome'), says('two'), says('three')];
    const asked: Asked[] = [];
    config.setTransport({ chat: async (_p: unknown, request: Asked) => {
        if (request.modelId === 'child') return child(String(request.messages[0]!.content));
        asked.push(structuredClone(request));
        return turns.shift();
    } } as never);
    config.registerTool({ name: 'delegate', description: 'Delegate', inputSchema: { type: 'object', properties: {} } }, async (call, signal, context) => {
        const task = String(call.input['task']);
        const { text } = await runSubAgent(context!.run!, { name: task, request: { modelId: 'child', messages: [{ role: 'user', content: task }] } } as never, signal);
        return { toolCallId: call.id, content: text };
    });
    config.registerTool({ name: 'pay', description: 'Pay', inputSchema: { type: 'object', properties: {} }, needsApproval: true }, async (call) => ({ toolCallId: call.id, content: 'paid' }));
    undo.push(setupSubagents({}, config));
    const chat = document.createElement('aparte-chat') as AparteChat;
    chat.id = 'c';
    document.body.append(chat);
    attachConfig(chat, config);
    const client = new AparteClient({ config, approvalResolver: () => new Promise(() => {}) } as never);
    client.start();
    undo.push(() => client.stop());
    const messages = (): AparteMessage[] => chat.viewport!.getMessages();
    const send = (content: string): void => { chat.dispatchEvent(new CustomEvent('aparte-send', { bubbles: true, composed: true, detail: { content, targetId: 'c' } })); };
    const over = (replies: number) => vi.waitFor(() => {
        const mine = messages().filter((m) => m.role === 'assistant');
        expect(mine.map((m) => m.status)).toEqual(Array(replies).fill('completed'));
    });
    /** The row of each reply's call: how it stands, and the sub-agent drawn on it. */
    const rows = () => messages().flatMap((m) => (m.segments ?? []).flatMap((s) => {
        if (s.type !== 'tool_call') return [];
        const { status, result, subagent } = s as { status?: string; result?: string; subagent?: AparteSubagent };
        return [{ status, result, agent: subagent && `${subagent.name}: ${subagent.status}` }];
    }));
    return { client, asked, send, over, rows };
}

it('each reply keeps the sub-agent it opened', async () => {
    const { asked, send, over, rows } = await page((task) => says(`found ${task}`));
    send('ask about Paris'); await over(1);
    send('and Rome'); await over(2);
    expect(rows()).toEqual([
        { status: 'resolved', result: 'found Paris', agent: 'Paris: done' },
        { status: 'resolved', result: 'found Rome', agent: 'Rome: done' },
    ]);
    send('thanks'); await over(3);
    expect(asked.at(-1)!.messages.filter((m) => m.role === 'tool').map((m) => m.content)).toEqual(['found Paris', 'found Rome']);
});

it('the second one asks a person, and is stopped: the finished call of the first stays finished', async () => {
    const { client, asked, send, over, rows } = await page((task) => (task === 'Rome' ? steps({ type: 'tool_use', id: 'x', name: 'pay', input: {} }) : says(`found ${task}`)));
    send('ask about Paris'); await over(1);
    send('and Rome');
    await vi.waitFor(() => expect(rows()[1]?.status).toBe('awaiting-approval'));
    client.abort(); await over(2);
    expect(rows()[0]).toEqual({ status: 'resolved', result: 'found Paris', agent: 'Paris: done' });
    send('thanks'); await over(3);
    expect(asked.at(-1)!.messages.find((m) => m.role === 'tool')!.content).toBe('found Paris');
});
