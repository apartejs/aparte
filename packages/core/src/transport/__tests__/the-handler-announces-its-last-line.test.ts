/**
 * The chat handler announces its last line.
 *
 * `createAparteChatHandler` relays what the format adapter reads from the vendor. The adapter
 * knows the vendor's wire, so it is the one that says when the vendor's stream was cut; the
 * handler answers for its own leg: it ends a stream the adapter finished with a `done` line
 * even if the adapter wrote none, never after an error, and says so with
 * `Aparte-Stream-End: done` (exposed to a cross-origin page). The browser can then read a
 * connection that drops between the handler and the page as the cut it is.
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { createAparteChatHandler } from '../backend-handler.js';
import { APARTE_STREAM_END_HEADER } from '../stream-end.js';
import type { AparteAIProvider } from '../../types/model-provider.js';
import type { AparteChatRequest, AparteStreamEvent } from '../../types/index.js';

const req: AparteChatRequest = { messages: [{ role: 'user', content: 'hi' }], modelId: 'm', stream: true };

function adapter(events: AparteStreamEvent[]): AparteAIProvider {
    return {
        id: 'mock',
        getMetadata: () => ({ id: 'mock', name: 'Mock' }),
        getModels: () => [],
        defaultEndpoint: 'https://vendor.test/v1',
        buildRequest: (r: AparteChatRequest) => ({ path: '/chat', body: { model: r.modelId } }),
        authHeaders: (key: string) => ({ Authorization: `Bearer ${key}` }),
        parseStream: () => new ReadableStream<AparteStreamEvent>({ start(c) { for (const e of events) c.enqueue(e); c.close(); } }),
        parseText: () => '',
    } as unknown as AparteAIProvider;
}

const vendor = () => vi.fn(async () => new Response(
    new ReadableStream<Uint8Array>({ start(c) { c.enqueue(new Uint8Array([1])); c.close(); } }), { status: 200 }));

async function answer(events: AparteStreamEvent[]): Promise<Response> {
    const handler = createAparteChatHandler({ authorize: () => true, providers: { mock: adapter(events) }, resolveKey: () => 'k', fetchImpl: vendor() });
    return handler(new Request('http://localhost/api/chat', {
        method: 'POST', body: JSON.stringify({ providerId: 'mock', request: req }), headers: { 'Content-Type': 'application/json' },
    }));
}

const lines = async (res: Response) => (await res.text()).trim().split('\n').map((l) => JSON.parse(l));
const text = { type: 'text', delta: 'hi' } as AparteStreamEvent;

afterEach(() => vi.restoreAllMocks());

describe('createAparteChatHandler', () => {
    it('announces that its stream ends with done, and exposes the header to a cross-origin page', async () => {
        const res = await answer([text, { type: 'done' } as AparteStreamEvent]);
        expect(res.headers.get(APARTE_STREAM_END_HEADER)).toBe('done');
        expect(res.headers.get('Access-Control-Expose-Headers')).toContain(APARTE_STREAM_END_HEADER);
        expect(await lines(res)).toEqual([text, { type: 'done' }]);
    });

    it('ends with done a stream the adapter finished without one', async () => {
        expect(await lines(await answer([text]))).toEqual([text, { type: 'done' }]);
    });

    it('adds nothing after an error the adapter reported: the vendor was cut', async () => {
        vi.spyOn(console, 'error').mockImplementation(() => {});
        const out = await lines(await answer([text, { type: 'error', message: 'cut', code: 'NET_ERROR' } as AparteStreamEvent]));
        expect(out.at(-1)).toMatchObject({ type: 'error', code: 'NET_ERROR' });
        expect(out.some((e) => e.type === 'done')).toBe(false);
    });
});
