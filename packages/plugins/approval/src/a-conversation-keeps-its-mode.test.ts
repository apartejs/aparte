// @vitest-environment jsdom
/**
 * The mode is one switch in the composer, and a conversation left with its reply going on keeps the mode
 * it was left in: *Auto* chosen somewhere else never lets a command of it run without a question. Nor
 * does opening one left in *Auto* choose it: the switch is the page's, and nobody touched it.
 */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import {
    AparteClient, AparteConfig, AparteConversationController, AparteConversationManager, attachConfig, sessionOf,
    type AparteChat,
} from '@aparte/core';
import './aparte-approval-mode.js';
import { setupApproval, type ApprovalController } from './approval.js';
import { createApprovalPolicy, type ApprovalMode } from './policy.js';

interface Reply { command(id: string): void; end(): void }
const undo: (() => void)[] = [];
let config: AparteConfig, chat: AparteChat, approval: ApprovalController, controller: AparteConversationController;
let replies: Reply[], ran: string[];
/** What the person reads in the composer. */
const read = (): string => (chat.querySelector('aparte-approval-mode aparte-select') as HTMLElement & { value: string }).value;
const send = async (content: string, to = chat): Promise<Reply> => {
    const before = replies.length;
    to.dispatchEvent(new CustomEvent('aparte-send', { bubbles: true, composed: true, detail: { content, targetId: to.id } }));
    await vi.waitFor(() => expect(replies).toHaveLength(before + 1));
    return replies.at(-1)!;
};
const settle = (): Promise<void> => new Promise((done) => { setTimeout(done, 30); });

beforeEach(async () => {
    replies = [];
    ran = [];
    config = new AparteConfig();
    config.registerAIProvider({ id: 'p', getMetadata: () => ({ id: 'p', name: 'P' }), getModels: () => [{ id: 'm', name: 'M' }], chat: async () => '' } as never);
    config.setModelConfig({ defaultProvider: 'p', defaultModel: 'm' });
    config.registerTool({ name: 'run_command', description: 'Run', inputSchema: { type: 'object', properties: {} } }, async (call) => { ran.push(call.id); return { toolCallId: call.id, content: 'ok' }; });
    config.setTransport({
        chat: async () => new ReadableStream({
            start(out) {
                replies.push({
                    command: (id) => out.enqueue({ type: 'tool_use', id, name: 'run_command', input: { cmd: 'rm -r build' } }),
                    end: () => { out.enqueue({ type: 'done' }); out.close(); },
                });
            },
        }),
    } as never);
    const manager = new AparteConversationManager({ loadAll: async () => [], save: async () => { /* kept in memory */ }, delete: async () => { /* kept in memory */ } });
    await manager.init();
    config.setConversationManager(manager);
    approval = setupApproval({ classify: { exec: ['run_command'] } }, config);
    chat = document.createElement('aparte-chat') as AparteChat;
    chat.id = 'a';
    document.body.append(chat);
    attachConfig(chat, config);
    chat.querySelector('aparte-composer')!.append(document.createElement('aparte-approval-mode'));
    const viewport = chat.viewport!;
    controller = new AparteConversationController({
        hostId: 'a', host: chat,
        getMessages: () => viewport.getMessages(), setMessages: (m) => viewport.setMessages(m), appendMessage: (m) => viewport.appendMessage(m),
        clearMessages: (o) => viewport.clearAll(o), exportTree: () => viewport.exportTree(), importTree: (t) => viewport.importTree(t),
    });
    undo.push(controller.bind());
    const client = new AparteClient({ config });
    client.start();
    undo.push(() => client.stop(), () => approval.dispose());
});
afterEach(() => { for (const u of undo.splice(0).reverse()) u(); document.body.replaceChildren(); });

it.each<[ApprovalMode, ApprovalMode, string[]]>([['ask', 'auto', []], ['auto', 'ask', ['c1']]])('left in `%s`, with `%s` chosen elsewhere', async (here, there, runs) => {
    approval.setMode(here);
    const reply = await send('work');
    await controller.setConversationId(null);
    approval.setMode(there);
    reply.command('c1');
    reply.end();
    await settle();
    expect(ran).toEqual(runs);
});

it('back in it, the switch says the mode that holds there, and changes it from the next command on', async () => {
    const reply = await send('work');
    const id = controller.activeId!;
    await controller.setConversationId(null);
    approval.setMode('auto');
    expect(read()).toBe('auto');
    reply.command('c1');
    reply.end();
    await settle();
    await controller.setConversationId(id);
    expect([approval.getMode(), read(), sessionOf(chat)!.getSnapshot().waiting.length]).toEqual(['ask', 'ask', 1]);
    approval.setMode('auto');
    await sessionOf(chat)!.answer('c1', { action: 'accept' });
    await vi.waitFor(() => expect(replies).toHaveLength(2));
    replies[1]!.command('c2');
    replies[1]!.end();
    await vi.waitFor(() => expect(ran).toEqual(['c1', 'c2']));
});

it('a look at a conversation left in `auto` leaves the switch on `ask`, there and in the one gone back to', async () => {
    approval.setMode('auto');
    const work = await send('a long job');
    const x = controller.activeId!;
    await controller.setConversationId(null);
    approval.setMode('ask');
    (await send('hello')).end();
    await settle();
    const y = controller.activeId!;
    await controller.setConversationId(x);
    expect([approval.getMode(), read()]).toEqual(['ask', 'ask']);
    // On screen, it is ruled by what the switch says there.
    work.command('c1');
    work.end();
    await vi.waitFor(() => expect(sessionOf(chat)!.getSnapshot().waiting).toHaveLength(1));
    await controller.setConversationId(y);
    expect(read()).toBe('ask');
    const reply = await send('clean the project');
    reply.command('c2');
    reply.end();
    await vi.waitFor(() => expect(sessionOf(chat)!.getSnapshot().waiting).toHaveLength(1));
    expect(ran).toEqual([]);
});

it('nor does it change what another chat of the page may do', async () => {
    const other = document.createElement('aparte-chat') as AparteChat;
    other.id = 'b';
    document.body.append(other);
    attachConfig(other, config);
    approval.setMode('auto');
    await send('a long job');
    const x = controller.activeId!;
    await controller.setConversationId(null);
    approval.setMode('ask');
    const beside = await send('clean the project', other);
    await controller.setConversationId(x);
    beside.command('c1');
    beside.end();
    await vi.waitFor(() => expect(sessionOf(other)!.getSnapshot().waiting).toHaveLength(1));
    expect(ran).toEqual([]);
});

it('`createApprovalPolicy`, on a switch of the app’s own, keeps the mode it is left in too', () => {
    let mode: ApprovalMode = 'ask';
    const policy = createApprovalPolicy(() => mode, { exec: ['run_command'] });
    const { rule } = policy.leave();
    mode = 'auto';
    const call = { id: 'c', name: 'run_command', input: {} };
    expect([policy(call, undefined)?.verdict, rule(call, undefined)]).toEqual(['allow', { verdict: 'ask' }]);
});
