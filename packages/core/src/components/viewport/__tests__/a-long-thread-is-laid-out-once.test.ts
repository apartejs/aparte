// @vitest-environment jsdom
/**
 * The room under a reply is worked out at every frame of it, and after every message added: neither may cost
 * the length of the thread. Counted in work, never in milliseconds; the figures are in the changeset.
 * R64 and R65 of the review of `next` on 2026-12-24.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import '../../../index.js';
import type { AparteChatViewport } from '../aparte-chat-viewport.js';

afterEach(() => { document.body.replaceChildren(); vi.restoreAllMocks(); });

/** The thread, with what it keeps to itself: the public part first, or the private names would cancel each other out. */
type Inside = HTMLElement & Pick<AparteChatViewport, 'setMessages' | 'appendMessage' | 'setAutoScroll'> & {
    _recalculateSpacer(): void; _lastQuestion(): Element | undefined; _smoothScrollToBottom(): void; _isAutoScrollEnabled: boolean;
};
const thread = (n: number): Inside => {
    const v = document.createElement('aparte-chat-viewport') as unknown as Inside;
    document.body.append(v);
    v.setMessages(Array.from({ length: n }, (_, i) => ({ id: `m${i}`, role: i % 2 ? 'assistant' : 'user', content: `${i}`, timestamp: i + 1 })));
    return v;
};

describe('the room under a reply, in a long thread', () => {
    it('is worked out from the last question, found without going through every bubble', () => {
        const v = thread(60);
        const searched = vi.spyOn(v, 'querySelectorAll');
        v._recalculateSpacer();
        expect(searched.mock.calls.filter(([selector]) => selector === 'aparte-chat-bubble')).toEqual([]);
        expect(v._lastQuestion()!.getAttribute('message-id')).toBe('m58');
    });

    it('finds it past what is no bubble, and where a framework wraps them; none, when nobody asked', () => {
        const v = thread(4);
        v.querySelector('.aparte-messages-wrapper')!.append(document.createElement('hr'));
        expect(v._lastQuestion()!.getAttribute('message-id')).toBe('m2');
        const wrapped = thread(0);
        const list = wrapped.querySelector('.aparte-messages-wrapper')!;
        list.innerHTML = '<div><aparte-chat-bubble data-role="user" message-id="in"></aparte-chat-bubble></div>';
        expect(wrapped._lastQuestion()!.getAttribute('message-id')).toBe('in');
        // Some wrapped, some bare: the last question is the last one, wherever it is.
        list.innerHTML = '<aparte-chat-bubble data-role="user" message-id="bare"></aparte-chat-bubble><div><aparte-chat-bubble data-role="user" message-id="in"></aparte-chat-bubble></div><aparte-chat-bubble data-role="assistant"></aparte-chat-bubble>';
        expect(wrapped._lastQuestion()!.getAttribute('message-id')).toBe('in');
        const said = thread(0);
        said.appendMessage({ id: 'only', role: 'assistant', content: 'hello', timestamp: 1 });
        expect(said._lastQuestion()).toBeUndefined();
    });
});

describe('messages added in a loop', () => {
    it('leave the thread where the app stopped it from following', async () => {
        const v = thread(2);
        for (let i = 0; i < 3; i++) v.appendMessage({ id: `n${i}`, role: 'user', content: `${i}`, timestamp: 100 + i });
        v.setAutoScroll(false);
        const glided = vi.spyOn(v, '_smoothScrollToBottom');
        await Promise.resolve();
        expect(v._isAutoScrollEnabled).toBe(false);
        expect(glided).not.toHaveBeenCalled();
    });

    it('are laid out as the first comes, then once for all the others, before a frame', async () => {
        const v = thread(2);
        const laid = vi.spyOn(v, '_recalculateSpacer');
        for (let i = 0; i < 60; i++) v.appendMessage({ id: `n${i}`, role: i % 2 ? 'assistant' : 'user', content: `${i}`, timestamp: 100 + i });
        expect(laid).toHaveBeenCalledTimes(1);
        await Promise.resolve();
        expect(laid).toHaveBeenCalledTimes(2);
        // The next one, later, is laid out as it comes.
        v.appendMessage({ id: 'later', role: 'user', content: 'later', timestamp: 999 });
        expect(laid).toHaveBeenCalledTimes(3);
    });
});
