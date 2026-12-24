// @vitest-environment jsdom
/**
 * An app that holds the list writes a finished reply again in place: it empties it in its state, then the new words come (its own
 * loop, a "Regenerate" without versions). The old words are gone.
 */
import { afterEach, expect, it } from 'vitest';
import { cleanup, render, act } from '@testing-library/react';
import { useState } from 'react';
import { registerAllComponents, type AparteMessage, type AparteChatImperativeApi } from '@aparte/core';
import { AparteChat } from '../components/AparteChat';

registerAllComponents();
afterEach(() => { cleanup(); });
const wait = (ms = 30): Promise<void> => act(() => new Promise<void>((r) => { setTimeout(r, ms); }));

for (const how of ['through the chat (updateLastMessage)', 'in its own state'] as const) it(`the new words come ${how}: they alone are there`, async () => {
    let chat: AparteChatImperativeApi | null = null;
    let list: AparteMessage[] = [];
    let set!: (change: (l: AparteMessage[]) => AparteMessage[]) => void;
    const Parent = () => {
        const [messages, setMessages] = useState<AparteMessage[]>([]);
        list = messages; set = setMessages;
        return <AparteChat ref={(r) => { chat = r; }} messages={messages} onMessagesChange={setMessages} />;
    };
    const { container } = render(<Parent />);
    await wait();
    const c = chat!;
    act(() => { c.appendMessage({ id: 'u', role: 'user', content: 'q', timestamp: 1 }); c.appendMessage({ id: 'r', role: 'assistant', content: '', timestamp: 2, status: 'streaming' }); });
    await wait();
    act(() => { c.updateLastMessage('the old answer', { append: true }); });
    act(() => { c.updateMessage('r', { status: 'completed' }); });
    await wait();
    expect(list.at(-1)!.content).toBe('the old answer');
    // "Regenerate", in place.
    act(() => { set((l) => l.map((m) => (m.id === 'r' ? { ...m, content: '', status: 'streaming' as const } : m))); });
    await wait();
    const text = 'the new one';
    if (how === 'in its own state') {
        for (let i = 1; i <= text.length; i++) act(() => { set((l) => l.map((m) => (m.id === 'r' ? { ...m, content: text.slice(0, i) } : m))); });
        act(() => { set((l) => l.map((m) => (m.id === 'r' ? { ...m, status: 'completed' as const } : m))); });
    } else {
        act(() => { c.updateLastMessage(text, { append: true }); });
        await wait();
        act(() => { c.updateMessage('r', { status: 'completed' }); });
    }
    await wait();
    expect({ screen: container.querySelector('aparte-chat-bubble[message-id="r"] .aparte-content')!.textContent!.trim(), app: list.at(-1)!.content }).toEqual({ screen: text, app: text });
});
