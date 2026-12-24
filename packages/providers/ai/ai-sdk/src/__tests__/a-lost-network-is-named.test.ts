/**
 * A network that is down, as the real AI SDK reports it. The SDK hands a failed request over as an
 * `error` part: a browser's `TypeError` as it is, a phone's plain `Error` as it is, and Node's as its
 * own `APICallError`, with an address and no status. A reply cut in the middle is thrown by the stream.
 */
import { describe, it, expect } from 'vitest';
import { streamText } from 'ai';
import { createAnthropic } from '@ai-sdk/anthropic';
import type { AparteStreamEvent } from '@aparte/core';
import { fullStreamToAparteEvents } from '../index.js';

type Given = () => Promise<Response>;

/** The last event of a turn whose request `fetch` answers. */
async function lastEvent(fetch: Given): Promise<AparteStreamEvent | undefined> {
    const model = createAnthropic({ apiKey: 'k', fetch })('claude-haiku-5-5');
    const { fullStream } = streamText({ model: model as never, prompt: 'hi', maxRetries: 0, onError: () => undefined });
    return last(fullStream as never);
}
async function last(parts: Parameters<typeof fullStreamToAparteEvents>[0]): Promise<AparteStreamEvent | undefined> {
    const reader = fullStreamToAparteEvents(parts).getReader();
    let seen: AparteStreamEvent | undefined;
    for (;;) {
        const { done, value } = await reader.read();
        if (done) return seen;
        seen = value;
    }
}

const cut = (error: unknown): Given => async () => {
    let begun = false;
    return new Response(new ReadableStream<Uint8Array>({
        pull(controller) {
            if (begun) { controller.error(error); return; }
            begun = true;
            controller.enqueue(new TextEncoder().encode('event: message_start\ndata: {"type":"message_start","message":{"id":"m","model":"x","usage":{"input_tokens":1,"output_tokens":1}}}\n\n'));
        },
    }), { headers: { 'content-type': 'text/event-stream' } });
};

describe('a turn of the AI SDK whose network is lost', () => {
    it.each([
        ['a browser', async () => { throw new TypeError('Failed to fetch'); }],
        ['Safari', async () => { throw new TypeError('Load failed'); }],
        ['Node, when the SDK is told not to try again', async () => { throw Object.assign(new TypeError('fetch failed'), { cause: new Error('connect ECONNREFUSED') }); }],
        ['a phone', async () => { throw new Error('fetch failed: Could not connect to the server.'); }],
        ['Chrome, in the middle of the reply', cut(new TypeError('network error'))],
        ['Firefox, in the middle of the reply', cut(new TypeError('Error in input stream'))],
        ['an iPhone, in the middle of the reply', cut(new Error('The network connection was lost.'))],
        ['an iPhone with no network left', cut(new Error('The Internet connection appears to be offline.'))],
        ['Android, in the middle of the reply', cut(new Error('Software caused connection abort'))],
        ['Android, on a socket the server closed', cut(new Error('unexpected end of stream on https://api.vendor.test/...'))],
    ] as [string, Given][])('%s', async (_where, fetch) => {
        expect(await lastEvent(fetch)).toMatchObject({ type: 'error', code: 'NET_ERROR' });
    });

    it('is left as it is once the SDK gave up trying again: the chat would start those tries over', async () => {
        const call = Object.assign(new Error('Cannot connect to API: connect ECONNREFUSED'), { name: 'AI_APICallError', url: 'https://vendor.test/messages' });
        const gaveUp = Object.assign(new Error('Failed after 3 attempts.'), { name: 'AI_RetryError', lastError: call });
        expect(await last((async function* () { yield { type: 'error', error: gaveUp }; })())).toEqual({ type: 'error', message: 'Failed after 3 attempts.' });
    });

    it('is not a vendor that answered, a timeout, a bug, or an error of the SDK', async () => {
        const unnamed = [
            async () => new Response('{"type":"error","error":{"type":"authentication_error","message":"invalid x-api-key"}}', { status: 401, headers: { 'content-type': 'application/json' } }),
            async () => { throw Object.assign(new Error('signal timed out'), { name: 'TimeoutError' }); },
            async () => { throw new TypeError("Cannot read properties of undefined (reading 'token')"); },
            async () => { throw new Error('No key was found for this account.'); },
            cut(new Error('Blocked by our guardrail.')),
            cut(new RangeError('Invalid array length')),
            cut(Object.assign(new Error('No output generated.'), { name: 'AI_NoOutputGeneratedError' })),
        ] as Given[];
        for (const fetch of unnamed) {
            const event = await lastEvent(fetch);
            expect(event).toMatchObject({ type: 'error' });
            expect(event).not.toHaveProperty('code');
        }
    });
});
