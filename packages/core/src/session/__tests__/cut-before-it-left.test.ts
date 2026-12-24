// @vitest-environment node
/**
 * Two calls in a reply: a payment that needs a yes, and behind it a note that needs none. The payment is made, the note is about to
 * run and waits for the store to write that it leaves; the page goes. It has not run: the model reads so, not that it may have.
 */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { AparteLogicConfig } from '../../config/logic-config.js';
import { INTERRUPTED_TOOL_TEXT, STOPPED_TOOL_TEXT } from '../../client/wire-history.js';
import { Disk, openPage, payment, says, settle, tool } from '../../conversations/__tests__/saved-pages.js';

beforeEach(() => { vi.spyOn(console, 'warn').mockImplementation(() => {}); });
afterEach(() => { vi.restoreAllMocks(); });

it('the page goes while it is written that the second leaves: it did not run, and the model is told so', async () => {
    const disk = new Disk();
    const tools = (config: AparteLogicConfig, page: { ran: string[] }): void => {
        config.registerTool({ ...payment }, async (call) => { page.ran.push(call.id); return { toolCallId: call.id, content: 'paid' }; });
        config.registerTool({ name: 'note', description: 'Note', inputSchema: { type: 'object', properties: {} } }, async (call) => { page.ran.push(call.id); return { toolCallId: call.id, content: 'noted' }; });
    };
    const first = await openPage(disk, [[says('I pay. '), tool('c1'), { type: 'tool_use', id: 'c2', name: 'note', input: {} } as never]], { tools });
    void first.session.send('buy');
    await first.until((now) => now.waiting.length === 1);
    const id = first.session.getSnapshot().conversationId!;
    await first.link.save();
    disk.slow = 60;
    void first.session.answer('c1', { action: 'accept' });
    const row = () => first.session.getMessages().at(-1)!.segments!.find((s) => s.id === 'tool-c2') as { status?: string; queued?: true };
    await vi.waitFor(() => { expect(first.ran).toEqual(['c1']); expect(row().queued).toBeUndefined(); }, { interval: 1, timeout: 2000 });
    first.session.dispose();
    await settle(500);
    disk.slow = 0;
    const again = await openPage(disk, [[says('Well. ')]], { tools, link: { id } });
    await again.link.ready;
    await again.session.send('and the note?');
    const read = again.requests.at(-1)!.messages.filter((m) => m.role === 'tool').map((m) => m.content);
    expect({ ran: first.ran, read }).toEqual({ ran: ['c1'], read: ['paid', STOPPED_TOOL_TEXT] });
    void INTERRUPTED_TOOL_TEXT;
});
