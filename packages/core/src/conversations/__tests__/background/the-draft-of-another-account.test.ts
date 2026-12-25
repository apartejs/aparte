// @vitest-environment jsdom
/**
 * `keepDrafts`, on a page where somebody signs out and somebody else signs in: the same chat, another manager, another controller.
 * What the first was typing is not given to the second, in a new chat or in a conversation of the same id. The first finds it again.
 */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { AparteConversationController, AparteConversationManager } from '../../../index.js';
import { closePages, page, tick } from './bench.js';

beforeEach(() => { vi.spyOn(console, 'warn').mockImplementation(() => {}); });
afterEach(() => { closePages(); vi.restoreAllMocks(); });
const row = (id: string): object => ({ id, title: id, createdAt: 1, updatedAt: 1, schemaVersion: 2, messages: [{ id: `${id}-u`, role: 'user', content: `start ${id}`, timestamp: 1 }] });

it.each([['a new chat', null], ['a conversation of the same id', 'a']] as const)('%s', async (_what, where) => {
    const p = await page({ drafts: true, disk: new Map([['a', row('a')], ['b', row('b')]]) });
    const { viewport: v } = p;
    const signIn = async (manager: AparteConversationManager): Promise<{ in(id: string | null): Promise<string>; out(): void }> => {
        const controller = new AparteConversationController({
            hostId: p.el.id, host: p.el, getMessages: () => v.getMessages(), setMessages: (m) => v.setMessages(m), appendMessage: (m) => v.appendMessage(m),
            clearMessages: (o) => v.clearAll(o), exportTree: () => v.exportTree(), importTree: (t) => v.importTree(t),
        }, { manager, keepDrafts: true });
        const off = controller.bind();
        return {
            in: async (id) => { await controller.setConversationId(id); await tick(10); return p.composer().value; },
            // The app empties the field as the person signs out.
            out: () => { off(); p.composer().setValue(''); },
        };
    };
    await p.open(where);
    p.composer().setValue('a secret of the first person');
    p.unbind();
    p.composer().setValue('');
    const disk = new Map<string, any>([['a', row('a')], ['b', row('b')]]);
    const theirs = new AparteConversationManager({ loadAll: async () => [...disk.values()].map((c) => structuredClone(c)), save: async (c: any) => { disk.set(c.id, structuredClone(c)); }, delete: async () => {} } as never);
    await theirs.init();
    const second = await signIn(theirs);
    await second.in('b');
    expect(await second.in(where)).toBe('');
    second.out();
    const first = await signIn(p.manager);
    await first.in('b');
    expect(await first.in(where)).toBe('a secret of the first person');
    first.out();
});
