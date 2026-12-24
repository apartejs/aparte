/** What waits behind a reply belongs to the conversation it was written in, not to the field in front of the next one. */
import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, render } from '@testing-library/react';
import { sessionOf } from '@aparte/core';
import { AparteChat } from '../components/AparteChat';
import { chatIn, setup } from './chats-on-one-manager';

afterEach(cleanup);

it('opening another conversation takes nothing along, and coming back finds it waiting', async () => {
    const { page } = await setup();
    const a = page();
    const ui = render(<AparteChat config={a.config} conversationId="X" />);
    const root = ui.container.querySelector('[data-aparte-chat]')!;
    const chat = chatIn(root);
    await vi.waitFor(() => expect(chat.shown()).toEqual(['X0']));
    chat.send('question');
    await vi.waitFor(() => expect(a.replies).toHaveLength(1));
    a.replies[0]!.say('half');
    await vi.waitFor(() => expect(chat.text()).toContain('half'));
    chat.composer.setValue('wait for me'); chat.composer.queue();
    chat.open('Y');
    await vi.waitFor(() => expect(chat.shown()).toEqual(['Y0']));
    await new Promise((r) => setTimeout(r, 30));
    expect(chat.composer.value).toBe('');
    chat.open('X');
    // The reply it waits behind is still being written: it goes when that one ends.
    await vi.waitFor(() => expect(chat.text()).toContain('half'));
    expect(sessionOf(root)!.getSnapshot().queue.map((m) => m.content)).toEqual(['wait for me']);
    a.replies[0]!.end();
    await vi.waitFor(() => expect(a.replies).toHaveLength(2));
    await vi.waitFor(() => expect(chat.text()).toContain('wait for me'));
    a.client.stop();
});
