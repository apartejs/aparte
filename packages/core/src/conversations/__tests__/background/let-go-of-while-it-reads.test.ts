// @vitest-environment jsdom
/** A chat hidden and shown again (React's `<Activity>`) while it reads a conversation, then another one opened. */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { appOn, closeApps, settle, workspace } from './app.js';

beforeEach(() => { vi.spyOn(console, 'warn').mockImplementation(() => {}); });
afterEach(() => { closeApps(); vi.restoreAllMocks(); });

it('what was being read does not land in the conversation shown by then, nor on its disk', async () => {
    const w = await workspace(true, 'a', 'b');
    const { loadFull } = w.adapter;
    let answer!: () => void;
    const wait = new Promise<void>((r) => { answer = r; });
    w.adapter.loadFull = async (id: string) => { if (id === 'a') await wait; return loadFull(id); };
    const chat = appOn(w.config, 'a');
    await settle();
    chat.hide();
    chat.show();
    chat.name('b');
    await settle(10);
    expect(chat.shown()).toEqual(['start b']);
    answer();
    await settle(10);
    const reply = await chat.send(w.replies, 'q');
    reply.say('r');
    reply.end();
    await settle(30);
    expect(w.disk.said('b')).toEqual(['start b', 'q', 'r']);
});
