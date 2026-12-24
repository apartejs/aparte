// @vitest-environment jsdom
/**
 * `backgroundReplies: false`. The app hands the chat another workspace (its config), which does not hold the open conversation: it
 * stays, and goes on being saved where it lives. The person asks something more in it, and opens a conversation of the new
 * workspace during the reply: what had come is saved, where it lives.
 */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { appOn, closeApps, settle, workspace } from './app.js';

beforeEach(() => { vi.spyOn(console, 'warn').mockImplementation(() => {}); });
afterEach(() => { closeApps(); vi.restoreAllMocks(); });

it.each([['the reply goes on', true], ['the reply is cut', false]] as const)('%s: its words are on the disk', async (_how, backgroundReplies) => {
    const one = await workspace(false, 'a'), two = await workspace(false, 'b');
    for (const { manager } of [one, two]) Object.assign(manager, { backgroundReplies });
    const chat = appOn(one.config, 'a');
    await settle(10);
    chat.host.setConfig(two.config);
    await settle(10);
    const asked = one.replies.length + two.replies.length;
    chat.composer.setValue('and then?');
    chat.composer.submit();
    await vi.waitFor(() => expect(one.replies.length + two.replies.length).toBe(asked + 1));
    [...one.replies, ...two.replies].at(-1)!.say('Then half');
    await settle(20);
    chat.name('b');
    await settle(40);
    expect({ shown: chat.shown(), kept: one.disk.said('a') }).toEqual({ shown: ['start b'], kept: ['start a', 'and then?', 'Then half'] });
});
