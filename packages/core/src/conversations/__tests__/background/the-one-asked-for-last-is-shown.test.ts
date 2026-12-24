// @vitest-environment jsdom
/**
 * Ordinary gestures while a conversation is read or created: the same controller taken back, a question asked in a new chat by a
 * button of the app, another conversation picked while the chat was hidden. The one asked for last is shown.
 */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { chatPage, closePages } from '../../../client/__tests__/chat-page.js';
import { Disk, saved } from '../saved-pages.js';
import { appOn, closeApps, settle, workspace } from './app.js';

beforeEach(() => { vi.spyOn(console, 'warn').mockImplementation(() => {}); });
afterEach(() => { closeApps(); closePages(); vi.restoreAllMocks(); });

it('plain HTML, the same controller let go of and bound again while it reads (a chat moved by an element of the app\'s): the conversation comes', async () => {
    const disk = new Disk();
    disk.rows.set('a', saved('a', 'start a'));
    const p = await chatPage({ disk });
    disk.slow = 40;
    void p.controller.setConversationId('a');
    await settle(10);
    p.controller.unbind();
    const off = p.controller.bind();
    await settle(120);
    off();
    expect(p.shown()).toEqual(['start a']);
});

/** "Ask in a new chat": the documented select event, then the question; the app's prop follows the selection, as the guide says. */
it('a new chat asked for by the event, a question sent at once, and the prop that follows after: the question stays on screen', async () => {
    const w = await workspace(false, 'x');
    const chat = appOn(w.config, 'x');
    await settle();
    const follow = (e: Event): void => { const { id } = (e as CustomEvent<{ id: string | null }>).detail; setTimeout(() => chat.name(id), 5); };
    window.addEventListener('aparte-conversation-select', follow);
    const landed = w.hold();
    window.dispatchEvent(new CustomEvent('aparte-conversation-select', { detail: { id: null } }));
    const reply = await chat.send(w.replies, 'about this page');
    reply.say('it says');
    await settle(20);
    window.removeEventListener('aparte-conversation-select', follow);
    const now = chat.shown();
    landed();
    await settle(30);
    expect(now).toEqual(['about this page', 'it says']);
    expect(chat.shown()).toEqual(['about this page', 'it says']);
});

it('hidden while its first conversation is created, another one opened from the list meanwhile, shown again: that one stays', async () => {
    const w = await workspace(false, 'b');
    const chat = appOn(w.config);
    const landed = w.hold();
    (await chat.send(w.replies, 'q1')).say('half');
    chat.hide();
    await settle();
    chat.name('b');
    chat.show();
    await settle(20);
    const shown = chat.shown();
    landed();
    await settle(30);
    expect(shown).toEqual(['start b']);
    expect(chat.state.id).toBe('b');
});
