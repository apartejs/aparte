// @vitest-environment jsdom
/**
 * A conversation a server loop paused is opened by a page that has no server: the page runs its own tool,
 * then its own loop goes on. The tool runs once. The loop took the call for one still to run, and ran it again.
 */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { runStreamAgent } from '@aparte/engine';
import { AparteClient } from '../aparte-client.js';
import { AparteConfig } from '../../config/index.js';
import type { AparteChatRequest, AparteMessage, AparteSegment, AparteStreamEvent, AparteToolCall, AparteToolCallSegment } from '../../types/index.js';
import type { AparteStreamRunOptions } from '../stream-adapter.js';

type Paused = { id: string; name: string; reason: 'external' | 'approval' };
let ran: string[], asked: string[], sent: AparteChatRequest['messages'][];
beforeEach(() => { ran = []; asked = []; sent = []; });
afterEach(() => { document.body.innerHTML = ''; });

/** The saved reply, a chat that shows it, and a page whose model says `turns`, one after the other. */
function page(paused: Paused[], turns: AparteStreamEvent[][], options: Record<string, unknown> = {}) {
    const messages: AparteMessage[] = [
        { id: 'u1', role: 'user', content: 'go', timestamp: 1 },
        { id: 'a1', role: 'assistant', content: '', timestamp: 2, status: 'completed', segments: paused.map(({ id, name, reason }) => ({
            id: `tool-${id}`, type: 'tool_call', status: 'pending', toolCall: { id, name, input: {} }, deferred: { reason, ticket: 'T' },
        }) as AparteSegment) },
    ];
    const reply = messages[1]!;
    const el = Object.assign(document.createElement('div'), {
        appendMessage: (m: AparteMessage) => { messages.push(m); },
        updateMessage: (_id: string, u: Partial<AparteMessage>) => { Object.assign(reply, u); },
        addSegment: (s: AparteSegment) => { reply.segments = [...(reply.segments ?? []), s]; },
        updateSegment: (id: string, u: Partial<AparteSegment>) => { reply.segments = reply.segments!.map((s) => (s.id === id ? { ...s, ...u } as AparteSegment : s)); },
        updateLastMessage: () => {}, typeName: () => {}, setUsage: () => {}, getMessages: () => messages,
    });
    document.body.append(el);
    const cfg = new AparteConfig();
    cfg.registerAIProvider({ id: 'mock', getMetadata: () => ({ id: 'mock', name: 'M' }), getModels: () => [{ id: 'm', name: 'M' }], chat: async () => '' } as never);
    cfg.setModelConfig({ defaultProvider: 'mock', defaultModel: 'm' });
    cfg.setTransport({ chat: async (_provider: unknown, request: AparteChatRequest) => {
        sent.push(structuredClone(request.messages));
        const said = turns.shift() ?? [];
        return new ReadableStream({ start(out) { for (const event of [...said, { type: 'done' }]) out.enqueue(event); out.close(); } });
    } } as never);
    const tool = (name: string, needsApproval: boolean, gives: (call: AparteToolCall) => string) => cfg.registerTool(
        { name, description: name, inputSchema: { type: 'object', properties: {} }, needsApproval },
        async (call) => { ran.push(call.id); return { toolCallId: call.id, content: gives(call) }; },
    );
    tool('locate', false, () => 'Paris');
    tool('pay', true, () => 'paid');
    tool('broken', false, () => { throw new Error('no signal'); });
    const c = new AparteClient({
        config: cfg, autoRegister: false, targetResolver: () => el as never,
        approvalResolver: async (call: AparteToolCall) => { asked.push(call.id); return { approved: true }; }, ...options,
    } as never);
    return { goesOn: () => c.resumeDeferred(el), row: (id: string) => reply.segments!.find((s) => s.id === `tool-${id}`) as AparteToolCallSegment };
}
const done: AparteStreamEvent[] = [{ type: 'text', delta: 'Done.' } as AparteStreamEvent];
/** What the model read of the calls, in its first request. */
const read = () => sent[0]!.filter((m) => m.role === 'tool').map((m) => [m.toolCallId, m.content]);

it('a tool nothing gates runs once, and the model reads what it gave', async () => {
    const { goesOn, row } = page([{ id: 'c1', name: 'locate', reason: 'external' }], [done]);
    expect(await goesOn()).toBe(true);
    expect(ran).toEqual(['c1']);
    expect(read()).toEqual([['c1', 'Paris']]);
    expect(row('c1')).toMatchObject({ status: 'resolved', result: 'Paris' });
    expect(row('c1').deferred).toBeUndefined();
});

it('one that needs a yes is asked about once, and runs once', async () => {
    const { goesOn } = page([{ id: 'c1', name: 'pay', reason: 'external' }], [done]);
    await goesOn();
    expect(asked).toEqual(['c1']);
    expect(ran).toEqual(['c1']);
    expect(read()).toEqual([['c1', 'paid']]);
});

it('one that fails is not tried a second time', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const { goesOn, row } = page([{ id: 'c1', name: 'broken', reason: 'external' }], [done]);
    await goesOn();
    expect(ran).toEqual(['c1']);
    expect(row('c1').status).toBe('failed');
    vi.restoreAllMocks();
});

it('beside a call the server had put to the person: each runs once', async () => {
    const { goesOn } = page([{ id: 'c1', name: 'locate', reason: 'external' }, { id: 'c2', name: 'pay', reason: 'approval' }], [done]);
    await goesOn();
    expect(asked).toEqual(['c2']);
    expect(ran).toEqual(['c1', 'c2']);
    expect(read()).toEqual([['c1', 'Paris'], ['c2', 'paid']]);
});

it('a loop of the app around ours takes the result too', async () => {
    const { goesOn } = page([{ id: 'c1', name: 'locate', reason: 'external' }], [done], { streamRunner: (options: AparteStreamRunOptions) => runStreamAgent(options as never) });
    await goesOn();
    expect(ran).toEqual(['c1']);
});

it('the same tool called again by the model runs again, through its gate', async () => {
    const { goesOn } = page([{ id: 'c1', name: 'pay', reason: 'external' }], [[{ type: 'tool_use', id: 'c1', name: 'pay', input: {} } as AparteStreamEvent], done]);
    await goesOn();
    expect(asked).toHaveLength(2);
    expect(ran).toHaveLength(2);
});
