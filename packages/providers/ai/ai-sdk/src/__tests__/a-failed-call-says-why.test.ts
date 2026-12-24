/**
 * A call the vendor refuses, or that never reaches it, says why, as the other providers say it: the
 * person reads the right sentence, and the chat asks again for what passes. Asked again by the chat
 * alone: the AI SDK's own tries would run under those, and `maxRetries: 0` would still make three calls.
 *
 * The real AI SDK and a real vendor package, over a `fetch` of the test's.
 */
import { afterEach, beforeEach, describe, it, expect, vi } from 'vitest';
import { streamText } from 'ai';
import { createAnthropic } from '@ai-sdk/anthropic';
import { AparteDirectTransport, AparteError, AparteErrorCode, AparteLogicConfig, createChatSession } from '@aparte/core/logic';
import type { AparteChatRequest, AparteErrorSegment, AparteStreamEvent } from '@aparte/core/logic';
import { createAiSdkProvider, fullStreamToAparteEvents } from '../index.js';

type Given = () => Promise<Response>;

const refusal = (status: number, message = 'refused'): Given => async () =>
    new Response(JSON.stringify({ type: 'error', error: { type: 'some_error', message } }), { status, headers: { 'content-type': 'application/json' } });
const down: Record<string, Given> = {
    'a browser': async () => { throw new TypeError('Failed to fetch'); },
    'a phone': async () => { throw new Error('fetch failed: Could not connect to the server.'); },
    Node: async () => { throw Object.assign(new TypeError('fetch failed'), { cause: new Error('connect ECONNREFUSED') }); },
};

/** The provider an app writes, over `fetch`, and how many times it was called. */
function provider(fetch: Given) {
    const calls = vi.fn(fetch);
    const vendor = createAnthropic({ apiKey: 'k', fetch: calls });
    return { calls, provider: createAiSdkProvider({ id: 'anthropic', languageModel: (id) => vendor(id) as never, models: [{ id: 'claude-haiku-5-5', name: 'Haiku' }] }) };
}
const request = (stream: boolean): AparteChatRequest => ({ messages: [{ role: 'user', content: 'hi' }], modelId: 'claude-haiku-5-5', stream });

async function last(stream: ReadableStream<AparteStreamEvent>): Promise<AparteStreamEvent | undefined> {
    const reader = stream.getReader();
    let seen: AparteStreamEvent | undefined;
    for (;;) {
        const { done, value } = await reader.read();
        if (done) return seen;
        seen = value;
    }
}

const NAMED: [string, Given, AparteErrorCode][] = [
    ['401', refusal(401), AparteErrorCode.CONFIG_INVALID_KEY],
    ['413', refusal(413), AparteErrorCode.USAGE_TOO_LARGE],
    ['429', refusal(429), AparteErrorCode.USAGE_RATE_LIMIT],
    ['500', refusal(500), AparteErrorCode.PROVIDER_ERROR],
    ['529, a vendor overloaded', refusal(529), AparteErrorCode.PROVIDER_ERROR],
    ['a prompt too long, over its 400', refusal(400, 'prompt is too long: 210000 tokens > 200000 maximum'), AparteErrorCode.USAGE_CONTEXT_EXCEEDED],
    ['a timeout', async () => { throw Object.assign(new Error('signal timed out'), { name: 'TimeoutError' }); }, AparteErrorCode.NET_TIMEOUT],
    ...Object.entries(down).map(([where, fetch]): [string, Given, AparteErrorCode] => [`no network, ${where}`, fetch, AparteErrorCode.NET_ERROR]),
];

beforeEach(() => { vi.spyOn(console, 'error').mockImplementation(() => undefined); vi.spyOn(console, 'warn').mockImplementation(() => undefined); });
afterEach(() => { vi.restoreAllMocks(); });

describe('a call that fails', () => {
    it.each(NAMED)('%s: named, after one call', async (_what, fetch, code) => {
        const made = provider(fetch);
        expect(await last(await made.provider.chat!(request(true)) as ReadableStream<AparteStreamEvent>)).toMatchObject({ type: 'error', code });
        expect(made.calls).toHaveBeenCalledTimes(1);
    });

    it.each(NAMED)('%s, without streaming: the same name', async (_what, fetch, code) => {
        const made = provider(fetch);
        const thrown = await (made.provider.chat!(request(false)) as Promise<unknown>).then(() => undefined, (error: unknown) => error);
        expect(AparteError.from(thrown).code).toBe(code);
        expect((thrown as Error).message).not.toMatch(/No output generated/);
        expect(made.calls).toHaveBeenCalledTimes(1);
    });

    it('an app that gives its reply its own reason keeps it, whatever its words', async () => {
        const event = await last(fullStreamToAparteEvents((async function* () {
            yield { type: 'error', error: new AparteError('Your plan limits the context length.', AparteErrorCode.PROVIDER_POLICY) };
        })()));
        expect(event).toEqual({ type: 'error', message: 'Your plan limits the context length.', code: AparteErrorCode.PROVIDER_POLICY });
    });

    it.each([
        ["an app's own service", Object.assign(new Error('The guardrail is down.'), { statusCode: 503 })],
        ["an app's own refusal", Object.assign(new Error('Not for you.'), { status: 403 })],
        ['an image the SDK could not download', Object.assign(new Error('Failed to download https://img.test/a.png'), { name: 'AI_DownloadError', statusCode: 403 })],
    ])('a status that is not the vendor\'s says nothing of the vendor: %s', async (_what, error) => {
        expect(await last(fullStreamToAparteEvents((async function* () { yield { type: 'error', error }; })()))).toEqual({ type: 'error', message: error.message });
        const made = provider(async () => { throw error; });
        const thrown = await (made.provider.chat!(request(false)) as Promise<unknown>).catch((caught: unknown) => caught);
        expect(AparteError.from(thrown).code).toBe(AparteErrorCode.UNKNOWN_ERROR);
    });

    it("the gateway's refusal is its status too", async () => {
        const refused = Object.assign(new Error('Invalid API key'), { name: 'GatewayAuthenticationError', statusCode: 401 });
        expect(await last(fullStreamToAparteEvents((async function* () { yield { type: 'error', error: refused }; })()))).toMatchObject({ code: AparteErrorCode.CONFIG_INVALID_KEY });
        const unknown = Object.assign(new Error('Unauthenticated.'), { name: 'GatewayError' });
        expect(await last(fullStreamToAparteEvents((async function* () { yield { type: 'error', error: unknown }; })()))).not.toHaveProperty('code');
    });

    it('without streaming, a reply the vendor gave up on is a failure, and not half an answer', async () => {
        const events = [
            ['message_start', { type: 'message_start', message: { id: 'm', model: 'x', usage: { input_tokens: 1, output_tokens: 1 } } }],
            ['content_block_start', { type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } }],
            ['content_block_delta', { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: 'Half of ' } }],
            ['error', { type: 'error', error: { type: 'overloaded_error', message: 'Overloaded' } }],
        ] as const;
        const { provider: over } = provider(async () => new Response(events.map(([name, data]) => `event: ${name}\ndata: ${JSON.stringify(data)}\n\n`).join(''), { headers: { 'content-type': 'text/event-stream' } }));
        await expect(over.chat!(request(false))).rejects.toThrow('Overloaded');
    });

    it.each([true, false])('stopped by the person, it is no failure (streamed: %s)', async (stream) => {
        const stop = new AbortController();
        const { provider: slow } = provider(() => new Promise((_resolve, reject) => {
            stop.signal.addEventListener('abort', () => { reject(new Error('fetch failed: The operation was aborted.')); });
        }));
        const answer = slow.chat!(request(stream), undefined, { providerId: 'anthropic', signal: stop.signal });
        setTimeout(() => { stop.abort(); }, 10);
        if (stream) expect(await last(await answer as ReadableStream<AparteStreamEvent>)).toBeUndefined();
        else await expect(answer).rejects.toMatchObject({ name: 'AbortError' });
    });

    it('the summary of a compaction, which no chat asks again, keeps the tries of the SDK', async () => {
        const calls = vi.fn(refusal(529));
        const vendor = createAnthropic({ apiKey: 'k', fetch: async () => { const answer = await calls(); answer.headers.set('retry-after-ms', '1'); return answer; } });
        const made = createAiSdkProvider({ id: 'anthropic', languageModel: (id) => vendor(id) as never });
        expect(await last(await made.chat!({ ...request(true), _meta: { compaction: true } }) as ReadableStream<AparteStreamEvent>)).toMatchObject({ code: AparteErrorCode.PROVIDER_ERROR });
        expect(calls).toHaveBeenCalledTimes(3);
    });

    it("a vendor's error in the middle of a reply is read, and not `[object Object]`", async () => {
        const event = await last(fullStreamToAparteEvents((async function* () {
            yield { type: 'error', error: { type: 'overloaded_error', message: 'Overloaded' } };
        })()));
        expect(event).toEqual({ type: 'error', message: 'Overloaded' });
    });

    it("an app's own `streamText`, tried again by the SDK: the last try says why", async () => {
        const { calls, provider: _ } = provider(refusal(429));
        const model = createAnthropic({ apiKey: 'k', fetch: async () => { const answer = await calls(); answer.headers.set('retry-after-ms', '1'); return answer; } })('claude-haiku-5-5');
        const { fullStream } = streamText({ model: model as never, prompt: 'hi', maxRetries: 1, onError: () => undefined });
        expect(await last(fullStreamToAparteEvents(fullStream as never))).toMatchObject({ code: AparteErrorCode.USAGE_RATE_LIMIT });
        expect(calls).toHaveBeenCalledTimes(2);
    });
});

describe('a chat over it', () => {
    async function turn(fetch: Given, maxRetries: number) {
        const made = provider(fetch);
        const config = new AparteLogicConfig();
        config.registerAIProvider(made.provider);
        config.setModelConfig({ defaultProvider: made.provider.id, defaultModel: 'claude-haiku-5-5' });
        config.setTransport(new AparteDirectTransport({ byok: true }));
        const session = createChatSession({ config, maxRetries });
        await session.send('hi');
        const error = session.getMessages().at(-1)?.segments?.find((s) => s.type === 'error') as AparteErrorSegment | undefined;
        return { calls: made.calls, code: error?.code };
    }

    it.each([['a refused key', refusal(401)], ['a busy vendor', refusal(429)], ['no network, in Node', down['Node']!]] as [string, Given][])('`maxRetries: 0` makes one call: %s', async (_what, fetch) => {
        expect((await turn(fetch, 0)).calls).toHaveBeenCalledTimes(1);
    });

    it('asks again for what passes, and not for a refused key', async () => {
        expect((await turn(refusal(429), 1)).calls).toHaveBeenCalledTimes(2);
        expect((await turn(refusal(401), 1)).calls).toHaveBeenCalledTimes(1);
    });
});
