// @vitest-environment node
/** A session closed on a question, while the store still creates its conversation (`linkConversation`). */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { Disk, openPage, says, settle, tool } from './saved-pages.js';

beforeEach(() => { vi.spyOn(console, 'warn').mockImplementation(() => {}); });
afterEach(() => { vi.restoreAllMocks(); });

it('the next page asks it again', async () => {
    const disk = new Disk();
    disk.slow = 30;
    const page = await openPage(disk, [[says('I pay. '), tool('c1')]]);
    void page.session.send('pay 3');
    await page.until((s) => s.waiting.length > 0);
    page.session.dispose();
    await settle(150);
    disk.slow = 0;
    const [id] = [...disk.rows.keys()];
    const next = await openPage(disk, [], { link: { id: id! } });
    await settle(20);
    expect(next.session.getSnapshot().waiting).toHaveLength(1);
});
