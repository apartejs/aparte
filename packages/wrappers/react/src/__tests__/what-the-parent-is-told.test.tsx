/** A late copy lands between a word and the frame that tells the parent about it: the word is told all the same. */
import { useState } from 'react';
import { afterEach, expect, it } from 'vitest';
import { act, cleanup, render } from '@testing-library/react';
import { registerAllComponents, type AparteMessage, type AparteChatImperativeApi } from '@aparte/core';
import { AparteChat } from '../components/AparteChat';

registerAllComponents();
afterEach(() => { cleanup(); });
const wait = (ms = 30): Promise<void> => act(() => new Promise<void>((r) => { setTimeout(r, ms); }));
const words = (l: readonly AparteMessage[]): string => ((l.find((m) => m.id === 'r')?.segments ?? []).map((s) => (s as { content?: string }).content)).join('');

async function chatOf() {
    let chat: AparteChatImperativeApi | null = null;
    const told: string[] = [], copies: (() => void)[] = [];
    let renders = 0;
    const Parent = () => {
        const [list, setList] = useState<AparteMessage[]>([]);
        renders++;
        return <AparteChat ref={(r) => { chat = r; }} messages={list} onMessagesChange={(next) => { told.push(words(next)); const copy = structuredClone(next); copies.push(() => setList(copy)); }} />;
    };
    render(<Parent />);
    await wait();
    act(() => {
        chat!.appendMessage({ id: 'u', role: 'user', content: 'go on', timestamp: 1 });
        chat!.appendMessage({ id: 'r', role: 'assistant', content: '', timestamp: 2, status: 'streaming' });
    });
    await wait();
    act(() => { chat!.addSegment({ id: 's', type: 'text', content: 'one ' }); });
    await wait();
    return { chat: chat!, told, copies, renders: () => renders };
}

it('the last word written is told to the parent, whatever copy lands before the frame', async () => {
    const t = await chatOf();
    const early = t.copies.at(-1)!;
    act(() => { t.chat.appendToSegment('s', 'two'); early(); });
    await wait(60);
    expect(words(t.chat.getMessages() as AparteMessage[])).toBe('one two');
    expect(t.told.at(-1)).toBe('one two');
});
