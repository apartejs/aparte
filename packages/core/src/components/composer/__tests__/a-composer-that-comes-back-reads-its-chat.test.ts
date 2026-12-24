// @vitest-environment jsdom
/**
 * A chat kept out of the page (a tab behind `<KeepAlive>`, a view put aside) hears nothing of its reply:
 * the composer listens to the page, and it has left it. Back in it, it reads what its chat is doing.
 */
import { afterEach, expect, it, vi } from 'vitest';
import type { AparteComposer } from '../aparte-composer.js';
import { chatPage, closePages } from '../../../client/__tests__/chat-page.js';
import { settle } from '../../../conversations/__tests__/saved-pages.js';
import { sessionOf } from '../../../client/session-of.js';

afterEach(() => { closePages(); vi.restoreAllMocks(); });
const composerOf = (chat: Element): AparteComposer => chat.querySelector('aparte-composer') as AparteComposer;
const button = (chat: Element): string | null | undefined => chat.querySelector('aparte-composer-send button')?.getAttribute('aria-label');
const back = async (chat: Element): Promise<void> => { document.body.append(chat); await settle(); };

it('the reply ended while it was away: the button sends, and Enter does', async () => {
    const page = await chatPage();
    const reply = await page.send('one');
    reply.say('half');
    await settle();
    expect(button(page.chat)).toBe('Stop');
    page.chat.remove();
    reply.say(' whole');
    reply.end();
    await settle(20);
    await back(page.chat);
    expect(button(page.chat)).toBe('Send');
    composerOf(page.chat).setValue('two');
    composerOf(page.chat).submit();
    await vi.waitFor(() => expect(page.replies).toHaveLength(2));
    expect(composerOf(page.chat).value).toBe('');
});

it('what waited for that end goes', async () => {
    const page = await chatPage();
    page.config.setQueueWhileStreaming(true);
    const reply = await page.send('one');
    reply.say('half');
    await settle();
    composerOf(page.chat).setValue('two');
    composerOf(page.chat).queue();
    page.chat.remove();
    reply.end();
    await settle(20);
    expect(page.replies).toHaveLength(1);
    await back(page.chat);
    await vi.waitFor(() => expect(page.replies).toHaveLength(2));
    expect(composerOf(page.chat).queued).toEqual([]);
    expect(page.shown()).toContain('two');
});

it('the reply was cut or failed while it was away: what waited is in the field, unsent', async () => {
    const page = await chatPage();
    page.config.setQueueWhileStreaming(true);
    vi.spyOn(console, 'error').mockImplementation(() => { /* a reply that fails says so */ });
    const reply = await page.send('one');
    reply.say('half');
    await settle();
    composerOf(page.chat).setValue('two');
    composerOf(page.chat).queue();
    page.chat.remove();
    reply.fail();
    await settle(20);
    await back(page.chat);
    expect(button(page.chat)).toBe('Send');
    expect(composerOf(page.chat).value).toBe('two');
    expect(page.replies).toHaveLength(1);
});

it('still being written: it says so, and so does a composer drawn again meanwhile', async () => {
    const page = await chatPage();
    const reply = await page.send('one');
    reply.say('half');
    await settle();
    page.chat.remove();
    await back(page.chat);
    expect(button(page.chat)).toBe('Stop');
    const drawnAgain = document.createElement('aparte-composer');
    drawnAgain.innerHTML = '<aparte-composer-input></aparte-composer-input><aparte-composer-send></aparte-composer-send>';
    composerOf(page.chat).replaceWith(drawnAgain);
    await settle();
    expect(button(page.chat)).toBe('Stop');
    reply.end();
    await vi.waitFor(() => expect(button(page.chat)).toBe('Send'));
});

it("a loop of the app's own, which writes in no store, is left alone", async () => {
    const page = await chatPage({ client: false, kept: false });
    window.dispatchEvent(new CustomEvent('aparte-message-start', { detail: { targetId: 'a', messageId: 'mine' } }));
    page.chat.remove();
    await back(page.chat);
    expect(composerOf(page.chat).streaming).toBe(true);
});

it("a loop of the app's own that writes its message in the chat keeps its Stop, moved in the middle", async () => {
    const page = await chatPage({ client: false, kept: false });
    page.config.setQueueWhileStreaming(true);
    page.viewport.appendMessage({ id: 'mine', role: 'assistant', content: 'half', timestamp: 1, status: 'streaming' });
    window.dispatchEvent(new CustomEvent('aparte-message-start', { detail: { targetId: 'a', messageId: 'mine' } }));
    composerOf(page.chat).setValue('two');
    composerOf(page.chat).queue();
    document.body.appendChild(document.createElement('section')).append(page.chat);
    await settle();
    expect(composerOf(page.chat).streaming).toBe(true);
    expect(composerOf(page.chat).queued).toHaveLength(1);
    // Ended while the chat was out: it is read in the message.
    page.chat.remove();
    page.viewport.updateMessage('mine', { status: 'completed' });
    await back(page.chat);
    expect(composerOf(page.chat).streaming).toBe(false);
});

it('another reply started meanwhile: its end is the one that frees the button', async () => {
    const page = await chatPage();
    const first = await page.send('one');
    first.say('r1');
    await settle();
    page.chat.remove();
    first.end();
    await settle(20);
    void sessionOf(page.chat)!.send('two');
    await vi.waitFor(() => expect(page.replies).toHaveLength(2));
    page.replies[1]!.say('half');
    await settle();
    await back(page.chat);
    expect(button(page.chat)).toBe('Stop');
    page.replies[1]!.end();
    await vi.waitFor(() => expect(button(page.chat)).toBe('Send'));
});

it('another conversation opened meanwhile: what waited for the one before does not land here', async () => {
    const page = await chatPage();
    page.config.setQueueWhileStreaming(true);
    const reply = await page.send('one');
    reply.say('half');
    await settle();
    composerOf(page.chat).setValue('two');
    composerOf(page.chat).queue();
    page.chat.remove();
    await page.controller.setConversationId(null);
    await settle();
    await back(page.chat);
    expect(button(page.chat)).toBe('Send');
    expect(composerOf(page.chat).value).toBe('');
    reply.end();
    await settle();
});
