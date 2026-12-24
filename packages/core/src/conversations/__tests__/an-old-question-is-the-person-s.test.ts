// @vitest-environment node
/**
 * A conversation left on an approval, months ago or by a 1.x, opened in an app whose own resolver says yes
 * to every call: a question a person was asked is theirs, and opening a conversation runs nothing.
 */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { Disk, openPage, says, settle } from './saved-pages.js';

beforeEach(() => { vi.spyOn(console, 'warn').mockImplementation(() => {}); });
afterEach(() => { vi.restoreAllMocks(); });

/** As a 1.21 saved it. */
function left(): Disk {
    const disk = new Disk();
    disk.rows.set('X', JSON.stringify({ id: 'X', title: 'X', createdAt: 1, updatedAt: 1, schemaVersion: 2, messages: [
        { id: 'u1', role: 'user', content: 'pay', timestamp: 1 },
        { id: 'a1', role: 'assistant', content: '', timestamp: 2, status: 'completed', segments: [{ id: 'tool-c1', type: 'tool_call', status: 'awaiting-approval', toolCall: { id: 'c1', name: 'pay', input: { euros: 3 } } }] },
    ] }));
    return disk;
}
const link = { id: 'X' };

it('the person is asked, and their answer is the one that counts', async () => {
    const approvalResolver = vi.fn(async () => ({ approved: true }));
    const page = await openPage(left(), [[says('Paid.')]], { link, approvalResolver });
    await page.until((now) => now.waiting.length === 1);
    await settle(20);
    expect(page.ran).toEqual([]);
    await page.session.answer('c1', { action: 'accept' });
    await page.until((now) => now.status === 'idle');
    expect(page.ran).toEqual(['c1']);
    expect(approvalResolver).not.toHaveBeenCalled();
});

it('with nobody to ask, nothing runs, and the question stays for the page that can', async () => {
    const disk = left();
    const alone = await openPage(disk, [[says('Paid.')]], { link, quiet: true, approvalResolver: async () => ({ approved: true }) });
    await alone.link.ready;
    await settle(30);
    await alone.link.save();
    expect(alone.ran).toEqual([]);
    expect(alone.requests).toEqual([]);
    alone.close();
    const page = await openPage(disk, [], { link });
    await page.until((now) => now.waiting.length === 1);
});

it('a call of a reply written since is the resolver’s, as ever', async () => {
    const page = await openPage(new Disk(), [[{ type: 'tool_use', id: 'c1', name: 'pay', input: {} } as never], [says('Paid.')]], { approvalResolver: async () => ({ approved: true }) });
    await page.session.send('pay');
    expect(page.ran).toEqual(['c1']);
});
