// @vitest-environment jsdom
/**
 * A chat behind a tab (Vue's `<KeepAlive>`, a view Angular detaches, an element taken out) goes on out of the page: a conversation
 * opened there draws its bubbles there. Back in the page, each holds its words.
 */
import { afterEach, expect, it } from 'vitest';
import '../../../index.js';
import { populateBubbleFromMessage } from '../bubble-sync.js';
import type { AparteChatViewport } from '../../viewport/aparte-chat-viewport.js';
import type { AparteMessage } from '../../../types/index.js';

afterEach(() => { document.body.innerHTML = ''; });
const reply: AparteMessage = { id: 'r', role: 'assistant', content: '', timestamp: 1, status: 'completed', segments: [{ id: 's', type: 'text', content: 'forty-two' }] };

it('a bubble a framework makes and fills out of the page draws its segments as it enters it', () => {
    const bubble = document.createElement('aparte-chat-bubble');
    bubble.setAttribute('message-id', 'r');
    populateBubbleFromMessage(bubble as never, reply);
    document.body.append(bubble);
    expect(bubble.querySelector('.aparte-segments')!.textContent).toContain('forty-two');
});

it('a transcript of plain HTML, taken out, filled, and put back', () => {
    const viewport = document.createElement('aparte-chat-viewport') as AparteChatViewport;
    document.body.append(viewport);
    viewport.remove();
    viewport.setMessages([{ id: 'u', role: 'user', content: 'q', timestamp: 0 }, reply]);
    document.body.append(viewport);
    expect(viewport.textContent).toContain('forty-two');
});
