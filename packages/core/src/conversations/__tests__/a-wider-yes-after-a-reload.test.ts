/**
 * A question left open by a closed page is asked again with every answer it had, and no rule answers it
 * in the person's place.
 *
 * @vitest-environment node
 */
import { expect, it } from 'vitest';
import type { AparteLogicConfig } from '../../config/logic-config.js';
import type { AparteWaitingApproval } from '../../types/session.js';
import { Disk, openPage, says, type Turn } from './saved-pages.js';

const use = (id: string): unknown => ({ type: 'tool_use', id, name: 'run', input: { cmd: 'ls' } });
const ruledBy = (allowed: { now: boolean }) => (config: AparteLogicConfig, page: { ran: string[] }): void => {
    config.registerTool({ name: 'run', description: 'x', inputSchema: { type: 'object' } }, async (call) => { page.ran.push(call.id); return { toolCallId: call.id, content: `ok ${call.id}` }; });
    config.setApprovalPolicy(() => (allowed.now ? { verdict: 'allow' } : { verdict: 'ask', scopes: [{ id: 'here', label: 'Here' }], granted: () => { allowed.now = true; } }));
};
/** A page closed on its question, and opened again under a rule of its own. */
const reopened = async (allowed: { now: boolean }) => {
    const disk = new Disk();
    const page = await openPage(disk, [[use('c1')]] as Turn[], { tools: ruledBy({ now: false }) });
    void page.session.send('go');
    await page.until((s) => s.waiting.length > 0);
    await page.link.save();
    page.close();
    const again = await openPage(disk, [[use('c2')], [says('ok')]] as Turn[], { tools: ruledBy(allowed), link: { id: page.session.getSnapshot().conversationId! } });
    await again.until((s) => s.waiting.length > 0);
    return { again, asked: again.session.getSnapshot().waiting[0] as AparteWaitingApproval };
};

it('offers the wider yes again, which covers the next call', async () => {
    const { again, asked } = await reopened({ now: false });
    expect([asked.origin, asked.scopes?.map((s) => s.id)]).toEqual(['saved', ['here']]);
    await again.session.answer('c1', { action: 'accept', scope: 'here' });
    await again.until((s) => s.status === 'idle');
    expect(again.ran).toEqual(['c1', 'c2']);
});

it('a rule that would allow it now does not answer for the person', async () => {
    const { again, asked } = await reopened({ now: true });
    expect([asked.id, asked.scopes, again.ran]).toEqual(['c1', undefined, []]);
});
