// @vitest-environment jsdom
import { describe, it, expect, vi } from 'vitest';
import { AparteChatHost, type AparteChatHostBinding } from '../aparte-chat-host.js';
import type { AparteChatViewport } from '../../components/viewport/aparte-chat-viewport.js';
import type { AparteMessage, AparteSegment } from '../../types/index.js';

/** A text segment shaped just enough for the host's logic + reconciliation. */
function seg(id: string, content = ''): AparteSegment {
    return { id, type: 'text', content } as unknown as AparteSegment;
}
function msg(id: string, role: AparteMessage['role'], extra: Partial<AparteMessage> = {}): AparteMessage {
    return { id, role, timestamp: 1, ...extra };
}

/** A real `<aparte-chat-bubble>`, its imperative surface watched. */
function makeBubble(message: AparteMessage): HTMLElement {
    const el = document.createElement('aparte-chat-bubble');
    el.setAttribute('message-id', message.id);
    el.setAttribute('data-role', message.role);
    for (const method of ['setSegments', 'setSiblings', 'setUsage'] as const) vi.spyOn(el, method);
    return el;
}

/** Build a host + fake framework binding over a plain message array, around a real viewport. */
function makeHarness() {
    const host = document.createElement('aparte-chat');
    const viewport = document.createElement('aparte-chat-viewport') as AparteChatViewport;
    host.appendChild(viewport);
    document.body.appendChild(host);
    const vpApi = {
        clearAll: vi.spyOn(viewport, 'clearAll'),
        setAutoScroll: vi.spyOn(viewport, 'setAutoScroll'),
        setFrameworkManagedDOM: vi.spyOn(viewport, 'setFrameworkManagedDOM'),
    };

    let messages: AparteMessage[] = [];
    function renderBubbles() {
        const have = new Map<string, Element>();
        viewport.querySelectorAll('aparte-chat-bubble').forEach((b) => {
            have.set(b.getAttribute('message-id') ?? '', b);
        });
        const want = new Set(messages.map((m) => m.id));
        for (const [id, el] of have) if (!want.has(id)) el.remove();
        for (const m of messages) if (!have.has(m.id)) viewport.appendChild(makeBubble(m));
    }

    const emitted = {
        change: [] as AparteMessage[][],
        appended: [] as AparteMessage[],
        typing: [] as boolean[],
        streaming: [] as Array<string | null>,
    };

    const binding: AparteChatHostBinding = {
        hostId: 'host-1',
        host,
        get viewport() { return viewport; },
        getMessages: () => messages,
        setMessages: (m) => { messages = m; renderBubbles(); },
        onMessagesChange: (m) => emitted.change.push(m),
        onMessageAppended: (m) => emitted.appended.push(m),
        onTypingChange: (t) => emitted.typing.push(t),
        onStreamingChange: (s) => emitted.streaming.push(s),
        afterRender: (cb) => cb(),
        resetComposer: vi.fn(),
    };

    const ctl = new AparteChatHost(binding, {});
    const teardown = ctl.bind();
    const bubbleFor = (id: string) =>
        viewport.querySelector(`aparte-chat-bubble[message-id="${id}"]`) as unknown as Record<string, ReturnType<typeof vi.fn>>;

    /** What the message says on screen. */
    const drawn = (id: string) => bodyOf(viewport.querySelector(`aparte-chat-bubble[message-id="${id}"]`));

    return { host, viewport, vpApi, binding, ctl, teardown, emitted, bubbleFor, drawn, getMessages: () => messages };
}

/** A bubble's text, without what it draws around it. */
function bodyOf(bubble: Element | null): string {
    const body = bubble?.querySelector('.aparte-message-content')?.cloneNode(true) as Element | undefined;
    for (const el of body?.querySelectorAll('[class*=typing],[class*=waiting]') ?? []) el.remove();
    return body?.textContent?.trim() ?? '';
}

describe('AparteChatHost', () => {
    it('installs the imperative method surface on the host element + flags framework-managed DOM', () => {
        const h = makeHarness();
        for (const m of [
            'appendMessage', 'updateMessage', 'updateLastMessage', 'addSegment', 'updateSegment',
            'removeSegment', 'appendToSegment', 'getMessages', 'addBranch', 'addSiblingOf',
            'truncateFrom', 'truncateResponsesAfter', 'clearAll',
        ]) {
            expect(typeof (h.host as unknown as Record<string, unknown>)[m]).toBe('function');
        }
        expect(h.vpApi.setFrameworkManagedDOM).toHaveBeenCalledWith(true);
    });

    it('clearAll on the host element empties the framework state and the viewport — what a compaction resolves by id', () => {
        const h = makeHarness();
        const host = h.host as unknown as { appendMessage: (m: AparteMessage) => void; clearAll: () => void };
        host.appendMessage(msg('u1', 'user', { content: 'first' }));
        expect(h.getMessages()).toHaveLength(1);
        host.clearAll();
        expect(h.getMessages()).toEqual([]);
        expect(h.vpApi.clearAll).toHaveBeenCalled();
    });

    it('clearAll carries its option through to the viewport — a compaction keeps the attachments of the turns it re-appends', () => {
        // The bridge used to be `() => this.clearMessages()`: the argument was dropped, the
        // viewport revoked every object URL, and under every framework wrapper the images
        // on the kept turns came back broken while the plugin's own suite stayed green.
        const h = makeHarness();
        const host = h.host as unknown as { clearAll: (options?: { revokeAttachments?: boolean }) => void };
        host.clearAll({ revokeAttachments: false });
        expect(h.vpApi.clearAll).toHaveBeenCalledWith({ revokeAttachments: false });
        host.clearAll();
        expect(h.vpApi.clearAll).toHaveBeenLastCalledWith(undefined);
    });

    it('appendMessage is optimistic, emits messageAppended, re-enables autoscroll for user msgs', () => {
        const h = makeHarness();
        const u1 = msg('u1', 'user', { content: 'first' });
        h.ctl.appendMessage(u1);
        expect(h.emitted.appended.at(-1)).toBe(u1);
        // appendMessage deliberately does NOT emit onMessagesChange (see the
        // optimistic-append + parent-push race guarded by the Angular spec):
        // echoing the local list to a lagging controlled parent would drop a
        // not-yet-propagated message.
        expect(h.emitted.change.length).toBe(0);
        expect(h.vpApi.setAutoScroll).toHaveBeenCalledWith(true);
        expect(h.getMessages().map((m) => m.id)).toEqual(['u1']);
    });

    it('streams into the last assistant message without touching the prior user message', () => {
        const h = makeHarness();
        h.ctl.appendMessage(msg('u1', 'user', { content: 'first' }));
        h.ctl.appendMessage(msg('a1', 'assistant', { content: '' }));
        h.host.dispatchEvent(new CustomEvent('aparte-message-start', { detail: { messageId: 'a1' } }));
        h.ctl.updateLastMessage('hel', { append: true });
        h.ctl.updateLastMessage('lo', { append: true });
        const msgs = h.getMessages();
        expect(msgs.find((m) => m.id === 'u1')!.content).toBe('first');
        expect(msgs.find((m) => m.id === 'a1')!.content).toBe('hello');
    });

    it('orphan-stream guard: drops late writes when the last message is not the streaming target', () => {
        const h = makeHarness();
        h.ctl.appendMessage(msg('uA', 'user', { content: 'hi' }));
        h.ctl.appendMessage(msg('aA', 'assistant', { content: '' }));
        h.host.dispatchEvent(new CustomEvent('aparte-message-start', { detail: { messageId: 'aA' } }));
        expect(h.ctl.streamingId).toBe('aA');

        // Conversation switch: a different user message becomes the last one.
        h.binding.setMessages([msg('uB', 'user', { content: 'new conv' })]);

        // Orphan tokens/segments from the previous stream must be dropped.
        h.ctl.updateLastMessage('LEAK', { append: true });
        h.ctl.addSegment(seg('s1', 'LEAK'));
        h.ctl.appendToSegment('s1', 'MORE');

        const last = h.getMessages()[0];
        expect(last.content).toBe('new conv');
        expect(last.segments ?? []).toHaveLength(0);
    });

    it('re-populates bubbles + carries usage forward on aparte-path-changed (branch nav)', () => {
        const h = makeHarness();
        h.ctl.appendMessage(msg('m1', 'user', { content: 'q', usage: { tokens: 5 } as never }));
        h.ctl.appendMessage(msg('m2', 'assistant', { status: 'completed', segments: [seg('s', 'ans')] }));
        h.ctl.addSiblingOf('m2', msg('m3', 'assistant', { status: 'completed', segments: [seg('t', 'other')] }));
        h.ctl.syncBubbles(); // framework's reactive hook

        const msgs = h.getMessages();
        expect(msgs.map((m) => m.id)).toEqual(['m1', 'm3']);
        expect(msgs[0].usage).toEqual({ tokens: 5 }); // carried forward
        expect(h.emitted.change.at(-1)?.map((m) => m.id)).toEqual(['m1', 'm3']);
        expect(h.bubbleFor('m3').setSegments).toHaveBeenCalled();
        expect(h.bubbleFor('m3').setSiblings).toHaveBeenCalledWith(2, 1);
    });

    it('persists usage + clears streaming/typing on aparte-message-done', () => {
        const h = makeHarness();
        h.ctl.appendMessage(msg('a', 'assistant', { content: 'x' }));
        h.host.dispatchEvent(new CustomEvent('aparte-message-start', { detail: { messageId: 'a' } }));
        expect(h.ctl.isStreaming).toBe(true);

        const usage = { tokens: 42, durationMs: 100 } as never;
        h.host.dispatchEvent(new CustomEvent('aparte-message-done', { detail: { messageId: 'a', usage } }));

        expect(h.ctl.isStreaming).toBe(false);
        expect(h.getMessages()[0].usage).toEqual(usage);
        expect(h.bubbleFor('a').setUsage).toHaveBeenCalledWith(usage);
        expect(h.emitted.typing.at(-1)).toBe(false);
    });

    it('streamTokens forwards every token then completes + clears the guard', async () => {
        const h = makeHarness();
        h.ctl.appendMessage(msg('a', 'assistant', { content: '' }));
        async function* gen() { yield 'a'; yield 'b'; yield 'c'; }
        await h.ctl.streamTokens('a', gen());
        expect(h.drawn('a')).toBe('abc');
        expect(h.getMessages()[0]).toMatchObject({ content: 'abc', status: 'completed' });
        expect(h.ctl.streamingId).toBeNull();
    });

    it('streamTokens announces the turn: start, then done — so the composer shows Stop and the controller saves', async () => {
        const h = makeHarness();
        h.ctl.appendMessage(msg('a', 'assistant', { content: '' }));
        const seen: string[] = [];
        for (const name of ['aparte-message-start', 'aparte-message-done', 'aparte-message-aborted']) {
            h.host.addEventListener(name, (e) => seen.push(name + ':' + (e as CustomEvent).detail.targetId + ':' + (e as CustomEvent).detail.messageId));
        }
        async function* gen() { yield 'a'; }
        await h.ctl.streamTokens('a', gen());
        expect(seen).toEqual(['aparte-message-start:host-1:a', 'aparte-message-done:host-1:a']);
    });

    it("the composer's Stop (aparte-abort for this chat) stops the stream and ends it as aborted", async () => {
        const h = makeHarness();
        h.ctl.appendMessage(msg('a', 'assistant', { content: '' }));
        const ends: string[] = [];
        h.host.addEventListener('aparte-message-aborted', () => ends.push('aborted'));
        h.host.addEventListener('aparte-message-done', () => ends.push('done'));
        const idle: AsyncIterable<string> = { [Symbol.asyncIterator]: () => ({ next: () => new Promise<IteratorResult<string>>(() => {}) }) };
        const run = h.ctl.streamTokens('a', idle);
        window.dispatchEvent(new CustomEvent('aparte-abort', { detail: { targetId: 'host-1' } }));
        await run;
        expect(ends).toEqual(['aborted']);
        expect(h.ctl.streamingId).toBeNull();
    });

    it('a source that throws on setup announces no turn — the composer is not left on Stop', async () => {
        const h = makeHarness();
        h.ctl.appendMessage(msg('a', 'assistant', { content: '' }));
        const starts: string[] = [];
        h.host.addEventListener('aparte-message-start', () => starts.push('start'));
        const broken = { [Symbol.asyncIterator]() { throw new Error('not iterable'); } } as unknown as AsyncIterable<string>;
        await expect(h.ctl.streamTokens('a', broken)).rejects.toThrow('not iterable');
        expect(starts).toEqual([]);
    });

    it('a stream replaced mid-flight ends quietly: the new turn keeps its streaming id and no stale end reaches it', async () => {
        const h = makeHarness();
        h.ctl.appendMessage(msg('a', 'assistant', { content: '' }));
        h.ctl.appendMessage(msg('b', 'assistant', { content: '' }));
        const ends: string[] = [];
        h.host.addEventListener('aparte-message-aborted', (e) => ends.push('aborted:' + (e as CustomEvent).detail.messageId));
        const idle: AsyncIterable<string> = { [Symbol.asyncIterator]: () => ({ next: () => new Promise<IteratorResult<string>>(() => {}) }) };
        const first = h.ctl.streamTokens('a', idle);
        let release!: () => void;
        const gate = new Promise<void>((r) => { release = r; });
        async function* second() { await gate; yield 'x'; }
        const run = h.ctl.streamTokens('b', second());
        await first;
        expect(ends, 'the replaced stream says nothing').toEqual([]);
        expect(h.ctl.streamingId).toBe('b');
        release();
        await run;
    });

    it("another chat's Stop leaves this stream running", async () => {
        const h = makeHarness();
        h.ctl.appendMessage(msg('a', 'assistant', { content: '' }));
        let release!: () => void;
        const gate = new Promise<void>((r) => { release = r; });
        async function* gen() { await gate; yield 'x'; }
        const run = h.ctl.streamTokens('a', gen());
        window.dispatchEvent(new CustomEvent('aparte-abort', { detail: { targetId: 'another-chat' } }));
        expect(h.ctl.streamingId).toBe('a');
        release();
        await run;
        expect(h.drawn('a')).toBe('x');
    });

    it('stopTokenStream unwinds an IDLE source and runs its cleanup (no zombie subscription)', async () => {
        const h = makeHarness();
        h.ctl.appendMessage(msg('a', 'assistant', { content: '' }));
        let cleanedUp = false;
        // A source that emits one token then idles forever on next() — models the
        // Angular Observable adapter parked on a pending next() with no emission.
        const idle: AsyncIterable<string> = {
            [Symbol.asyncIterator]() {
                let sent = false;
                return {
                    next() {
                        if (!sent) { sent = true; return Promise.resolve({ value: 't', done: false }); }
                        return new Promise<IteratorResult<string>>(() => { /* never resolves */ });
                    },
                    return() { cleanedUp = true; return Promise.resolve({ value: undefined, done: true }); },
                };
            },
        };
        const done = h.ctl.streamTokens('a', idle);
        await Promise.resolve(); // let the first token flush
        h.ctl.stopTokenStream();
        await done;
        expect(cleanedUp).toBe(true);            // iterator.return() fired → subscription torn down
        expect(h.ctl.streamingId).toBeNull();
        // Stopped IS finished: the viewport has no `aborted` status, and its busy flag
        // (branch arrows, retry, edit) hangs off the message reaching a terminal one.
        // This used to assert the opposite, which is how a stopped stream left the
        // transcript read-only for good.
        expect(h.getMessages()[0]).toMatchObject({ status: 'completed', isStreaming: false });
    });

    it('addBranch / addSiblingOf sync the repo first then forward to the viewport', () => {
        const h = makeHarness();
        h.ctl.appendMessage(msg('m1', 'user', { content: 'q' }));
        // The framework's list is read first: what a parent put in it can be branched from.
        h.binding.setMessages([...h.getMessages(), msg('m2', 'assistant', { status: 'completed', content: 'a' })]);
        expect(h.ctl.addBranch('m2')).toBe(1);
        expect(h.viewport.getMessages().map((m) => m.id)[0]).toBe('m1');
        expect(h.viewport.exportTree().messages).toHaveLength(3);
        expect(h.ctl.addSiblingOf('m1', msg('m3', 'assistant'))).toBe('m3');
    });

    it('teardown unbinds host + viewport listeners', () => {
        const h = makeHarness();
        h.teardown();
        h.host.dispatchEvent(new CustomEvent('aparte-message-start', { detail: { messageId: 'z' } }));
        expect(h.ctl.streamingId).toBeNull();
    });

    // ─── appendToSegment: cost, not just correctness ─────────────────────────
    // Streaming a thinking block or a tool pill goes through appendToSegment, which
    // used to rebuild the whole message list and call setMessages +
    // onMessagesChange on EVERY chunk — one full framework render per token, where
    // the token path (appendToken) writes straight into the bubble. At 60 tok/s on a
    // local model that is unusable, and nothing in the API hints at the difference.
    describe('appendToSegment coalescing', () => {
        function withFakeFrames() {
            const frames: FrameRequestCallback[] = [];
            const raf = vi.spyOn(window, 'requestAnimationFrame')
                .mockImplementation((cb: FrameRequestCallback) => { frames.push(cb); return frames.length; });
            return { frames, raf, flush: () => { const due = [...frames]; frames.length = 0; due.forEach((cb) => cb(0)); } };
        }

        function harnessWithSegment() {
            const h = makeHarness();
            h.ctl.appendMessage(msg('m1', 'assistant', { segments: [seg('s1')] }));
            h.ctl.syncBubbles(); // the framework's hook, after its render
            h.emitted.change.length = 0; // ignore the append's own sync
            return h;
        }

        it('pushes every chunk to the bubble but syncs framework state once per frame', () => {
            const frames = withFakeFrames();
            const h = harnessWithSegment();

            h.ctl.appendToSegment('s1', 'a');
            h.ctl.appendToSegment('s1', 'b');
            h.ctl.appendToSegment('s1', 'c');

            // The user sees each chunk immediately…
            expect(h.drawn('m1')).toBe('abc');
            // …while the framework has not been asked to re-render yet.
            expect(h.emitted.change).toHaveLength(0);

            frames.flush();
            expect(h.emitted.change).toHaveLength(1);
            const synced = h.emitted.change[0]?.[0]?.segments?.[0] as { content: string };
            expect(synced.content, 'the coalesced sync carries every chunk').toBe('abc');
            frames.raf.mockRestore();
        });

        it('flushes pending chunks before a structural change, preserving order', () => {
            const frames = withFakeFrames();
            const h = harnessWithSegment();

            h.ctl.appendToSegment('s1', 'partial');
            // A new segment arrives before the frame fired: the buffered text must
            // land first, or the state would show the new segment with a stale one.
            h.ctl.addSegment(seg('s2', 'next'));

            const last = h.emitted.change.at(-1)?.[0]?.segments ?? [];
            expect(last.map((s) => s.id)).toEqual(['s1', 's2']);
            expect((last[0] as { content: string }).content).toBe('partial');
            frames.raf.mockRestore();
        });

        // How our own client writes a reply: the whole text of the segment, each time. It asked the framework
        // for a render with every word.
        it('a reply written by updateSegment is synced once a frame too, and its end at once', () => {
            const frames = withFakeFrames();
            const h = makeHarness();
            h.ctl.appendMessage(msg('m1', 'assistant', { status: 'streaming', segments: [seg('s1')] }));
            h.ctl.syncBubbles();
            h.emitted.change.length = 0;
            for (const content of ['a', 'ab', 'abc']) h.ctl.updateSegment('s1', { content });
            expect(h.drawn('m1')).toBe('abc');
            expect(h.emitted.change).toHaveLength(0);
            frames.flush();
            expect(h.emitted.change).toHaveLength(1);
            h.ctl.updateSegment('s1', { content: 'abcd' });
            h.ctl.updateSegment('s1', { content: 'abcd.', isStreaming: false } as never);
            expect((h.emitted.change.at(-1)?.[0]?.segments?.[0] as { content: string }).content).toBe('abcd.');
            expect(h.emitted.change).toHaveLength(2);
            frames.raf.mockRestore();
        });

        it('a hidden tab is given no frame: the list follows all the same, until the chat goes', () => {
            vi.useFakeTimers();
            const raf = vi.spyOn(window, 'requestAnimationFrame').mockImplementation(() => 1);
            const h = makeHarness();
            const unbind = h.ctl.bind();
            h.ctl.appendMessage(msg('m1', 'assistant', { status: 'streaming', segments: [seg('s1')] }));
            h.ctl.syncBubbles();
            h.emitted.change.length = 0;
            const text = (): string => (h.emitted.change.at(-1)?.[0]?.segments?.[0] as { content: string } | undefined)?.content ?? '';
            for (let i = 1; i <= 50; i++) { h.ctl.updateSegment('s1', { content: 'x'.repeat(i) }); vi.advanceTimersByTime(20); }
            expect(h.emitted.change).toHaveLength(3);
            expect(text().length).toBeGreaterThan(30);
            // The app shows another conversation by the time a frame would have come: it is not handed this list.
            h.ctl.updateSegment('s1', { content: 'the last words' });
            unbind();
            h.emitted.change.length = 0;
            vi.advanceTimersByTime(1000);
            expect(h.emitted.change).toEqual([]);
            raf.mockRestore();
            vi.useRealTimers();
        });

        it('a text the app changes in a finished reply is synced at once', () => {
            const frames = withFakeFrames();
            const h = makeHarness();
            h.ctl.appendMessage(msg('m1', 'assistant', { status: 'completed', segments: [seg('s1')] }));
            h.ctl.syncBubbles();
            h.emitted.change.length = 0;
            h.ctl.updateSegment('s1', { content: 'corrected' });
            expect(h.emitted.change).toHaveLength(1);
            frames.raf.mockRestore();
        });

        it('leaves the framework state equal to what the bubble received', () => {
            const frames = withFakeFrames();
            const h = harnessWithSegment();

            for (const chunk of ['1', '2', '3', '4']) h.ctl.appendToSegment('s1', chunk);
            frames.flush();

            const stateContent = (h.getMessages()[0]?.segments?.[0] as { content: string }).content;
            expect(stateContent).toBe('1234');
            frames.raf.mockRestore();
        });
    });

    // ─── streamTokens: the state channel was missing entirely ────────────────
    // `injectTokenStream` pushed every token to the viewport and NEVER told the
    // framework, so after a manual stream the React/Vue/Svelte list still held
    // `content: ''` — the DOM and the state disagreed, a re-render from state wiped
    // the reply, and a custom bubble (driven by that state) showed nothing at all.
    // Same coalescing discipline as appendToSegment: per-token DOM, one sync/frame.
    describe('streamTokens state sync', () => {
        function withFakeFrames() {
            const frames: FrameRequestCallback[] = [];
            const raf = vi.spyOn(window, 'requestAnimationFrame')
                .mockImplementation((cb: FrameRequestCallback) => { frames.push(cb); return frames.length; });
            return { frames, raf, flush: () => { const due = [...frames]; frames.length = 0; due.forEach((cb) => cb(0)); } };
        }

        /** An async iterable that yields on demand, so the test controls the pacing. */
        function controllable(): { tokens: AsyncIterable<string>; push: (t: string) => Promise<void>; end: () => void } {
            let resolveNext: ((r: IteratorResult<string>) => void) | null = null;
            const queue: IteratorResult<string>[] = [];
            const iterable: AsyncIterable<string> = {
                [Symbol.asyncIterator]: () => ({
                    next: () => new Promise<IteratorResult<string>>((resolve) => {
                        const queued = queue.shift();
                        if (queued) resolve(queued);
                        else resolveNext = resolve;
                    }),
                }),
            };
            const deliver = (r: IteratorResult<string>) => {
                if (resolveNext) { const f = resolveNext; resolveNext = null; f(r); }
                else queue.push(r);
            };
            return {
                tokens: iterable,
                push: async (t) => { deliver({ value: t, done: false }); await Promise.resolve(); await Promise.resolve(); },
                end: () => deliver({ value: undefined as unknown as string, done: true }),
            };
        }

        function harnessStreaming() {
            const h = makeHarness();
            h.ctl.appendMessage(msg('a1', 'assistant', { content: '' }));
            h.emitted.change.length = 0;
            return h;
        }

        it('pushes every token to the viewport but syncs framework state once per frame', async () => {
            const frames = withFakeFrames();
            const h = harnessStreaming();
            const src = controllable();

            const run = h.ctl.streamTokens('a1', src.tokens);
            await src.push('Hel');
            await src.push('lo');
            await src.push(' world');

            expect(h.drawn('a1')).toBe('Hello world');
            expect(h.emitted.change, 'no framework render before the frame fires').toHaveLength(0);

            frames.flush();
            expect(h.emitted.change).toHaveLength(1);
            expect(h.emitted.change[0]?.[0]?.content).toBe('Hello world');

            src.end();
            await run;
            frames.raf.mockRestore();
        });

        it('flushes what was streamed before completing the message', async () => {
            const frames = withFakeFrames();
            const h = harnessStreaming();
            const src = controllable();

            const run = h.ctl.streamTokens('a1', src.tokens);
            await src.push('final answer');
            src.end();
            await run;

            // No frame fired: completion must not lose the tokens, and the state
            // must be written BEFORE the viewport is told the message is done.
            expect(h.getMessages()[0]?.content).toBe('final answer');
            expect(h.getMessages()[0]?.status).toBe('completed');
            frames.raf.mockRestore();
        });

        it('keeps what was streamed when the stream is stopped mid-flight', async () => {
            const frames = withFakeFrames();
            const h = harnessStreaming();
            const src = controllable();

            const run = h.ctl.streamTokens('a1', src.tokens);
            await src.push('half a repl');
            h.ctl.stopTokenStream();
            await run;

            expect(h.getMessages()[0]?.content).toBe('half a repl');
            // …and the truncated message is finished, not left streaming (see the
            // idle-source test above for why).
            expect(h.getMessages()[0]?.status).toBe('completed');
            frames.raf.mockRestore();
        });

        it('targets the stream\'s message id, not whatever is last', async () => {
            const frames = withFakeFrames();
            const h = harnessStreaming();
            const src = controllable();

            const run = h.ctl.streamTokens('a1', src.tokens);
            await src.push('for a1');
            // A message appended mid-stream flushes first (structural change), so
            // the buffered text can't land on the newcomer.
            h.ctl.appendMessage(msg('u2', 'user', { content: 'interrupting' }));
            src.end();
            await run;

            const msgs = h.getMessages();
            expect(msgs.find((m) => m.id === 'a1')?.content).toBe('for a1');
            expect(msgs.find((m) => m.id === 'u2')?.content).toBe('interrupting');
            frames.raf.mockRestore();
        });
    });
});

// An app can add a message at any time — an advisor who took over, a notice — and a
// reply may still be streaming. The turn's writes follow the message being streamed,
// never "the last one", and never move to another message once theirs has left.
describe('a message appended while a reply streams', () => {
    it("keeps the reply's segments in the reply", () => {
        const h = makeHarness();
        h.ctl.appendMessage(msg('u1', 'user', { content: 'q' }));
        h.ctl.appendMessage(msg('r1', 'assistant', { content: '' }));
        h.host.dispatchEvent(new CustomEvent('aparte-message-start', { detail: { messageId: 'r1' } }));
        h.ctl.addSegment(seg('s1', 'Hello'));
        h.ctl.appendMessage(msg('m2', 'assistant', { author: { name: 'Marie', type: 'human' }, content: 'Hi' }));

        h.ctl.appendToSegment('s1', ' more');
        h.ctl.updateSegment('s1', { status: 'done' } as never);
        h.ctl.addSegment(seg('s2', 'next'));
        h.ctl.updateLastMessage('tail', { append: true });

        const r1 = h.getMessages().find((m) => m.id === 'r1')!;
        expect(r1.segments!.map((s) => (s as { content: string }).content)).toEqual(['Hello more', 'next']);
        expect(r1.content).toBe('tail');
        const m2 = h.getMessages().find((m) => m.id === 'm2')!;
        expect(m2.segments).toBeUndefined();
        expect(m2.content).toBe('Hi');
        expect(h.getMessages().map((m) => m.id)).toEqual(['u1', 'r1', 'm2']);
    });

    it('drops a write for a streaming message that left the list, never moving it to the last', () => {
        const h = makeHarness();
        h.ctl.appendMessage(msg('r1', 'assistant', { content: '' }));
        h.host.dispatchEvent(new CustomEvent('aparte-message-start', { detail: { messageId: 'r1' } }));
        h.ctl.addSegment(seg('s1', 'A'));

        // Another conversation is put in place while the old stream still writes.
        h.binding.setMessages([msg('x', 'assistant', { content: 'other', segments: [seg('s1', 'B')] })]);
        h.ctl.appendToSegment('s1', 'LEAK');
        h.ctl.updateSegment('s1', { content: 'LEAK' } as never);
        h.ctl.removeSegment('s1');
        h.ctl.addSegment(seg('s9', 'LEAK'));
        h.ctl.updateLastMessage('LEAK', { append: true });

        const x = h.getMessages()[0]!;
        expect(x.content).toBe('other');
        expect(x.segments).toEqual([seg('s1', 'B')]);
    });
});

// What the app writes outside a turn has to be saved: the host says so, once per write,
// for a controller (or the app) to act on. Not for the AI's empty shell, not during a turn
// — the turn's end saves everything then.
describe('aparte-transcript-change on the host', () => {
    it('says once for each write outside a turn, and nothing during one', () => {
        const h = makeHarness();
        const changes: unknown[] = [];
        h.host.addEventListener('aparte-transcript-change', (e) => changes.push((e as CustomEvent).detail));

        h.ctl.appendMessage(msg('h1', 'assistant', { author: { name: 'Marie', type: 'human' }, content: 'Hi' }));
        h.ctl.updateMessage('h1', { note: 'Read by Marie' });
        expect(changes).toMatchObject([{ messageId: 'h1', change: 'append' }, { messageId: 'h1', change: 'update' }]);

        h.ctl.appendMessage(msg('r1', 'assistant', { content: '' }));
        h.host.dispatchEvent(new CustomEvent('aparte-message-start', { detail: { messageId: 'r1' } }));
        h.ctl.appendMessage(msg('h2', 'assistant', { author: { name: 'Marie', type: 'human' }, content: 'More' }));
        expect(changes).toHaveLength(2);
    });
});
