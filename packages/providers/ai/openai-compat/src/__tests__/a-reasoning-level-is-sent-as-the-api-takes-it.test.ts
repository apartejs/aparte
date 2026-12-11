/**
 * `request.reasoning` written into the body the way the endpoint takes it, and only when THIS
 * provider's own model list declares that value for that model. The provider is what runs on the
 * server behind `createAparteChatHandler`, so its list is the server's declaration: a page that
 * sends `'max'` to a model declared up to `'high'` sends nothing.
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import type { AparteAIModel, AparteChatRequest } from '@aparte/core';
import { createOpenAICompatProvider, presets } from '../index';

afterEach(() => { vi.unstubAllGlobals(); });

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
