// @vitest-environment node
/** `update`: read, change and write in one transaction, so two tabs never write over each other. */
import { describe, expect, it } from 'vitest';
import { IDBFactory } from 'fake-indexeddb';
import { createIdbStorage } from '../index.js';
import type { AparteConversation, AparteMessage } from '@aparte/core';

const msg = (id: string, more: Partial<AparteMessage> = {}): AparteMessage => ({ id, role: 'user', content: id, timestamp: 1, ...more });
const conv = (...messages: AparteMessage[]): AparteConversation => ({ id: 'X', title: 'X', createdAt: 1, updatedAt: 1, messages, schemaVersion: 2 });
const picture = (id: string) => [{ id, name: `${id}.txt`, type: 'text/plain', url: `blob:${id}`, size: 1, blob: new File([id], `${id}.txt`, { type: 'text/plain' }) }];
const adding = (m: AparteMessage) => (c: AparteConversation | null) => ({ ...c!, messages: [...c!.messages, m] });
const tab = (indexedDB: IDBFactory) => createIdbStorage({ indexedDB, objectUrl: () => 'blob:here' });

describe('update', () => {
    it('fifty changes from two tabs at once: none is missing', async () => {
        const idb = new IDBFactory(), tabs = [tab(idb), tab(idb)];
        await tabs[0]!.save(conv());
        await Promise.all(Array.from({ length: 50 }, (_, i) => tabs[i % 2]!.update('X', adding(msg(`m${i}`)))));
        expect((await tab(idb).loadFull('X'))!.messages).toHaveLength(50);
    });

    it('keeps the files the store has, takes the new ones, and lets go of a removed message’s', async () => {
        const idb = new IDBFactory(), a = tab(idb), b = tab(idb);
        await a.save(conv(msg('a', { attachments: picture('fa') }), msg('old', { attachments: picture('gone') })));
        await b.update('X', (c) => ({ ...c!, messages: [...c!.messages.filter((m) => m.id !== 'old'), msg('b', { attachments: picture('fb') })] }));
        const back = (await tab(idb).loadFull('X'))!;
        expect(await Promise.all(back.messages.map((m) => (m.attachments![0]!.blob as Blob).text()))).toEqual(['fa', 'fb']);
        expect(await a.loadAttachments('old')).toEqual([]);
    });

    it('a file that cannot be read leaves the conversation as it was', async () => {
        const idb = new IDBFactory(), a = tab(idb);
        await a.save(conv(msg('a')));
        const broken = Object.assign(new File(['x'], 'x.txt'), { arrayBuffer: () => Promise.reject(new Error('gone')) });
        await expect(a.update('X', adding(msg('b', { attachments: [{ ...picture('fx')[0]!, blob: broken }] })))).rejects.toThrow('gone');
        expect((await tab(idb).loadFull('X'))!.messages.map((m) => m.id)).toEqual(['a']);
    });

    it('says null for a conversation it does not have, and writes nothing when told null', async () => {
        const idb = new IDBFactory(), a = tab(idb);
        const seen: unknown[] = [];
        await a.update('X', (c) => { seen.push(c); return null; });
        expect(seen).toEqual([null]);
        expect(await a.loadFull('X')).toBeNull();
    });
});
