// @vitest-environment node
/** Going on after a failure sends the request that failed, as it was, and takes back only what the failed step had begun. */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { AparteLogicConfig } from '../../config/logic-config.js';
import type { AparteStreamEvent } from '../../types/chat.js';
import { chat, says, words, type Turn } from './a-chat-in-node.js';

beforeEach(() => { vi.spyOn(console, 'warn').mockImplementation(() => {}); });
afterEach(() => { vi.restoreAllMocks(); });
const look = (id = 'c1'): AparteStreamEvent => ({ type: 'tool_use', id, name: 'look', input: {} }) as AparteStreamEvent;
const down: Turn = () => { throw new TypeError('Failed to fetch'); };
function page(...turns: Turn[]) {
    const made = chat(turns, { maxRetries: 0 });
    made.config.registerTool({ name: 'look', description: 'Look', inputSchema: { type: 'object', properties: {} } }, async (c) => ({ toolCallId: c.id, content: 'seen' }));
    return made;
}
const file = (name: string, type: string, content: BlobPart): File => Object.assign(new Blob([content], { type }), { name }) as unknown as File;

it.each([['a picture', file('plan.png', 'image/png', new Uint8Array([1, 2, 3])), 'image/png'], ['a text file', file('notes.md', 'text/markdown', 'the plan'), 'the plan']])('Continue sends %s of the question again', async (_what, given, seen) => {
    const { session, requests } = page([look()], down, [says('done')]);
    await session.send({ content: 'build this page', files: [given] });
    const failed = session.getMessages().at(-1)!;
    expect(failed.status).toBe('error');
    expect(JSON.stringify(requests[1]!.messages)).toContain(seen);
    await session.continue(failed.id);
    // The very messages of the step that failed.
    expect(requests[2]!.messages).toEqual(requests[1]!.messages);
    expect(session.getMessages().at(-1)!.status).toBe('completed');
});

it('a pause of a server answered after a reload sends the question with its picture', async () => {
    const runs: { baseRequest: { messages: unknown[] } }[] = [];
    const readFile = async (): Promise<Blob> => new Blob([new Uint8Array([1, 2, 3])], { type: 'image/png' });
    const { session } = chat([], { ports: { readFile: readFile as never }, approvalResolver: async () => ({ approved: true }), streamRunner: (async (run: never) => { runs.push(run); return undefined; }) as never });
    session.setMessages([{ id: 'u', role: 'user', content: 'pay this', timestamp: 1, attachments: [{ id: 'f', name: 'bill.png', type: 'image/png', size: 3, url: 'https://files.example/bill.png' }] },
        { id: 'r', role: 'assistant', content: '', timestamp: 2, status: 'completed', segments: [{ id: 'tool-c1', type: 'tool_call', status: 'awaiting-approval', toolCall: { id: 'c1', name: 'pay', input: {} }, deferred: { reason: 'approval', ticket: 'T' } }] as never }] as never);
    await session.resume();
    expect(runs).toHaveLength(1);
    expect(JSON.stringify(runs[0]!.baseRequest.messages)).toContain('image/png');
});

it('a file that never answers does not hold Continue for ever, and a Stop is heard meanwhile', async () => {
    vi.useFakeTimers();
    try {
        const reads: string[] = [];
        const config = new AparteLogicConfig();
        config.registerTool({ name: 'look', description: 'Look', inputSchema: { type: 'object', properties: {} } }, async (c) => ({ toolCallId: c.id, content: 'seen' }));
        const { session, requests } = chat([[says('done')]], { maxRetries: 0, ports: { readFile: ((url: string) => { reads.push(url); return new Promise(() => {}); }) as never } }, config);
        session.setMessages([{ id: 'u', role: 'user', content: 'build this page', timestamp: 1, attachments: [{ id: 'f', name: 'plan.png', type: 'image/png', size: 3, url: 'https://files.example/plan.png' }] },
            { id: 'r', role: 'assistant', content: '', timestamp: 2, status: 'error', segments: [{ id: 'tool-c1', type: 'tool_call', status: 'resolved', result: 'seen', toolCall: { id: 'c1', name: 'look', input: {} } }, { id: 'e', type: 'error', content: 'no', code: 'NET_ERROR' }] as never }] as never);
        const stopped = session.continue('r');
        await vi.advanceTimersByTimeAsync(50);
        expect(session.getSnapshot().status).not.toBe('idle');
        session.stop();
        await vi.advanceTimersByTimeAsync(0);
        await stopped;
        expect([session.getSnapshot().status, requests.length]).toEqual(['idle', 0]);
        const goes = session.continue('r');
        await vi.advanceTimersByTimeAsync(10_100);
        await goes;
        expect(requests).toHaveLength(1);
    } finally { vi.useRealTimers(); }
});

it('Continue keeps what the step before had written after its call, and takes back what the failed one had begun', async () => {
    const cut: Turn = () => new ReadableStream({ start(c) { c.enqueue(says('Half a')); setTimeout(() => c.error(new TypeError('network error')), 5); } });
    const { session, requests } = page([says('I look. '), look(), says('Here is a summary already.')], cut, [says(' Done.')]);
    await session.send('look');
    const failed = session.getMessages().at(-1)!;
    expect(words(failed)).toContain('Half a');
    await session.continue(failed.id);
    expect(words(session.getMessages().at(-1))).toBe('I look. Here is a summary already. Done.');
    // The same request, its words with the call: it does not end on the model's own.
    const read = (at: number): string[] => requests[at]!.messages.map((m) => `${m.role} ${String(m.content).replace(/\s+/g, ' ')} ${(m.toolCalls ?? []).length}`);
    expect(read(2)).toEqual(read(1));
    expect(read(2)).toEqual(['user look 0', 'assistant I look. Here is a summary already. 1', 'tool seen 0']);
});
