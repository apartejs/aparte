/**
 * The network fails in the words of whatever runs the request. A browser's `fetch` rejects a
 * `TypeError` that speaks of the network; `expo/fetch`, on a phone, rejects a plain `Error`, before
 * the answer or in the middle of it. The person reads that the connection is down in both.
 */
import { describe, it, expect } from 'vitest';
import { AparteError, AparteErrorCode } from '@aparte/core/logic';
import type { AparteStreamRunOptions } from '@aparte/core';
import { createN8nRunner, loadN8nHistory } from '../index.js';

type Given = (url: string, init: { signal?: AbortSignal }) => Promise<Response>;

/** What the turn threw, as the chat reads it. */
async function failure(fetch: Given, signal = new AbortController().signal): Promise<{ thrown: unknown; code: string }> {
    const run = createN8nRunner({ webhookUrl: 'https://n8n.example.com/webhook/abc/chat', fetch: fetch as never })({
        messageId: 'm1', providerId: 'n8n',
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
            controller.enqueue(new TextEncoder().encode('{"type":"begin","metadata":{"nodeId":"a","nodeName":"a","itemIndex":0,"runIndex":0}}\n'));
        },
    }), { headers: { 'content-type': 'application/json; charset=utf-8' } });
};

describe('an n8n turn whose network is lost', () => {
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
        for (const error of [slow, refused]) expect((await failure(async () => { throw error; })).thrown).toBe(error);
        for (const error of [slow, refused, bug]) expect((await failure(cut(error))).thrown).toBe(error);
    });

    it('keeps the words it was given, and leaves an app its own error', async () => {
        const lost = new Error('fetch failed: Could not connect to the server.');
        expect((await failure(async () => { throw lost; })).thrown).toMatchObject({ message: lost.message, originalError: lost });
        const own = new AparteError('Our server is down for the night.', AparteErrorCode.NET_ERROR);
        expect((await failure(async () => { throw own; })).thrown).toBe(own);
    });

    it('says it for the history too', async () => {
        const fetch = async (): Promise<never> => { throw new Error('fetch failed: Could not connect to the server.'); };
        await expect(loadN8nHistory({ webhookUrl: 'https://n8n.example.com/webhook/abc/chat', sessionId: 's', fetch }))
            .rejects.toMatchObject({ code: AparteErrorCode.NET_ERROR, message: 'fetch failed: Could not connect to the server.' });
        for (const error of [new TypeError('network error'), new Error('The network connection was lost.')]) {
            await expect(loadN8nHistory({ webhookUrl: 'https://n8n.example.com/webhook/abc/chat', sessionId: 's', fetch: cut(error) as never }))
                .rejects.toMatchObject({ code: AparteErrorCode.NET_ERROR, message: error.message });
        }
        const read = async (): Promise<Response> => { const response = new Response('{}'); await response.text(); return response; };
        await expect(loadN8nHistory({ webhookUrl: 'https://n8n.example.com/webhook/abc/chat', sessionId: 's', fetch: read as never }))
            .rejects.toMatchObject({ code: AparteErrorCode.PROVIDER_MISCONFIGURED });
    });

    it('is no failure when the person stopped it, whatever the phone says of it', async () => {
        const signal = AbortSignal.abort();
        const said = new Error('fetch failed: The operation was aborted.');
        for (const fetch of [async (): Promise<never> => { throw said; }, cut(said)]) {
            await expect(failure(fetch, signal)).rejects.toThrow('the turn did not fail');
            await expect(loadN8nHistory({ webhookUrl: 'https://n8n.example.com/webhook/abc/chat', sessionId: 's', fetch: fetch as never, signal })).rejects.toBe(said);
        }
    });
});
