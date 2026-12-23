import { describe, it, expect, vi } from 'vitest';
import { turnHarness } from '../../__tests__/turn-harness.js';
import { AparteConfig } from '../../config/index.js';
import type { AparteTool } from '../../types/tools.js';

/**
 * When the loop decides to stop, it must stop — including for the tool calls
 * the model already emitted in the same turn.
 *
 * The loop set `continueLoop = false` and then `break`, but that `break`
 * left the `switch`, not the SSE `while`. So a turn the human explicitly
 * rejected went on to execute every remaining tool call: side effects ran
 * *after* a refusal, and their results were appended to a history whose loop
 * was already stopped.
 */
const tool = (name: string, extra: Partial<AparteTool> = {}): AparteTool => ({
    name, description: name, inputSchema: { type: 'object', properties: {} }, ...extra,
});

function harness(handlers: Record<string, () => void>, tools: AparteTool[], events: unknown[]) {
    const cfg = new AparteConfig();
    cfg.registerAIProvider({
        id: 'mock', getMetadata: () => ({ id: 'mock', name: 'M' }),
        getModels: () => [{ id: 'm', name: 'M' }], chat: async () => '',
    } as never);
    cfg.setModelConfig({ defaultProvider: 'mock', defaultModel: 'm' });
    cfg.setKeyProvider(() => 'k');
    for (const t of tools) {
        cfg.registerTool(t, (async () => { handlers[t.name]?.(); return 'ok'; }) as never);
    }
    let served = false;
    const turns = { count: 0 };
    cfg.setTransport({
        chat: () => new ReadableStream({
            start(controller) {
                turns.count++;
                // Only the first turn streams tool calls; a follow-up turn (if the
                // loop wrongly continues) just completes, so the test cannot hang.
                if (!served) { served = true; for (const e of events) controller.enqueue(e); }
                controller.enqueue({ type: 'done' });
                controller.close();
            },
        }),
    } as never);

    const el = document.createElement('div');
    for (const m of ['updateMessage', 'addSegment', 'updateSegment', 'typeName', 'setUsage', 'updateLastMessage', 'appendMessage']) {
        (el as unknown as Record<string, unknown>)[m] = () => {};
    }
    return { cfg, el, turns };
}

async function send(cfg: AparteConfig, el: HTMLElement, options: Parameters<typeof turnHarness>[0] = {}) {
    const transport = cfg.getTransport();
    const h = turnHarness({ ...options, config: cfg, target: el });
    cfg.setTransport(transport);
    try {
        await h.send('hi');
    } finally {
        h.dispose();
    }
}

describe('AparteClient — a turn that stops, stops', () => {
    it('does not run the remaining tool calls after the human rejects one', async () => {
        const alpha = vi.fn();
        const beta = vi.fn();
        const { cfg, el } = harness(
            { alpha, beta },
            [tool('alpha', { needsApproval: true }), tool('beta')],
            [
                { type: 'tool_use', id: 'c1', name: 'alpha', input: {} },
                { type: 'tool_use', id: 'c2', name: 'beta', input: {} },
            ],
        );

        await send(cfg, el, { approvalResolver: async () => ({ approved: false }) });

        expect(alpha, 'a rejected tool must not run').not.toHaveBeenCalled();
        expect(beta, 'the turn was stopped by a refusal — later tool calls must not run').not.toHaveBeenCalled();
    });

    it('hands the model a turn to answer a refusal in', async () => {
        // The other half of a refusal, and the half that did not exist: the turn ended,
        // so the "rejected by the user" `tool` message the loop had just appended was
        // never sent to anybody. Telling the assistant what you actually wanted meant retyping
        // it as a new message, which it then read out of order.
        const alpha = vi.fn();
        const { cfg, el, turns } = harness(
            { alpha },
            [tool('alpha', { needsApproval: true })],
            [{ type: 'tool_use', id: 'c1', name: 'alpha', input: {} }],
        );

        await send(cfg, el, { approvalResolver: async () => ({ approved: false }) });

        expect(alpha, 'the refused tool still must not run').not.toHaveBeenCalled();
        expect(turns.count, 'the model is asked again, so it can answer the refusal').toBe(2);
    });

    it('still runs every tool of a turn nobody stopped', async () => {
        const alpha = vi.fn();
        const beta = vi.fn();
        const { cfg, el } = harness(
            { alpha, beta },
            [tool('alpha'), tool('beta')],
            [
                { type: 'tool_use', id: 'c1', name: 'alpha', input: {} },
                { type: 'tool_use', id: 'c2', name: 'beta', input: {} },
            ],
        );

        await send(cfg, el);

        expect(alpha).toHaveBeenCalled();
        expect(beta).toHaveBeenCalled();
    });
});
