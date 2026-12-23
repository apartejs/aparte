import { describe, it, expect, vi } from 'vitest';
import { turnHarness } from '../../__tests__/turn-harness.js';
import { AparteConfig } from '../../config/index.js';

/**
 * Pressing Stop is a deliberate user action, not a failure.
 *
 * The regression this guards: the loop parks on `await reader.read()`, and the
 * abort check sat BEFORE that await — so an abort arriving while parked (the
 * only case that matters, since that is when the user is watching text stream)
 * was never re-evaluated. The provider's catch turned the AbortError into an
 * `{type:'error'}` event, the error branch threw, and the lifecycle handler
 * replaced `segments` wholesale — erasing the answer the user was reading and
 * blaming a fault that never happened.
 */

/** A target element that records what the client asks it to render. */
function makeRecorder(): { el: HTMLElement; calls: { m: string; args: unknown[] }[] } {
    const el = document.createElement('div');
    const calls: { m: string; args: unknown[] }[] = [];
    for (const m of ['updateMessage', 'addSegment', 'updateSegment', 'typeName', 'setUsage', 'updateLastMessage', 'appendMessage']) {
        (el as unknown as Record<string, unknown>)[m] = (...args: unknown[]) => { calls.push({ m, args }); };
    }
    return { el, calls };
}

/**
 * A transport that streams one text delta, then waits to be released before
 * emitting whatever the provider would emit once the fetch is aborted.
 */
function makeConfig(afterAbort: () => Promise<unknown[]>, gate: Promise<void>): AparteConfig {
    const cfg = new AparteConfig();
    cfg.registerAIProvider({
        id: 'mock', getMetadata: () => ({ id: 'mock', name: 'M' }),
        getModels: () => [{ id: 'm', name: 'M' }], chat: async () => '',
    } as never);
    cfg.setModelConfig({ defaultProvider: 'mock', defaultModel: 'm' });
    cfg.setKeyProvider(() => 'k');
    cfg.setTransport({
        chat: () => new ReadableStream({
            async start(controller) {
                controller.enqueue({ type: 'text', delta: 'Partial answer so far' });
                await gate;
                for (const e of await afterAbort()) controller.enqueue(e);
                controller.close();
            },
        }),
    } as never);
    return cfg;
}

/** A chat's client on `el`; `cfg` keeps the transport it was built with. */
function open(cfg: AparteConfig, el: HTMLElement) {
    const transport = cfg.getTransport();
    const h = turnHarness({ config: cfg, target: el });
    cfg.setTransport(transport);
    return h;
}

async function runAbortedTurn(afterAbort: () => Promise<unknown[]>) {
    let release: () => void = () => {};
    const gate = new Promise<void>(r => { release = r; });
    const cfg = makeConfig(afterAbort, gate);
    const rec = makeRecorder();
    const events: string[] = [];
    for (const n of ['aparte-message-aborted', 'aparte-message-error', 'aparte-message-done']) {
        rec.el.addEventListener(n, () => events.push(n));
    }

    const h = open(cfg, rec.el);
    const turn = h.send('hi');

    // Wait for the delta to have RENDERED, not for 20ms — a duration is a hope,
    // a condition is a fact.
    await vi.waitFor(() => expect(rec.calls.some(c => c.m === 'addSegment')).toBe(true));
    h.client.abort();                             // the user presses Stop
    release();
    await turn;
    h.dispose();

    return { calls: rec.calls, events };
}

describe('AparteClient — pressing Stop mid-stream', () => {
    // openai-compat turns the AbortError into an `error` event; ai-sdk stays quiet.
    // Both shapes must leave the user's partial answer on screen.
    for (const [name, afterAbort] of [
        ['when the provider reports the abort as an error event', async () => [{ type: 'error', message: 'The user aborted a request.' }]],
        ['when the provider ends quietly', async () => []],
    ] as const) {
        it(`keeps the streamed answer ${name}`, async () => {
            const { calls } = await runAbortedTurn(afterAbort);

            const rendered = calls.find(c => c.m === 'addSegment');
            expect(rendered, 'the partial answer should have been rendered').toBeDefined();

            const wiped = calls.find(c =>
                c.m === 'updateMessage'
                && (c.args[1] as { segments?: unknown[] } | undefined)?.segments !== undefined,
            );
            expect(
                wiped,
                `aborting replaced the message segments — the streamed answer was erased: ${JSON.stringify(wiped?.args)}`,
            ).toBeUndefined();
        });

        it(`reports an abort, not a failure, ${name}`, async () => {
            const { events } = await runAbortedTurn(afterAbort);
            expect(events).toContain('aparte-message-aborted');
            expect(events).not.toContain('aparte-message-error');
        });
    }
});

describe('AparteClient — Stop during the pre-flight window', () => {
    /**
     * Between accepting a send and opening the stream, the client resolves auth
     * and reads attachments. No stream controller exists yet, so `abort()`
     * has nothing to cancel and the flag is the only trace of the user's intent.
     * The turn used to clear that flag unconditionally, so a Stop pressed
     * while a large file was being read was simply forgotten and the request went
     * out anyway.
     */
    it('does not open a stream for a turn the user already stopped', async () => {
        const chat = vi.fn(() => new ReadableStream({ start(c) { c.close(); } }));
        const cfg = new AparteConfig();
        cfg.registerAIProvider({
            id: 'mock', getMetadata: () => ({ id: 'mock', name: 'M' }),
            getModels: () => [{ id: 'm', name: 'M' }], chat: async () => '',
        } as never);
        cfg.setModelConfig({ defaultProvider: 'mock', defaultModel: 'm' });
        cfg.setKeyProvider(() => 'k');
        cfg.setTransport({ chat } as never);

        const rec = makeRecorder();
        const events: string[] = [];
        rec.el.addEventListener('aparte-message-aborted', () => events.push('aborted'));
        rec.el.addEventListener('aparte-message-start', () => events.push('start'));

        const h = open(cfg, rec.el);
        const turn = h.send('hi');
        h.client.abort();  // the user stopped while auth / FileReader was still running
        await turn;
        h.dispose();

        expect(chat, 'the request went out despite the user stopping').not.toHaveBeenCalled();
        expect(events).toEqual(['aborted']);
    });
});


describe('AparteClient — Stop before the first event arrives', () => {
    /**
     * The third abort path, found by the browser suite after the other two were
     * closed. When the user stops while the request is still in flight, the fetch
     * rejection escapes `transportCall` as an EXCEPTION — it never enters the event
     * stream, so neither the guard around `reader.read()` nor the one on the
     * `error` event can see it, and the turn was rendered as a failure.
     */
    it('renders no error bubble when the transport rejects because we aborted', async () => {
        let rejectNow: (e: Error) => void = () => {};
        const inFlight = new Promise<never>((_, rej) => {
            rejectNow = (e) => rej(e);
        });

        const cfg = new AparteConfig();
        cfg.registerAIProvider({
            id: 'mock', getMetadata: () => ({ id: 'mock', name: 'M' }),
            getModels: () => [{ id: 'm', name: 'M' }], chat: async () => '',
        } as never);
        cfg.setModelConfig({ defaultProvider: 'mock', defaultModel: 'm' });
        cfg.setKeyProvider(() => 'k');
        cfg.setTransport({ chat: () => inFlight } as never);

        const rec = makeRecorder();
        const events: string[] = [];
        for (const n of ['aparte-message-aborted', 'aparte-message-error']) {
            rec.el.addEventListener(n, () => events.push(n));
        }

        const h = open(cfg, rec.el);
        const turn = h.send('hi');

        // The turn has started once the streaming status was written; that is the
        // observable moment, and it is what the abort has to land after.
        await vi.waitFor(() => expect(rec.calls.some((c) => (c.args[1] as { status?: string } | undefined)?.status === 'streaming')).toBe(true));
        h.client.abort();
        rejectNow(Object.assign(new Error('The user aborted a request.'), { name: 'AbortError' }));
        await turn;
        h.dispose();

        const errorSegment = rec.calls.find(c =>
            c.m === 'updateMessage'
            && (c.args[1] as { status?: string } | undefined)?.status === 'error',
        );
        expect(errorSegment, 'a deliberate stop was rendered as a failure').toBeUndefined();
        expect(events).toEqual(['aparte-message-aborted']);
    });

    it('still reports a genuine transport failure as an error', async () => {
        const cfg = new AparteConfig();
        cfg.registerAIProvider({
            id: 'mock', getMetadata: () => ({ id: 'mock', name: 'M' }),
            getModels: () => [{ id: 'm', name: 'M' }], chat: async () => '',
        } as never);
        cfg.setModelConfig({ defaultProvider: 'mock', defaultModel: 'm' });
        cfg.setKeyProvider(() => 'k');
        cfg.setTransport({ chat: () => Promise.reject(new Error('socket hang up')) } as never);

        const rec = makeRecorder();
        const events: string[] = [];
        for (const n of ['aparte-message-aborted', 'aparte-message-error']) {
            rec.el.addEventListener(n, () => events.push(n));
        }

        const h = open(cfg, rec.el);
        await h.send('hi');
        h.dispose();

        expect(events).toEqual(['aparte-message-error']);
    });
});

describe('nothing keeps generating after the page stops caring', () => {
    const harness = () => {
        const cfg = new AparteConfig();
        cfg.registerAIProvider({
            id: 'mock', getMetadata: () => ({ id: 'mock', name: 'M' }),
            getModels: () => [{ id: 'm', name: 'M' }], chat: async () => '',
        } as never);
        cfg.setModelConfig({ defaultProvider: 'mock', defaultModel: 'm' });
        cfg.setKeyProvider(() => 'k');
        const signals: AbortSignal[] = [];
        cfg.setTransport({
            chat: (_p: unknown, _r: unknown, _a: unknown, ctx: { signal?: AbortSignal }) => {
                if (ctx?.signal) signals.push(ctx.signal);
                // Never resolves on its own: the only way out is an abort.
                return new Promise<never>(() => {});
            },
        } as never);
        const el = document.createElement('div');
        for (const m of ['updateMessage', 'addSegment', 'updateSegment', 'setUsage', 'updateLastMessage', 'appendMessage']) {
            (el as unknown as Record<string, unknown>)[m] = () => {};
        }
        (el as unknown as Record<string, unknown>).getMessages = () => [];
        return { cfg, el, signals };
    };

    it('stop() aborts the stream in flight, not just the listeners', async () => {
        const { cfg, el, signals } = harness();
        const h = open(cfg, el);
        h.fire('aparte-send', { content: 'go' });
        await new Promise((r) => setTimeout(r, 0));
        expect(signals.length, 'the transport was never called').toBe(1);

        // Both wrappers call stop() on teardown. It used to only remove listeners,
        // so unmounting mid-stream left the vendor request generating and billing.
        h.client.stop();
        expect(signals[0]!.aborted, 'the stream survived the teardown').toBe(true);
        h.dispose();
    });

    it('a second turn cuts the first, so the abandoned one cannot keep billing', async () => {
        const { cfg, el, signals } = harness();
        const h = open(cfg, el);
        h.fire('aparte-send', { content: 'first' });
        await new Promise((r) => setTimeout(r, 0));
        h.fire('aparte-send', { content: 'second' });
        await new Promise((r) => setTimeout(r, 0));

        expect(signals.length, 'two turns should have reached the transport').toBe(2);
        expect(signals[0]!.aborted, 'the first turn was left unabortable').toBe(true);
        expect(signals[1]!.aborted, 'the second turn must still be live').toBe(false);
        h.dispose();
    });
});

/**
 * A Stop that lands BEFORE the stream starts — while auth or an attachment is still
 * being read — took the one abort path that finished nothing: the pending shell stayed
 * a streaming message in the viewport's model, and everything read-only that hangs off
 * that (branch arrows, retry, edit) stayed disabled for the life of the page.
 */
describe('AparteClient — pressing Stop before the stream starts', () => {
    it('still finishes the message, like the two later abort paths', async () => {
        const cfg = makeConfig(async () => [], Promise.resolve());
        const rec = makeRecorder();
        const events: string[] = [];
        rec.el.addEventListener('aparte-message-aborted', () => events.push('aborted'));
        const h = open(cfg, rec.el);
        const turn = h.send('hi');
        h.client.abort();                         // Stop, before a single event
        await turn;
        h.dispose();

        expect(events).toEqual(['aborted']);
        const completed = rec.calls.find((c) => c.m === 'updateMessage' && (c.args[1] as { status?: string })?.status === 'completed');
        expect(completed, 'the pending shell must reach a terminal status').toBeTruthy();
        expect(rec.calls.some((c) => c.m === 'addSegment'), 'and nothing streamed').toBe(false);
    });
});
