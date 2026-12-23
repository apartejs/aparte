/** What a parent writes in its own list while a reply streams stays, and the reply goes on. */
import { afterEach, expect, it, vi } from 'vitest';
import { cleanup } from '@testing-library/react';
import { parentHoldsTheList, said } from './a-parent-that-holds-the-list';

let chat: ReturnType<typeof parentHoldsTheList>;
afterEach(() => { chat.stop(); cleanup(); });

async function halfway() {
    chat = parentHoldsTheList();
    const reply = await chat.ask('q1');
    reply.say('one ');
    await vi.waitFor(() => expect(chat.held()).toEqual(['q1', 'one ']));
    return reply;
}

it('a note on the reply being written is kept, and the text goes on', async () => {
    const reply = await halfway();
    await chat.write((m) => m.map((x) => (x.role === 'assistant' ? { ...x, metadata: { pin: 1 } } : x)));
    await chat.answer(reply, 'two');
    expect(chat.held()).toEqual(['q1', 'one two']);
    expect(chat.parent.messages[1]!.metadata).toEqual({ pin: 1 });
    await vi.waitFor(() => expect(chat.shown().at(-1)).toBe('one two'));
});

it('a message added during the reply stays after it', async () => {
    const reply = await halfway();
    await chat.write((m) => [...m, { id: 'mine', role: 'user', content: 'an aside', timestamp: 9 }]);
    reply.say('two');
    reply.end();
    await vi.waitFor(() => expect(chat.held()).toEqual(['q1', 'one two', 'an aside']));
    await vi.waitFor(() => expect(chat.parent.messages[1]!.status).toBe('completed'));
});

it('a list emptied during the reply stays empty', async () => {
    const reply = await halfway();
    await chat.write(() => []);
    reply.say('two');
    reply.end();
    await new Promise((r) => setTimeout(r, 60));
    expect(chat.parent.messages.map(said)).toEqual([]);
    expect(chat.shown()).toEqual([]);
});
