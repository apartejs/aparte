// @vitest-environment node
/**
 * The loop runs on a server, and some tools in the page. A failure there is the one of the page's own loop:
 * read by the model, and nothing that was asked for after it runs. A call cut while it ran says so.
 */
import { webcrypto } from 'node:crypto';
import { runStreamAgent } from '@aparte/engine';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createAgentStreamRunner } from '../../client/agent-runner.js';
import { AparteLogicConfig } from '../../config/logic-config.js';
import { createAparteAgentHandler } from '../../transport/agent-handler.js';
import type { AparteChatRequest, AparteStreamEvent } from '../../types/chat.js';
import type { AparteToolCallSegment } from '../../types/segments.js';
import type { AparteToolHandler } from '../../types/tools.js';
import type { SessionOptions } from '../options.js';
import { chat, says, settle } from './a-chat-in-node.js';

afterEach(() => { vi.restoreAllMocks(); });
const schema = { type: 'object', properties: {} } as never;
const use = (id: string, name: string): AparteStreamEvent => ({ type: 'tool_use', id, name, input: {} }) as AparteStreamEvent;
type ServerTool = (signal: AbortSignal, run?: unknown) => Promise<{ content: string }>;

/** A page, its tools, and a server in memory that runs the loop: `turns` is what the model says there. */
function page(turns: AparteStreamEvent[][], server: Record<string, ServerTool> = {}, browser: Record<string, AparteToolHandler & { timeoutMs?: number }> = {}, options: Partial<SessionOptions> = {}, gated: string[] = []) {
    vi.spyOn(console, 'error').mockImplementation(() => { /* the server's log */ });
    vi.spyOn(console, 'warn').mockImplementation(() => { /* the developer's */ });
    const asked: AparteChatRequest[] = [];
    const wire: string[] = [];
    const handle = createAparteAgentHandler({
        providers: { p: { id: 'p', chat: async () => '' } as never }, crypto: webcrypto.subtle as never, authorize: () => true, secret: 'x'.repeat(32),
        tools: Object.entries(server).map(([name, run]) => ({
            tool: { name, description: name, inputSchema: schema, needsApproval: gated.includes(name) },
            handler: async (call: { id: string }, signal: AbortSignal, ctx: { run?: unknown }) => ({ toolCallId: call.id, ...await run(signal, ctx.run) }),
        })) as never,
        transport: {
            chat: async (_provider: unknown, request: AparteChatRequest) => {
                asked.push(structuredClone(request));
                const events = turns[asked.length - 1] ?? [says('end')];
                return new ReadableStream({ start(out) { for (const e of [...events, { type: 'done' }]) out.enqueue(e); out.close(); } });
            },
        } as never,
    });
    let cut!: () => void;
    const fetch = async (_url: string, init: RequestInit): Promise<Response> => {
        const response = await handle(new Request('http://x/api', { method: 'POST', headers: init.headers!, body: init.body as string, signal: init.signal! }));
        const reader = response.body!.getReader();
        return new Response(new ReadableStream({
            async start(out) {
                cut = () => { out.error(new TypeError('network error')); void reader.cancel(); };
                for (;;) {
                    const { done, value } = await reader.read();
                    if (done) break;
                    wire.push(new TextDecoder().decode(value));
                    out.enqueue(value);
                }
                out.close();
            },
        }), { headers: response.headers });
    };
    const config = new AparteLogicConfig();
    for (const [name, handler] of Object.entries(browser)) config.registerTool({ name, description: name, inputSchema: schema, ...(handler?.timeoutMs ? { timeoutMs: handler.timeoutMs } : {}) }, handler);
    const { session } = chat([], { streamRunner: createAgentStreamRunner({ endpoint: '/api', fetch: fetch as never }) as never, ...options }, config);
    const rows = () => session.getMessages().at(-1)!.segments!.filter((s): s is AparteToolCallSegment => s.type === 'tool_call');
    /** What the model reads of its calls in the server's `n`th request. */
    const read = (n: number): unknown[] => asked[n]!.messages.filter((m) => m.role === 'tool').map((m) => m.content);
    return { session, asked, wire, rows, read, cut: () => cut() };
}
const NOT_RUN = 'Not run: an earlier call of the same step failed.';

describe('a tool of the page that fails', () => {
    it.each([
        ['says so', async (call: { id: string }) => ({ toolCallId: call.id, content: 'disk full', isError: true }), 'disk full'],
        ['throws', async () => { throw new Error('disk full'); }, 'The tool failed: disk full'],
    ] as const)('%s: the model reads why, its row says it, and what was asked for after it does not run, here or there', async (_how, backup, words) => {
        const ran: string[] = [];
        const p = page([[use('a', 'backup'), use('b', 'wipe'), use('c', 'drop_table')], [says('ok')]],
            { drop_table: async () => { ran.push('drop_table'); return { content: 'dropped' }; } },
            { backup: backup as never, wipe: async (call) => { ran.push('wipe'); return { toolCallId: call.id, content: 'wiped' }; } });
        await p.session.send('go');
        expect(ran).toEqual([]);
        expect(p.read(1)).toEqual([words, NOT_RUN, NOT_RUN]);
        expect(p.rows().map((r) => r.status)).toEqual(['failed', 'rejected', 'rejected']);
    });

    it('has no handler here: the model reads that there is none', async () => {
        const p = page([[use('a', 'pick')], [says('ok')]], {}, { pick: undefined as never });
        await p.session.send('go');
        expect(p.read(1)).toEqual(['There is no tool named pick here.']);
    });

    it('ends the reply where `onToolError` says so', async () => {
        const p = page([[use('a', 'pick')], [says('ok')]], {}, { pick: async () => { throw new Error('no such date'); } }, { onToolError: () => undefined });
        await p.session.send('go');
        expect(p.asked).toHaveLength(1);
        expect(p.session.getMessages().at(-1)!.status).toBe('error');
        expect(p.rows()[0]).toMatchObject({ status: 'failed', result: 'no such date' });
    });
});

it('a tool of the server, allowed after a pause, fails: what was asked for after it does not run', async () => {
    const ran: string[] = [];
    const p = page([[use('a', 'backup'), use('b', 'drop_table')], [says('ok')]],
        { backup: async () => { throw new Error('disk full'); }, drop_table: async () => { ran.push('drop_table'); return { content: 'dropped' }; } },
        {}, { approvalResolver: async () => ({ approved: true }) }, ['backup']);
    await p.session.send('go');
    expect(ran).toEqual([]);
    expect(p.read(1)).toEqual(['The tool failed.', NOT_RUN]);
});

describe('a call cut while it ran: the model is told it may have acted', () => {
    const never = (): Promise<never> => new Promise(() => { /* deploying */ });
    const cutShort = 'The tool call was stopped while it was running; it may have changed something.';

    it.each([['Stop', 'stop'], ['the connection', 'cut']] as const)('%s, on a tool of the server', async (_what, how) => {
        const p = page([[use('a', 'deploy')], [says('ok')]], { deploy: never });
        const turn = p.session.send('go');
        await settle(30);
        if (how === 'stop') p.session.stop(); else p.cut();
        await turn;
        await p.session.send('and?');
        expect(p.read(1)).toEqual([cutShort]);
    });

    it('out of time, or stopped, on a tool of the page', async () => {
        const late = page([[use('a', 'pay')], [says('ok')]], {}, { pay: Object.assign(never, { timeoutMs: 20 }) as never });
        await late.session.send('go');
        expect(late.rows()[0]).toMatchObject({ status: 'aborted', abortCause: 'timeout' });
        await late.session.send('and?');
        expect(late.read(1)).toEqual([cutShort]);

        const stopped = page([[use('a', 'pay')], [says('ok')]], {}, { pay: never as never });
        const turn = stopped.session.send('go');
        await settle(30);
        stopped.session.stop();
        await turn;
        await stopped.session.send('and?');
        expect(stopped.read(1)).toEqual([cutShort]);
    });

    it('but not a call that was waiting its turn behind it', async () => {
        const p = page([[use('a', 'deploy'), use('b', 'announce')], [says('ok')]], { deploy: never, announce: async () => ({ content: 'said' }) });
        const turn = p.session.send('go');
        await settle(30);
        p.session.stop();
        await turn;
        await p.session.send('and?');
        expect(p.read(1)).toEqual([cutShort, 'The tool call was stopped before it ran.']);
    });
});

it('a server tool with a loop of its own, written for 1.x: its error stays on the server', async () => {
    const nested: unknown[] = [];
    const p = page([[use('a', 'delegate')], [says('ok')]], {
        delegate: async (signal, run) => {
            const agent = (run as { startAgent(info: object): { agentId: string; emit(e: unknown): void; end(status: string): void } }).startAgent({ name: 'Reader' });
            await runStreamAgent({
                messageId: agent.agentId, baseRequest: { modelId: 'm', messages: [{ role: 'user', content: 'x' }] }, signal,
                emitter: (e) => agent.emit(e), toolLookup: () => async () => { throw new Error('password=hunter2'); },
                transportCall: async (request) => {
                    nested.push(structuredClone(request));
                    const events = nested.length === 1 ? [use('z', 'query')] : [says('x')];
                    return (async function* () { for (const e of [...events, { type: 'done' }]) yield e as never; })();
                },
            });
            agent.end('done');
            return { content: 'ok' };
        },
    });
    await p.session.send('go');
    expect(nested).toHaveLength(2);
    expect(p.wire.join('') + JSON.stringify(nested)).not.toContain('hunter2');
});
