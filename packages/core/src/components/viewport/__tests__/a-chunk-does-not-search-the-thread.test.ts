// @vitest-environment jsdom
/**
 * A chunk goes to its bubble without a search of the whole thread. On 500 messages the search
 * was most of what a streamed reply cost. The bubble last written to is kept, and kept only while
 * it is still that message's bubble in this thread: a framework replaces it, gives it another
 * message or takes it away, and the next chunk goes to the right one, or to nobody.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import '../aparte-chat-viewport.js';
import '../../bubble/aparte-chat-bubble.js';
import { AparteChatHost } from '../../../host/aparte-chat-host.js';
import type { AparteMessage } from '../../../types/index.js';

type Viewport = HTMLElement & {
    appendMessage(m: AparteMessage): void;
    appendToSegment(messageId: string, segmentId: string, chunk: string): void;
};
type Bubble = HTMLElement & { appendToSegment(id: string, chunk: string): void };

const reply = (id: string): AparteMessage => ({
    id, role: 'assistant', content: '', timestamp: 1, status: 'streaming', segments: [{ id: 's1', type: 'text', content: '' }],
});

/** A stand-in bubble that records what it receives. */
function bubble(id: string): { el: Bubble; got: string[] } {
    const el = document.createElement('div') as unknown as Bubble;
    const got: string[] = [];
    el.setAttribute('data-aparte-bubble', '');
    el.setAttribute('message-id', id);
    el.appendToSegment = (_id, chunk) => { got.push(chunk); };
    return { el, got };
}

const teardowns: Array<() => void> = [];
afterEach(() => { teardowns.splice(0).forEach((t) => t()); document.body.innerHTML = ''; });

/** The viewport of a page without a framework, its bubbles swapped for recording ones. */
function vanilla(): { viewport: Viewport; write: (chunk: string) => void; swap: (b: Element) => void } {
    const viewport = document.createElement('aparte-chat-viewport') as Viewport;
    document.body.append(viewport);
    viewport.appendMessage(reply('m1'));
    return {
        viewport,
        write: (chunk) => viewport.appendToSegment('m1', 's1', chunk),
        swap: (b) => viewport.querySelector('[message-id="m1"]')!.replaceWith(b),
    };
}

/** A wrapper's host. Its bubbles are always core's own tag, so the recording is put on one. */
function wrapped(): { viewport: Viewport; write: (chunk: string) => void; draw: (id: string) => { el: Bubble; got: string[] } } {
    const root = document.createElement('div');
    root.setAttribute('data-aparte-chat', '');
    root.id = 'h';
    const viewport = document.createElement('aparte-chat-viewport') as Viewport;
    viewport.setAttribute('framework-managed', '');
    root.append(viewport);
    document.body.append(root);
    let messages: AparteMessage[] = [];
    const host = new AparteChatHost({
        hostId: 'h', host: root, viewport,
        getMessages: () => messages, setMessages: (m) => { messages = m; }, afterRender: (cb) => cb(),
    }, {});
    teardowns.push(host.bind());
    host.appendMessage(reply('m1'));
    const draw = (id: string): { el: Bubble; got: string[] } => {
        const el = document.createElement('aparte-chat-bubble') as Bubble;
        const got: string[] = [];
        el.setAttribute('message-id', id);
        el.setAttribute('data-role', 'assistant');
        el.appendToSegment = (_id, chunk) => { got.push(chunk); };
        return { el, got };
    };
    return { viewport, write: (chunk) => host.appendToSegment('s1', chunk), draw };
}

describe('a chunk, on the viewport', () => {
    it('is written a hundred times after one search at most', () => {
        const { viewport, write } = vanilla();
        const search = vi.spyOn(viewport, 'querySelector');
        for (let i = 0; i < 100; i++) write(`w${i} `);
        expect(search.mock.calls.filter(([s]) => s.includes('message-id')).length).toBeLessThanOrEqual(1);
        expect(viewport.querySelector('[message-id="m1"]')!.textContent).toContain('w99');
    });

    it('goes to the bubble that took the place of the first, to the one that took its id, and to nobody', () => {
        const { viewport, write, swap } = vanilla();
        const first = bubble('m1');
        swap(first.el);
        write('a');
        const second = bubble('m1');
        first.el.replaceWith(second.el);
        write('b');
        // The same element, given to another message.
        const third = bubble('m1');
        second.el.setAttribute('message-id', 'other');
        second.el.after(third.el);
        write('c');
        third.el.remove();
        expect(() => write('d')).not.toThrow();
        // Back on the page, but in another thread.
        document.body.append(third.el);
        write('e');
        viewport.append(third.el);
        write('f');
        expect([first.got, second.got, third.got]).toEqual([['a'], ['b'], ['c', 'f']]);
    });
});

describe("a chunk, on a wrapper's host", () => {
    it('is written a hundred times after one search at most', () => {
        const { viewport, write, draw } = wrapped();
        const live = draw('m1');
        viewport.append(live.el);
        const search = vi.spyOn(viewport, 'querySelector');
        for (let i = 0; i < 100; i++) write('w');
        expect(live.got).toHaveLength(100);
        expect(search.mock.calls.filter(([s]) => s.includes('message-id')).length).toBeLessThanOrEqual(1);
    });

    it('goes to the bubble that took the place of the first, to the one that took its id, and to nobody', () => {
        const { viewport, write, draw } = wrapped();
        const first = draw('m1');
        viewport.append(first.el);
        write('a');
        const second = draw('m1');
        first.el.replaceWith(second.el);
        write('b');
        const third = draw('m1');
        second.el.setAttribute('message-id', 'other');
        second.el.after(third.el);
        write('c');
        third.el.remove();
        expect(() => write('d')).not.toThrow();
        expect([first.got, second.got, third.got]).toEqual([['a'], ['b'], ['c']]);
    });
});
