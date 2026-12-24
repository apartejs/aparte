/**
 * A run whose page closed on a question goes on in another page: the calls left open are taken
 * first, the known answer is used, the others are ASKED here (unlike `deferral`), and a refusal
 * ends the calls after it.
 */
import { describe, it, expect } from 'vitest';
import { runStreamAgent, type StreamRunOptions } from '../stream-run.js';
import type { StreamAgentMessage, StreamChatEvent, StreamChatRequest, StreamRunEvent } from '../stream-events.js';

const envelope = (...ids: string[]): StreamAgentMessage => ({ role: 'assistant', content: 'Here.', toolCalls: ids.map((id) => ({ id, name: 'pay', input: { id } })) });

async function run(over: Partial<StreamRunOptions>, ids = ['c1', 'c2']) {
    const requests: StreamChatRequest[] = [];
    const events: StreamRunEvent[] = [];
    const ran: string[] = [];
    const asked: string[] = [];
    await runStreamAgent({
        messageId: 'm',
        baseRequest: { messages: [{ role: 'user', content: 'go' }, envelope(...ids)] } as StreamChatRequest,
        transportCall: async (r) => { requests.push(structuredClone(r)); return (async function* () { yield { type: 'text', delta: 'Done.' } as StreamChatEvent; yield { type: 'done' } as StreamChatEvent; })(); },
        toolLookup: () => async (c) => { ran.push(c.id); return { toolCallId: c.id, content: 'ok' }; },
        toolConfigLookup: () => ({ needsApproval: true }),
        approvalResolver: async (c) => { asked.push(c.id); return { approved: true }; },
        emitter: (e) => events.push(e),
        signal: new AbortController().signal,
        ...over,
    });
    return { requests, events, ran, asked };
}

describe('StreamRunOptions.answers', () => {
    it('runs the answered call once, asks for the next one, then the model reads both', async () => {
        const h = await run({ answers: { c1: { kind: 'decision', approved: true } } });
        expect(h.asked).toEqual(['c2']);
        expect(h.ran).toEqual(['c1', 'c2']);
        expect(h.events.some((e) => e.type === 'tool-start')).toBe(false);
        expect(h.requests[0]!.messages.filter((m) => m.role === 'tool').map((m) => m.toolCallId)).toEqual(['c1', 'c2']);
        expect(h.events.at(-1)!.type).toBe('run-done');
    });
    it('a refusal ends the calls after it, and the model reads why', async () => {
        const h = await run({ answers: { c1: { kind: 'decision', approved: false, instruction: 'not this month', by: 'person' } } }, ['c1', 'c2', 'c3']);
        expect(h.asked).toEqual([]);
        expect(h.ran).toEqual([]);
        expect(h.requests[0]!.messages.filter((m) => m.role === 'tool').map((m) => String(m.content))).toEqual([
            'The user rejected this tool call and said: not this month',
            'Not run: an earlier call of the same step was refused.',
            'Not run: an earlier call of the same step was refused.',
        ]);
    });
    it('a call that waited behind another says that it runs, when it does', async () => {
        const h = await run({ answers: {}, toolConfigLookup: () => ({ needsApproval: (c) => c.id === 'c1' }) }, ['c1', 'c2', 'c3']);
        const told = h.events.flatMap((e) => (e.type.startsWith('tool-') ? [`${e.type.slice(5)} ${(e as { toolCallId: string }).toolCallId}`] : []));
        expect(told).toEqual(['awaiting-approval c1', 'approved c1', 'resolved c1', 'running c2', 'resolved c2', 'running c3', 'resolved c3']);
    });
    it('one that will not run never says so', async () => {
        const refused = await run({ answers: { c1: { kind: 'decision', approved: false, by: 'person' } } });
        // Answered where it was asked: the page that resumes a server's run brings its end.
        const brought = await run({ deferral: { outcomes: { c1: { kind: 'result', content: 'a' }, c2: { kind: 'result', content: 'b' } } } });
        for (const h of [refused, brought]) expect(h.events.some((e) => e.type === 'tool-running')).toBe(false);
    });
    it('without the option, a request that ends on open calls is sent as before', async () => {
        const h = await run({});
        expect(h.ran).toEqual([]);
        expect(h.requests).toHaveLength(1);
    });
});
