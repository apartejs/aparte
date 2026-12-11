/**
 * `request.reasoning` handed to the AI SDK call: its portable `reasoning` setting for an effort
 * word, the app's own writing (`providerOptions`) for anything else, and only when the provider's
 * own model list declares the value for that model.
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { MockLanguageModelV4, simulateReadableStream } from 'ai/test';
import type { AparteAIModel, AparteChatRequest, AparteStreamEvent } from '@aparte/core';
import { createAiSdkProvider } from '../index';

afterEach(() => { vi.restoreAllMocks(); });

type V4Chunk = MockLanguageModelV4['doStream'] extends
    (...args: never[]) => PromiseLike<{ stream: ReadableStream<infer C> }> ? C : never;

function mockModel(): MockLanguageModelV4 {
    return new MockLanguageModelV4({
        doStream: async () => ({
            stream: simulateReadableStream<V4Chunk>({
                chunks: [
                    { type: 'stream-start', warnings: [] },
                    { type: 'text-start', id: 't1' },
                    { type: 'text-delta', id: 't1', delta: 'ok' },
                    { type: 'text-end', id: 't1' },
                    {
                        type: 'finish', finishReason: { unified: 'stop', raw: 'stop' },
                        usage: {
                            inputTokens: { total: 1, noCache: 1, cacheRead: undefined, cacheWrite: undefined },
                            outputTokens: { total: 1, text: 1, reasoning: undefined },
                        },
                    },
                ] as unknown as V4Chunk[],
            }),
        }),
    });
}

const MODELS: AparteAIModel[] = [
    { id: 'gpt', name: 'GPT', reasoning: { options: [{ value: 'low' }, { value: 'high' }] } },
    { id: 'claude', name: 'Claude', reasoning: { options: [{ value: 0, label: 'Off' }, { value: 4096, label: 'Think' }] } },
];

/** A provider over a fresh mock model, and a way to run one call on it and read what the model got. */
function bridge(over: Record<string, unknown> = {}) {
    let model = mockModel();
    const provider = createAiSdkProvider({ id: 'v', name: 'V', models: MODELS, languageModel: () => model, ...over });
    return async (request: Partial<AparteChatRequest>) => {
        model = mockModel();
        const stream = await provider.chat!(
            { modelId: 'gpt', messages: [{ role: 'user', content: 'hi' }], stream: true, ...request },
            undefined, { providerId: 'v' },
        ) as unknown as ReadableStream<AparteStreamEvent>;
        const reader = stream.getReader();
        while (!(await reader.read()).done) { /* drain */ }
        return model.doStreamCalls[0]!;
    };
}

const run = (request: Partial<AparteChatRequest>, over: Record<string, unknown> = {}) => bridge(over)(request);

describe('the reasoning level on the AI SDK call', () => {
    it('hands a declared effort word to the SDK\'s own reasoning setting', async () => {
        expect((await run({ reasoning: 'high' })).reasoning).toBe('high');
    });

    it('hands nothing for a level the model does not declare', async () => {
        expect((await run({ reasoning: 'xhigh' })).reasoning).toBeUndefined();
        expect((await run({ modelId: 'unlisted', reasoning: 'high' })).reasoning).toBeUndefined();
    });

    it('writes a token budget the app\'s way, and warns once when the app gave no way', async () => {
        const call = await run({ modelId: 'claude', reasoning: 4096 }, {
            reasoning: (value: unknown) => ({ providerOptions: { anthropic: { thinking: { type: 'enabled', budgetTokens: value } } } }),
        });
        expect(call.providerOptions?.['anthropic']).toEqual({ thinking: { type: 'enabled', budgetTokens: 4096 } });

        const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
        const same = bridge();
        const bare = await same({ modelId: 'claude', reasoning: 4096 });
        expect(bare.reasoning).toBeUndefined();
        expect(bare.providerOptions).toBeUndefined();
        await same({ modelId: 'claude', reasoning: 4096 });
        expect(warn).toHaveBeenCalledTimes(1);
        expect(String(warn.mock.calls[0]![0])).toContain('reasoning');
    });

    it('leaves a word the app\'s writing returns nothing for to the SDK\'s own setting', async () => {
        // The documented writing: a budget the app's way, every word the default way.
        const budgets = { reasoning: (value: unknown) => (typeof value === 'number' ? { providerOptions: { v: { budget: value } } } : undefined) };
        const word = await run({ reasoning: 'high' }, budgets);
        expect(word.reasoning).toBe('high');
        expect(word.providerOptions).toBeUndefined();
        expect((await run({ modelId: 'claude', reasoning: 4096 }, budgets)).providerOptions?.['v']).toEqual({ budget: 4096 });
    });
});
