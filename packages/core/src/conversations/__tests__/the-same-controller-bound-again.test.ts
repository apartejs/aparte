// @vitest-environment jsdom
/**
 * In plain HTML an app lets go of a chat it hides and binds the SAME controller again when it shows it
 * (`const stop = controller.bind(); … stop(); … controller.bind()`). What is said from there on is saved.
 */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { chatPage, closePages } from '../../client/__tests__/chat-page.js';
import { Disk, settle } from './saved-pages.js';

beforeEach(() => { vi.spyOn(console, 'warn').mockImplementation(() => {}); });
afterEach(() => { closePages(); vi.restoreAllMocks(); });

it.each([['at rest', false], ['during its reply', true]] as const)('let go of %s and bound again: what is said next is on the disk', async (_when, during) => {
    const p = await chatPage({ disk: new Disk() });
    const first = await p.send('one');
    first.say('One. ');
    if (!during) first.end();
    await settle(30);
    const id = p.controller.activeId!;
    p.controller.unbind();
    await settle(30);
    const off = p.controller.bind();
    const second = await p.send('two');
    second.say('Two.');
    second.end();
    await settle(60);
    expect(p.shown()).toEqual(['one', 'One. ', 'two', 'Two.']);
    expect(p.disk.said(id)).toEqual(['one', 'One. ', 'two', 'Two.']);
    off();
});

it('what the app writes in the chat while it is let go of is on the disk too', async () => {
    const p = await chatPage({ disk: new Disk() });
    const first = await p.send('one');
    first.say('One. ');
    first.end();
    await settle(30);
    const id = p.controller.activeId!;
    p.controller.unbind();
    await settle(10);
    p.viewport.appendMessage({ id: 'marie', role: 'assistant', author: { name: 'Marie', type: 'human' }, content: 'I can help.', timestamp: 5 });
    p.viewport.updateMessage(p.viewport.getMessages()[1]!.id, { metadata: { read: true } });
    const off = p.controller.bind();
    const second = await p.send('two');
    second.say('Two.');
    second.end();
    await settle(60);
    const kept = p.disk.messages(id);
    expect(kept.map((m) => m.content || (m.segments ?? []).map((s) => (s as { content?: string }).content).join(''))).toEqual(['one', 'One. ', 'I can help.', 'two', 'Two.']);
    expect(kept[1]!.metadata).toMatchObject({ read: true });
    off();
});

it('let go of and bound again before the store has created the conversation: its first reply is on the disk', async () => {
    const disk = new Disk();
    const p = await chatPage({ disk });
    disk.slow = 40;
    const first = await p.send('one');
    first.say('One. ');
    await settle(5);
    p.controller.unbind();
    const off = p.controller.bind();
    disk.slow = 0;
    await settle(120);
    const id = p.controller.activeId ?? [...disk.rows.keys()][0]!;
    expect(p.disk.said(id)).toEqual(['one', 'One. ']);
    off();
});
