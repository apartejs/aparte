// @vitest-environment jsdom
/**
 * Two tabs on one conversation, over a store that reads and writes in one step (`update`).
 *
 * Each tab has a manager of its own, whose record is what the store held when the tab opened. Saved
 * whole, it put back that older state: the question and the reply of the other tab, its rename, its
 * archive were gone, and a conversation deleted there came back.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AparteConversation, AparteStorageAdapter } from '../types.js';
import { Disk, answered, asked, conversation, exchange, openPage, reopened, settle, words } from './pages-on-one-disk.js';

afterEach(() => { document.body.innerHTML = ''; vi.restoreAllMocks(); });
const until = (test: () => void) => vi.waitFor(test);
const start = () => new Disk(conversation('X', asked('q0'), answered('r0')));
async function twoTabs(disk = start(), options: Parameters<typeof openPage>[1] = {}) {
    const a = await openPage(disk, options), b = await openPage(disk, options);
    await a.chat.open('X');
    await b.chat.open('X');
    return { disk, a, b };
}

describe('two tabs on one conversation', () => {
    it.each([0, 1, 4])('ask at the same moment, on a store that takes %i ms: the two exchanges are there, one after the other', async (slow) => {
        const disk = start();
        disk.slow = slow;
        const { a, b } = await twoTabs(disk);
        await Promise.all([exchange(a.chat, 'question A', 'reply A', until), exchange(b.chat, 'question B', 'reply B', until)]);
        await until(() => { for (const reply of ['reply A', 'reply B']) expect(disk.kept('X')).toContain(reply); });
        a.close(); b.close();
        disk.slow = 0;
        const shown = await reopened(disk, 'X');
        expect([...shown].sort()).toEqual(['q0', 'question A', 'question B', 'r0', 'reply A', 'reply B']);
        // Each reply still under its own question: a conversation is read in order.
        for (const who of ['A', 'B']) expect(shown.indexOf(`reply ${who}`)).toBe(shown.indexOf(`question ${who}`) + 1);
    });

    it('go on, each from what it shows: nothing goes, and the last word is the last one', async () => {
        const { disk, a, b } = await twoTabs();
        await exchange(a.chat, 'A1', 'a1', until);
        await until(() => expect(disk.kept('X')).toContain('a1'));
        await exchange(b.chat, 'B1', 'b1', until);
        await until(() => expect(disk.kept('X')).toContain('b1'));
        await exchange(a.chat, 'A2', 'a2', until);
        await until(() => expect(disk.kept('X')).toContain('a2'));
        // The tab that wrote last knows the whole conversation, without a reload.
        await a.chat.open('X');
        expect(a.chat.shown()).toEqual(['q0', 'r0', 'A1', 'a1', 'B1', 'b1', 'A2', 'a2']);
        a.close(); b.close();
        expect(await reopened(disk, 'X')).toEqual(['q0', 'r0', 'A1', 'a1', 'B1', 'b1', 'A2', 'a2']);
    });

    it.each([['through save', false], ['through the store’s own rename', true]])('a rename made in one stays when the other writes (%s)', async (_label, hooks) => {
        const { disk, a, b } = await twoTabs(start(), { hooks });
        await b.manager.updateTitle('X', 'My name');
        await exchange(a.chat, 'question A', 'reply A', until);
        await until(() => expect(disk.kept('X')).toContain('reply A'));
        expect(disk.read('X').title).toBe('My name');
        expect(a.manager.conversations[0]!.title).toBe('My name');
        a.close(); b.close();
    });

    it('deleted in one, it does not come back, and the other says so: its chat empties, its list too', async () => {
        const { disk, a, b } = await twoTabs();
        await b.manager.delete('X');
        a.chat.type('question A');
        await until(() => expect(a.manager.conversations).toEqual([]));
        expect(a.chat.controller.activeId).toBeNull();
        expect(a.chat.shown()).toEqual([]);
        a.chat.replies[0]?.end();
        await settle(20);
        expect(disk.rows.has('X')).toBe(false);
        // And the chat goes on: the next message starts a conversation of its own.
        await exchange(a.chat, 'something else', 'sure', until);
        await until(() => expect(disk.rows.size).toBe(1));
        a.close(); b.close();
    });

    it('archived in one, asked in the other: it is active again, and the reply is not cut', async () => {
        const { disk, a, b } = await twoTabs(start(), { hooks: true });
        await b.manager.archive('X');
        await exchange(a.chat, 'question A', 'reply A', until);
        await until(() => expect(disk.kept('X')).toContain('reply A'));
        expect(a.chat.shown()).toEqual(['q0', 'r0', 'question A', 'reply A']);
        expect(disk.read('X')).not.toHaveProperty('archivedAt');
        a.close(); b.close();
    });

    it('a write the store refused is carried by the next one, with what the other tab wrote meanwhile', async () => {
        const { disk, a, b } = await twoTabs();
        disk.full = true;
        const refused = vi.fn((e: PromiseRejectionEvent | Error) => { (e as { preventDefault?: () => void }).preventDefault?.(); });
        process.on('unhandledRejection', refused);
        a.chat.viewport.updateMessage('q0', { note: 'Read' });
        await settle(10);
        disk.full = false;
        await exchange(b.chat, 'question B', 'reply B', until);
        await until(() => expect(disk.kept('X')).toContain('reply B'));
        await exchange(a.chat, 'question A', 'reply A', until);
        await until(() => expect(disk.kept('X')).toContain('reply A'));
        process.off('unhandledRejection', refused);
        a.close(); b.close();
        expect(await reopened(disk, 'X')).toEqual(['q0', 'r0', 'question B', 'reply B', 'question A', 'reply A']);
        expect(disk.read('X').messages.find((m) => m.id === 'q0')!.note).toBe('Read');
    });

    it('writes one at a time, in order, on a slow store', async () => {
        const disk = start();
        let running = 0, most = 0;
        const seen: number[] = [];
        const plain = disk.adapter();
        const slow = { ...plain, update: async (id: string, change: Parameters<NonNullable<typeof plain.update>>[1]) => {
            most = Math.max(most, ++running);
            await settle(8 - seen.length); // each one quicker than the one before: they would land the other way round
            await plain.update!(id, change);
            seen.push(disk.read(id).messages.length);
            running--;
        } };
        const page = await openPage(disk, { adapter: slow });
        for (const n of [1, 2, 3]) void page.manager.addMessage('X', asked(`n${n}`));
        await until(() => expect(seen).toHaveLength(3));
        expect(most).toBe(1);
        expect(seen).toEqual([3, 4, 5]);
        page.close();
    });
});

describe('a remote store', () => {
    /** A server behind HTTP: it answers with a version, and refuses a write made from an older one (`If-Match`). */
    function remote(server: { body: string; version: number }) {
        const sent = { get: 0, put: 0, refused: 0 };
        let known: { version: number; stored: AparteConversation } | null = null;
        const get = async () => { sent.get++; await settle(2); known = { version: server.version, stored: JSON.parse(server.body) as AparteConversation }; return known; };
        const put = async (c: AparteConversation, from: number): Promise<boolean> => {
            sent.put++;
            await settle(2);
            if (from !== server.version) { sent.refused++; return false; }
            server.body = JSON.stringify(c); server.version++;
            known = { version: server.version, stored: structuredClone(c) };
            return true;
        };
        const adapter: AparteStorageAdapter = {
            loadAll: async () => [structuredClone((await get()).stored)],
            save: async (c) => { await put(c, server.version); },
            delete: async () => {},
            // What it read or wrote last is what a change is made from; only a refusal reads again.
            update: async (_id, change) => {
                for (let at = known ?? await get(); ; at = await get()) {
                    const next = change(structuredClone(at.stored));
                    if (!next || await put(next, at.version)) return;
                }
            },
        };
        return { adapter, sent };
    }

    it('is never read before a write while one tab writes, and once more when the other did', async () => {
        const server = { body: JSON.stringify(conversation('X', asked('q0'), answered('r0'))), version: 1 };
        const one = remote(server), two = remote(server);
        const a = await openPage(new Disk(), { adapter: one.adapter }), b = await openPage(new Disk(), { adapter: two.adapter });
        await a.chat.open('X');
        await b.chat.open('X');
        const said = () => (JSON.parse(server.body) as AparteConversation).messages.map(words);
        await exchange(a.chat, 'A1', 'a1', until);
        await until(() => expect(said()).toContain('a1'));
        expect(one.sent, 'the list, read once').toMatchObject({ get: 1, refused: 0 });
        await exchange(b.chat, 'B1', 'b1', until);
        await until(() => expect(said()).toEqual(['q0', 'r0', 'A1', 'a1', 'B1', 'b1']));
        // One read as it opened, one because it was refused.
        expect(two.sent).toMatchObject({ get: 2, refused: 1 });
        a.close(); b.close();
    });
});

describe('a store without `update`', () => {
    it('is handed the whole record as before, and is never read before a write', async () => {
        const { disk, a, b } = await twoTabs(start(), { update: false });
        const reads = disk.reads;
        await exchange(a.chat, 'question A', 'reply A', until);
        await until(() => expect(disk.kept('X')).toContain('reply A'));
        expect(disk.reads).toBe(reads);
        // The last tab to save wins, as it always has there.
        await exchange(b.chat, 'question B', 'reply B', until);
        await until(() => expect(disk.kept('X')).toEqual(['q0', 'r0', 'question B', 'reply B']));
        a.close(); b.close();
    });
});

describe('what a store cannot give back', () => {
    it('the file of a message sent here stays in this page, and the other tab’s is read with it', async () => {
        // jsdom has no object URLs.
        Object.assign(URL, { createObjectURL: () => 'blob:here', revokeObjectURL: () => undefined });
        const { disk, a, b } = await twoTabs();
        const cat = new File(['png'], 'cat.png', { type: 'image/png' });
        a.chat.composer.addAttachments([cat]);
        await exchange(a.chat, 'look', 'a cat', until);
        await until(() => expect(disk.kept('X')).toContain('a cat'));
        await exchange(b.chat, 'question B', 'reply B', until);
        await until(() => expect(disk.kept('X')).toContain('reply B'));
        await exchange(a.chat, 'and now?', 'still a cat', until);
        await until(() => expect(disk.kept('X')).toContain('still a cat'));
        const record = a.manager.conversations[0]!;
        expect(record.messages.map(words)).toEqual(['q0', 'r0', 'look', 'a cat', 'question B', 'reply B', 'and now?', 'still a cat']);
        expect(record.messages[2]!.attachments![0]!.blob).toBe(cat);
        a.close(); b.close();
    });
});
