// @vitest-environment jsdom
/**
 * A parent that answers every report with a list of its own: a late copy, or a list it trims, sends the two round in no loop.
 * No `act`: the page runs as in a browser, and a loop shows as a count instead of a test that never ends.
 */
import { afterEach, beforeAll, expect, it } from 'vitest';
import { cleanup, render } from '@testing-library/react';
import { useState } from 'react';
import { registerAllComponents, type AparteMessage, type AparteChatImperativeApi } from '@aparte/core';
import { AparteChat } from '../components/AparteChat';

registerAllComponents();
beforeAll(() => { (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = false; });
afterEach(() => { cleanup(); });
const wait = (ms = 30): Promise<void> => new Promise<void>((r) => { setTimeout(r, ms); });

async function chat(answer: (next: AparteMessage[], set: (l: AparteMessage[]) => void) => void) {
    let api: AparteChatImperativeApi | null = null;
    let reports = 0;
    const Parent = () => {
        const [list, setList] = useState<AparteMessage[]>([]);
        return <AparteChat ref={(r) => { api = r; }} messages={list} onMessagesChange={(next) => { reports += 1; if (reports < 5000) answer(next, setList); }} />;
    };
    const { container } = render(<Parent />);
    await wait();
    api!.appendMessage({ id: 'u', role: 'user', content: 'go on', timestamp: 1 });
    api!.appendMessage({ id: 'r', role: 'assistant', content: '', timestamp: 2, status: 'streaming' });
    await wait();
    api!.addSegment({ id: 's', type: 'text', content: 'w0 ' });
    await wait();
    return {
        c: api!, count: () => reports,
        screen: () => container.querySelector('aparte-chat-bubble[message-id="r"] .aparte-segments')!.textContent!.replace(/\s+/g, ' ').trim(),
    };
}

it('a server that answers in 50 ms: one report a frame, not one more for each answer', async () => {
    const t = await chat((next, set) => { const saved = structuredClone(next); setTimeout(() => set(saved), 50); });
    const before = t.count();
    for (let i = 1; i <= 120; i++) { t.c.appendToSegment('s', `w${i} `); await wait(16); }
    const during = t.count() - before;
    t.c.updateMessage('r', { status: 'completed' });
    await wait(400);
    expect(t.screen().endsWith('w120')).toBe(true);
    expect(during).toBeLessThan(250);
}, 60_000);

it('a parent that trims what it is given: the reports stop once the words do', async () => {
    const t = await chat((next, set) => { set(next.map((m) => ({ ...m, segments: m.segments?.map((s) => (s.type === 'text' ? { ...s, content: s.content.trimEnd() } : s)) } as AparteMessage))); });
    await wait(50);
    const before = t.count();
    await wait(300);
    expect(t.count() - before).toBeLessThan(5);
}, 60_000);

it('a parent that keeps the calls out of its list: the same', async () => {
    const t = await chat((next, set) => { set(next.map((m) => (m.segments ? { ...m, segments: m.segments.filter((s) => s.type !== 'tool_call') } : m))); });
    t.c.addSegment({ id: 'tool-c', type: 'tool_call', status: 'pending', toolCall: { id: 'c', name: 'look', input: {} } });
    await wait(50);
    const before = t.count();
    await wait(300);
    expect(t.count() - before).toBeLessThan(5);
}, 60_000);
