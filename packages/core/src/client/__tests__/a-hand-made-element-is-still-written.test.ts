/**
 * A chat element of an app's own, with two methods and none of aparté's store: the turn is still
 * written into it, each write naming its message.
 *
 * @vitest-environment jsdom
 */
import { expect, it } from 'vitest';
import { turnHarness } from '../../__tests__/turn-harness.js';
import type { AparteMessage } from '../../types/index.js';

it('a <div> with appendMessage and updateMessage alone receives the whole turn', async () => {
    const chat = document.createElement('div');
    chat.setAttribute('data-aparte-chat', '');
    const written = new Map<string, AparteMessage>();
    Object.assign(chat, {
        appendMessage: (message: AparteMessage) => written.set(message.id, { ...message }),
        updateMessage: (id: string, updates: Partial<AparteMessage>) => written.set(id, { ...written.get(id)!, ...updates }),
    });
    const h = turnHarness({ target: chat });
    expect(await h.send('hello')).toBe('done');
    const [question, reply] = [...written.values()];
    expect(question).toMatchObject({ role: 'user', content: 'hello' });
    expect(reply).toMatchObject({ role: 'assistant', status: 'completed', model: { providerId: 'mock', modelId: 'm' } });
    expect(written.size).toBe(2);
    h.dispose();
    chat.remove();
});

it('and one that can only be appended to is told of an error', async () => {
    const chat = document.createElement('div');
    chat.setAttribute('data-aparte-chat', '');
    const added: AparteMessage[] = [];
    Object.assign(chat, { appendMessage: (message: AparteMessage) => added.push(message) });
    const h = turnHarness({ target: chat, answer: () => { throw new Error('no network'); } });
    expect(await h.send('hello')).toBe('error');
    expect(added.at(-1)).toMatchObject({ status: 'error', segments: [{ type: 'error', content: 'no network' }] });
    h.dispose();
    chat.remove();
});
