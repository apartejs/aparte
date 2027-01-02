// @vitest-environment node
/**
 * A Node adapter cancels the response when the page cuts its request. The vendor's stream fails with it, and that failure
 * was handed to nobody: an unhandled rejection, which ends the process.
 */
import { afterEach, expect, it, vi } from 'vitest';
import type { AparteAIProvider } from '../../types/index.js';
import { createAparteChatHandler } from '../backend-handler.js';

afterEach(() => { vi.restoreAllMocks(); });

const post = (signal?: AbortSignal): Request => new Request('http://localhost/api/chat', {
    method: 'POST', headers: { 'content-type': 'application/json' }, ...(signal ? { signal } : {}),
    body: JSON.stringify({ providerId: 'p', request: { modelId: 'm', messages: [{ role: 'user', content: 'hi' }], stream: true } }),
});
const provider = (parseStream: (body: ReadableStream<Uint8Array>) => ReadableStream<unknown>): AparteAIProvider => ({
    id: 'p', getMetadata: () => ({ id: 'p', name: 'P' }), getModels: () => [], chat: async () => '', parseText: () => '',
    defaultEndpoint: 'https://vendor.example/v1', buildRequest: () => ({ path: '/chat', body: {} }), authHeaders: () => ({}), parseStream,
}) as unknown as AparteAIProvider;

it('the page stops, the vendor\'s stream fails with it, and nothing is left unhandled', async () => {
    const loose: unknown[] = [];
    const hear = (reason: unknown): void => { loose.push(reason); };
    process.on('unhandledRejection', hear);
    const failing = new ReadableStream<unknown>({
        pull(out) { out.enqueue({ type: 'text', delta: 'one' }); },
        cancel() { throw new DOMException('This operation was aborted', 'AbortError'); },
    });
    const handler = createAparteChatHandler({
        providers: { p: provider(() => failing) }, resolveKey: () => 'k', authorize: () => true,
        fetchImpl: (async () => new Response('data: {}\n\n', { status: 200 })) as never,
    });
    const reader = (await handler(post())).body!.getReader();
    await reader.read();
    await reader.cancel('stop');
    await new Promise((done) => { setTimeout(done, 20); });
    process.off('unhandledRejection', hear);
    expect(loose).toEqual([]);
});

it('what a vendor refused with is in the server\'s log, and not in the page', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    const said = { error: { message: `Incorrect API key provided: sk-proj-****abcd, at /chat?key=my-key. ${'x'.repeat(5000)}`, code: 'invalid_api_key' } };
    const handler = createAparteChatHandler({
        providers: { p: provider((body) => body as never) }, resolveKey: () => 'my-key', authorize: () => true,
        fetchImpl: (async () => new Response(JSON.stringify(said), { status: 401 })) as never,
    });
    const response = await handler(post());
    const text = await response.text();
    expect([response.status, text.includes('sk-proj')]).toEqual([401, false]);
    const [what, words] = error.mock.calls[0] as [string, string];
    expect(what).toBe('[aparte] the vendor answered HTTP 401');
    expect(words).toContain('Incorrect API key provided');
    expect(words).toContain('?key=[key]');
    expect(words.length).toBeLessThan(2100);
});
