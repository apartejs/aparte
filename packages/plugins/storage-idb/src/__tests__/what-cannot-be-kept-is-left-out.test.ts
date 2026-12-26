// @vitest-environment node
/**
 * One thing the browser cannot keep is left out, and the words are kept: a file changed on the person's
 * disk since they picked it, one there is no room for, a function an app put on a message. Each used to
 * refuse the whole write, and every write after it: a reload brought back the conversation as it stood before.
 */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { IDBFactory, IDBObjectStore } from 'fake-indexeddb';
import { AparteConversationManager, type AparteConversation, type AparteMessage } from '@aparte/core';
import { createIdbStorage } from '../index.js';

const said = (id: string, more: Partial<AparteMessage> = {}): AparteMessage => ({ id, role: 'user', content: id, timestamp: 1, ...more });
const conv = (...messages: AparteMessage[]): AparteConversation => ({ id: 'X', title: 'X', createdAt: 1, updatedAt: 1, messages, schemaVersion: 2 });
const attached = (name: string, blob: Blob) => ({ attachments: [{ id: name, name, type: 'text/plain', url: `blob:${name}`, size: 1, blob }] });
/** What a browser answers of a file that was moved, deleted or written again. */
const gone = (): Blob => Object.assign(new Blob(['x']), { arrayBuffer: () => Promise.reject(new DOMException('The file could not be read.', 'NotReadableError')) });
const tab = (indexedDB: IDBFactory) => createIdbStorage({ indexedDB, objectUrl: () => 'blob:here' });
const files = (c: AparteConversation | null) => c!.messages.flatMap((m) => (m.attachments ?? []).map((a) => [a.name, a.url, Boolean(a.blob)]));

let warned: string[];
beforeEach(() => { warned = []; vi.spyOn(console, 'warn').mockImplementation((text: string) => { warned.push(text); }); });
afterEach(() => { vi.restoreAllMocks(); });

it('a file that cannot be read any more: its message is kept with its name, and so is all that follows', async () => {
    const idb = new IDBFactory();
    const manager = new AparteConversationManager(tab(idb));
    await manager.init();
    const { id } = await manager.createNew('talk');
    await manager.addMessage(id, said('here', attached('here.txt', new Blob(['words']))));
    await manager.addMessage(id, said('gone', attached('gone.txt', gone())));
    await manager.addMessage(id, said('after'));
    const back = await tab(idb).loadFull(id);
    expect(back!.messages.map((m) => m.content)).toEqual(['here', 'gone', 'after']);
    expect(files(back)).toEqual([['here.txt', 'blob:here', true], ['gone.txt', '', false]]);
    expect(warned.filter((text) => text.includes('gone.txt'))).toHaveLength(1);
});

it('a file whose bytes come back is kept by the next save', async () => {
    const idb = new IDBFactory(), storage = tab(idb);
    let there = false;
    const blob = new Blob(['late']);
    const late = Object.assign(new Blob(['late']), { arrayBuffer: () => (there ? blob.arrayBuffer() : Promise.reject(new Error('locked'))) });
    await storage.save(conv(said('a', attached('late.txt', late))));
    there = true;
    await storage.save(conv(said('a', attached('late.txt', late)), said('b')));
    expect(files(await tab(idb).loadFull('X'))).toEqual([['late.txt', 'blob:here', true]]);
});

it('no room for a new file: the words are kept without it, and the files already there stay', async () => {
    const idb = new IDBFactory(), storage = tab(idb);
    await storage.save(conv(said('a', attached('first.txt', new Blob(['first'])))));
    const real = IDBObjectStore.prototype.put;
    vi.spyOn(IDBObjectStore.prototype, 'put').mockImplementation(function (this: IDBObjectStore, ...args) {
        if (this.name === 'attachments') throw new DOMException('Full.', 'QuotaExceededError');
        return real.apply(this, args);
    });
    await storage.update('X', (c) => ({ ...c!, messages: [...c!.messages, said('b', attached('film.mp4', new Blob(['film'])))] }));
    const back = await tab(idb).loadFull('X');
    expect(back!.messages.map((m) => m.content)).toEqual(['a', 'b']);
    expect(files(back)).toEqual([['first.txt', 'blob:here', true], ['film.mp4', '', false]]);
    expect(warned.some((text) => text.includes('film.mp4'))).toBe(true);
});

it('no room for the words either: the save is refused, as it was', async () => {
    const storage = tab(new IDBFactory());
    vi.spyOn(IDBObjectStore.prototype, 'put').mockImplementation(() => { throw new DOMException('Full.', 'QuotaExceededError'); });
    await expect(storage.save(conv(said('a', attached('film.mp4', new Blob(['film'])))))).rejects.toThrow('Full.');
});

it('a value IndexedDB refuses, on a message: the rest of the message is kept, and all that follows', async () => {
    const idb = new IDBFactory(), storage = tab(idb);
    class Card { #secret = 1; open(): number { return this.#secret; } }
    const metadata = { open: () => 1, title: 'kept', at: new Date(5), list: [1, () => 2, 3], card: new Card() };
    await storage.save(conv(said('a', { metadata } as Partial<AparteMessage>), said('b')));
    const back = await tab(idb).loadFull('X');
    expect(back!.messages.map((m) => m.content)).toEqual(['a', 'b']);
    expect(back!.messages[0]!.metadata).toMatchObject({ title: 'kept', at: new Date(5), list: [1, undefined, 3] });
    expect(back!.messages[0]!.metadata).not.toHaveProperty('open');
    expect(warned).toHaveLength(1);
});
