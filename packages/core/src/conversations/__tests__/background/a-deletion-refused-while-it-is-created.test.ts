// @vitest-environment jsdom
/**
 * A deletion the store refuses, asked for while it still creates the conversation; the chat goes meanwhile. A store with `update`
 * (ours in the browser has it): what was said is written once the deletion is refused.
 */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { appOn, closeApps, settle, workspace } from './app.js';

beforeEach(() => { vi.spyOn(console, 'warn').mockImplementation(() => {}); });
afterEach(() => { closeApps(); vi.restoreAllMocks(); });

it('the question and what came of its reply are on the disk', async () => {
    const w = await workspace(true);
    const chat = appOn(w.config);
    const landed = w.hold();
    (await chat.send(w.replies, 'q1')).say('half');
    await settle();
    const id = chat.host.getConversationId()!;
    w.adapter.delete = async () => { await settle(10); throw new Error('refused'); };
    const deleted = w.manager.delete(id).then(() => true, () => false);
    await settle();
    chat.hide();
    await settle(10);
    landed();
    await settle(40);
    expect({ deleted: await deleted, kept: w.disk.said(id) }).toEqual({ deleted: false, kept: ['q1', 'half'] });
});
