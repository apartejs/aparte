// @vitest-environment jsdom
/**
 * `retention` keeps the last N messages of a conversation on the disk while the chat still shows them
 * all. With two writers, the ones let go of are neither "removed by the other" nor "new here": they
 * do not come back after the last word, and nothing recent goes in their place.
 */
import { afterEach, expect, it, vi } from 'vitest';
import { Disk, conversation, exchange, openPage, reopened, words } from './pages-on-one-disk.js';

afterEach(() => { document.body.innerHTML = ''; vi.restoreAllMocks(); });
const until = (test: () => void): Promise<unknown> => vi.waitFor(test);

it.each([['two chats of one page', false], ['two tabs', true]])('%s, four messages kept', async (_label, tabs) => {
    const disk = new Disk(conversation('X'));
    const manager = { retention: { maxMessages: 4 } };
    const first = await openPage(disk, { manager, chats: ['a', 'b'] });
    const second = tabs ? await openPage(disk, { manager }) : null;
    const a = first.chats['a']!, b = second ? second.chat : first.chats['b']!;
    await a.open('X');
    for (const n of [1, 2, 3]) {
        await exchange(a, `a${n}`, `reply a${n}`, until);
        await until(() => expect(disk.kept('X')).toContain(`reply a${n}`));
    }
    if (second) await second.manager.init();
    await b.open('X');
    await exchange(b, 'b1', 'reply b1', until);
    await until(() => expect(disk.kept('X')).toContain('reply b1'));
    await exchange(a, 'a4', 'reply a4', until);
    await until(() => expect(disk.kept('X')).toContain('reply a4'));

    expect(disk.read('X').messages.map(words)).toEqual(['b1', 'reply b1', 'a4', 'reply a4']);
    first.close();
    second?.close();
    expect(await reopened(disk, 'X')).toEqual(['b1', 'reply b1', 'a4', 'reply a4']);
});
