// @vitest-environment jsdom
/**
 * The reasoning level a person picked goes on the request (`request.reasoning`) only when the
 * model of THAT turn declares it (`AparteAIModel.reasoning`). Core never reads the value: it
 * compares it to the declared ones, so a word it has never heard of (`'xhigh'`, `'max'`) or a
 * token budget passes as it is, and a level picked for one model never reaches another.
 */
import { describe, it, expect } from 'vitest';
import { AparteClient } from '../aparte-client.js';
import { AparteConfig } from '../../config/index.js';
import type { AparteAIModel, AparteChatRequest, AparteReasoning } from '../../types/index.js';

const LEVELS: AparteAIModel['reasoning'] = {
    options: [{ value: 'low', label: 'Low' }, { value: 'high', label: 'High' }, { value: 'xhigh' }],
    default: 'low',
};

interface Turn { seen: () => AparteChatRequest | undefined; run: (modelId?: string, opts?: Record<string, unknown>) => Promise<void>; cfg: AparteConfig }

function turnWith(models: AparteAIModel[], chosen: AparteReasoning | undefined, extra: Record<string, unknown> = {}): Turn {
    const cfg = new AparteConfig();
    cfg.registerAIProvider({
        id: 'mock', getMetadata: () => ({ id: 'mock', name: 'M' }),
        getModels: () => models,
        ...extra,
    } as never);
    cfg.setModelConfig({ defaultProvider: 'mock', defaultModel: 'm', ...(chosen !== undefined ? { reasoning: chosen } : {}) });
    cfg.setKeyProvider(() => 'k');

    let seen: AparteChatRequest | undefined;
    cfg.setTransport({
        chat: (_provider: unknown, request: AparteChatRequest) => {
            seen = request;
            return new ReadableStream({
                start(controller) {
                    controller.enqueue({ type: 'done' });
                    controller.close();
                },
            });
        },
    } as never);

    const el = document.createElement('div');
    for (const m of ['updateMessage', 'addSegment', 'updateSegment', 'typeName', 'setUsage', 'updateLastMessage', 'getMessage']) {
        (el as unknown as Record<string, unknown>)[m] = () => undefined;
    }

    const client = new AparteClient({ config: cfg, autoRegister: false });
    return {
        cfg,
        seen: () => seen,
        run: (modelId = 'm', opts) => (client as unknown as { _streamTurn: (...a: unknown[]) => Promise<void> })
            ._streamTurn(el, 'assistant-1', cfg.getAIProvider('mock'), [{ role: 'user', content: 'hi' }], modelId, 'k', opts),
    };
}

describe('the reasoning level on the request', () => {
    it('carries the level the person picked when the model of the turn declares it', async () => {
        const turn = turnWith([{ id: 'm', name: 'M', reasoning: LEVELS }], 'high');
        await turn.run();
        expect(turn.seen()?.reasoning).toBe('high');
    });

    it('passes a word core has never heard of, as it is', async () => {
        const turn = turnWith([{ id: 'm', name: 'M', reasoning: LEVELS }], 'xhigh');
        await turn.run();
        expect(turn.seen()?.reasoning).toBe('xhigh');
    });

    it('leaves it out for a level the model does not declare', async () => {
        const turn = turnWith([{ id: 'm', name: 'M', reasoning: { options: [{ value: 'low' }] } }], 'high');
        await turn.run();
        expect(turn.seen()).toBeDefined();
        expect(turn.seen()).not.toHaveProperty('reasoning');
    });

    it('leaves it out for another model of the turn, which declares no level (regenerate with another model)', async () => {
        const turn = turnWith([{ id: 'm', name: 'M', reasoning: LEVELS }, { id: 'other', name: 'Other' }], 'high');
        await turn.run('other');
        expect(turn.seen()?.modelId).toBe('other');
        expect(turn.seen()).not.toHaveProperty('reasoning');
    });

    it('sends nothing when nothing was picked, even where the model declares a default', async () => {
        const turn = turnWith([{ id: 'm', name: 'M', reasoning: LEVELS }], undefined);
        await turn.run();
        expect(turn.seen()).toBeDefined();
        expect(turn.seen()).not.toHaveProperty('reasoning');
    });

    it('keeps a token budget a number, and does not match it to the same digits written as a word', async () => {
        const budgets = { options: [{ value: 0, label: 'Off' }, { value: 8192, label: 'Long' }] };
        const turn = turnWith([{ id: 'm', name: 'M', reasoning: budgets }], 8192);
        await turn.run();
        expect(turn.seen()?.reasoning).toBe(8192);

        const words = turnWith([{ id: 'm', name: 'M', reasoning: { options: [{ value: '8192' }] } }], 8192);
        await words.run();
        expect(words.seen()).not.toHaveProperty('reasoning');
    });

    it('reads the declaration from a list the provider fetched', async () => {
        const turn = turnWith([], 'high', {
            fetchModels: async () => [{ id: 'm', name: 'M', reasoning: LEVELS }],
        });
        await turn.cfg.refreshProviderModels('mock');
        await turn.run();
        expect(turn.seen()?.reasoning).toBe('high');
    });

    it('is on the request a requestInterceptor receives, which may change it', async () => {
        const cfg = turnWith([{ id: 'm', name: 'M', reasoning: LEVELS }], 'high');
        let intercepted: AparteChatRequest | undefined;
        const client = new AparteClient({
            config: cfg.cfg, autoRegister: false,
            requestInterceptor: (request: AparteChatRequest) => { intercepted = request; return { ...request, reasoning: 'low' }; },
        } as never);
        const el = document.createElement('div');
        for (const m of ['updateMessage', 'addSegment', 'updateSegment', 'typeName', 'setUsage', 'updateLastMessage', 'getMessage']) {
            (el as unknown as Record<string, unknown>)[m] = () => undefined;
        }
        await (client as unknown as { _streamTurn: (...a: unknown[]) => Promise<void> })
            ._streamTurn(el, 'assistant-1', cfg.cfg.getAIProvider('mock'), [{ role: 'user', content: 'hi' }], 'm', 'k');
        expect(intercepted?.reasoning).toBe('high');
        expect(cfg.seen()?.reasoning).toBe('low');
    });

    it('rides on a continuation: the provider builds it from a request that already carries the level', async () => {
        let given: AparteChatRequest | undefined;
        const turn = turnWith([{ id: 'm', name: 'M', reasoning: LEVELS }], 'high', {
            continueRequest: (request: AparteChatRequest, partial: string) => {
                given = request;
                return { ...request, messages: [...request.messages, { role: 'assistant', content: partial }] };
            },
        });
        await turn.run('m', { continued: { partial: 'The capital is' } });
        expect(given?.reasoning).toBe('high');
        expect(turn.seen()?.reasoning).toBe('high');
    });
});

describe('finding a model by provider and id', () => {
    it('reads the fetched list first, then the provider\'s own, and answers undefined for an unknown one', async () => {
        const cfg = new AparteConfig();
        cfg.registerAIProvider({
            id: 'p', getMetadata: () => ({ id: 'p', name: 'P' }),
            getModels: () => [{ id: 'static', name: 'Static' }, { id: 'both', name: 'Declared' }],
            fetchModels: async () => [{ id: 'both', name: 'Fetched' }],
        } as never);
        expect(cfg.getModel('p', 'both')?.name).toBe('Declared');
        await cfg.refreshProviderModels('p');
        expect(cfg.getModel('p', 'both')?.name).toBe('Fetched');
        expect(cfg.getModel('p', 'static')?.name).toBe('Static');
        expect(cfg.getModel('p', 'nope')).toBeUndefined();
        expect(cfg.getModel('nobody', 'both')).toBeUndefined();
    });
});

describe('the config announces the levels of the selected model', () => {
    it('notifies when a fetched list brings them, and not when a refresh brings the same again', async () => {
        const cfg = new AparteConfig();
        let answer: AparteAIModel[] = [{ id: 'm', name: 'M', contextWindow: 8000 }];
        cfg.registerAIProvider({
            id: 'p', getMetadata: () => ({ id: 'p', name: 'P' }),
            getModels: () => [],
            fetchModels: async () => answer,
        } as never);
        cfg.setModelConfig({ defaultProvider: 'p', defaultModel: 'm' });
        await cfg.refreshProviderModels('p');
        let heard = 0;
        cfg.subscribe(() => { heard++; });

        answer = [{ id: 'm', name: 'M', contextWindow: 8000, reasoning: { options: [{ value: 'low' }, { value: 'high' }] } }];
        await cfg.refreshProviderModels('p');
        expect(heard).toBe(1);
        expect(cfg.getCurrentModel()?.reasoning?.options).toHaveLength(2);

        answer = [{ id: 'm', name: 'M', contextWindow: 8000, reasoning: { options: [{ value: 'low' }, { value: 'high' }] } }];
        await cfg.refreshProviderModels('p');
        expect(heard).toBe(1);
    });
});
