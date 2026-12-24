// @vitest-environment jsdom
/**
 * `keepDrafts`, and a store that keeps the drafts: two tabs, or a phone and a computer, on the same conversation. The one where
 * nothing is being typed is hidden, or closed: the draft written in the other stays.
 */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { closePages, page, tick, type Page } from './bench.js';

beforeEach(() => { vi.spyOn(console, 'warn').mockImplementation(() => {}); });
afterEach(() => { closePages(); vi.restoreAllMocks(); });
const row = (id: string): object => ({ id, title: id, createdAt: 1, updatedAt: 1, schemaVersion: 2, messages: [{ id: `${id}-u`, role: 'user', content: `start ${id}`, timestamp: 1 }] });

const ways: Record<string, (tab: Page) => unknown> = {
    'is hidden': () => window.dispatchEvent(new Event('pagehide')),
    'is closed': (tab) => tab.unbind(),
    'opens another conversation': (tab) => tab.open('b'),
    'archives it': (tab) => tab.manager.archive('a'),
};
it.each(Object.keys(ways))('the other tab, its field empty, %s', async (way) => {
    const disk = new Map<string, any>([['a', row('a')], ['b', row('b')]]), drafts = new Map<string, string>();
    const tab = async () => {
        const p = await page({ disk, drafts: true });
        Object.assign(p.manager.adapter, { loadDraft: async (id: string) => drafts.get(id) ?? null, saveDraft: async (id: string, text: string) => { if (text) drafts.set(id, text); else drafts.delete(id); } });
        return p;
    };
    const one = await tab(), two = await tab();
    await one.open('a');
    await two.open('a');
    one.composer().setValue('three paragraphs');
    await one.open('b');
    await tick();
    expect(drafts.get('a')).toBe('three paragraphs');
    await ways[way]!(two);
    await tick();
    expect(drafts.get('a')).toBe('three paragraphs');
});
