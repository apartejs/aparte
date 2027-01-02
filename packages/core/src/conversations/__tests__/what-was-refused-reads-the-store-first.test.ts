// @vitest-environment jsdom
/**
 * A save the store refused is carried by the next one, in a conversation that stays on screen too. By then another
 * device may have written there, or deleted it: with a store that has no `update`, its copy is read before ours goes.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Disk, answered, asked, conversation, openPage, settle } from './pages-on-one-disk.js';
import { AparteConversationManager } from '../conversation-manager.js';
import type { AparteConversation } from '../types.js';

beforeEach(() => { vi.spyOn(console, 'warn').mockImplementation(() => {}); });
afterEach(() => { document.body.innerHTML = ''; vi.restoreAllMocks(); });

const elsewhere = (disk: Disk, id: string, change: (c: AparteConversation) => void): void => {
    const row = disk.read(id);
    change(row);
    disk.rows.set(id, JSON.stringify(row));
};
const theyWrote = (c: AparteConversation): void => { c.messages.push(asked('theirs')); delete c.tree; };

/** A reply ends while the store refuses; the conversation stays on screen, and the store is well again. */
async function refused(update: boolean) {
    const disk = new Disk(conversation('a', asked('q0')));
    const page = await openPage(disk, { update });
    await page.chat.open('a');
    page.chat.type('q1');
    await vi.waitFor(() => expect(page.chat.replies).toHaveLength(1));
    disk.full = true;
    page.chat.replies[0]!.say('the reply');
    page.chat.replies[0]!.end();
    await settle(20);
    disk.full = false;
    return { disk, page };
}

describe.each([['a store with update', true], ['a store without', false]])('%s', (_name, update) => {
    it.each([
        ['the page is hidden', () => { window.dispatchEvent(new Event('pagehide')); }],
        ['another conversation is opened', (page: Awaited<ReturnType<typeof openPage>>) => page.chat.open(null)],
    ] as const)('%s: what another device wrote meanwhile stays', async (_what, leave) => {
        const { disk, page } = await refused(update);
        elsewhere(disk, 'a', theyWrote);
        await leave(page);
        await settle(20);
        // A store that cannot put two versions together keeps theirs; ours is still owed, and on screen.
        expect(disk.kept('a')).toEqual(expect.arrayContaining(update ? ['q0', 'q1', 'the reply', 'theirs'] : ['q0', 'theirs']));
        page.close();
    });

    it('nobody wrote there: ours goes as the page is hidden', async () => {
        const { disk, page } = await refused(update);
        window.dispatchEvent(new Event('pagehide'));
        await settle(20);
        expect(disk.kept('a')).toEqual(['q0', 'q1', 'the reply']);
        page.close();
    });

    it('refused again, whoever asked for the save is told', async () => {
        const disk = new Disk(conversation('a', asked('q')));
        const manager = new AparteConversationManager(disk.adapter({ update }));
        await manager.init();
        await manager.ensureFull('a');
        disk.full = true;
        await expect(manager.updateMessages('a', [asked('q'), answered('r')])).rejects.toThrow();
        await expect(manager.updateMessages('a', [asked('q'), answered('r')])).rejects.toThrow();
    });

    it('a deletion under way keeps nobody waiting, and loses nothing once it is refused', async () => {
        const disk = new Disk(conversation('a', asked('q')), conversation('b', asked('z')));
        const adapter = disk.adapter({ update });
        const manager = new AparteConversationManager(adapter);
        await manager.init();
        await manager.ensureFull('a');
        await manager.ensureFull('b');
        disk.full = true;
        await manager.updateMessages('a', [asked('q'), answered('r')]).catch(() => { /* still owed */ });
        disk.full = false;
        let refuse!: () => void;
        adapter.delete = () => new Promise((_done, no) => { refuse = () => no(new Error('no')); });
        const gone = manager.delete('a').catch(() => { /* refused below */ });
        await settle(1);
        await manager.updateMessages('a', [asked('q'), answered('r')]);
        refuse();
        await gone;
        await manager.updateMessages('b', [asked('z'), answered('zz')]);
        await settle(10);
        expect(disk.kept('a')).toEqual(['q', 'r']);
    });

    it('a conversation deleted on another device does not come back', async () => {
        const { disk, page } = await refused(update);
        disk.rows.delete('a');
        window.dispatchEvent(new Event('pagehide'));
        await settle(20);
        expect([...disk.rows.keys()]).toEqual([]);
        page.close();
    });
});
