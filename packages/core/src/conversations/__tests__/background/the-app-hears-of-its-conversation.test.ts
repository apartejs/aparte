// @vitest-environment jsdom
/** A chat hidden and shown again while the store creates its first conversation, in an app that follows `onConversationCreated`. */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { appOn, closeApps, settle, workspace } from './app.js';

beforeEach(() => { vi.spyOn(console, 'warn').mockImplementation(() => {}); });
afterEach(() => { closeApps(); vi.restoreAllMocks(); });

it('the app is told of the conversation, and its "New chat" leaves it', async () => {
    const w = await workspace(false);
    const chat = appOn(w.config);
    const landed = w.hold();
    (await chat.send(w.replies, 'q1')).say('half');
    chat.hide();
    chat.show();
    landed();
    await settle(30);
    expect(chat.state.id).toBe(chat.host.getConversationId());
    chat.name(null);
    await settle();
    expect(chat.host.getConversationId()).toBeNull();
});
