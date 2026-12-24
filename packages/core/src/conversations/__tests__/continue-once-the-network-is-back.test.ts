// @vitest-environment node
/** The network goes for the model and for the store at once, in the middle of a step that follows a tool; then it comes back. */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { AparteStreamEvent } from '../../types/chat.js';
import { Disk, openPage, says, settle, words, type Turn } from './saved-pages.js';

beforeEach(() => { vi.spyOn(console, 'warn').mockImplementation(() => {}); });
afterEach(() => { vi.restoreAllMocks(); });

it('"Continue" goes on, and the tool does not run again', async () => {
    const disk = new Disk();
    let out!: ReadableStreamDefaultController;
    const turns: Turn[] = [
        [says('First. '), { type: 'tool_use', id: 'a', name: 'prepare', input: {} } as AparteStreamEvent],
        () => new ReadableStream({ start(c) { out = c; } }),
        [says('Done.')],
    ];
    const page = await openPage(disk, turns, {
        maxRetries: 0, link: { saveWhileStreaming: 10 },
        tools: (config, { ran }) => config.registerTool({ name: 'prepare', description: 'Prepare', inputSchema: { type: 'object', properties: {} } }, async (call) => { ran.push(call.id); return { toolCallId: call.id, content: 'ready' }; }),
    });
    const turn = page.session.send('go');
    await settle(30);
    out.enqueue(says('I now '));
    await settle(30);
    disk.broken = true;
    out.enqueue(says('look at the rest, '));
    out.error(new TypeError('Failed to fetch'));
    await turn;
    await settle(20);
    disk.broken = false;
    const last = page.session.getMessages().at(-1)!;
    expect(page.session.can(last.id).continue).toBe(true);
    expect((await page.session.continue(last.id)).outcome).toBe('ended');
    expect(words(page.session.getMessages().at(-1))).toContain('Done.');
    expect(page.ran).toEqual(['a']);
});
