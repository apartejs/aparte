/** @vitest-environment jsdom */
/**
 * A reply that has used its steps: the model's last word, then one calm line. The person writes to go on,
 * and the model has the whole history.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { settle } from '../../conversations/__tests__/saved-pages.js';
import { chatPage, closePages, said } from './chat-page.js';

afterEach(() => { closePages(); vi.restoreAllMocks(); });

async function limited(maxTurns: number, inputs: (step: number) => Record<string, unknown> = (step) => ({ step })) {
    const page = await chatPage({ client: { maxTurns } });
    page.config.registerTool({ name: 'pay', description: 'Look', inputSchema: { type: 'object', properties: {} } }, async (call) => { page.ran.push(call.id); return { toolCallId: call.id, content: 'seen' }; });
    const first = await page.send('Fix the bug.');
    /** The model calls a tool at each request, until it may not. */
    const step = async (n: number): Promise<void> => {
        const reply = n === 0 ? first : page.replies[n]!;
        reply.tool(`c${n}`, inputs(n));
        reply.end();
        await vi.waitFor(() => expect(page.replies).toHaveLength(n + 2));
    };
    return { page, step };
}

it('the last word, then a line that is no error; "continue" goes out with everything', async () => {
    const { page, step } = await limited(2);
    await step(0);
    await step(1);
    const last = page.requests[2]!;
    expect(last.toolChoice).toBe('none');
    expect(last.tools?.map((t) => t.name)).toEqual(['pay']);
    page.replies[2]!.say('Two files are left.');
    page.replies[2]!.end();
    await vi.waitFor(() => expect(page.viewport.getMessages().at(-1)!.status).toBe('completed'));
    await settle(20);

    const line = page.chat.querySelector('.aparte-segment-pause')!;
    expect(line.textContent).toBe('Paused after 2 steps. Write to go on.');
    expect(line.getAttribute('data-error-code')).toBe('MAX_TURNS_EXCEEDED');
    expect(page.chat.querySelector('.aparte-alert')).toBeNull();

    await page.send('continue');
    const read = page.requests[3]!.messages.map((m) => (m.toolCalls ? m.toolCalls.map((c) => c.id).join() : m.role === 'tool' ? m.toolCallId : m.content));
    // The note that asked for the last word is the loop's, and no part of the conversation.
    expect(read).toEqual(['Fix the bug.', 'c0,c1', 'c0', 'c1', 'Two files are left.', 'continue']);
});

it('the same calls with the same results: it says so', async () => {
    const { page, step } = await limited(25, () => ({ page: 1 }));
    for (const n of [0, 1, 2]) await step(n);
    page.replies[3]!.say('I am stuck.');
    page.replies[3]!.end();
    await vi.waitFor(() => expect(page.chat.querySelector('.aparte-segment-pause')).not.toBeNull());
    expect(page.chat.querySelector('.aparte-segment-pause')!.textContent).toBe('Paused: the last steps kept giving the same result. Write to go on.');
    expect(said(page.viewport.getMessages()).at(-1)).toContain('I am stuck.');
});

describe('what a failed call says, in the thread and to the model', () => {
    it('its row says Failed, the reply goes on, and the next message reads the same words as this one did', async () => {
        const page = await chatPage();
        vi.spyOn(console, 'warn').mockImplementation(() => { /* the developer's */ });
        page.config.registerTool({ name: 'pay', description: 'Pay', inputSchema: { type: 'object', properties: {} } }, async () => { await settle(10); throw new Error('disk full'); });
        const reply = await page.send('go');
        reply.tool('c1');
        reply.tool('c2', {}, 'invented');
        reply.end();
        await vi.waitFor(() => expect(page.replies).toHaveLength(2));
        page.replies[1]!.say('Another way.');
        page.replies[1]!.end();
        await settle(30);
        expect(page.viewport.getMessages().at(-1)!.segments!.map((s) => (s as { status?: string }).status ?? s.type)).toEqual(['failed', 'rejected', 'text']);
        const during = page.requests[1]!.messages.slice(1);
        expect(during.at(-1)!.content).toBe('Not run: an earlier call of the same step failed.');
        await page.send('and now?');
        expect(page.requests[2]!.messages.slice(1, 1 + during.length)).toEqual(during);
    });
});
