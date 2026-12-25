// @vitest-environment jsdom
/**
 * The first question, and the page closed at once. The question is on the disk under its first words: the title a model makes comes
 * after, and used to be waited for.
 */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { closePages, nth, page, tick } from './bench.js';

beforeEach(() => { vi.spyOn(console, 'warn').mockImplementation(() => {}); });
afterEach(() => { closePages(); vi.restoreAllMocks(); });

it('the first words stand for the title until the provider answers, and the person\'s own name is not written over', async () => {
    const p = await page({ manager: { titleProvider: async () => { await tick(60); return 'A title'; } } });
    p.send('a long first question');
    await nth(p, 1);
    await tick(20);
    const id = p.controller.activeId!, named = (): string | undefined => p.manager.conversations.find((c) => c.id === id)?.title;
    expect(named()).toBe('a long first question');
    await tick(80);
    expect([named(), p.disk.get(id)!.title]).toEqual(['A title', 'A title']);

    await p.open(null);
    p.send('another question');
    await nth(p, 2);
    await tick(20);
    const other = p.controller.activeId!;
    await p.manager.updateTitle(other, 'mine');
    await tick(80);
    expect(p.disk.get(other)!.title).toBe('mine');
});

it.each([
    ['a title being made, before the first word, the tab is closed', true, false, 'tab'],
    ['a title being made, after the first word, the tab is closed', true, true, 'tab'],
    ['a title being made, before the first word, the chat goes', true, false, 'go'],
    ['no title provider, before the first word, the tab is closed', false, false, 'tab'],
    ['a title being made, before the first word, nothing told (killed)', true, false, 'kill'],
] as const)('%s: the question is on the disk', async (_n, titled, word, how) => {
    const p = await page({ manager: titled ? { titleProvider: async () => { await tick(400); return 'A title'; } } : undefined as never });
    p.send('a long first question');
    const reply = await nth(p, 1);
    if (word) await reply.text('half');
    await tick(100);
    if (how === 'tab') window.dispatchEvent(new Event('pagehide'));
    if (how === 'go') { p.unbind(); p.el.remove(); }
    await tick(20);
    // What the disk has as the page dies.
    const rows = [...p.disk.values()].map((c) => ({ title: c.title, said: (c.tree?.messages.map((x: any) => x.message) ?? c.messages).map((m: any) => m.content || (m.segments ?? []).map((s: any) => s.content).join('')) }));
    expect(rows[0]?.said[0]).toBe('a long first question');
    await tick(500);
});
