/**
 * A socket closed mid-answer is a cut.
 *
 * The adapter ended every stream with `done`, the vendor's `[DONE]` or not: a connection that
 * dropped halfway through an answer read as an answer that ended — directly in the page, and
 * behind `createAparteChatHandler`, which relays what this adapter reads. A close with neither
 * `[DONE]` nor a `finish_reason` is a cut now, reported as a network error; a close after a
 * `finish_reason` still ends the reply. A read that fails is the network too, not an unknown
 * error.
 */
import { describe, it, expect } from 'vitest';
import type { AparteStreamEvent } from '@aparte/core';
import { parseOpenAICompatStream } from '../index';

function body(lines: string[], fail?: Error): ReadableStream<Uint8Array> {
    const text = lines.map((l) => `${l}\n`).join('');
    return new ReadableStream({
        start(c) {
            c.enqueue(new TextEncoder().encode(text));
            if (fail) c.error(fail);
            else c.close();
        },
    });
}

async function collect(stream: ReadableStream<AparteStreamEvent>): Promise<AparteStreamEvent[]> {
    const out: AparteStreamEvent[] = [];
    const reader = stream.getReader();
    for (;;) { const { done, value } = await reader.read(); if (done) break; out.push(value); }
    return out;
}

const delta = 'data: {"choices":[{"delta":{"content":"Half an"},"finish_reason":null}]}';

describe('a stream that ends without [DONE]', () => {
    it('is a cut when no finish_reason came either', async () => {
        const events = await collect(parseOpenAICompatStream(body([delta])));
        expect(events.at(-1)).toMatchObject({ type: 'error', code: 'NET_ERROR' });
        expect(events.some((e) => e.type === 'done')).toBe(false);
    });

    it('ends the reply when a finish_reason came', async () => {
        const events = await collect(parseOpenAICompatStream(body([delta, 'data: {"choices":[{"delta":{},"finish_reason":"stop"}]}'])));
        expect(events.at(-1)).toMatchObject({ type: 'done', finishReason: 'stop' });
    });

    it('ends the reply on [DONE], as before', async () => {
        const events = await collect(parseOpenAICompatStream(body([delta, 'data: [DONE]'])));
        expect(events.at(-1)).toMatchObject({ type: 'done' });
    });
});

describe('a read that fails', () => {
    it('is a network error', async () => {
        const events = await collect(parseOpenAICompatStream(body([delta], new TypeError('network error'))));
        expect(events.at(-1)).toMatchObject({ type: 'error', code: 'NET_ERROR' });
    });
});
