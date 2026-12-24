// @vitest-environment jsdom
/** Another workspace (its config, one of its conversations) opened while the store still creates the first question's conversation. */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { appOn, closeApps, settle, workspace } from './app.js';

beforeEach(() => { vi.spyOn(console, 'warn').mockImplementation(() => {}); });
afterEach(() => { closeApps(); vi.restoreAllMocks(); });

it('the question and its reply, over by then, are kept where they were asked', async () => {
    const here = await workspace(false), there = await workspace(false, 'd');
    const chat = appOn(here.config);
    const landed = here.hold();
    const reply = await chat.send(here.replies, 'one');
    reply.say('whole');
    reply.end();
    await settle(10);
    const id = chat.host.getConversationId()!;
    chat.host.setConfig(there.config);
    chat.name('d');
    await settle();
    expect(chat.shown()).toEqual(['start d']);
    landed();
    await settle(40);
    expect(here.disk.said(id)).toEqual(['one', 'whole']);
});
