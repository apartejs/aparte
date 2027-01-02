// @vitest-environment jsdom
/**
 * A reply goes on in a conversation the person has left, and ends while the store refuses: it is kept with the
 * next conversation's save. See `what-the-store-refused-goes-with-the-next-write`.
 */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { asked, closePages, nth, page, tick, until } from './bench.js';

beforeEach(() => { vi.spyOn(console, 'warn').mockImplementation(() => {}); });
afterEach(() => { closePages(); vi.restoreAllMocks(); });

it('a reply that ended out of sight while the store refused is kept by the next conversation’s save', async () => {
    const p = await page();
    const id = await asked(p, 'one');
    p.send('two');
    const reply = await nth(p, 2);
    await reply.text('half ');
    await p.open(null);
    const { adapter } = p.manager, save = adapter.save.bind(adapter);
    adapter.save = async () => { throw new Error('out of reach'); };
    await reply.text('and whole');
    await reply.end();
    await tick(20);
    adapter.save = save;
    await asked(p, 'elsewhere');
    await until(() => expect(p.saved(id)).toEqual(['u:one', 'a:re one', 'u:two', 'a:half and whole']));
});
