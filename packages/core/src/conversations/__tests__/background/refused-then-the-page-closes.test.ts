// @vitest-environment jsdom
/** The store refuses the end of a reply, then works again. The chat is still there, and nothing else is said: the page that closes writes what is owed. */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { asked, closePages, nth, page, tick } from './bench.js';

beforeEach(() => { vi.spyOn(console, 'warn').mockImplementation(() => {}); });
afterEach(() => { closePages(); vi.restoreAllMocks(); });

it.each([['the page closes', 'close'], ['the page is hidden, then closed', 'hide'], ['the person opens another conversation', 'other']] as const)('%s: the reply is on the disk', async (_n, how) => {
    const p = await page();
    const other = await asked(p, 'zero');
    await p.open(null);
    const id = await asked(p, 'one');
    const { adapter } = p.manager;
    const save = adapter.save.bind(adapter);
    p.send('two');
    const reply = await nth(p, 3);
    await reply.text('re two');
    adapter.save = async () => { throw new Error('offline'); };
    await reply.end();
    await tick(30);
    adapter.save = save;              // the network is back
    await tick(30);
    if (how === 'hide') { Object.defineProperty(document, 'visibilityState', { value: 'hidden', configurable: true }); document.dispatchEvent(new Event('visibilitychange')); await tick(10); }
    if (how === 'other') await p.open(other);
    else window.dispatchEvent(new Event('pagehide'));
    await tick(30);
    Object.defineProperty(document, 'visibilityState', { value: 'visible', configurable: true });
    expect(p.saved(id)).toEqual(['u:one', 'a:re one', 'u:two', 'a:re two']);
});
