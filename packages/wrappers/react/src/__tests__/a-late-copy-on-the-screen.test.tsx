// @vitest-environment jsdom
/**
 * A parent that keeps copies of its list hands one back late (its server answered out of order). The chat keeps what came since:
 * the person, and the app that reads the chat, see it too.
 */
import { afterEach, expect, it } from 'vitest';
import { cleanup, render, act } from '@testing-library/react';
import { useState } from 'react';
import { registerAllComponents, type AparteMessage, type AparteChatImperativeApi } from '@aparte/core';
import { AparteChat } from '../components/AparteChat';

registerAllComponents();
afterEach(() => { cleanup(); });
const wait = (ms = 30): Promise<void> => act(() => new Promise<void>((r) => { setTimeout(r, ms); }));

/** Each change is saved on a server, and what the server answers is shown: `answers`, in the order they were made. */
async function saving() {
    let chat: AparteChatImperativeApi | null = null;
    const answers: (() => void)[] = [];
    const Parent = () => {
        const [list, setList] = useState<AparteMessage[]>([]);
        return <AparteChat ref={(r) => { chat = r; }} messages={list} onMessagesChange={(next) => { const saved = structuredClone(next); answers.push(() => setList(saved)); }} />;
    };
    const { container } = render(<Parent />);
    await wait();
    const c = chat!;
    act(() => {
        c.appendMessage({ id: 'u', role: 'user', content: 'go on', timestamp: 1 });
        c.appendMessage({ id: 'r', role: 'assistant', content: '', timestamp: 2, status: 'streaming' });
    });
    await wait();
    act(() => { c.addSegment({ id: 's', type: 'text', content: 'one ' }); });
    await wait();
    const early = answers.at(-1)!;
    act(() => { c.appendToSegment('s', 'two three'); });
    await wait();
    const land = async (answer: () => void): Promise<void> => { act(() => { answer(); }); await wait(); };
    return {
        c, answers, early, land,
        reads: () => ({
            screen: container.querySelector('aparte-chat-bubble[message-id="r"] .aparte-segments')!.textContent!.trim(),
            app: ((c.getMessages() as AparteMessage[]).find((m) => m.id === 'r')!.segments ?? []).map((s) => (s as { content?: string }).content).join(''),
        }),
    };
}
const whole = { screen: 'one two three', app: 'one two three' };

it('during the reply, between two words: nothing goes back', async () => {
    const t = await saving();
    await t.land(t.early);
    expect(t.reads()).toEqual(whole);
});
it('after its end, the last answer first: nothing is taken away', async () => {
    const t = await saving();
    act(() => { t.c.updateMessage('r', { status: 'completed' }); });
    await wait();
    await t.land(t.answers.at(-1)!);
    await t.land(t.early);
    expect(t.reads()).toEqual(whole);
});
