// @vitest-environment jsdom
/**
 * Plain HTML: a panel is closed (`stop()`) while the conversation just opened is still read, and opened again (`controller.bind()`,
 * the same controller) once the store has answered. The conversation is there, and what is said next goes in it.
 */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { chatPage, closePages } from '../../client/__tests__/chat-page.js';
import { AparteConversationManager } from '../conversation-manager.js';
import { Disk, saved, settle } from './saved-pages.js';

beforeEach(() => { vi.spyOn(console, 'warn').mockImplementation(() => {}); });
afterEach(() => { closePages(); vi.restoreAllMocks(); });

it.each([['asked for, then closed', false], ['closed, then asked for', true]] as const)('%s while it is read; bound again once it was', async (_how, closedFirst) => {
    const disk = new Disk();
    disk.rows.set('a', saved('a', 'start a'));
    const p = await chatPage({ disk });
    disk.slow = 30;
    if (closedFirst) p.controller.unbind();
    void p.controller.setConversationId('a');
    await settle(5);
    if (!closedFirst) p.controller.unbind();
    await settle(100);
    disk.slow = 0;
    const off = p.controller.bind();
    await settle(50);
    const shown = p.shown(), open = p.controller.activeId;
    const reply = await p.send('and then?');
    reply.say('Then.');
    reply.end();
    await settle(60);
    off();
    expect({ shown, open, kept: disk.said('a'), conversations: disk.rows.size }).toEqual({ shown: ['start a'], open: 'a', kept: ['start a', 'and then?', 'Then.'], conversations: 1 });
});

it.each([['before the list is there', 5], ['once it is', 100]] as const)('a link is opened while the list of conversations is read; let go of, and bound again %s: it opens', async (_when, after) => {
    const disk = new Disk();
    disk.rows.set('a', saved('a', 'start a'));
    const p = await chatPage({ disk });
    const manager = new AparteConversationManager(disk.adapter() as never);
    p.config.setConversationManager(manager);
    disk.slow = 40;
    void manager.init();
    void p.controller.setConversationId('a');
    p.controller.unbind();
    await settle(after);
    const off = p.controller.bind();
    await settle(150);
    off();
    expect({ shown: p.shown(), open: p.controller.activeId }).toEqual({ shown: ['start a'], open: 'a' });
});
