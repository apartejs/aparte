// @vitest-environment node
/** As `the-second-of-two`, with a rule that takes a moment to say that a person is asked (a policy that looks something up). */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { AparteLogicConfig } from '../../config/logic-config.js';
import { Disk, openPage, payment, says, settle, tool } from '../../conversations/__tests__/saved-pages.js';

beforeEach(() => { vi.spyOn(console, 'warn').mockImplementation(() => {}); });
afterEach(() => { vi.restoreAllMocks(); });

it('the page is hidden while the rule of the second is looked up: the disk does not say that it may have run', async () => {
    const disk = new Disk();
    const tools = (config: AparteLogicConfig, page: { ran: string[] }): void => {
        config.registerTool({ ...payment }, async (call) => { page.ran.push(call.id); return { toolCallId: call.id, content: 'paid' }; });
        config.setApprovalPolicy(async () => { await settle(80); return { verdict: 'ask' }; });
    };
    const first = await openPage(disk, [[says('I pay. '), tool('c1'), tool('c2')]], { tools });
    void first.session.send('buy');
    await first.until((now) => now.waiting.length === 1);
    const id = first.session.getSnapshot().conversationId!;
    await first.link.save();
    void first.session.answer('c1', { action: 'accept' });
    await vi.waitFor(() => expect(first.ran).toEqual(['c1']), { interval: 1 });
    await settle(20);
    // What the page does as it is hidden.
    await first.link.save();
    const kept = disk.call(id, 'c2')!;
    first.close();
    expect({ paid: first.ran, second: [kept.status, kept.abortCause, kept.queued] }).toEqual({ paid: ['c1'], second: ['pending', undefined, true] });
});
