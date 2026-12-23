/**
 * What `getMessages()` handed over is the reader's: a later write puts a new message in the
 * transcript, it does not change the one somebody holds. A list compared by reference (a memo, a
 * signal) then sees each change, and a copy kept is a copy.
 *
 * @vitest-environment jsdom
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import '../../../index.js';
import type { AparteChatViewport } from '../aparte-chat-viewport.js';
import type { AparteMessage } from '../../../types/index.js';

let viewport: AparteChatViewport;
beforeEach(async () => {
    viewport = document.createElement('aparte-chat-viewport') as AparteChatViewport;
    document.body.append(viewport);
    viewport.appendMessage({ id: 'r', role: 'assistant', timestamp: 1, status: 'streaming' });
    viewport.addSegment('r', { id: 's', type: 'text', content: 'one' });
    viewport.addSegment('r', { id: 'x', type: 'text', content: 'gone soon' });
    // The bubble is drawn: it holds segments of its own by now.
    await new Promise((r) => requestAnimationFrame(r));
});
afterEach(() => viewport.remove());

const WRITES: [string, () => void][] = [
    ['appendToSegment', () => { viewport.appendToSegment('r', 's', ' two'); viewport.appendToSegment('r', 's', ' three'); }],
    ['appendToken', () => viewport.appendToken('r', 'word')],
    ['updateSegment', () => viewport.updateSegment('r', 's', { content: 'other' })],
    ['updateMessage', () => viewport.updateMessage('r', { note: 'n' })],
    ['addSegment', () => viewport.addSegment('r', { id: 'new', type: 'text', content: 'more' })],
    ['removeSegment', () => viewport.removeSegment('r', 'x')],
    ['setUsage', () => viewport.setUsage('r', { inputTokens: 1, outputTokens: 2 } as never)],
    ['completeMessage', () => viewport.completeMessage('r')],
];

describe('a message read from the chat', () => {
    it.each(WRITES)('%s leaves it as it was, and the chat holds another', (_name, write) => {
        const read = viewport.getMessages()[0]!;
        const copy = structuredClone(read);
        write();
        expect(read).toEqual(copy);
        expect(viewport.getMessages()[0]).not.toBe(read);
    });

    it('is the same object as long as nothing is written', () => {
        expect(viewport.getMessages()[0]).toBe(viewport.getMessages()[0]);
    });

    it('reads as the app handed it over, before any write', () => {
        const given: AparteMessage = { id: 'u', role: 'user', content: 'x', timestamp: 1 };
        viewport.setMessages([given]);
        expect(viewport.getMessages()[0]).toEqual(given);
    });

    it('chunks land once, in the transcript and on screen', async () => {
        viewport.appendToSegment('r', 's', ' two');
        viewport.appendToSegment('r', 's', ' three');
        await new Promise((r) => requestAnimationFrame(r));
        expect((viewport.getMessages()[0]!.segments![0] as { content: string }).content).toBe('one two three');
        expect(viewport.querySelector('[data-segment-id="s"]')?.textContent?.trim()).toBe('one two three');
    });
});
