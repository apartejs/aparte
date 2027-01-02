// @vitest-environment jsdom
/**
 * What a chat puts away when it leaves a conversation comes back in that conversation: a draft, a message that
 * waited for a reply. And leaving says it emptied the thread once. R25, R42 and R47 of the review of `next` on
 * 2026-12-24.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { asked, closePages, nth, page, tick, type Page } from './bench.js';

afterEach(() => { closePages(); vi.restoreAllMocks(); });

describe('drafts, with a store that keeps them', () => {
    /** Two conversations; the draft of the second is on the disk alone, and is read when `answer` is called. */
    async function drafts(): Promise<{ p: Page; a: string; b: string; kept: Map<string, string>; answer: () => void }> {
        const p = await page({ drafts: true });
        const a = await asked(p, 'a');
        await p.open(null);
        const b = await asked(p, 'b');
        await p.open(a);
        const kept = new Map([[b, 'the draft of b']]);
        let answer!: () => void;
        const read = new Promise<void>((resolve) => { answer = resolve; });
        p.manager.adapter.saveDraft = async (id, text) => { if (text) kept.set(id, text); else kept.delete(id); };
        p.manager.adapter.loadDraft = async (id) => { await read; return kept.get(id) ?? null; };
        // Not in this page's memory: the drafts it put away while it asked.
        (p.controller as unknown as { _drafts: Map<string, string> })._drafts.clear();
        return { p, a, b, kept, answer };
    }

    it('one passed by before its draft was read keeps it, and is not given the text of another', async () => {
        const { p, a, b, kept, answer } = await drafts();
        p.composer().setValue('private words for a');
        const passing = p.open(b);
        // The messages are there, the draft is not.
        await tick(5);
        const back = p.open(a);
        answer();
        await Promise.all([passing, back]);
        await tick(5);
        expect(p.composer().value).toBe('private words for a');
        expect(kept.get(b)).toBe('the draft of b');
        await p.open(b);
        expect(p.composer().value).toBe('the draft of b');
    });

    it('what is typed before the draft was read is this conversation\'s, and goes after the draft', async () => {
        const { p, a, b, kept, answer } = await drafts();
        const passing = p.open(b);
        await tick(5);
        p.composer().setValue('typed in b');
        // Back in the first, whose own draft is not read either, then here again: what was typed is there at once.
        const back = p.open(a);
        await tick(5);
        const again = p.open(b);
        await tick(5);
        expect(p.composer().value).toBe('typed in b');
        p.composer().setValue('typed in b, and more');
        answer();
        await Promise.all([passing, back, again]);
        await tick(5);
        expect(p.composer().value).toBe('the draft of b\n\ntyped in b, and more');
        expect(kept.get(b)).toBe('the draft of b');
        expect(kept.has(a)).toBe(false);
    });
});

describe('a message that waits for a reply, in a conversation left and then archived', () => {
    it('comes back in the field once the conversation is out of the archive and opened', async () => {
        const p = await page();
        const id = await asked(p, 'zero');
        p.send('one');
        await (await nth(p, 2)).text('begun');
        p.type('and this, after');
        await p.open(null);
        await p.manager.archive(id);
        await tick(10);
        await p.manager.unarchive(id);
        await p.open(id);
        expect(p.composer().value).toBe('and this, after');
        // Unsent: the person decides again.
        expect(p.replies).toHaveLength(2);
    });
});

it('what waits in the open conversation is put away with it when it is archived', async () => {
    const p = await page();
    const id = await asked(p, 'zero');
    p.send('one');
    await (await nth(p, 2)).text('begun');
    p.type('and this, after');
    await p.manager.archive(id);
    await tick(10);
    expect(p.composer().value).toBe('');
    await p.manager.unarchive(id);
    await p.open(id);
    expect(p.composer().value).toBe('and this, after');
});

it.each([
    ['archived, it keeps the address of its images: it can be opened again', (p: Page, id: string) => p.manager.archive(id), 0],
    ['deleted, it gives it back to the browser', (p: Page, id: string) => p.manager.delete(id), 1],
] as const)(
    'the open conversation is %s', async (_, go, times) => {
        const revoke = Object.assign(URL, { revokeObjectURL: vi.fn() }).revokeObjectURL;
        const p = await page();
        const id = await asked(p, 'zero');
        p.viewport.appendMessage({ id: 'i', role: 'user', content: 'this one', timestamp: 9, attachments: [{ id: 'f', name: 'a.png', type: 'image/png', size: 1, url: 'blob:a' }] } as never);
        await tick(5);
        await go(p, id);
        await tick(5);
        expect(revoke).toHaveBeenCalledTimes(times);
    },
);

it('a note written just before another conversation is opened is saved in its own', async () => {
    const p = await page();
    const other = await asked(p, 'other');
    await p.open(null);
    const id = await asked(p, 'zero');
    p.viewport.appendMessage({ id: 'n', role: 'assistant', content: 'a note', timestamp: 9, kind: 'notice' });
    await p.open(other);
    await tick(10);
    expect(p.saved(id).at(-1)).toBe('a:a note');
    expect(p.saved(other)).toHaveLength(2);
});

describe('`aparte-reset-done`', () => {
    it('is said once by a new chat, at rest and during a reply', async () => {
        const p = await page();
        const done = vi.fn();
        p.el.addEventListener('aparte-reset-done', done);
        await asked(p, 'zero');
        await p.open(null);
        expect(done).toHaveBeenCalledTimes(1);
        done.mockClear();
        p.send('one');
        await (await nth(p, 2)).text('begun');
        await p.open(null);
        expect(done).toHaveBeenCalledTimes(1);
        // An app that empties the thread itself hears it, empty or not.
        done.mockClear();
        p.viewport.clearAll();
        expect(done).toHaveBeenCalledTimes(1);
    });
});
