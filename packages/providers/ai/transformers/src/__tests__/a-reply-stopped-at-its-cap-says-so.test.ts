/**
 * A reply the model was stopped at its token cap says so.
 *
 * A built-in runner gives the pipeline a ceiling (`max_new_tokens`: the request's `maxTokens`,
 * else 8192) and the reply ended there without a word: the bubble showed a cut answer as a
 * finished one, where the same cut from a server API carries the cut-off note. The runner
 * counts the tokens its streamer is handed; a reply that reached the ceiling without ending
 * on a special token (the model's end of turn) closes with `finishReason: 'length'`, and the
 * host carries it to the page.
 */
import { describe, it, expect, vi } from 'vitest';
import { createRunner as createTextRunner } from '../runners/text-generation.js';
import { createWorkerHost } from '../worker-host.js';
import type { CreateRunner, RunnerContext } from '../runners/types.js';
import type { AparteStreamEvent } from '@aparte/core';

const EOS = 0n;

/** A pipe that streams `tokens` through the streamer it is given, as Transformers.js does. */
function fakeTransformers(tokens: bigint[]) {
    class TextStreamer {
        token?: (tokens: bigint[]) => void;
        text?: (text: string) => void;
        constructor(_tokenizer: unknown, options: { callback_function?: (t: string) => void; token_callback_function?: (t: bigint[]) => void }) {
            this.token = options.token_callback_function;
            this.text = options.callback_function;
        }
    }
    class InterruptableStoppingCriteria { interrupt() {} }
    class MaxLengthCriteria { constructor(public maxLength: number) {} }
    const pipe = Object.assign(
        async (_messages: unknown, opts: { streamer: TextStreamer }) => {
            for (const token of tokens) {
                opts.streamer.token?.([token]);
                if (token !== EOS) opts.streamer.text?.('w ');
            }
            return [];
        },
        { tokenizer: { all_special_ids: [Number(EOS)] }, model: { config: {} } },
    );
    return { pipeline: vi.fn(async () => pipe), TextStreamer, InterruptableStoppingCriteria, MaxLengthCriteria, env: {} } as never;
}

async function generate(tokens: bigint[], maxTokens: number): Promise<AparteStreamEvent[]> {
    const ctx: RunnerContext = { transformers: fakeTransformers(tokens), modelId: 'm1', progress: vi.fn(), warn: vi.fn() };
    const runner = await createTextRunner(ctx);
    const events: AparteStreamEvent[] = [];
    await runner.generate({ messages: [{ role: 'user', content: 'hi' }], options: { maxTokens, temperature: 0 }, emit: (e) => { events.push(e); }, signal: new AbortController().signal });
    return events;
}

describe('the text-generation runner', () => {
    it('closes with finishReason length when the reply reached its ceiling', async () => {
        const events = await generate([5n, 6n, 7n], 3);
        expect(events.at(-1)).toEqual({ type: 'done', finishReason: 'length' });
    });

    it('says nothing when the model ended its turn, even on the last token allowed', async () => {
        expect((await generate([5n, 6n, EOS], 3)).some((e) => e.type === 'done')).toBe(false);
        expect((await generate([5n, EOS], 64)).some((e) => e.type === 'done')).toBe(false);
    });
});

describe('the worker host', () => {
    it('carries the finish reason on gen-done', async () => {
        const createRunner: CreateRunner = async () => ({
            async generate({ emit }) { emit({ type: 'text', delta: 'w' }); emit({ type: 'done', finishReason: 'length' }); },
        });
        const posted: unknown[] = [];
        const host = createWorkerHost({ post: (m) => { posted.push(m); }, loadTransformers: vi.fn(async () => ({ env: {} }) as never), importRunner: vi.fn(async () => ({ createRunner })) });
        host.onMessage({ type: 'generate', id: 'g1', modelId: 'm1', messages: [{ role: 'user', content: 'hi' }], options: {} });
        await new Promise((r) => setTimeout(r, 0));
        expect(posted.at(-1)).toEqual({ type: 'gen-done', id: 'g1', finishReason: 'length' });
    });
});
