/**
 * `request.reasoning` written into the body the way the endpoint takes it, and only when THIS
 * provider's own model list declares that value for that model. The provider is what runs on the
 * server behind `createAparteChatHandler`, so its list is the server's declaration: a page that
 * sends `'max'` to a model declared up to `'high'` sends nothing.
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import type { AparteAIModel, AparteChatRequest } from '@aparte/core';
import { createOpenAICompatProvider, presets } from '../index';

afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

const GPT_OSS: AparteAIModel = {
    id: 'gpt-oss:20b', name: 'gpt-oss 20B',
    reasoning: { options: [{ value: 'low' }, { value: 'medium' }, { value: 'high' }], default: 'medium' },
};

const ask = (over: Partial<AparteChatRequest> = {}): AparteChatRequest => ({
    modelId: 'gpt-oss:20b', messages: [{ role: 'user', content: 'hi' }], ...over,
});

const bodyOf = (provider: ReturnType<typeof createOpenAICompatProvider>, request: AparteChatRequest) =>
    (provider.buildRequest!(request) as { body: Record<string, unknown> }).body;

describe('the reasoning level in the body', () => {
    it('writes a declared level as reasoning_effort, the field OpenAI-compatible servers read', () => {
        const ollama = createOpenAICompatProvider({ ...presets.OLLAMA, models: [GPT_OSS] });
        expect(bodyOf(ollama, ask({ reasoning: 'high' }))['reasoning_effort']).toBe('high');
    });

    it('sends nothing for a level the model does not declare: the server bounds what a page asks', () => {
        const server = createOpenAICompatProvider({ ...presets.OPENAI, models: [GPT_OSS] });
        const body = bodyOf(server, ask({ reasoning: 'max' }));
        expect(body).not.toHaveProperty('reasoning_effort');
        expect(body).not.toHaveProperty('reasoning');
    });

    it('sends nothing for a model it does not list, nor without a list', () => {
        const listed = createOpenAICompatProvider({ ...presets.OLLAMA, models: [GPT_OSS] });
        expect(bodyOf(listed, ask({ modelId: 'qwen3:8b', reasoning: 'high' }))).not.toHaveProperty('reasoning_effort');
        const bare = createOpenAICompatProvider({ ...presets.OLLAMA });
        expect(bodyOf(bare, ask({ reasoning: 'high' }))).not.toHaveProperty('reasoning_effort');
    });

    it('sends nothing when the request carries no level', () => {
        const ollama = createOpenAICompatProvider({ ...presets.OLLAMA, models: [GPT_OSS] });
        expect(bodyOf(ollama, ask())).not.toHaveProperty('reasoning_effort');
    });

    it('writes OpenRouter\'s reasoning object: an effort word, or a token budget', () => {
        const models: AparteAIModel[] = [
            { id: 'openai/gpt-5.5', name: 'GPT', reasoning: { options: [{ value: 'xhigh' }] } },
            { id: 'anthropic/claude', name: 'Claude', reasoning: { options: [{ value: 4096, label: 'Think' }] } },
        ];
        const openrouter = createOpenAICompatProvider({ ...presets.OPENROUTER, models });
        const word = bodyOf(openrouter, ask({ modelId: 'openai/gpt-5.5', reasoning: 'xhigh' }));
        expect(word['reasoning']).toEqual({ effort: 'xhigh' });
        expect(word).not.toHaveProperty('reasoning_effort');
        expect(bodyOf(openrouter, ask({ modelId: 'anthropic/claude', reasoning: 4096 }))['reasoning']).toEqual({ max_tokens: 4096 });
    });

    // A budget goes only where the API reads one. reasoning_effort takes words, and OpenAI, Ollama,
    // Mistral and the rest refuse a number there: it is not sent at all, and the developer is told.
    it('sends no token budget to a server that reads only effort words, and says so once', () => {
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
        const both: AparteAIModel = { id: 'gpt-oss:20b', name: 'gpt-oss', reasoning: { options: [{ value: 'high' }, { value: 8192 }] } };
        const ollama = createOpenAICompatProvider({ ...presets.OLLAMA, models: [both] });
        expect(bodyOf(ollama, ask({ reasoning: 8192 }))).not.toHaveProperty('reasoning_effort');
        bodyOf(ollama, ask({ reasoning: 8192 }));
        expect(warn).toHaveBeenCalledTimes(1);
        expect(bodyOf(ollama, ask({ reasoning: 'high' }))['reasoning_effort']).toBe('high');
    });

    it('writes a token budget the way llama.cpp and vLLM read it, and a word as reasoning_effort', () => {
        const models: AparteAIModel[] = [{ id: 'qwen3', name: 'Qwen3', reasoning: { options: [{ value: 'none' }, { value: 4096 }] } }];
        const llamacpp = createOpenAICompatProvider({ ...presets.LLAMACPP, models });
        const onLlama = bodyOf(llamacpp, ask({ modelId: 'qwen3', reasoning: 4096 }));
        expect(onLlama['reasoning_budget_tokens']).toBe(4096);
        expect(onLlama).not.toHaveProperty('reasoning_effort');
        expect(bodyOf(llamacpp, ask({ modelId: 'qwen3', reasoning: 'none' }))['reasoning_effort']).toBe('none');
        const vllm = createOpenAICompatProvider({ ...presets.VLLM, models });
        const onVllm = bodyOf(vllm, ask({ modelId: 'qwen3', reasoning: 4096 }));
        expect(onVllm['thinking_token_budget']).toBe(4096);
        expect(onVllm).not.toHaveProperty('reasoning_effort');
        expect(bodyOf(vllm, ask({ modelId: 'qwen3', reasoning: 'none' }))['reasoning_effort']).toBe('none');
    });

    it('takes the app\'s own writing for a server that reads something else', () => {
        const qwen: AparteAIModel = { id: 'qwen3', name: 'Qwen3', reasoning: { options: [{ value: 'off' }, { value: 'on' }] } };
        const llamacpp = createOpenAICompatProvider({
            ...presets.LLAMACPP, models: [qwen],
            reasoning: (value) => ({ chat_template_kwargs: { enable_thinking: value === 'on' } }),
        });
        const body = bodyOf(llamacpp, ask({ modelId: 'qwen3', reasoning: 'off' }));
        expect(body['chat_template_kwargs']).toEqual({ enable_thinking: false });
        expect(body).not.toHaveProperty('reasoning_effort');
    });

    it('writes a level the app\'s writing returns nothing for as reasoning_effort', () => {
        const mixed: AparteAIModel = { id: 'mixed', name: 'Mixed', reasoning: { options: [{ value: 'high' }, { value: 8192 }] } };
        const vllm = createOpenAICompatProvider({
            ...presets.VLLM, models: [mixed],
            reasoning: (value) => (typeof value === 'number' ? { thinking_token_budget: value } : undefined),
        });
        expect(bodyOf(vllm, ask({ modelId: 'mixed', reasoning: 'high' }))['reasoning_effort']).toBe('high');
        const budget = bodyOf(vllm, ask({ modelId: 'mixed', reasoning: 8192 }));
        expect(budget['thinking_token_budget']).toBe(8192);
        expect(budget).not.toHaveProperty('reasoning_effort');
    });

    it('never lets the writing replace a field of the request, and wins over a fixed extraBody', () => {
        const provider = createOpenAICompatProvider({
            id: 'x', baseURL: 'https://x.test/v1', models: [GPT_OSS],
            extraBody: { reasoning_effort: 'low' },
            reasoning: (value) => ({ reasoning_effort: value, model: 'another', stream: false }),
        });
        const body = bodyOf(provider, ask({ reasoning: 'high' }));
        expect(body['reasoning_effort']).toBe('high');
        expect(body['model']).toBe('gpt-oss:20b');
        expect(body['stream']).toBe(true);
        expect(bodyOf(provider, ask())['reasoning_effort']).toBe('low');
    });

    // OpenRouter lists, for each model, the efforts it takes and the one it runs at: the picker
    // offers exactly those, lightest first, with no list for the app to keep.
    const ROUTED = [
        { id: 'openai/gpt-5.6', name: 'GPT-5.6', reasoning: { supported_efforts: ['max', 'xhigh', 'high', 'medium', 'low', 'none'], default_effort: 'medium', mandatory: false } },
        { id: 'openai/gpt-oss-safeguard-20b', name: 'Safeguard', reasoning: { mandatory: true } },
        { id: 'mistralai/small', name: 'Small' },
    ];
    const listing = (data: unknown[]) => vi.fn().mockResolvedValue(new Response(
        JSON.stringify({ data }), { status: 200, headers: { 'Content-Type': 'application/json' } },
    ));

    it('reads the levels OpenRouter lists for each model, lightest first, and sends them', async () => {
        vi.stubGlobal('fetch', listing(ROUTED));
        const openrouter = createOpenAICompatProvider({ ...presets.OPENROUTER });
        const models = await openrouter.fetchModels!('sk-or-test');
        expect(models.find((m) => m.id === 'openai/gpt-5.6')?.reasoning).toEqual({
            options: ['none', 'low', 'medium', 'high', 'xhigh', 'max'].map((value) => ({ value })),
            default: 'medium',
        });
        // Reasoning it cannot set, and no reasoning at all: no picker.
        expect(models.find((m) => m.id === 'openai/gpt-oss-safeguard-20b')).not.toHaveProperty('reasoning');
        expect(models.find((m) => m.id === 'mistralai/small')).not.toHaveProperty('reasoning');
        // A level the list gives is sent with no model declared by the app; one it does not give is not.
        expect(bodyOf(openrouter, ask({ modelId: 'openai/gpt-5.6', reasoning: 'xhigh' }))['reasoning']).toEqual({ effort: 'xhigh' });
        expect(bodyOf(openrouter, ask({ modelId: 'openai/gpt-5.6', reasoning: 'minimal' }))).not.toHaveProperty('reasoning');
    });

    it('shows what a model runs at with nothing sent: none for one that does not reason by default', async () => {
        vi.stubGlobal('fetch', listing([
            { id: 'off/with-none', name: 'A', reasoning: { default_enabled: false, supported_efforts: ['high', 'low', 'none'], default_effort: 'low' } },
            { id: 'off/without-none', name: 'B', reasoning: { default_enabled: false, supported_efforts: ['high', 'low'], default_effort: 'low' } },
            { id: 'must/reason', name: 'C', reasoning: { mandatory: true, supported_efforts: ['high', 'low', 'none'], default_effort: 'high' } },
        ]));
        const models = await createOpenAICompatProvider({ ...presets.OPENROUTER }).fetchModels!('sk-or-test');
        const levels = (id: string) => models.find((m) => m.id === id)?.reasoning;
        expect(levels('off/with-none')).toEqual({ options: [{ value: 'none' }, { value: 'low' }, { value: 'high' }], default: 'none' });
        expect(levels('off/without-none')).toEqual({ options: [{ value: 'low' }, { value: 'high' }] });
        // A model that must reason rejects "none": it is not offered.
        expect(levels('must/reason')).toEqual({ options: [{ value: 'low' }, { value: 'high' }], default: 'high' });
    });

    it('reads nothing from a reasoning field of another shape', async () => {
        vi.stubGlobal('fetch', listing([
            { id: 'a', reasoning: true }, { id: 'b', reasoning: 'high' }, { id: 'c', reasoning: { effort: 'high' } },
            { id: 'd', reasoning: { supported_efforts: 'high' } }, { id: 'e', reasoning: { supported_efforts: [1, null, ''] } },
        ]));
        const models = await createOpenAICompatProvider({ ...presets.OPENROUTER }).fetchModels!('sk-or-test');
        expect(models.filter((m) => m.reasoning)).toEqual([]);
    });

    it('keeps the levels it read when a later list comes back empty, as the chat keeps its models', async () => {
        vi.stubGlobal('fetch', listing(ROUTED));
        const openrouter = createOpenAICompatProvider({ ...presets.OPENROUTER });
        await openrouter.fetchModels!('sk-or-test');
        vi.stubGlobal('fetch', listing([]));
        await openrouter.fetchModels!('sk-or-test');
        expect(bodyOf(openrouter, ask({ modelId: 'openai/gpt-5.6', reasoning: 'high' }))['reasoning']).toEqual({ effort: 'high' });
    });

    it('keeps the levels the app declared over the ones the list gives, to show and to send', async () => {
        vi.stubGlobal('fetch', listing(ROUTED));
        const declared: AparteAIModel = { id: 'openai/gpt-5.6', name: 'GPT-5.6', reasoning: { options: [{ value: 'low', label: 'Quick' }, { value: 'high', label: 'Deep' }] } };
        const openrouter = createOpenAICompatProvider({ ...presets.OPENROUTER, models: [declared] });
        const models = await openrouter.fetchModels!('sk-or-test');
        expect(models.find((m) => m.id === 'openai/gpt-5.6')?.reasoning).toEqual(declared.reasoning);
        expect(bodyOf(openrouter, ask({ modelId: 'openai/gpt-5.6', reasoning: 'max' }))).not.toHaveProperty('reasoning');
    });

    it('reports the levels a model declares on the list it fetches, by id', async () => {
        vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(
            JSON.stringify({ data: [{ id: 'gpt-oss:20b' }, { id: 'qwen3:8b' }] }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
        )));
        const ollama = createOpenAICompatProvider({ ...presets.OLLAMA, server: undefined, models: [GPT_OSS] });
        const models = await ollama.fetchModels!({});
        expect(models.find((m) => m.id === 'gpt-oss:20b')?.reasoning).toEqual(GPT_OSS.reasoning);
        expect(models.find((m) => m.id === 'qwen3:8b')).not.toHaveProperty('reasoning');
    });
});
