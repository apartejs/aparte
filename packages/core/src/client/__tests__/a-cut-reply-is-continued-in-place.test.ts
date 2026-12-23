// @vitest-environment jsdom
/**
 * `aparte-continue`: a reply cut off (at the model's length limit, or by the page closing on
 * it) is continued in place. The provider that wrote it builds the request (`continueRequest`,
 * core writes no words of its own to the model), the request says what it is
 * (`_meta.continuation`), and the words that come add to the reply's last segment: no new
 * branch, and the reply keeps the model it records. Only the last reply, only a cut one, only
 * on a provider that declares it, and never where the model runs elsewhere.
 */
import { describe, it, expect, afterEach, vi } from 'vitest';
import { AparteClient } from '../aparte-client.js';
import { AparteConfig } from '../../config/aparte-config.js';
import { AparteDirectTransport } from '../../transport/direct-transport.js';
import type { AparteChatRequest, AparteMessage, AparteSegment } from '../../types/index.js';

const cleanups: (() => void)[] = [];
afterEach(() => {
    while (cleanups.length) cleanups.pop()!();
    vi.restoreAllMocks();
});

const question: AparteMessage = { id: 'u1', role: 'user', content: 'What is the capital of France?', timestamp: 1 };
const cut = (over: Partial<AparteMessage> = {}): AparteMessage => ({
    id: 'a1', role: 'assistant', content: '', timestamp: 2, status: 'completed', finishReason: 'length',
    model: { providerId: 'p', modelId: 'm-1' },
    segments: [{ id: 's1', type: 'text', content: 'The capital of France is' } as AparteSegment],
    ...over,
});

interface Opened { sent: AparteChatRequest[]; messages: AparteMessage[]; client: AparteClient; continueReply(id?: string): Promise<void>; clickAgain(id: string): void }

interface OpenOptions {
    declares?: boolean;
    refuses?: boolean;
    runner?: boolean;
    /** The provider asks anew (a user message after the reply so far) instead of prefilling. */
    prompt?: boolean;
    /** What the model answers, or how it fails. */
    answer?: () => Promise<string>;
}

function open(transcript: AparteMessage[], opts: OpenOptions = {}): Opened {
    const sent: AparteChatRequest[] = [];
    const messages: AparteMessage[] = transcript.map((m) => ({ ...m, segments: m.segments?.map((s) => ({ ...s })) }));
    const cfg = new AparteConfig();
    cfg.registerAIProvider({
        id: 'p',
        getMetadata: () => ({ id: 'p', name: 'P' }),
        getModels: () => [{ id: 'm-1', name: 'M' }],
        chat: async (request: AparteChatRequest) => { sent.push(request); return opts.answer ? opts.answer() : ' Paris.'; },
        ...(opts.declares === false ? {} : {
            continueRequest: (request: AparteChatRequest, partial: string) => (opts.refuses ? null : {
                ...request, messages: [
                    ...request.messages, { role: 'assistant', content: partial },
                    ...(opts.prompt ? [{ role: 'user' as const, content: 'Go on.' }] : []),
                ],
            }),
        }),
    } as never);
    cfg.setModelConfig({ defaultProvider: 'p', defaultModel: 'm-default' });
    cfg.setKeyProvider(() => '');
    cfg.setTransport(new AparteDirectTransport({ byok: true }));
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const byId = (id: string) => messages.find((m) => m.id === id);
    const active = () => messages.at(-1)!;
    const el = Object.assign(document.createElement('div'), {
        id: 'chat',
        getMessages: () => messages,
        getMessage: (id: string) => byId(id),
        appendMessage: (m: AparteMessage) => { messages.push({ ...m }); },
        addSiblingOf: (_of: string, m: AparteMessage) => { messages.push({ ...m }); return m.id; },
        updateMessage: (id: string, u: Partial<AparteMessage>) => { const m = byId(id); if (m) Object.assign(m, u); },
        addSegment: (s: AparteSegment) => { active().segments = [...(active().segments ?? []), { ...s }]; },
        updateSegment: (id: string, u: Partial<AparteSegment>) => {
            active().segments = active().segments?.map((s) => (s.id === id ? ({ ...s, ...u } as AparteSegment) : s));
        },
        updateLastMessage: () => {}, typeName: () => {}, setUsage: () => {}, setStep: () => {},
    });
    const client = new AparteClient({
        config: cfg, autoRegister: false, targetResolver: () => el as never,
        ...(opts.runner ? { streamRunner: async () => undefined } : {}),
    } as never);
    cleanups.push(() => client.stop());
    /** The event the bubble sends, then the end of the turn it started, if it started one. */
    const fire = (id: string): void => {
        el.dispatchEvent(new CustomEvent('aparte-continue', { bubbles: true, composed: true, detail: { messageId: id, targetId: 'chat' } }));
    };
    const continueReply = async (id = 'a1'): Promise<void> => {
        let started = false;
        let ended = false;
        const listening = new AbortController();
        el.addEventListener('aparte-message-start', () => { started = true; }, { signal: listening.signal });
        for (const end of ['done', 'error', 'aborted']) {
            el.addEventListener(`aparte-message-${end}`, () => { ended = true; }, { signal: listening.signal });
        }
        document.body.append(el);
        client.start();
        try {
            fire(id);
            // A refused continuation says nothing: a macrotask is enough for one that runs to have started.
            await new Promise((resolve) => { setTimeout(resolve, 0); });
            if (started) await vi.waitFor(() => expect(ended).toBe(true), { interval: 1 });
            await new Promise((resolve) => { setTimeout(resolve, 0); });
        } finally {
            listening.abort();
            client.stop();
            el.remove();
        }
    };
    return { sent, messages, client, continueReply, clickAgain: fire };
}

describe('continuing a reply cut off at the length limit', () => {
    it('hears the button: a started client answers the aparte-continue the bubble sends', async () => {
        const chat = open([question, cut()]);
        chat.client.start();
        window.dispatchEvent(new CustomEvent('aparte-continue', { detail: { messageId: 'a1', targetId: 'chat' } }));
        await vi.waitFor(() => expect(chat.messages[1]!.segments).toEqual([expect.objectContaining({ content: 'The capital of France is Paris.' })]));
        expect(chat.sent).toHaveLength(1);
    });

    it('asks the provider that wrote it, with the reply so far after the history, and says it is a continuation', async () => {
        const chat = open([question, cut()]);
        await chat.continueReply();
        expect(chat.sent).toHaveLength(1);
        const request = chat.sent[0]!;
        expect(request.modelId).toBe('m-1');
        expect(request.messages.slice(-2)).toEqual([
            { role: 'user', content: 'What is the capital of France?' },
            { role: 'assistant', content: 'The capital of France is' },
        ]);
        expect(request._meta?.continuation).toEqual({ messageId: 'a1' });
    });

    it('adds the words to the reply\'s last sentence, in the same message, which keeps its model', async () => {
        const chat = open([question, cut()]);
        await chat.continueReply();
        expect(chat.messages).toHaveLength(2);
        const reply = chat.messages[1]!;
        expect(reply.segments).toEqual([expect.objectContaining({ id: 's1', type: 'text', content: 'The capital of France is Paris.' })]);
        expect(reply.status).toBe('completed');
        expect(reply.finishReason).toBeUndefined();
        expect(reply.model).toEqual({ providerId: 'p', modelId: 'm-1' });
    });

    it('sends a code block the reply stopped in as still open', async () => {
        const chat = open([question, cut({ segments: [
            { id: 's1', type: 'text', content: 'Here:' } as AparteSegment,
            { id: 's2', type: 'code', language: 'ts', content: 'const a = 1;\n' } as AparteSegment,
        ] })]);
        await chat.continueReply();
        expect(chat.sent[0]!.messages.at(-1)).toEqual({ role: 'assistant', content: 'Here:\n```ts\nconst a = 1;\n' });
    });

    it('keeps what the question asked with in the request, beside the continuation', async () => {
        const chat = open([{ ...question, metadata: { lang: 'fr' } }, cut()]);
        await chat.continueReply();
        expect(chat.sent[0]!._meta).toEqual({ lang: 'fr', continuation: { messageId: 'a1' } });
    });

    it('joins a new answer to the reply at a word: a request that asks anew is not carried on token for token', async () => {
        const chat = open([question, cut()], { prompt: true, answer: async () => 'Paris.' });
        await chat.continueReply();
        expect(chat.messages[1]!.segments).toEqual([expect.objectContaining({ id: 's1', content: 'The capital of France is Paris.' })]);
    });

    it('carries a prefilled reply on token for token: what the model writes is added as it is', async () => {
        const chat = open([question, cut({ segments: [{ id: 's1', type: 'text', content: 'The capital of Fr' } as AparteSegment] })], { answer: async () => 'ance is Paris.' });
        await chat.continueReply();
        expect(chat.messages[1]!.segments).toEqual([expect.objectContaining({ id: 's1', content: 'The capital of France is Paris.' })]);
    });

    it('runs one continuation at a time: a second click while the first is starting does nothing', async () => {
        let answer!: (text: string) => void;
        const chat = open([question, cut()], { answer: () => new Promise<string>((resolve) => { answer = resolve; }) });
        const first = chat.continueReply();
        chat.clickAgain('a1');
        await vi.waitFor(() => expect(chat.sent).toHaveLength(1));
        answer(' Paris.');
        await first;
        expect(chat.sent).toHaveLength(1);
        expect(chat.messages[1]!.segments).toEqual([expect.objectContaining({ content: 'The capital of France is Paris.' })]);
    });

    it('a continuation that fails leaves the reply cut, still offered to continue and still in the history, with the error under it', async () => {
        const chat = open([question, cut()], { answer: async () => { throw new Error('the server went away'); } });
        await chat.continueReply();
        const reply = chat.messages[1]!;
        expect(reply).toMatchObject({ status: 'completed', finishReason: 'length' });
        expect(reply.segments?.map((s) => s.type)).toEqual(['text', 'error']);
        // Continue again: the error goes, and the words add to the sentence, not to the error.
        const again = open(chat.messages, { answer: async () => ' Paris.' });
        await again.continueReply();
        expect(again.messages[1]!.segments).toEqual([expect.objectContaining({ id: 's1', content: 'The capital of France is Paris.' })]);
        expect(again.messages[1]!.status).toBe('completed');
    });

    it('continues a reply the page closed on, as one cut at the limit', async () => {
        const chat = open([question, cut({ finishReason: undefined, interrupted: 'page' })]);
        await chat.continueReply();
        expect(chat.sent).toHaveLength(1);
        expect(chat.messages[1]!.interrupted).toBeUndefined();
    });
});

describe('what is not continued', () => {
    it('a reply that ended, or that the person stopped', async () => {
        const chat = open([question, cut({ finishReason: undefined })]);
        await chat.continueReply();
        expect(chat.sent).toHaveLength(0);
    });

    it('a reply that is not the last message', async () => {
        const chat = open([question, cut(), { id: 'u2', role: 'user', content: 'And Spain?', timestamp: 3 }]);
        await chat.continueReply();
        expect(chat.sent).toHaveLength(0);
    });

    it('a reply whose provider does not say it can continue', async () => {
        const chat = open([question, cut()], { declares: false });
        await chat.continueReply();
        expect(chat.sent).toHaveLength(0);
    });

    it('a reply its provider says it cannot continue: the reply stays as it was', async () => {
        const chat = open([question, cut()], { refuses: true });
        await chat.continueReply();
        expect(chat.sent).toHaveLength(0);
        expect(chat.messages[1]).toMatchObject({ status: 'completed', finishReason: 'length' });
    });

    it('a reply that called a tool: the request would carry its words without the call and its result', async () => {
        const chat = open([question, cut({ segments: [
            { id: 's0', type: 'tool_call', toolName: 'search', toolCallId: 'c1', status: 'complete', input: {} } as unknown as AparteSegment,
            { id: 's1', type: 'text', content: 'The capital of France is' } as AparteSegment,
        ] })]);
        await chat.continueReply();
        expect(chat.sent).toHaveLength(0);
        expect(chat.messages[1]!.finishReason).toBe('length');
    });

    it('a reply cut before it wrote a word (it was reasoning)', async () => {
        const chat = open([question, cut({ segments: [{ id: 's0', type: 'thinking', content: 'Let me think' } as AparteSegment] })]);
        await chat.continueReply();
        expect(chat.sent).toHaveLength(0);
    });

    it('a reply where the model runs elsewhere (a runner keeps its own memory)', async () => {
        const chat = open([question, cut()], { runner: true });
        await chat.continueReply();
        expect(chat.sent).toHaveLength(0);
        expect(chat.messages[1]!.finishReason).toBe('length');
    });
});
