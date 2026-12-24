// @vitest-environment node
/**
 * The store refused the end of a reply, and another page went on with it meanwhile. Its words stay beside this page's, and
 * nobody goes on twice.
 */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { AparteStreamEvent } from '../../types/chat.js';
import type { AparteMessage } from '../../types/models.js';
import { Disk, openPage, says, settle, words, type Turn } from './saved-pages.js';

beforeEach(() => { vi.spyOn(console, 'warn').mockImplementation(() => {}); });
afterEach(() => { vi.restoreAllMocks(); });
const text = (list: readonly AparteMessage[]): unknown[] => list.map((m) => (m.role === 'user' ? m.content : words(m)));

async function behind() {
    const disk = new Disk();
    let out!: ReadableStreamDefaultController;
    const turns: Turn[] = [
        [says('First. '), { type: 'tool_use', id: 'a', name: 'prepare', input: {} } as AparteStreamEvent],
        () => new ReadableStream({ start(c) { out = c; } }),
        [says('Done.')],
    ];
    const tools = (config: any, { ran }: any): void => config.registerTool({ name: 'prepare', description: 'Prepare', inputSchema: { type: 'object', properties: {} } }, async (call: any) => { ran.push(call.id); return { toolCallId: call.id, content: 'ready' }; });
    const one = await openPage(disk, turns, { maxRetries: 0, link: { saveWhileStreaming: 10 }, tools });
    const turn = one.session.send('go');
    await settle(30);
    out.enqueue(says('I now '));
    await settle(30);
    disk.broken = true;
    out.enqueue(says('look at the rest, '));
    out.error(new TypeError('Failed to fetch'));
    await turn;
    await settle(20);
    disk.broken = false;
    return { disk, one, tools, id: [...disk.rows.keys()][0]! };
}

it('another page asked something after the reply: Continue is refused here, both pages\' words are there', async () => {
    const { disk, one, tools, id } = await behind();
    const two = await openPage(disk, [[says('An answer.')]], { link: { id }, tools });
    await two.link.ready;
    await two.session.send('and what next?');
    await settle(30);
    const last = one.session.getMessages().at(-1)!;
    const { outcome } = await one.session.continue(last.id);
    await settle(40);
    await one.link.save();
    expect(outcome).toBe('refused');
    expect(disk.said(id)).toEqual(expect.arrayContaining(['go', 'and what next?', 'An answer.']));
    expect(text(one.session.getMessages())).toEqual(expect.arrayContaining(['and what next?', 'An answer.']));
    expect(one.ran).toEqual(['a']);
});

it('nobody else went on: refused or not, the words that came stay on the screen', async () => {
    const { one } = await behind();
    const last = one.session.getMessages().at(-1)!;
    await one.session.continue(last.id);
    await settle(40);
    expect(one.ran).toEqual(['a']);
    expect(text(one.session.getMessages()).join(' ')).toContain('Done.');
});
