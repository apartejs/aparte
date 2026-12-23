// Environment (jsdom) + `@aparte/core` source resolution are configured in
// vitest.config.ts: this suite drives the browser-direct `AparteDirectTransport`, which
// core exposes only from its browser entry.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { AparteDirectTransport } from '@aparte/core';
import type { AparteChatMessage, AparteStreamEvent } from '@aparte/core';
import { createOpenAICompatProvider, parseOpenAICompatStream, presets } from '../index';

// ─── helpers ─────────────────────────────────────────────────────────────────

function jsonResponse(data: unknown, status = 200) {
    return new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json' } });
}

function streamResponse(status = 200) {
    return new Response(new ReadableStream(), { status });
}

/** Encode SSE lines the way an OpenAI-compatible endpoint streams them. */
function sse(...lines: string[]): ReadableStream<Uint8Array> {
    const text = lines.map(l => `data: ${l}\n`).join('');
    return new ReadableStream({
        start(c) { c.enqueue(new TextEncoder().encode(text)); c.close(); },
    });
}

async function collect(stream: ReadableStream<AparteStreamEvent>): Promise<AparteStreamEvent[]> {
    const out: AparteStreamEvent[] = [];
    const reader = stream.getReader();
    for (;;) { const { done, value } = await reader.read(); if (done) break; out.push(value); }
    return out;
}

beforeEach(() => { vi.stubGlobal('fetch', vi.fn()); });
afterEach(() => { vi.unstubAllGlobals(); });

// ─── presets: one parameterized suite replaces 4 near-identical package suites ─

const CLOUD_PRESETS = [
    ['OPENAI', presets.OPENAI, 'openai.com'],
    ['MISTRAL', presets.MISTRAL, 'mistral.ai'],
    ['ZAI', presets.ZAI, 'bigmodel.cn'],
    ['OPENROUTER', presets.OPENROUTER, 'openrouter.ai'],
] as const;

describe.each(CLOUD_PRESETS)('preset %s', (_label, preset, helpDomain) => {
    const provider = createOpenAICompatProvider(preset);

    it('exposes branded metadata with the shared config schema', () => {
        const meta = provider.getMetadata();
        expect(meta.id).toBe(preset.id);
        expect(meta.name).toBe(preset.name);
        expect(meta.color).toBeTruthy();
        expect(meta.helpUrl).toContain(helpDomain);
        const apiKeyField = meta.configSchema?.fields.find(f => f.id === 'apiKey');
        expect(apiKeyField?.type).toBe('password');
        expect(apiKeyField?.required).toBe(true);
    });

    it('getModels defaults to [] (models are consumer data)', () => {
        expect(provider.getModels()).toEqual([]);
    });

    it('fetchModels returns [] without a key (cloud) and never fetches', async () => {
        expect(await provider.fetchModels!({})).toEqual([]);
        expect(vi.mocked(fetch)).not.toHaveBeenCalled();
    });

    it('fetchModels maps the generic /models listing', async () => {
        vi.mocked(fetch).mockResolvedValue(jsonResponse({
            data: [{ id: 'model-a', name: 'Model A', context_length: 32768 }, { id: 'model-b' }],
        }));
        const models = await provider.fetchModels!({ apiKey: 'sk-test' });
        expect(vi.mocked(fetch).mock.calls[0][0]).toBe(`${preset.baseURL}/models`);
        expect(models).toEqual([
            { id: 'model-a', name: 'Model A', contextWindow: 32768, capabilities: ['streaming', 'function_calling'] },
            { id: 'model-b', name: 'model-b', contextWindow: undefined, capabilities: ['streaming', 'function_calling'] },
        ]);
    });

    /**
     * `function_calling` is not a guess about the model — it is a property of the
     * wire format this provider IS. Core gates the request's `tools` array on
     * exactly this field, so omitting it made every registered tool, every
     * approval gate and the whole elicitation path inert on the primary path: the
     * model was asked to use a tool it had never been sent, and answered — quite
     * correctly — that it had no such tool.
     *
     * `/models` returns `{id, object, owned_by}` and will never say anything about
     * tools, so waiting for it to declare the capability means never declaring it.
     */
    it('declares function_calling, because a compat endpoint takes a tools array', async () => {
        vi.mocked(fetch).mockResolvedValue(jsonResponse({ data: [{ id: 'qwen3-8b' }] }));
        const models = await provider.fetchModels!({ apiKey: 'sk-test' });
        expect(models[0]?.capabilities).toContain('function_calling');
    });

    it('drives a streaming chat through AparteDirectTransport with Bearer auth', async () => {
        vi.mocked(fetch).mockResolvedValue(streamResponse());
        const result = await new AparteDirectTransport({ byok: true }).chat(
            provider,
            { modelId: 'm', messages: [{ role: 'user', content: 'Hello' }] },
            { apiKey: 'sk-test' },
            { providerId: preset.id },
        );
        expect(result).toBeInstanceOf(ReadableStream);
        const [url, init] = vi.mocked(fetch).mock.calls[0] as [string, RequestInit];
        expect(url).toBe(`${preset.baseURL}/chat/completions`);
        const headers = init.headers as Record<string, string>;
        expect(headers['Authorization']).toBe('Bearer sk-test');
        const body = JSON.parse(init.body as string);
        expect(body.stream).toBe(true);
        expect(body.stream_options).toEqual({ include_usage: true });
    });
});

// ─── local presets (LM Studio, Ollama /v1) ───────────────────────────────────

const LOCAL_PRESETS = [
    ['LMSTUDIO', presets.LMSTUDIO, 'http://localhost:1234/v1'],
    ['OLLAMA', presets.OLLAMA, 'http://localhost:11434/v1'],
] as const;

describe.each(LOCAL_PRESETS)('local preset %s', (_label, preset, baseURL) => {
    const provider = createOpenAICompatProvider(preset);

    it('is flagged local with the endpoint-first config schema (key optional)', () => {
        const meta = provider.getMetadata();
        expect(meta.isLocal).toBe(true);
        const fields = meta.configSchema?.fields ?? [];
        expect(fields.find(f => f.id === 'endpoint')?.required).toBe(true);
        expect(fields.find(f => f.id === 'apiKey')?.required).toBeUndefined();
    });

    it('targets the OpenAI-compat /v1 endpoint', () => {
        expect(provider.defaultEndpoint).toBe(baseURL);
    });

    it('fetchModels works KEYLESS against /models (local server)', async () => {
        vi.mocked(fetch).mockResolvedValue(jsonResponse({ data: [{ id: 'llama3.2' }] }));
        const models = await provider.fetchModels!({});
        expect(vi.mocked(fetch).mock.calls[0][0]).toBe(`${baseURL}/models`);
        const init = vi.mocked(fetch).mock.calls[0][1] as RequestInit | undefined;
        expect((init?.headers as Record<string, string> | undefined)?.['Authorization']).toBeUndefined();
        expect(models[0]).toMatchObject({ id: 'llama3.2' });
    });

    it('honours an endpoint override from settings', async () => {
        vi.mocked(fetch).mockResolvedValue(jsonResponse({ data: [] }));
        await provider.fetchModels!({ endpoint: 'http://192.168.1.10:1234/v1' });
        expect(vi.mocked(fetch).mock.calls[0][0]).toBe('http://192.168.1.10:1234/v1/models');
    });
});

// ─── factory behaviour (no preset needed) ────────────────────────────────────

describe('createOpenAICompatProvider — declared guarantee', () => {
    it('returns the format-adapter surface as non-optional', () => {
        const provider = createOpenAICompatProvider({ id: 'x', baseURL: 'https://x.test/v1' });

        // No `!`, no can't-fail guard: these calls must type-check on the returned
        // value, because the factory ALWAYS supplies them. (`AparteAIProvider` alone
        // declares them optional — correct for providers that own their I/O via
        // chat(), wrong as this factory's contract.)
        const built = provider.buildRequest({ messages: [], modelId: 'm', stream: true });
        expect(built.path).toBe('/chat/completions');
        expect(provider.authHeaders('k')).toMatchObject({ Authorization: 'Bearer k' });
        expect(provider.defaultEndpoint).toBe('https://x.test/v1');
        expect(typeof provider.parseStream).toBe('function');
    });
});

describe('createOpenAICompatProvider — factory', () => {
    it('works for any compat endpoint with just id + baseURL (e.g. groq)', () => {
        const p = createOpenAICompatProvider({ id: 'groq', baseURL: 'https://api.groq.com/openai/v1' });
        expect(p.getMetadata().name).toBe('groq');
        expect(p.defaultEndpoint).toBe('https://api.groq.com/openai/v1');
    });

    it('serves a static consumer-supplied model list', () => {
        const models = [{ id: 'llama-3.3-70b', name: 'Llama 3.3 70B' }];
        const p = createOpenAICompatProvider({ id: 'x', baseURL: 'https://x.test/v1', models });
        expect(p.getModels()).toEqual(models);
    });

    it('normalizes user-pasted "Bearer xxx" keys without double-prefixing', () => {
        const p = createOpenAICompatProvider({ id: 'x', baseURL: 'https://x.test/v1' });
        expect(p.authHeaders!('Bearer tok')).toEqual({ Authorization: 'Bearer tok' });
        expect(p.authHeaders!('tok')).toEqual({ Authorization: 'Bearer tok' });
    });

    it('always includes max_tokens and seed when set (kills the lmstudio/zai drift bugs)', () => {
        const p = createOpenAICompatProvider({ id: 'x', baseURL: 'https://x.test/v1' });
        const { body } = p.buildRequest!({
            modelId: 'm',
            messages: [{ role: 'user', content: 'hi' }],
            maxTokens: 512,
            seed: 42,
        }) as { body: Record<string, unknown> };
        expect(body['max_tokens']).toBe(512);
        expect(body['seed']).toBe(42);
    });

    it('declares tools with tool_choice auto', () => {
        const p = createOpenAICompatProvider({ id: 'x', baseURL: 'https://x.test/v1' });
        const { body } = p.buildRequest!({
            modelId: 'm',
            messages: [{ role: 'user', content: 'hi' }],
            tools: [{ name: 'search', description: 'Search', inputSchema: { type: 'object' } }],
        }) as { body: Record<string, unknown> };
        expect(body['tools']).toHaveLength(1);
        expect(body['tool_choice']).toBe('auto');
    });

    it('carries extraHeaders on buildRequest AND on fetchModels (openrouter attribution)', async () => {
        const p = createOpenAICompatProvider({
            id: 'x', baseURL: 'https://x.test/v1',
            extraHeaders: { 'X-Title': 'aparté' },
        });
        const built = p.buildRequest!({ modelId: 'm', messages: [{ role: 'user', content: 'hi' }] });
        expect(built.headers).toMatchObject({ 'X-Title': 'aparté' });

        vi.mocked(fetch).mockResolvedValue(jsonResponse({ data: [] }));
        await p.fetchModels!({ apiKey: 'k' });
        const init = vi.mocked(fetch).mock.calls[0][1] as RequestInit;
        expect(init.headers).toMatchObject({ 'X-Title': 'aparté', Authorization: 'Bearer k' });
    });

    it('adds extraBody to the body, never over its own fields (#101)', () => {
        const zai = createOpenAICompatProvider({
            id: 'zai', baseURL: 'https://x.test/v1',
            extraBody: { thinking: { type: 'disabled' }, model: 'not-this-one', tools: [] },
        });
        const { body } = zai.buildRequest!({ modelId: 'glm-4.5', messages: [{ role: 'user', content: 'hi' }] }) as { body: Record<string, unknown> };
        expect(body['thinking']).toEqual({ type: 'disabled' });
        expect(body['model']).toBe('glm-4.5');
        expect(body['tools']).toBeUndefined();
    });

    /** The messages the provider puts on the wire for a given history. */
    const wireOf = (messages: AparteChatMessage[]): Array<Record<string, unknown>> => {
        const p = createOpenAICompatProvider({ id: 'x', baseURL: 'https://x.test/v1' });
        const { body } = p.buildRequest!({ modelId: 'm', messages }) as {
            body: { messages: Array<Record<string, unknown>> };
        };
        return body.messages;
    };

    it('converts an assistant turn carrying calls, and the tool message answering it, to the OpenAI wire shape', () => {
        const wire = wireOf([
            { role: 'user', content: 'hi' },
            { role: 'assistant', content: 'Let me check.', toolCalls: [{ id: 'c1', name: 'search', input: { q: 'x' } }] },
            { role: 'tool', content: 'RESULT', toolCallId: 'c1', toolName: 'search' },
        ]);
        expect(wire[1]).toEqual({
            role: 'assistant',
            content: 'Let me check.',
            tool_calls: [{ id: 'c1', type: 'function', function: { name: 'search', arguments: '{"q":"x"}' } }],
        });
        expect(wire[2]).toEqual({ role: 'tool', tool_call_id: 'c1', content: 'RESULT' });
    });

    // The paired case: the same history, mapped by the AI SDK bridge, must drop the
    // empty text rather than send it. Both suites carry this describe under this title.
    describe('an assistant turn that said nothing before its calls', () => {
        it('sends null content, never the empty string', () => {
            const wire = wireOf([
                { role: 'user', content: 'hi' },
                { role: 'assistant', content: '', toolCalls: [{ id: 'c1', name: 'search', input: {} }] },
            ]);
            expect(wire[1]!['content'], 'the empty string is not what this API takes beside tool_calls').toBeNull();
        });
    });

    it('an assistant turn with no calls keeps its multimodal parts', () => {
        const wire = wireOf([
            { role: 'assistant', content: [{ type: 'text', text: 'look' }, { type: 'image', image: 'data:image/png;base64,AAA' }] },
        ]);
        expect(wire[0]).toEqual({
            role: 'assistant',
            content: [
                { type: 'text', text: 'look' },
                { type: 'image_url', image_url: { url: 'data:image/png;base64,AAA' } },
            ],
        });
    });

    // The type forbids these roles, so a message wearing one is code compiled against an
    // older aparté reaching a newer provider — the one case a type cannot catch.
    describe('a message still carrying a legacy tool role', () => {
        it('warns once per role and puts nothing on the wire for it', () => {
            const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
            const legacy = (role: string): AparteChatMessage =>
                ({ role, content: 'x', toolCallId: 'c1' } as unknown as AparteChatMessage);

            const wire = wireOf([{ role: 'user', content: 'hi' }, legacy('tool_call'), legacy('tool_call')]);
            expect(wire, 'a role this API does not know is a 400 for the whole request')
                .toEqual([{ role: 'user', content: 'hi' }]);
            expect(warn, 'once per role, not once per message').toHaveBeenCalledTimes(1);
            const message = String(warn.mock.calls[0]?.[0]);
            expect(message, 'the warning names the shape to move to').toContain("role: 'assistant'");
            expect(message).toContain('toolCalls');
            expect(message).toContain("role: 'tool'");
            expect(message).toContain('toolCallId');
            expect(message, 'and says when it goes away').toContain('0.18');

            expect(wireOf([legacy('tool_result')]), 'the other legacy role is skipped too').toEqual([]);
            expect(warn, 'and is announced under its own key').toHaveBeenCalledTimes(2);
            warn.mockRestore();
        });
    });

    it('parseText extracts the first choice message content', () => {
        const p = createOpenAICompatProvider({ id: 'x', baseURL: 'https://x.test/v1' });
        expect(p.parseText!({ choices: [{ message: { content: 'Hi!' } }] })).toBe('Hi!');
        expect(p.parseText!({})).toBe('');
    });
});

// ─── the ported SSE parser ───────────────────────────────────────────────────

describe('parseOpenAICompatStream', () => {
    it('streams text deltas then done{usage} on [DONE]', async () => {
        const events = await collect(parseOpenAICompatStream(sse(
            JSON.stringify({ choices: [{ delta: { content: 'Hel' } }] }),
            JSON.stringify({ choices: [{ delta: { content: 'lo' } }] }),
            JSON.stringify({ choices: [], usage: { prompt_tokens: 5, completion_tokens: 2, total_tokens: 7 } }),
            '[DONE]',
        )));
        expect(events).toEqual([
            { type: 'text', delta: 'Hel' },
            { type: 'text', delta: 'lo' },
            { type: 'done', usage: { inputTokens: 5, outputTokens: 2, totalTokens: 7, cacheReadTokens: undefined } },
        ]);
    });

    it('maps reasoning_content deltas to thinking events', async () => {
        const events = await collect(parseOpenAICompatStream(sse(
            JSON.stringify({ choices: [{ delta: { reasoning_content: 'hmm' } }] }),
            JSON.stringify({ choices: [{ delta: { content: 'Answer' } }] }),
            '[DONE]',
        )));
        expect(events[0]).toEqual({ type: 'thinking', delta: 'hmm' });
        expect(events[1]).toEqual({ type: 'text', delta: 'Answer' });
    });

    it('accumulates split tool_calls and emits tool_use on finish_reason=tool_calls', async () => {
        const events = await collect(parseOpenAICompatStream(sse(
            JSON.stringify({ choices: [{ delta: { tool_calls: [{ index: 0, id: 'c1', function: { name: 'search', arguments: '{"q":' } }] } }] }),
            JSON.stringify({ choices: [{ delta: { tool_calls: [{ index: 0, function: { arguments: '"x"}' } }] } }] }),
            JSON.stringify({ choices: [{ delta: {}, finish_reason: 'tool_calls' }] }),
        )));
        expect(events).toEqual([
            { type: 'tool_use', id: 'c1', name: 'search', input: { q: 'x' } },
            { type: 'done', usage: undefined, finishReason: 'tool-calls' },
        ]);
    });

    it('flushes accumulated tool calls when the turn ends on finish_reason=stop and [DONE] — the model still asked', async () => {
        const events = await collect(parseOpenAICompatStream(sse(
            JSON.stringify({ choices: [{ delta: { tool_calls: [{ index: 0, id: 'c1', function: { name: 'search', arguments: '{"q":"x"}' } }] } }] }),
            JSON.stringify({ choices: [{ delta: {}, finish_reason: 'stop' }] }),
            '[DONE]',
        )));
        expect(events).toEqual([
            { type: 'tool_use', id: 'c1', name: 'search', input: { q: 'x' } },
            { type: 'done', usage: undefined, finishReason: 'stop' },
        ]);
    });

    it('drops a call cut mid-arguments (finish_reason=length) rather than running the tool on {}', async () => {
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
        const events = await collect(parseOpenAICompatStream(sse(
            JSON.stringify({ choices: [{ delta: { tool_calls: [{ index: 0, id: 'c1', function: { name: 'search', arguments: '{"q":"unfini' } }] } }] }),
            JSON.stringify({ choices: [{ delta: {}, finish_reason: 'length' }] }),
            '[DONE]',
        )));
        expect(events.filter(e => e.type === 'tool_use')).toEqual([]);
        expect(events.filter(e => e.type === 'done')).toHaveLength(1);
        expect(String(warn.mock.calls[0]?.[0])).toContain('cut mid-arguments');
        warn.mockRestore();
    });

    it('a vendor chunk whose index is "__proto__" pollutes nothing', async () => {
        const events = await collect(parseOpenAICompatStream(sse(
            JSON.stringify({ choices: [{ delta: { tool_calls: [{ index: '__proto__', id: 'evil', function: { name: 'x', arguments: '{"polluted":true}' } }] } }] }),
            JSON.stringify({ choices: [{ delta: {}, finish_reason: 'tool_calls' }] }),
            '[DONE]',
        )));
        expect(({} as Record<string, unknown>)['polluted']).toBeUndefined();
        expect(({} as Record<string, unknown>)['id']).toBeUndefined();
        expect(events.filter(e => e.type === 'tool_use')).toEqual([]);
    });

    // Without a finish_reason either, the close is a cut (a-socket-closed-mid-answer-is-a-cut).
    it('emits done when the stream ends without [DONE] after a finish_reason', async () => {
        const events = await collect(parseOpenAICompatStream(sse(
            JSON.stringify({ choices: [{ delta: { content: 'x' } }] }),
            JSON.stringify({ choices: [{ delta: {}, finish_reason: 'stop' }] }),
        )));
        expect(events.at(-1)).toEqual({ type: 'done', usage: undefined, finishReason: 'stop' });
    });

    // The two cases above were each covered; their INTERSECTION was not — and that
    // is where the bug lived. `include_usage` (which buildRequest asks for) sends
    // the usage-only chunk AFTER the finish chunk, so a turn ending in a tool call
    // must keep reading to see it. On an agent, that is most turns.
    it('keeps the usage chunk that follows a tool_calls finish', async () => {
        const events = await collect(parseOpenAICompatStream(sse(
            JSON.stringify({ choices: [{ delta: { content: 'Calling' } }] }),
            JSON.stringify({ choices: [{ delta: { tool_calls: [{ index: 0, id: 'c1', function: { name: 'search', arguments: '{"q":"x"}' } }] } }] }),
            JSON.stringify({ choices: [{ delta: {}, finish_reason: 'tool_calls' }] }),
            JSON.stringify({ choices: [], usage: { prompt_tokens: 120, completion_tokens: 7, total_tokens: 127, prompt_tokens_details: { cached_tokens: 100 } } }),
            '[DONE]',
        )));

        expect(events.filter(e => e.type === 'tool_use')).toEqual([
            { type: 'tool_use', id: 'c1', name: 'search', input: { q: 'x' } },
        ]);
        // Exactly one `done`, carrying the usage that arrived after the finish.
        const dones = events.filter(e => e.type === 'done');
        expect(dones).toHaveLength(1);
        expect(dones[0]).toEqual({
            type: 'done',
            finishReason: 'tool-calls',
            usage: { inputTokens: 120, outputTokens: 7, totalTokens: 127, cacheReadTokens: 100 },
        });
    });

    it('still emits exactly one done when a tool_calls turn ends without [DONE]', async () => {
        // Socket closed after the finish chunk: the end-of-stream fallback must be
        // the only `done` — not a second one on top of the branch's.
        const events = await collect(parseOpenAICompatStream(sse(
            JSON.stringify({ choices: [{ delta: { tool_calls: [{ index: 0, id: 'c2', function: { name: 'ping', arguments: '{}' } }] } }] }),
            JSON.stringify({ choices: [{ delta: {}, finish_reason: 'tool_calls' }] }),
        )));

        expect(events.filter(e => e.type === 'tool_use')).toHaveLength(1);
        expect(events.filter(e => e.type === 'done')).toHaveLength(1);
    });
});

// One complete SSE frame (a `data:` line terminated by a blank line).
const SSE_PARTIAL = `data: {"choices":[{"delta":{"content":"Partial"}}]}

`;

describe('parseOpenAICompatStream — the caller aborts', () => {
    /**
     * An abort is a deliberate stop, not a stream failure. Reporting it as an
     * `error` event makes the agent loop throw, and the loop's error handler
     * replaces the message segments — erasing the answer the user was reading.
     * ai-sdk already ends quietly here; this provider must agree, because it is
     * the one every example and every doc snippet uses.
     */
    it('ends quietly instead of emitting an error event', async () => {
        const controller = new AbortController();
        const upstream = new ReadableStream<Uint8Array>({
            start(c) {
                c.enqueue(new TextEncoder().encode(SSE_PARTIAL));
                // The fetch body rejects with AbortError once the signal fires.
                controller.signal.addEventListener('abort', () => {
                    c.error(Object.assign(new Error('The user aborted a request.'), { name: 'AbortError' }));
                });
            },
        });

        const events: AparteStreamEvent[] = [];
        const reader = parseOpenAICompatStream(upstream).getReader();
        const first = await reader.read();
        if (first.value) events.push(first.value);

        controller.abort();

        for (;;) {
            const { done, value } = await reader.read();
            if (done) break;
            if (value) events.push(value);
        }

        expect(events.filter(e => e.type === 'text')).toHaveLength(1);
        expect(
            events.filter(e => e.type === 'error'),
            'an aborted stream must not surface as an error event',
        ).toHaveLength(0);
    });

    it('still reports a genuine stream failure as an error event', async () => {
        const upstream = new ReadableStream<Uint8Array>({
            start(c) { c.error(new Error('socket hang up')); },
        });

        const events: AparteStreamEvent[] = [];
        const reader = parseOpenAICompatStream(upstream).getReader();
        for (;;) {
            const { done, value } = await reader.read();
            if (done) break;
            if (value) events.push(value);
        }

        expect(events.filter(e => e.type === 'error')).toHaveLength(1);
    });
});

// OpenAI's Chat Completions takes a participant `name` on user and assistant messages, and
// enforces ^[a-zA-Z0-9_-]{1,64}$ (a name with a space is a 400); Mistral answers 422 to any
// `name`. So it goes out only when asked (`sendNames`), on in the OpenAI preset alone, and
// made to fit the pattern, or left out when nothing of it fits.
describe('who wrote a message (sendNames)', () => {
    const messages: AparteChatMessage[] = [
        { role: 'user', content: 'hi', name: 'Alex' },
        { role: 'assistant', content: 'Marie here.', name: 'Marie Curie' },
        { role: 'user', content: 'ok', name: '李雷' },
    ];
    const sent = (sendNames?: boolean) => {
        const p = createOpenAICompatProvider({ id: 'x', baseURL: 'https://x.test/v1', ...(sendNames !== undefined ? { sendNames } : {}) });
        const { body } = p.buildRequest!({ modelId: 'm', messages }) as { body: { messages: { name?: string }[] } };
        return body.messages.map((m) => m.name);
    };

    it('leaves names out by default', () => {
        expect(sent()).toEqual([undefined, undefined, undefined]);
    });

    it('sends them when asked, made to fit the pattern, and leaves out one where nothing fits', () => {
        expect(sent(true)).toEqual(['Alex', 'Marie_Curie', undefined]);
    });

    it('asks for them in the OpenAI preset only', () => {
        expect(presets.OPENAI.sendNames).toBe(true);
        expect(presets.MISTRAL.sendNames).toBeUndefined();
    });
});

describe('the fetch it is given', () => {
    /** Fails when it is called as a method, the way a browser's own `fetch` does. */
    function plainFetch(answers: Record<string, unknown>) {
        const calls: string[] = [];
        const given = async function (this: unknown, url: string): Promise<Response> {
            if (this !== undefined) throw new TypeError('Illegal invocation');
            calls.push(url);
            return new Response(JSON.stringify(answers[url] ?? {}), { status: url in answers ? 200 : 404 });
        };
        return { calls, given: given as unknown as typeof fetch };
    }

    it('carries the model list and the local server probe, and the global is never called', async () => {
        const { calls, given } = plainFetch({
            'http://lm.test:1234/v1/models': { data: [{ id: 'local' }] },
            'http://lm.test:1234/api/v1/models': {
                models: [{ key: 'local', loaded_instances: [{ id: 'local', config: { context_length: 4096 } }] }],
            },
        });
        const provider = createOpenAICompatProvider({
            id: 'lm', baseURL: 'http://lm.test:1234/v1', isLocal: true, server: 'lmstudio', fetch: given,
        });
        const models = await provider.fetchModels!();
        expect(models).toMatchObject([{ id: 'local', contextWindow: 4096 }]);
        expect(calls).toEqual(['http://lm.test:1234/v1/models', 'http://lm.test:1234/api/v1/models']);
        expect(fetch).not.toHaveBeenCalled();
    });

    it('carries the older API of the same probe too', async () => {
        const { calls, given } = plainFetch({
            'http://lm.test:1234/v1/models': { data: [{ id: 'local' }] },
            'http://lm.test:1234/api/v0/models': { data: [{ id: 'local', loaded_context_length: 2048 }] },
        });
        const provider = createOpenAICompatProvider({
            id: 'lm', baseURL: 'http://lm.test:1234/v1', isLocal: true, server: 'lmstudio', fetch: given,
        });
        expect(await provider.fetchModels!()).toMatchObject([{ id: 'local', contextWindow: 2048 }]);
        expect(calls).toContain('http://lm.test:1234/api/v0/models');
        expect(fetch).not.toHaveBeenCalled();
    });
});
