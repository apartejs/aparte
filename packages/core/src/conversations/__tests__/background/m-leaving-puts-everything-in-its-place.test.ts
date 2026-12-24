// @vitest-environment jsdom
/**
 * What a chat puts away when it leaves a conversation comes back in that conversation: a draft, a message that
 * waited for a reply. And leaving says it emptied the thread once.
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
