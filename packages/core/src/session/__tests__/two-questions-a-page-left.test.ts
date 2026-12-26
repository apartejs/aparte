// @vitest-environment node
/**
 * Two calls of one reply run at the same time (`parallel`) and each needs a yes. The first was given and that
 * payment is at work, the second is being asked: the page goes. On return both are asked about, one after the
 * other, and whatever is written while the first is answered, the second is still a question: its yes counts,
 * and a page that goes again finds it.
 */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { Disk, openPage, payment, says, settle, tool, type PageOptions } from '../../conversations/__tests__/saved-pages.js';

beforeEach(() => { vi.spyOn(console, 'warn').mockImplementation(() => {}); });
afterEach(() => { vi.restoreAllMocks(); });

/** `never`: the payment is at work until the page goes. */
const paying = (never = false): PageOptions['tools'] => (config, page) => {
    config.registerTool({ ...payment, parallel: true }, async (call) => {
        page.ran.push(call.id);
        if (never) await new Promise(() => {});
        return { toolCallId: call.id, content: `paid ${call.id}` };
    });
};
const asked = (page: Awaited<ReturnType<typeof openPage>>): string[] => page.session.getSnapshot().waiting.map((w) => w.id);
async function left() {
    const disk = new Disk();
    const page = await openPage(disk, [[tool('c1'), tool('c2')]], { tools: paying(true) });
    void page.session.send('buy twice');
    await page.until((now) => now.waiting.length > 0);
    void page.session.answer('c1', { action: 'accept' });
    await page.until((now) => now.waiting[0]?.id === 'c2');
    await page.link.save();
    page.close();
    return { disk, id: page.session.getSnapshot().conversationId! };
}
const open = async (disk: Disk, id: string) => {
    const page = await openPage(disk, [[says('Both paid.')]], { tools: paying(), link: { id } });
    await page.link.ready;
    await page.until((now) => now.waiting.length > 0);
    return page;
};

it('yes, then yes: both are paid, and the reply goes on', async () => {
    const { disk, id } = await left();
    const page = await open(disk, id);
    expect(asked(page)).toEqual(['c1']);
    void page.session.answer('c1', { action: 'accept' });
    await page.until((now) => now.waiting[0]?.id === 'c2');
    void page.session.answer('c2', { action: 'accept' });
    await page.until((now) => now.status === 'idle');
    expect(page.ran).toEqual(['c1', 'c2']);
    expect(page.requests.at(-1)!.messages.filter((m) => m.role === 'tool').map((m) => m.content)).toEqual(['paid c1', 'paid c2']);
});

it('looked at and left, unanswered: both are still to answer', async () => {
    const { disk, id } = await left();
    const page = await open(disk, id);
    await page.link.save();
    page.close();
    expect(disk.call(id, 'c2')).toMatchObject({ status: 'awaiting-approval' });
    const again = await open(disk, id);
    void again.session.answer('c1', { action: 'accept' });
    await again.until((now) => now.waiting[0]?.id === 'c2');
});

it('left on the second question: it is asked again, and nobody reads that it may have run', async () => {
    const { disk, id } = await left();
    const page = await open(disk, id);
    void page.session.answer('c1', { action: 'accept' });
    await page.until((now) => now.waiting[0]?.id === 'c2');
    await settle(20);
    page.close();
    const again = await open(disk, id);
    expect(again.session.getSnapshot().waiting.map((w) => [w.id, (w as { mayHaveRun?: true }).mayHaveRun])).toEqual([['c2', undefined]]);
});
