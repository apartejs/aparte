// @vitest-environment jsdom
/** "New chat", by an app whose `conversationId` follows the manager's `activeId`, while the store still creates the first conversation. */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { appOn, closeApps, settle, workspace } from './app.js';

beforeEach(() => { vi.spyOn(console, 'warn').mockImplementation(() => {}); });
afterEach(() => { closeApps(); vi.restoreAllMocks(); });

it('the chat is empty, and what was said is kept in its conversation', async () => {
    const w = await workspace(false);
    const chat = appOn(w.config);
    const landed = w.hold();
    const reply = await chat.send(w.replies, 'q1');
    reply.say('r1');
    reply.end();
    await settle();
    const id = w.manager.activeId!;
    chat.name(id);
    chat.name(null);
    await settle();
    expect(chat.shown()).toEqual([]);
    landed();
    await settle(30);
    expect(chat.shown()).toEqual([]);
    expect(w.disk.said(id)).toEqual(['q1', 'r1']);
});
