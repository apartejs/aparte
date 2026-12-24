// @vitest-environment node
/** Going on after a failure sends the request that failed, as it was, and takes back only what the failed step had begun. */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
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
