// @vitest-environment jsdom
/**
 * A sub-agent of the page's own loop has sent a mail, and asks for a yes to pay. The chat is left there (a reload, a route) and
 * opened again. The question was the sub-agent's: nobody is asked about the call that opened it, which had begun, and whose yes
 * would send the mail a second time. It reads as stopped. The same when that call needed a yes too, and had it.
 */
import { afterEach, expect, it, vi } from 'vitest';
import { runSubAgent } from '@aparte/engine';
import {
    AparteClient, AparteConfig, AparteConversationController, AparteConversationManager, attachConfig, sessionOf,
    type AparteChat, type AparteConversation, type AparteTool,
} from '@aparte/core';
import { setupSubagents } from '../index.js';

const undo: (() => void)[] = [];
afterEach(() => { for (const u of undo.splice(0).reverse()) u(); document.body.replaceChildren(); vi.restoreAllMocks(); });
const tick = (ms = 25): Promise<void> => new Promise((done) => { setTimeout(done, ms); });

async function page(disk: Map<string, AparteConversation>, ran: string[], gated: boolean) {
    const manager = new AparteConversationManager({
        loadAll: async () => [...disk.values()].map((c) => structuredClone(c)), save: async (c) => { disk.set(c.id, structuredClone(c)); }, delete: async (id) => { disk.delete(id); },
    });
    await manager.init();
    const config = new AparteConfig();
    config.setConversationManager(manager);
    config.registerAIProvider({ id: 'p', getMetadata: () => ({ id: 'p', name: 'P' }), getModels: () => [{ id: 'm', name: 'M' }], chat: async () => '' } as never);
    config.setModelConfig({ defaultProvider: 'p', defaultModel: 'm' });
    undo.push(setupSubagents({}, config));
    const schema = { type: 'object', properties: {} } as never;
    config.registerTool({ name: 'send_mail', description: 'Mail', inputSchema: schema } as AparteTool, async (call) => { ran.push('send_mail'); return { toolCallId: call.id, content: 'sent' }; });
    config.registerTool({ name: 'pay', description: 'Pay', inputSchema: schema, needsApproval: true } as AparteTool, async (call) => { ran.push('pay'); return { toolCallId: call.id, content: 'paid' }; });
    config.registerTool({ name: 'delegate', description: 'Delegate', inputSchema: schema, ...(gated ? { needsApproval: true } : {}) } as AparteTool, (async (call: { id: string }, signal: AbortSignal, context: { run?: never }) => {
        const answer = await runSubAgent(context.run!, { name: 'Buyer', request: { modelId: 'child', messages: [{ role: 'user', content: 'mail them, then pay' }] } }, signal);
        return { toolCallId: call.id, content: answer.text };
    }) as never);
    const child = [[{ type: 'tool_use', id: 'x1', name: 'send_mail', input: {} }], [{ type: 'tool_use', id: 'x2', name: 'pay', input: { euros: 3 } }], [{ type: 'text', delta: 'bought' }]];
    config.setTransport({ chat: async (_p: unknown, { modelId, messages }: { modelId: string; messages: { role: string }[] }) => new ReadableStream({ start(out) {
        const done = messages.filter((m) => m.role === 'tool').length;
        const events = modelId === 'child' ? child[done] ?? [] : done > 0 ? [{ type: 'text', delta: 'Done.' }] : [{ type: 'tool_use', id: 'c1', name: 'delegate', input: {} }];
        for (const e of [...events, { type: 'done' }]) out.enqueue(e);
        out.close();
    } }) } as never);
    const chat = document.createElement('aparte-chat') as AparteChat;
    chat.id = 'a';
    document.body.append(chat);
    attachConfig(chat, config);
    await tick(5);
    const viewport = chat.viewport!;
    const controller = new AparteConversationController({
        hostId: 'a', host: chat,
        getMessages: () => viewport.getMessages(), setMessages: (m) => viewport.setMessages(m), appendMessage: (m) => viewport.appendMessage(m),
        clearMessages: (o) => viewport.clearAll(o), exportTree: () => viewport.exportTree(), importTree: (t) => viewport.importTree(t),
    });
    const unbind = controller.bind();
    const client = new AparteClient({ config });
    client.start();
    const close = (): void => { unbind(); client.stop(); chat.remove(); };
    undo.push(close);
    const waiting = () => sessionOf(chat)!.getSnapshot().waiting as readonly { id: string; name?: string; mayHaveRun?: true }[];
    return { chat, controller, close, waiting, asks: () => waiting().map((w) => `${w.name}${w.mayHaveRun ? ' (may have run)' : ''}`) };
}

it.each([['nobody asked about the delegation', false], ['the delegation was allowed by the person', true]] as const)('%s, its sub-agent asked to pay, the chat was left and opened again: the mail is not sent twice', async (_what, gated) => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const disk = new Map<string, AparteConversation>(), ran: string[] = [];
    const first = await page(disk, ran, gated);
    first.chat.dispatchEvent(new CustomEvent('aparte-send', { bubbles: true, composed: true, detail: { content: 'buy it', targetId: 'a' } }));
    if (gated) {
        await vi.waitFor(() => expect(first.asks()).toEqual(['delegate']));
        await sessionOf(first.chat)!.answer(first.waiting()[0]!.id, { action: 'accept' });
    }
    await vi.waitFor(() => expect(first.asks()).toEqual(['pay']));
    await tick(40);
    expect(ran).toEqual(['send_mail']);
    const id = first.controller.activeId!;
    first.close();
    await tick(40);
    const again = await page(disk, ran, gated);
    await again.controller.setConversationId(id);
    await tick(60);
    const asked = again.asks();
    // Whatever is asked, the person says yes.
    for (let n = 0; n < 2; n++) {
        const [one] = again.waiting();
        if (one) await sessionOf(again.chat)!.answer(one.id, { action: 'accept' });
        await tick(60);
    }
    expect({ asked, mails: ran.filter((name) => name === 'send_mail').length }).toEqual({ asked: [], mails: 1 });
});
