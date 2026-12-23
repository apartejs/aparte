/**
 * One client, two chats on its page: each has its own turn, its own Stop, its own approval.
 *
 * @vitest-environment jsdom
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import '../../index.js';
import { AparteClient, type AparteClientOptions } from '../aparte-client.js';
import { AparteConfig } from '../../config/aparte-config.js';
import type { AparteChatViewport } from '../../components/viewport/aparte-chat-viewport.js';

interface Call { say(text: string): void; tool(euros: number): void; end(): void; cut: boolean }
type Decide = (decision: { approved: boolean }) => void;

const settled = (): Promise<void> => new Promise((r) => { setTimeout(r, 5); });
const undo: (() => void)[] = [];
afterEach(() => { for (const u of undo.splice(0)) u(); document.body.innerHTML = ''; });

/** Chats `a` and `b`, a tool that needs a yes, and replies the test writes. */
function page() {
    const config = new AparteConfig();
    config.registerAIProvider({ id: 'p', getMetadata: () => ({ id: 'p', name: 'P' }), getModels: () => [{ id: 'm', name: 'M' }], chat: async () => '' } as never);
    config.setModelConfig({ defaultProvider: 'p', defaultModel: 'm' });
    const paid: unknown[] = [];
    config.registerTool(
        { name: 'pay', description: 'Pay', inputSchema: { type: 'object', properties: {} }, needsApproval: true },
        async (call) => { paid.push(call.input['euros']); return { toolCallId: call.id, content: 'paid' }; },
    );
    const calls: Call[] = [];
    config.setTransport({
        chat: async () => {
            const call = { cut: false } as Call;
            calls.push(call);
            return new ReadableStream({
                start(c) {
                    call.say = (delta) => c.enqueue({ type: 'text', delta });
                    call.tool = (euros) => c.enqueue({ type: 'tool_use', id: 't1', name: 'pay', input: { euros } });
                    call.end = () => { c.enqueue({ type: 'done' }); c.close(); };
                },
                cancel() { call.cut = true; },
            });
        },
    } as never);
    const chat = (id: string) => {
        const host = document.createElement('div');
        host.id = id;
        host.setAttribute('data-aparte-chat', '');
        const viewport = document.createElement('aparte-chat-viewport') as AparteChatViewport;
        (host as unknown as { viewport: AparteChatViewport }).viewport = viewport;
        host.append(viewport);
        document.body.append(host);
        return {
            viewport,
            send: (content: string) => viewport.dispatchEvent(new CustomEvent('aparte-send', { bubbles: true, composed: true, detail: { targetId: id, content } })),
            said: () => (viewport.getMessages().at(-1)?.segments ?? []).map((s) => (s as { content?: string }).content ?? '').join(''),
        };
    };
    const asked: Decide[] = [];
    const approvalResolver: NonNullable<AparteClientOptions['approvalResolver']> = (_call, signal) =>
        new Promise((resolve) => { asked.push(resolve as Decide); signal.addEventListener('abort', () => resolve({ approved: false })); });
    const client = new AparteClient({ config, approvalResolver });
    client.start();
    undo.push(() => client.stop());
    const stop = (detail?: { targetId: string }) => window.dispatchEvent(new CustomEvent('aparte-abort', detail ? { detail } : {}));
    return { a: chat('a'), b: chat('b'), calls, asked, paid, stop, client };
}

describe('two chats, one client', () => {
    it('a message sent in one leaves the reply of the other', async () => {
        const { a, b, calls } = page();
        a.send('one');
        await vi.waitFor(() => expect(calls).toHaveLength(1));
        calls[0]!.say('first ');
        b.send('two');
        await vi.waitFor(() => expect(calls).toHaveLength(2));
        await settled();
        expect(calls[0]!.cut).toBe(false);
        calls[0]!.say('reply');
        calls[1]!.say('second reply');
        calls[0]!.end();
        calls[1]!.end();
        await vi.waitFor(() => { expect(a.said()).toBe('first reply'); expect(b.said()).toBe('second reply'); });
    });

    it('Stop in one cuts that one', async () => {
        const { a, b, calls, stop } = page();
        a.send('one');
        b.send('two');
        await vi.waitFor(() => expect(calls).toHaveLength(2));
        await settled();
        stop({ targetId: 'a' });
        await settled();
        expect(calls.map((c) => c.cut)).toEqual([true, false]);
    });

    it('Stop in a chat at rest cuts nothing', async () => {
        const { b, calls, stop } = page();
        b.send('two');
        await vi.waitFor(() => expect(calls).toHaveLength(1));
        await settled();
        stop({ targetId: 'a' });
        await settled();
        expect(calls[0]!.cut).toBe(false);
    });

    it('Stop that names no chat stops everything', async () => {
        const { a, b, calls, stop } = page();
        a.send('one');
        b.send('two');
        await vi.waitFor(() => expect(calls).toHaveLength(2));
        await settled();
        stop();
        await settled();
        expect(calls.map((c) => c.cut)).toEqual([true, true]);
    });

    it('two approvals wait together, and each runs its tool once', async () => {
        const { a, b, calls, asked, paid } = page();
        a.send('one');
        b.send('two');
        await vi.waitFor(() => expect(calls).toHaveLength(2));
        calls.forEach((call, i) => { call.tool(i + 1); call.end(); });
        await vi.waitFor(() => expect(asked).toHaveLength(2));
        asked[1]!({ approved: true });
        await vi.waitFor(() => expect(paid).toEqual([2]));
        asked[0]!({ approved: true });
        await vi.waitFor(() => expect(paid).toEqual([2, 1]));
    });

    it('one conversation open in both, paused on a question: it is put once', async () => {
        const { a, b, asked, client } = page();
        const paused = {
            id: 'r', role: 'assistant' as const, timestamp: 2, status: 'completed' as const,
            segments: [{ id: 'tool-t1', type: 'tool_call' as const, status: 'pending' as const, toolCall: { id: 't1', name: 'refund', input: {} }, deferred: { reason: 'approval' as const, ticket: 'k' } }],
        };
        for (const chat of [a, b]) chat.viewport.setMessages([{ id: 'q', role: 'user', content: 'refund me', timestamp: 1 }, paused]);
        void client.resumeDeferred('a');
        await vi.waitFor(() => expect(asked).toHaveLength(1));
        expect(await client.resumeDeferred('b')).toBe(false);
        expect(asked).toHaveLength(1);
    });
});
