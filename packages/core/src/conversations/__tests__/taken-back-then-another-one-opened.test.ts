// @vitest-environment jsdom
/**
 * The same controller let go of on an open question and bound again, then another conversation opened: the question is still on the
 * disk, and it is asked when the first one is opened again.
 */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { chatPage, closePages } from '../../client/__tests__/chat-page.js';
import { sessionOf } from '../../index.js';
import { Disk, saved, settle } from './saved-pages.js';

beforeEach(() => { vi.spyOn(console, 'warn').mockImplementation(() => {}); });
afterEach(() => { closePages(); vi.restoreAllMocks(); });

it.each([['opens another conversation', 'other'], ['asks for a new chat', null]] as const)('plain HTML, the person %s', async (_what, to) => {
    const disk = new Disk();
    disk.rows.set('other', saved('other', 'hello'));
    const p = await chatPage({ disk });
    const reply = await p.send('buy');
    reply.say('I pay. ');
    reply.tool('c1');
    reply.end();
    await vi.waitFor(() => expect(sessionOf(p.chat)!.getSnapshot().waiting).toHaveLength(1));
    await settle(40);
    const id = p.controller.activeId!;
    p.controller.unbind();
    await settle(40);
    const gone = disk.call(id, 'c1')!.status;
    const off = p.controller.bind();
    await settle(20);
    await p.controller.setConversationId(to);
    await settle(60);
    const after = disk.call(id, 'c1')!.status;
    await p.controller.setConversationId(id);
    await settle(60);
    const asked = sessionOf(p.chat)!.getSnapshot().waiting.length;
    off();
    expect({ gone, after, asked }).toEqual({ gone: 'awaiting-approval', after: 'awaiting-approval', asked: 1 });
});
