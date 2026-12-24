/**
 * An app with a loop of its own writes the words through the chat (`addSegment`, `appendToSegment`), and the rest in the list it
 * holds (`setMessages((l) => …)`): both come from `useAparteChat()`. That a call waits for a yes, that it ended, that the reply is
 * over: this says more than the chat knew. It is not an older copy.
 */
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { cleanup, render } from '@testing-library/react';
import { registerAllComponents, type AparteMessage } from '@aparte/core';
import { AparteChat } from '../components/AparteChat';
import { useAparteChat, type UseAparteChat } from '../hooks/useAparteChat';
import { noAct, wait } from './a-page-that-holds-the-list';

registerAllComponents();
beforeAll(noAct);
afterEach(() => { cleanup(); });

/** A question, and its reply: a sentence, then a call, written through the chat. */
async function answering() {
    let chat!: UseAparteChat;
    const App = () => { chat = useAparteChat(); return <AparteChat ref={chat.ref} messages={chat.messages} onMessagesChange={chat.setMessages} />; };
    const { container } = render(<App />);
    await wait();
    chat.appendMessage({ id: 'u', role: 'user', content: 'pay', timestamp: 1 });
    chat.appendMessage({ id: 'r', role: 'assistant', content: '', timestamp: 2, status: 'streaming' });
    chat.addSegment({ id: 's', type: 'text', content: 'I will pay.' });
    chat.addSegment({ id: 'k', type: 'tool_call', status: 'pending', toolCall: { id: 'k', name: 'pay', input: {} } } as never);
    await wait();
    const inTheList = async (change: (reply: AparteMessage) => AparteMessage): Promise<void> => { chat.setMessages((l) => l.map((m) => (m.id === 'r' ? change(m) : m))); await wait(80); };
    return {
        chat: () => chat, inTheList,
        call: (status: string) => inTheList((m) => ({ ...m, segments: m.segments!.map((s) => (s.id === 'k' ? { ...s, status } as never : s)) })),
        sees: () => ({
            call: container.querySelector('[data-segment-id="k"]')!.getAttribute('data-status'),
            writing: container.querySelector('aparte-chat-bubble[message-id="r"] .aparte-message')!.getAttribute('data-streaming') === 'true',
        }),
    };
}

describe('what the app says in its list is on the screen', () => {
    it('a call waits for a yes, once the reply has ended', async () => {
        const p = await answering();
        p.chat().updateMessage('r', { status: 'completed' });
        await wait();
        await p.call('awaiting-approval');
        expect(p.sees()).toEqual({ call: 'awaiting-approval', writing: false });
    });
    it('a call waits for a yes, the reply not over yet', async () => {
        const p = await answering();
        await p.call('awaiting-approval');
        expect(p.sees().call).toBe('awaiting-approval');
    });
    it('the call has ended', async () => {
        const p = await answering();
        await p.call('resolved');
        expect(p.sees().call).toBe('resolved');
    });
    it('the reply is over', async () => {
        const p = await answering();
        p.chat().updateSegment('k', { status: 'resolved' } as never);
        await wait();
        await p.inTheList((m) => ({ ...m, status: 'completed' }));
        expect(p.sees()).toEqual({ call: 'resolved', writing: false });
    });
});
