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
import { AparteDirectTransport } from '../../transport/direct-transport.js';
import type { AparteAIModel, AparteChatRequest, AparteMessage, AparteReasoning, AparteSegment } from '../../types/index.js';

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
        // The continuation is handed the level its reply recorded; the pick since is another one.
        let given: AparteChatRequest | undefined;
        const turn = turnWith([{ id: 'm', name: 'M', reasoning: LEVELS }], 'low', {
            continueRequest: (request: AparteChatRequest, partial: string) => {
                given = request;
                return { ...request, messages: [...request.messages, { role: 'assistant', content: partial }] };
            },
        });
        await turn.run('m', { continued: { partial: 'The capital is' }, reasoning: 'high' });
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

/*
 * A level is a setting of the turn, like its temperature: the reply records the one it ran at,
 * and the two ways a reply goes on after the fact — Continue, and a pause resumed after a
 * reload — go on at THAT level, not at whatever is picked by then (another level, or none
 * after the reload, since the pick is not saved).
 */
describe('a reply goes on at the level it ran at', () => {
    const HIGH_AND_LOW: AparteAIModel[] = [{ id: 'm', name: 'M', reasoning: LEVELS }];

    function chatOn(initial: AparteMessage[] = []) {
        const sent: AparteChatRequest[] = [];
        const messages: AparteMessage[] = structuredClone(initial);
        const cfg = new AparteConfig();
        cfg.registerAIProvider({
            id: 'p', getMetadata: () => ({ id: 'p', name: 'P' }),
            getModels: () => HIGH_AND_LOW,
            chat: async (request: AparteChatRequest) => { sent.push(request); return 'words'; },
            continueRequest: (request: AparteChatRequest, partial: string) => ({
                ...request, messages: [...request.messages, { role: 'assistant', content: partial }],
            }),
        } as never);
        cfg.setModelConfig({ defaultProvider: 'p', defaultModel: 'm' });
        cfg.setKeyProvider(() => '');
        cfg.setTransport(new AparteDirectTransport({ byok: true }));
        const last = () => messages.at(-1)!;
        const el = Object.assign(document.createElement('div'), {
            id: 'chat',
            getMessages: () => messages,
            getMessage: (id: string) => messages.find((m) => m.id === id),
            appendMessage: (m: AparteMessage) => { messages.push({ ...m }); },
            updateMessage: (id: string, u: Partial<AparteMessage>) => { const m = messages.find((x) => x.id === id); if (m) Object.assign(m, u); },
            addSegment: (s: AparteSegment) => { last().segments = [...(last().segments ?? []), { ...s }]; },
            updateSegment: (id: string, u: Partial<AparteSegment>) => {
                last().segments = last().segments?.map((s) => (s.id === id ? ({ ...s, ...u } as AparteSegment) : s));
            },
            updateLastMessage: () => {}, typeName: () => {}, setUsage: () => {}, setStep: () => {},
        });
        const runs: AparteChatRequest[] = [];
        const client = new AparteClient({ config: cfg, autoRegister: false, targetResolver: () => el as never });
        const resumer = new AparteClient({
            config: cfg, autoRegister: false, targetResolver: () => el as never,
            streamRunner: async (opts: { baseRequest: AparteChatRequest; emitter: (e: unknown) => void }) => {
                runs.push(opts.baseRequest);
                opts.emitter({ type: 'run-start' });
                opts.emitter({ type: 'run-done' });
                return undefined;
            },
            approvalResolver: async () => ({ approved: true }),
        } as never);
        const c = client as unknown as { _beginUserTurn(): void; _handleSend(e: Event): Promise<void>; _handleContinue(e: Event): Promise<void> };
        return {
            cfg, sent, runs, messages, el, resumer,
            send: async () => { c._beginUserTurn(); await c._handleSend(new CustomEvent('aparte-send', { detail: { content: 'go' } })); },
            continueReply: (id: string) => c._handleContinue(new CustomEvent('aparte-continue', { detail: { messageId: id, targetId: 'chat' } })),
        };
    }

    it('records the level on the reply, beside its model, and none where the model declares it not', async () => {
        const chat = chatOn();
        chat.cfg.setModelConfig({ reasoning: 'high' });
        await chat.send();
        expect(chat.messages.at(-1)!.model).toEqual({ providerId: 'p', modelId: 'm', reasoning: 'high' });

        chat.cfg.setModelConfig({ reasoning: 'max' });
        await chat.send();
        expect(chat.messages.at(-1)!.model).toEqual({ providerId: 'p', modelId: 'm' });
    });

    const question: AparteMessage = { id: 'u1', role: 'user', content: 'Explain', timestamp: 1 };
    const cutAt = (reasoning?: AparteReasoning): AparteMessage => ({
        id: 'a1', role: 'assistant', content: '', timestamp: 2, status: 'completed', finishReason: 'length',
        model: { providerId: 'p', modelId: 'm', ...(reasoning !== undefined ? { reasoning } : {}) },
        segments: [{ id: 's1', type: 'text', content: 'First,' } as AparteSegment],
    });

    it('Continue sends the level the reply ran at, not the one picked since', async () => {
        const chat = chatOn([question, cutAt('high')]);
        chat.cfg.setModelConfig({ reasoning: 'low' });
        await chat.continueReply('a1');
        expect(chat.sent[0]?.reasoning).toBe('high');
    });

    it('Continue sends no level for a reply that ran without one, whatever is picked since', async () => {
        const chat = chatOn([question, cutAt()]);
        chat.cfg.setModelConfig({ reasoning: 'low' });
        await chat.continueReply('a1');
        expect(chat.sent[0]).toBeDefined();
        expect(chat.sent[0]).not.toHaveProperty('reasoning');
    });

    it('a pause resumed after a reload runs at the level the reply recorded, with nothing picked', async () => {
        const paused: AparteMessage = {
            id: 'a1', role: 'assistant', content: '', timestamp: 2, status: 'completed',
            model: { providerId: 'p', modelId: 'm', reasoning: 'high' },
            segments: [{
                id: 'tool-c1', type: 'tool_call', status: 'awaiting-approval',
                toolCall: { id: 'c1', name: 'write', input: {} }, deferred: { reason: 'approval', ticket: 'T' },
            } as AparteSegment],
        };
        const chat = chatOn([question, paused]);
        expect(await chat.resumer.resumeDeferred(chat.el as never)).toBe(true);
        expect(chat.runs[0]?.reasoning).toBe('high');
    });
});
