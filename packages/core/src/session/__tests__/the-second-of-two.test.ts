// @vitest-environment node
/**
 * A reply asks to pay twice. The first yes is given and that payment runs; the page dies (a reload, a phone that kills the tab)
 * before the second question is on the disk. Nobody ran the second payment and nobody was asked about it: on return it is
 * asked, as when the page dies a moment sooner or later.
 */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { Disk, openPage, says, settle, tool } from '../../conversations/__tests__/saved-pages.js';

beforeEach(() => { vi.spyOn(console, 'warn').mockImplementation(() => {}); });
afterEach(() => { vi.restoreAllMocks(); });

it('the first of two is paid, and the page dies before the second is asked about: it is, on return', async () => {
    const disk = new Disk(), seen: string[] = [];
    const first = await openPage(disk, [[says('I pay. '), tool('c1'), tool('c2')]]);
    void first.session.send('buy');
    await first.until((now) => now.waiting.length === 1);
    const id = first.session.getSnapshot().conversationId!;
    await first.link.save();
    disk.slow = 30;
    void first.session.answer('c1', { action: 'accept' });
    // What the disk says of the second call, from the moment the first is paid to its question.
    await vi.waitFor(() => {
        const c2 = disk.call(id, 'c2')!;
        const says = [c2.status, c2.abortCause, c2.queued && 'queued'].filter(Boolean).join('/');
        if (seen.at(-1) !== says) seen.push(says);
        expect(first.ran.length > 0 && says === 'aborted/page').toBe(true);
    }, { interval: 1, timeout: 2000 }).catch(() => { /* it never says so: the page dies where it is */ });
    first.close();
    disk.slow = 0;
    const again = await openPage(disk, [[says('Paid.')]], { link: { id } });
    await again.link.ready;
    await settle(60);
    expect({ paid: [...first.ran, ...again.ran], seen, asked: again.session.getSnapshot().waiting.map((w) => w.id) })
        .toEqual({ paid: ['c1'], seen: expect.not.arrayContaining(['aborted/page']), asked: ['c2'] });
});
