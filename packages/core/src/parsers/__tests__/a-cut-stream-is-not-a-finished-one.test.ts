/**
 * A cut stream is not a finished one.
 *
 * `parseAparteEventStream` read a connection that dropped as a reply that ended: a clean
 * close without the `done` line got a `done` made up for it, and a read that failed became an
 * error with no code, which the error card showed as an unknown failure. A read that fails is
 * the network now; and a server that announces its stream always ends with `done`
 * (`Aparte-Stream-End: done`) has a close without it read as a cut. A server that announces
 * nothing is read as before.
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { parseAparteEventStream } from '../aparte-event-stream.js';
import { AparteBackendTransport } from '../../transport/backend-transport.js';
import { APARTE_STREAM_END_HEADER } from '../../transport/stream-end.js';
import type { AparteAIProvider } from '../../types/model-provider.js';
import type { AparteStreamEvent } from '../../types/index.js';

const encoder = new TextEncoder();

function ndjson(lines: object[], fail?: Error): ReadableStream<Uint8Array> {
    return new ReadableStream<Uint8Array>({
        start(c) {
            for (const line of lines) c.enqueue(encoder.encode(JSON.stringify(line) + '\n'));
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

const text = { type: 'text', delta: 'Half' };

afterEach(() => { vi.unstubAllGlobals(); });

describe('parseAparteEventStream', () => {
    it('reports a read that fails as a network error', async () => {
        const events = await collect(parseAparteEventStream(ndjson([text], new TypeError('network error'))));
        expect(events.at(-1)).toMatchObject({ type: 'error', code: 'NET_ERROR' });
        expect(events.some((e) => e.type === 'done')).toBe(false);
    });

    it('also when the failure does not name the network', async () => {
        const events = await collect(parseAparteEventStream(ndjson([text], new TypeError('terminated'))));
        expect(events.at(-1)).toMatchObject({ type: 'error', code: 'NET_ERROR' });
    });

    it('still ends a stream closed without done, when nothing was announced', async () => {
        const events = await collect(parseAparteEventStream(ndjson([text])));
        expect(events).toEqual([text, { type: 'done' }]);
    });

    it('reads a close without done as a cut when the end was announced', async () => {
        const events = await collect(parseAparteEventStream(ndjson([text]), { strictEnd: true }));
        expect(events.at(-1)).toMatchObject({ type: 'error', code: 'NET_ERROR' });
        expect(events.some((e) => e.type === 'done')).toBe(false);
    });

    it('ends normally on the done line when the end was announced', async () => {
        const events = await collect(parseAparteEventStream(ndjson([text, { type: 'done' }]), { strictEnd: true }));
        expect(events).toEqual([text, { type: 'done' }]);
    });
});

describe('AparteBackendTransport', () => {
    const provider = { id: 'p' } as AparteAIProvider;
    const request = { messages: [{ role: 'user' as const, content: 'hi' }], modelId: 'm', stream: true };
    const respond = (headers: Record<string, string>) => vi.stubGlobal('fetch', vi.fn(async () =>
        new Response(ndjson([text]), { status: 200, headers: { 'Content-Type': 'application/x-ndjson', ...headers } })));

    it.each([['done'], ['done; resumable'], [' Done ']])('is strict when the server announces %j', async (value) => {
        respond({ [APARTE_STREAM_END_HEADER]: value });
        const stream = await new AparteBackendTransport({ endpoint: '/api/chat' }).chat(provider, request, undefined, { providerId: 'p' });
        const events = await collect(stream as ReadableStream<AparteStreamEvent>);
        expect(events.at(-1)).toMatchObject({ type: 'error', code: 'NET_ERROR' });
    });

    it('reads as before a server that announces nothing, or something else', async () => {
        const answers: Record<string, string>[] = [{}, { [APARTE_STREAM_END_HEADER]: 'resumable' }];
        for (const headers of answers) {
            respond(headers);
            const stream = await new AparteBackendTransport({ endpoint: '/api/chat' }).chat(provider, request, undefined, { providerId: 'p' });
            expect((await collect(stream as ReadableStream<AparteStreamEvent>)).at(-1)).toEqual({ type: 'done' });
        }
    });
});
