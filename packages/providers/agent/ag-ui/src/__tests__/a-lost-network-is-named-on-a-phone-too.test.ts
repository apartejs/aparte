/**
 * The network fails in the words of whatever runs the request. A browser's `fetch` rejects a
 * `TypeError` that speaks of the network; `expo/fetch`, on a phone, rejects a plain `Error`, before
 * the answer or in the middle of it. The person reads that the connection is down in both.
 */
import { describe, it, expect } from 'vitest';
import { AparteError, AparteErrorCode } from '@aparte/core/logic';
import type { AparteStreamRunOptions } from '@aparte/core';
import { createAgUiRunner } from '../index.js';

type Given = (url: string, init: { signal?: AbortSignal }) => Promise<Response>;

/** What the turn threw, as the chat reads it. */
async function failure(fetch: Given, signal = new AbortController().signal): Promise<{ thrown: unknown; code: string }> {
    const run = createAgUiRunner({ endpoint: '/agui', fetch: fetch as never })({
        messageId: 'm1', providerId: 'agent',
        baseRequest: { messages: [{ role: 'user', content: 'hi' }], modelId: 'x', stream: true },
        transportCall: async () => { throw new Error('never called'); },
        toolLookup: () => undefined, emitter: () => undefined, signal,
    } as unknown as AparteStreamRunOptions);
    const thrown = await run.then(() => { throw new Error('the turn did not fail'); }, (error: unknown) => error);
    return { thrown, code: AparteError.from(thrown).code };
}

/** An answer that begins, then is cut. */
const cut = (error: unknown): Given => async () => {
    let begun = false;
    return new Response(new ReadableStream<Uint8Array>({
        pull(controller) {
            if (begun) { controller.error(error); return; }
            begun = true;
            controller.enqueue(new TextEncoder().encode('data: {"type":"RUN_STARTED","threadId":"t","runId":"r"}\n\n'));
        },
    }), { headers: { 'content-type': 'text/event-stream' } });
};

describe('an AG-UI turn whose network is lost', () => {
    it.each([
        ['a browser, before the answer', async () => { throw new TypeError('Failed to fetch'); }],
        ['a phone, before the answer', async () => { throw new Error('fetch failed: Could not connect to the server.'); }],
        ['Chrome, in the middle of it', cut(new TypeError('network error'))],
        ['Firefox, in the middle of it', cut(new TypeError('Error in input stream'))],
        ['Node, in the middle of it', cut(new TypeError('terminated'))],
        ['a phone, in the middle of it', cut(new Error('The network connection was lost.'))],
    ] as [string, Given][])('%s', async (_where, fetch) => {
        expect((await failure(fetch)).code).toBe(AparteErrorCode.NET_ERROR);
    });

    it('keeps what a rejection says about itself', async () => {
        const slow = Object.assign(new Error('signal timed out'), { name: 'TimeoutError' });
        const refused = Object.assign(new Error('not signed in'), { status: 401 });
        const bug = new TypeError("Cannot read properties of undefined (reading 'token')");
        for (const error of [slow, refused, bug]) {
            expect((await failure(async () => { throw error; })).thrown).toBe(error);
            expect((await failure(cut(error))).thrown).toBe(error);
        }
    });

    it('hands a stop on as it is, whatever the phone says of it', async () => {
        const stopped = AbortSignal.abort();
        const said = new Error('fetch failed: The operation was aborted.');
        expect((await failure(async () => { throw said; }, stopped)).thrown).toBe(said);
        expect((await failure(cut(said), stopped)).thrown).toBe(said);
    });
});
