// @vitest-environment jsdom
/** Two chats of a page. A first question sent in one, opened in the other, and clicked there again while its title is made. */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { closePages, holdWrites, nth, page, tick, until } from './bench.js';

beforeEach(() => { vi.spyOn(console, 'warn').mockImplementation(() => {}); });
afterEach(() => { closePages(); vi.restoreAllMocks(); });

it('its reply stays, on the screen and on the disk', async () => {
    let titled!: (title: string) => void;
    const p = await page({ manager: { titleProvider: () => new Promise<string>((resolve) => { titled = resolve; }) } });
    const b = await p.chat('beside');
    const landed = holdWrites(p);
    p.send('one');
    const reply = await nth(p, 1);
    await reply.text('whole');
    await reply.end();
    const id = p.controller.pendingId!;
    await p.open(null);
    await b.open(id);
    landed();
    await until(() => expect(titled).toBeTypeOf('function'));
    await tick(5);
    await b.open(id);
    titled('One');
    await tick(30);
    b.unbind();
    expect(p.saved(id)).toEqual(['u:one', 'a:whole']);
});
