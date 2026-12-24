// @vitest-environment jsdom
/** A message that waited for a reply, in a conversation left; then the chat is hidden and shown again. */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { appOn, closeApps, settle, workspace } from './app.js';

beforeEach(() => { vi.spyOn(console, 'warn').mockImplementation(() => {}); });
afterEach(() => { closeApps(); vi.restoreAllMocks(); });

it('it is back in the field when that conversation is opened', async () => {
    const w = await workspace(false, 'b');
    const chat = appOn(w.config);
    (await chat.send(w.replies, 'q1')).say('half');
    await settle(20);
    const first = chat.host.getConversationId()!;
    chat.composer.setValue('and this, after');
    chat.composer.queue();
    chat.name('b');
    await settle();
    chat.hide();
    await settle();
    chat.show();
    await settle();
    chat.name(first);
    await settle(20);
    expect(chat.composer.value).toBe('and this, after');
});
