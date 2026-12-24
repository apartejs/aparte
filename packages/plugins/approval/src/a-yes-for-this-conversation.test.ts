// @vitest-environment jsdom
/**
 * « Allow in this conversation »: one yes for the calls it says it covers, in the conversation it was
 * given in, in memory. Never for another conversation, never for another command.
 */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import {
    AparteClient, AparteConfig, AparteConversationController, AparteConversationManager, attachConfig, sessionOf,
    type AparteChat, type AparteToolCall, type AparteWaitingApproval,
} from '@aparte/core';
import { setupApproval, type ApprovalController, type ApprovalSetupOptions } from './approval.js';

type Input = Record<string, unknown>;
interface Reply { call(id: string, name: string, input: Input): void; end(): void }
const undo: (() => void)[] = [];
let config: AparteConfig, chat: AparteChat, approval: ApprovalController, controller: AparteConversationController | undefined;
let replies: Reply[], ran: { name: string; input: Input }[], ids: number;

const session = () => sessionOf(chat)!;
const waiting = () => session().getSnapshot().waiting as readonly AparteWaitingApproval[];
/** What the wider yes says it covers. */
const covers = (): string => {
    const { description } = waiting()[0]!.scopes![0]!;
    return typeof description === 'function' ? description() : description!;
};
const settle = (): Promise<void> => new Promise((done) => { setTimeout(done, 30); });
const send = async (): Promise<void> => {
    const before = replies.length;
    chat.dispatchEvent(new CustomEvent('aparte-send', { bubbles: true, composed: true, detail: { content: 'go', targetId: 'a' } }));
    await vi.waitFor(() => expect(replies).toHaveLength(before + 1));
};
/** The model calls a tool in the reply being written: `true` when a person is asked. */
const calls = async (name: string, input: Input): Promise<boolean> => {
    const reply = replies.at(-1)!, before = replies.length;
    reply.call(`c${++ids}`, name, input);
    reply.end();
    // Asked, or run and the model called again.
    await vi.waitFor(() => expect(waiting().length > 0 || replies.length > before).toBe(true));
    return waiting().length > 0;
};
const run = (cmd: string): Promise<boolean> => calls('run_command', { cmd });
const answer = async (scope?: string): Promise<void> => {
    const before = replies.length;
    await session().answer(waiting()[0]!.id, { action: 'accept', ...(scope ? { scope } : {}) });
    await vi.waitFor(() => expect(replies).toHaveLength(before + 1));
};
const yesForNow = (): Promise<void> => answer(waiting()[0]!.scopes![0]!.id);

const open = async (remember: ApprovalSetupOptions['remember'], { keeps = true } = {}): Promise<void> => {
    replies = []; ran = []; ids = 0; controller = undefined;
    config = new AparteConfig();
    config.registerAIProvider({ id: 'p', getMetadata: () => ({ id: 'p', name: 'P' }), getModels: () => [{ id: 'm', name: 'M' }], chat: async () => '' } as never);
    config.setModelConfig({ defaultProvider: 'p', defaultModel: 'm' });
    for (const name of ['run_command', 'write_file', 'send_mail']) {
        config.registerTool({ name, description: name, inputSchema: { type: 'object', properties: {} }, ...(name === 'send_mail' ? { needsApproval: true } : {}) }, async (call) => {
            ran.push({ name, input: call.input as Input });
            // Never the same twice: the loop ends one that learns nothing.
            return { toolCallId: call.id, content: `ok ${call.id}` };
        });
    }
    config.setTransport({
        chat: async () => new ReadableStream({
            start(out) {
                replies.push({
                    call: (id, name, input) => out.enqueue({ type: 'tool_use', id, name, input }),
                    end: () => { out.enqueue({ type: 'done' }); out.close(); },
                });
            },
        }),
    } as never);
    if (keeps) {
        const manager = new AparteConversationManager({ loadAll: async () => [], save: async () => { /* in memory */ }, delete: async () => { /* in memory */ } });
        await manager.init();
        config.setConversationManager(manager);
    }
    approval = setupApproval({ classify: { exec: ['run_command'], write: ['write_file'] }, ...(remember ? { remember } : {}) }, config);
    chat = document.createElement('aparte-chat') as AparteChat;
    chat.id = 'a';
    document.body.append(chat);
    attachConfig(chat, config);
    const viewport = chat.viewport!;
    if (keeps) {
        controller = new AparteConversationController({
            hostId: 'a', host: chat,
            getMessages: () => viewport.getMessages(), setMessages: (m) => viewport.setMessages(m), appendMessage: (m) => viewport.appendMessage(m),
            clearMessages: (o) => viewport.clearAll(o), exportTree: () => viewport.exportTree(), importTree: (t) => viewport.importTree(t),
        });
        undo.push(controller.bind());
    }
    const client = new AparteClient({ config });
    client.start();
    undo.push(() => client.stop(), () => approval.dispose());
    await send();
};
beforeEach(() => { undo.length = 0; });
afterEach(() => { for (const u of undo.splice(0).reverse()) u(); document.body.replaceChildren(); });

it('the same command is asked once, another one is asked', async () => {
    await open(true);
    expect(await run('npm test')).toBe(true);
    expect(covers()).toBe('npm test');
    await yesForNow();
    expect(await run('npm test')).toBe(false);
    expect(await run('npm publish')).toBe(true);
    // What it covers never reaches the tool.
    expect(ran.map((r) => r.input)).toEqual([{ cmd: 'npm test' }, { cmd: 'npm test' }]);
});

it('the keys of the input in another order are the same command; one more key is another', async () => {
    await open(true);
    await calls('run_command', { cmd: 'npm test', cwd: '/a' });
    await yesForNow();
    expect(await calls('run_command', { cwd: '/a', cmd: 'npm test' })).toBe(false);
    expect(await calls('run_command', { cmd: 'npm test', cwd: '/b' })).toBe(true);
});

it('a plain yes covers the one call', async () => {
    await open(true);
    await run('npm test');
    await answer();
    expect(await run('npm test')).toBe(true);
    expect(approval.grants).toEqual([]);
});

it('for a tool that writes, the yes covers the tool, and says so', async () => {
    await open(true);
    await calls('write_file', { path: 'a' });
    expect(covers()).toBe('Every use of write_file');
    config.registerToolDisplay('write_file', { label: (row) => (row.status === 'awaiting-approval' ? 'Write file' : 'Wrote a file') });
    config.setLocale({ tag: 'fr-CA' } as never);
    expect(covers()).toBe('Toutes les utilisations de Write file');
    await yesForNow();
    expect(approval.grants[0]!.covers).toBe('write_file');
    expect(await calls('write_file', { path: 'b' })).toBe(false);
    expect(await run('npm test')).toBe(true);
});

it('another conversation is asked; the first one, opened again, is not', async () => {
    await open(true);
    const first = controller!.activeId!;
    await run('npm test');
    await yesForNow();
    replies.at(-1)!.end();
    await settle();
    await controller!.setConversationId(null);
    await send();
    expect(controller!.activeId).not.toBe(first);
    expect(await run('npm test')).toBe(true);
    await answer();
    replies.at(-1)!.end();
    await settle();
    await controller!.setConversationId(first);
    await send();
    expect(await run('npm test')).toBe(false);
});

it('a yes given elsewhere opens nothing in a conversation that goes on out of sight', async () => {
    await open(true);
    const first = controller!.activeId!, left = replies.at(-1)!;
    await controller!.setConversationId(null);
    await send();
    await run('npm test');
    await yesForNow();
    approval.setMode('auto');
    left.call('left', 'run_command', { cmd: 'npm test' });
    left.end();
    await settle();
    expect(ran).toHaveLength(1);
    await controller!.setConversationId(first);
    expect([approval.getMode(), waiting().map((w) => w.id)]).toEqual(['ask', ['left']]);
    // Answered here, it is this conversation's.
    await yesForNow();
    expect(approval.grants.map((g) => g.conversationId)).toEqual([expect.any(String), first]);
});

it('`forget()` asks again: everywhere, or in one conversation', async () => {
    await open(true);
    const id = controller!.activeId!;
    await run('npm test');
    await yesForNow();
    expect(approval.grants).toEqual([{ conversationId: id, tool: 'run_command', covers: 'npm test' }]);
    approval.forget('another');
    expect(await run('npm test')).toBe(false);
    approval.forget(id);
    expect(approval.grants).toEqual([]);
    expect(await run('npm test')).toBe(true);
    await yesForNow();
    approval.forget();
    expect(await run('npm test')).toBe(true);
});

it('a “plan” refuses all the same, and the yes is there when the mode is back', async () => {
    await open(true);
    await run('npm test');
    await yesForNow();
    approval.setMode('plan');
    expect(await run('npm test')).toBe(false);
    expect(ran).toHaveLength(1);
    approval.setMode('ask');
    expect(await run('npm test')).toBe(false);
    expect(ran).toHaveLength(2);
});

it('an app says what a yes covers, a tool in no list included; `null` offers nothing', async () => {
    await open((call: AparteToolCall) => {
        const cmd = String((call.input as Input)['cmd'] ?? '');
        return cmd.startsWith('git ') ? 'git *' : call.name === 'send_mail' ? 'every mail' : null;
    });
    await run('git status');
    expect(covers()).toBe('git *');
    await yesForNow();
    expect(await run('git log')).toBe(false);
    await calls('send_mail', { to: 'a' });
    await yesForNow();
    expect(await calls('send_mail', { to: 'b' })).toBe(false);
    expect(await run('npm test')).toBe(true);
    expect(waiting()[0]!.scopes).toBeUndefined();
});

it('without `remember`, the two answers of always', async () => {
    await open(undefined);
    await run('npm test');
    expect(waiting()[0]!.scopes).toBeUndefined();
});

it('a chat that keeps no conversation offers none, and says why once', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => { /* read below */ });
    await open(true, { keeps: false });
    await run('npm test');
    expect(waiting()[0]!.scopes).toBeUndefined();
    await answer();
    await run('npm test');
    expect(warn.mock.calls.filter(([said]) => /remember.*keeps no conversation/.test(String(said)))).toHaveLength(1);
    warn.mockRestore();
});

it('says it in the language of the chat, and the app may write its own', async () => {
    await open(true);
    await run('npm test');
    const said = (): string => (waiting()[0]!.scopes![0]!.label as () => string)();
    expect(said()).toBe('Allow in this conversation');
    config.setLocale({ tag: 'fr' } as never);
    expect(said()).toBe('Autoriser dans cette conversation');
    config.extendLocale({ approvalAllowConversation: 'Oui, tout le long' } as never);
    expect(said()).toBe('Oui, tout le long');
});

it('a long command is cut on its button, and covered whole', async () => {
    await open(true);
    const long = `echo ${'a'.repeat(200)}`;
    await run(long);
    expect(covers().length).toBeLessThan(90);
    await yesForNow();
    expect(approval.grants[0]!.covers).toBe(long);
    expect(await run(`${long}b`)).toBe(true);
});

it('a label that shows the call is not what the yes covers: the button says the tool', async () => {
    await open(true);
    config.registerToolDisplay('write_file', { label: (row) => `Edit ${String((row.toolCall.input as Input)['path'])}` });
    await calls('write_file', { path: 'README.md' });
    expect(covers()).toBe('Every use of write_file');
});

it.each<[string, (() => string) | string]>([['throws', () => { throw new Error('no path'); }], ['is blank', ' ']])('a label that %s leaves the tool its name', async (_what, label) => {
    await open(true);
    config.registerToolDisplay('write_file', { label });
    await calls('write_file', { path: 'a' });
    expect(covers()).toBe('Every use of write_file');
});

it('nested values, lists and a language nobody translated', async () => {
    await open(true);
    config.setLocale({ tag: 'nl' } as never);
    await calls('run_command', { args: ['b', 'a'], env: { B: 1, A: null } });
    expect(covers()).toBe('{"args":["b","a"],"env":{"A":null,"B":1}}');
    expect((waiting()[0]!.scopes![0]!.label as () => string)()).toBe('Allow in this conversation');
    await yesForNow();
    expect(await calls('run_command', { env: { A: null, B: 1 }, args: ['a', 'b'] })).toBe(true);
});

it('a tool in no list has the two answers of always: nothing says what a yes would reach', async () => {
    await open(true);
    expect(await calls('send_mail', { to: 'a' })).toBe(true);
    expect(waiting()[0]!.scopes).toBeUndefined();
});

it('a call that came with no input at all is one command', async () => {
    await open(true);
    const rule = (): unknown => config.getApprovalPolicy()!({ id: 'x', name: 'run_command' } as never, undefined, { conversationId: 'k', messageId: 'm' });
    const asked = rule() as { scopes: { description(): string }[]; granted(scope: string): void };
    expect(asked.scopes[0]!.description()).toBe('run_command');
    asked.granted('conversation');
    expect(rule()).toEqual({ verdict: 'allow' });
});

it('what the app says a yes covers is read whole', async () => {
    const text = `npm, to install, test, build and lint in every package of this workspace,\nand to publish them`;
    await open(() => text);
    await run('npm test');
    expect(covers()).toBe(text);
});

it('a `remember` that throws offers nothing, and the person is asked', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => { /* read below */ });
    await open((call) => ((call.input as { cmd: string }).cmd.startsWith('npm') ? 'npm' : null));
    expect(await calls('send_mail', { to: 'a' })).toBe(true);
    expect(waiting()[0]!.scopes).toBeUndefined();
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('remember'), expect.any(Error));
    warn.mockRestore();
});

it('in “plan”, a yes given before does not answer for a tool in no list, and none is offered', async () => {
    await open((call) => call.name);
    await calls('send_mail', { to: 'a' });
    await yesForNow();
    approval.setMode('plan');
    expect(await calls('send_mail', { to: 'b' })).toBe(true);
    expect(waiting()[0]!.scopes).toBeUndefined();
});

it.each<[Input, string]>([[{}, 'run_command'], [{ cmd: '' }, '{"cmd":""}'], [{ cmd: 'a\nb' }, 'a…']])('the button of %j says %s', async (input, said) => {
    await open(true);
    await calls('run_command', input);
    expect(covers()).toBe(said);
});

it('two calls of one reply, the same command: one question', async () => {
    await open(true);
    replies.at(-1)!.call('twin', 'run_command', { cmd: 'npm test' });
    expect(await run('npm test')).toBe(true);
    await yesForNow();
    expect(ran).toHaveLength(2);
});
