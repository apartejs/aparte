// @vitest-environment jsdom
/**
 * A store that keeps drafts (`loadDraft`, `saveDraft`): a text typed and not sent, the page reloaded, the conversation opened
 * again. The text is back in the field.
 */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { asked, closePages, page, tick } from './bench.js';

beforeEach(() => { vi.spyOn(console, 'warn').mockImplementation(() => {}); });
afterEach(() => { closePages(); vi.restoreAllMocks(); });

it.each(['the page is reloaded', 'another conversation was opened first', 'the chat is let go of'] as const)('%s: the text is back in the field', async (how) => {
    const disk = new Map<string, any>(), drafts = new Map<string, string>();
    const withDrafts = (p: Awaited<ReturnType<typeof page>>): void => {
        p.manager.adapter.saveDraft = async (id, text) => { if (text) drafts.set(id, text); else drafts.delete(id); };
        p.manager.adapter.loadDraft = async (id) => drafts.get(id) ?? null;
    };
    const one = await page({ drafts: true, disk });
    withDrafts(one);
    const id = await asked(one, 'a');
    one.composer().setValue('a long text, not sent');
    if (how === 'another conversation was opened first') { await one.open(null); await tick(5); }
    if (how === 'the chat is let go of') one.unbind();
    else {
        // What a browser says as a page goes.
        Object.defineProperty(document, 'visibilityState', { value: 'hidden', configurable: true });
        document.dispatchEvent(new Event('visibilitychange'));
        window.dispatchEvent(new Event('pagehide'));
    }
    await tick(10);
    Object.defineProperty(document, 'visibilityState', { value: 'visible', configurable: true });
    document.body.replaceChildren();
    const two = await page({ drafts: true, disk });
    withDrafts(two);
    await two.open(id);
    await tick(10);
    expect(two.composer().value).toBe('a long text, not sent');
});
