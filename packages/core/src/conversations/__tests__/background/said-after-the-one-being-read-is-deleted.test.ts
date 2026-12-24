// @vitest-environment jsdom
/** A conversation is deleted while the store still reads it, and the person writes in the chat, empty by then: a new one begins, and the model is asked. */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { appOn, closeApps, settle, workspace } from './app.js';

beforeEach(() => { vi.spyOn(console, 'warn').mockImplementation(() => {}); });
afterEach(() => { closeApps(); vi.restoreAllMocks(); });

it('a conversation deleted while the store still reads it, then a message in the chat, empty by then: the model is asked', async () => {
    const w = await workspace(true, 'a', 'b');
    const { loadFull } = w.adapter;
    let answer!: () => void;
    const read = new Promise<void>((r) => { answer = r; });
    w.adapter.loadFull = async (id: string) => { if (id === 'a') await read; return loadFull(id); };
    const chat = appOn(w.config, 'a');
    await settle(10);
    await w.manager.delete('a');
    chat.composer.setValue('q1');
    chat.composer.submit();
    await settle(10);
    answer();
    await settle(40);
    expect({ shown: chat.shown()[0], asked: w.replies.length }).toEqual({ shown: 'q1', asked: 1 });
});
