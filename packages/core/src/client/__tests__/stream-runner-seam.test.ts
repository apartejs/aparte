import { describe, it, expect, vi } from 'vitest';
import { turnHarness } from '../../__tests__/turn-harness.js';
import { AparteConfig } from '../../config/index.js';
import type { AparteStreamRunner } from '../stream-adapter.js';

/**
 * The `streamRunner` seam. Verifies the client delegates its loop to an injected
 * headless runner (a consumer wires @aparte/engine's runStreamAgent) and
 * renders its events through the core adapter, WITHOUT touching the inline loop.
 * The runner↔adapter parity itself is proven in @aparte/engine's stream-parity
 * suite; here we prove the wiring (delegation, option pass-through, transport
 * bridge, prefix segments).
 */

function makeRecorder(): { el: HTMLElement; calls: { m: string; args: unknown[] }[] } {
    const el = document.createElement('div');
    const calls: { m: string; args: unknown[] }[] = [];
    for (const m of ['updateMessage', 'addSegment', 'updateSegment', 'typeName', 'setUsage', 'updateLastMessage', 'appendMessage']) {
        (el as unknown as Record<string, unknown>)[m] = (...args: unknown[]) => { calls.push({ m, args }); };
    }
    return { el, calls };
}

function makeConfig(transportChat: (...a: unknown[]) => unknown): AparteConfig {
    const cfg = new AparteConfig();
    cfg.registerAIProvider({ id: 'mock', getMetadata: () => ({ id: 'mock', name: 'M' }), getModels: () => [{ id: 'm', name: 'M' }], chat: async () => '' } as never);
    cfg.setModelConfig({ defaultProvider: 'mock', defaultModel: 'm' });
    cfg.setKeyProvider(() => 'k');
    cfg.setTransport({ chat: transportChat } as never);
    return cfg;
}

/** One send of "hi" with `runner` (none: the engine's loop). Answers the usage the turn ended with. */
async function runLoop(target: HTMLElement, cfg: AparteConfig, runner?: AparteStreamRunner, detail: Record<string, unknown> = {}): Promise<unknown> {
    let usage: unknown;
    target.addEventListener('aparte-message-done', (e) => { usage = (e as CustomEvent).detail.usage; });
    const transport = cfg.getTransport();
    const h = turnHarness({ config: cfg, target, ...(runner ? { streamRunner: runner } : {}) });
    cfg.setTransport(transport);
    try {
        await h.send('hi', detail);
    } finally {
        h.dispose();
    }
    return usage;
}

describe('AparteClient — streamRunner seam', () => {
    it('delegates the loop to the injected runner and renders its events', async () => {
        const transportChat = vi.fn(async () => '');
        const cfg = makeConfig(transportChat);
        const rec = makeRecorder();

        const runner = vi.fn<AparteStreamRunner>(async (opts) => {
            opts.emitter({ type: 'run-start' });
            opts.emitter({ type: 'turn-start' });
            opts.emitter({ type: 'text-delta', delta: 'Hi' });
            opts.emitter({ type: 'text-flush' });
            opts.emitter({ type: 'run-done', usage: { inputTokens: 2, outputTokens: 1 } });
            return { inputTokens: 2, outputTokens: 1 };
        });

        const usage = await runLoop(rec.el, cfg, runner);

        // Delegated: runner ran; the inline loop never called the transport.
        expect(runner).toHaveBeenCalledOnce();
        expect(transportChat).not.toHaveBeenCalled();

        // Options passed through.
        const opts = runner.mock.calls[0]![0];
        const reply = rec.calls.filter(c => c.m === 'appendMessage').map(c => c.args[0] as { id: string; role: string }).find(m => m.role === 'assistant')!;
        expect(opts.messageId).toBe(reply.id);
        expect(opts.baseRequest.messages[0]).toEqual({ role: 'user', content: 'hi' });
        expect(typeof opts.transportCall).toBe('function');
        expect(typeof opts.toolLookup).toBe('function');
        expect(opts.signal).toBeInstanceOf(AbortSignal);
        expect(typeof opts.idGen).toBe('function');

        // Adapter rendered the events onto the target.
        expect(rec.calls.some(c => c.m === 'updateMessage')).toBe(true);
        expect(rec.calls.some(c => c.m === 'setUsage')).toBe(true);
        expect(usage).toEqual({ inputTokens: 2, outputTokens: 1 });
    });

    it('builds a transportCall that invokes the configured transport and wraps the stream', async () => {
        const stream = new ReadableStream({ start(c) { c.enqueue({ type: 'text', delta: 'x' }); c.close(); } });
        const transportChat = vi.fn(async () => stream);
        const cfg = makeConfig(transportChat);
        const rec = makeRecorder();

        let bridged: unknown;
        const runner: AparteStreamRunner = async (opts) => {
            bridged = await opts.transportCall(opts.baseRequest);
            return undefined;
        };
        await runLoop(rec.el, cfg, runner);

        expect(transportChat).toHaveBeenCalledOnce();
        // ReadableStream was wrapped into an AsyncIterable for the runner.
        expect(typeof (bridged as AsyncIterable<unknown>)[Symbol.asyncIterator]).toBe('function');
    });

    it('injects prefixSegments right after the runner\'s run-start — status first, then the seeded segments', async () => {
        const cfg = makeConfig(vi.fn(async () => ''));
        const rec = makeRecorder();
        const runner: AparteStreamRunner = async (opts) => { opts.emitter({ type: 'run-start' }); opts.emitter({ type: 'run-done' }); return undefined; };
        await runLoop(rec.el, cfg, runner, {
            meta: { prefixSegments: [{ id: 'pre-1', type: 'thinking', content: 'orchestrating', collapsed: true }] },
        });
        const streaming = rec.calls.findIndex(c => c.m === 'updateMessage' && (c.args[1] as { status?: string }).status === 'streaming');
        const prefix = rec.calls.findIndex(c => c.m === 'addSegment' && (c.args[0] as { id: string }).id === 'pre-1');
        expect(prefix).toBeGreaterThan(-1);
        // The order the loop always had: the bubble is streaming before the host's
        // segments land on it. The client used to write the status itself, before the
        // runner, and let `run-start` repeat it — one call the recorded sequence never had.
        expect(streaming).toBeGreaterThan(-1);
        expect(prefix).toBeGreaterThan(streaming);
        expect(rec.calls.filter(c => c.m === 'updateMessage' && (c.args[1] as { status?: string }).status === 'streaming')).toHaveLength(1);
    });

    it('runs the engine\'s loop by default (calls the transport) when no runner is injected', async () => {
        const stream = new ReadableStream({ start(c) { c.enqueue({ type: 'text', delta: 'hello' }); c.enqueue({ type: 'done' }); c.close(); } });
        const transportChat = vi.fn(async () => stream);
        const cfg = makeConfig(transportChat);
        const rec = makeRecorder();
        await runLoop(rec.el, cfg);
        // No runner → the inline loop drives the transport itself.
        expect(transportChat).toHaveBeenCalledOnce();
    });
});
