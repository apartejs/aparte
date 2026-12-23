// @vitest-environment jsdom
/**
 * The action bar is one tab stop. Copy is hidden while a reply has no text to copy (a reply made
 * of a tool call alone), and it still held that stop: Tab went past the whole bar, and Retry was
 * out of the keyboard's reach.
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import '../aparte-chat-bubble.js';
import { aparteGlobalConfig } from '../../../config/index.js';
import type { AparteSegment } from '../../../types/index.js';

type Bubble = HTMLElement & { addSegment(s: AparteSegment): void };

beforeEach(() => aparteGlobalConfig.setBubbleActions({ copy: true, retry: true }));
afterEach(() => { document.body.innerHTML = ''; aparteGlobalConfig.reset(); });

function reply(): { bubble: Bubble; copy: HTMLButtonElement; retry: HTMLButtonElement } {
    const bubble = document.createElement('aparte-chat-bubble') as Bubble;
    bubble.setAttribute('message-id', 'a1');
    bubble.setAttribute('data-role', 'assistant');
    document.body.append(bubble);
    bubble.addSegment({ id: 't1', type: 'tool-call', toolCallId: 'c1', toolName: 'search', input: {}, status: 'done', result: 'ok' } as unknown as AparteSegment);
    const button = (action: string) => bubble.querySelector<HTMLButtonElement>(`[data-action="${action}"]`)!;
    return { bubble, copy: button('copy'), retry: button('retry') };
}
const stops = (bubble: Element): string[] =>
    Array.from(bubble.querySelectorAll<HTMLButtonElement>('.aparte-action-bar button')).filter((b) => b.tabIndex === 0).map((b) => b.dataset['action']!);

describe('a reply with nothing to copy', () => {
    it('gives the tab stop to the first button on screen', () => {
        const { bubble, copy } = reply();
        expect(copy.hidden).toBe(true);
        expect(stops(bubble)).toEqual(['retry']);
    });

    it('keeps one stop once a text comes, and Copy with it', () => {
        const { bubble } = reply();
        bubble.addSegment({ id: 's1', type: 'text', content: 'Here it is.' });
        expect(bubble.querySelector<HTMLElement>('[data-action="copy"]')!.hidden).toBe(false);
        expect(stops(bubble)).toHaveLength(1);
    });

    it('is walked with the arrows past the hidden button', () => {
        const { retry } = reply();
        retry.focus();
        for (const key of ['ArrowRight', 'ArrowLeft', 'Home']) {
            retry.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }));
            expect(document.activeElement).toBe(retry);
            expect(retry.tabIndex).toBe(0);
        }
    });
});
