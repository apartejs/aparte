/**
 * A whole conversation in Node: the session, a store, and ports written by hand. What a server, a
 * worker or a mobile app would hold.
 *
 * @vitest-environment node
 */
import { describe, expect, it, vi } from 'vitest';
import { AparteLogicConfig } from '../../config/logic-config.js';
import type { AparteChatRequest, AparteStreamEvent } from '../../types/chat.js';
import type { AparteMessage } from '../../types/models.js';
import { ChatSession } from '../chat-session.js';
import { ChatStore } from '../chat-store.js';
import type { AparteWaitingAnswer } from '../chat-waits.js';
import type { SessionPorts } from '../ports.js';

const said = (m: AparteMessage | undefined): string =>
    (m?.segments ?? []).map((s) => (s.type === 'tool_call' ? `<${s.status}>` : (s as { content?: string }).content ?? '')).join('') || (m?.content ?? '');
const says = (delta: string, finishReason?: 'length'): AparteStreamEvent[] =>
    [{ type: 'text', delta }, { type: 'done', ...(finishReason ? { finishReason } : {}) }] as AparteStreamEvent[];
const calls: AparteStreamEvent[] = [{ type: 'tool_use', id: 't1', name: 'pay', input: { euros: 3 } }, { type: 'done' }] as AparteStreamEvent[];

/** A chat with no page: what the model answers, in order; `ask`, the person. */
function chat(answers: (AparteStreamEvent[] | 'open')[], ask: () => Promise<AparteWaitingAnswer> = async () => ({ action: 'accept' })) {
    const config = new AparteLogicConfig();
    config.registerAIProvider({
        id: 'p', getMetadata: () => ({ id: 'p', name: 'P' }), getModels: () => [{ id: 'm', name: 'M' }], chat: async () => '',
        continueRequest: (request: AparteChatRequest, partial: string) => ({ ...request, messages: [...request.messages, { role: 'assistant', content: partial }] }),
    } as never);
    config.setModelConfig({ defaultProvider: 'p', defaultModel: 'm' });
    const paid: unknown[] = [];
    config.registerTool({ name: 'pay', description: 'Pay', inputSchema: { type: 'object', properties: {} }, needsApproval: true }, async (call) => { paid.push(call.input['euros']); return { toolCallId: call.id, content: 'paid' }; });
    const requests: AparteChatRequest[] = [];
    let cut = false;
    config.setTransport({
        chat: async (_provider: unknown, request: AparteChatRequest) => {
            requests.push(request);
            const answer = answers[requests.length - 1]!;
            return new ReadableStream<AparteStreamEvent>({
                start(out) {
                    if (answer === 'open') { out.enqueue({ type: 'text', delta: 'Half' } as AparteStreamEvent); return; }
                    for (const event of answer) out.enqueue(event);
                    out.close();
                },
                cancel() { cut = true; },
            });
        },
    } as never);
    const store = new ChatStore(() => config);
    store.waits.showIn(ask);
    const events: string[] = [];
    const ports: SessionPorts = {
        target: null,
        files: { attach: () => [], reopen: async () => undefined, dataUrl: async () => '', text: async () => '' },
        chatConfig: () => config, chatId: () => 'here', conversationId: () => undefined, autoReplies: () => true, canAsk: () => true,
        emitLifecycleEvent: (type) => { events.push(type.replace('aparte-message-', '')); },
        observe: () => false, toolStarting: () => {}, turnDone: () => { events.push('over'); }, runsElsewhere: () => false, warn: (message) => console.warn(message),
    };
    return {
        session: new ChatSession(store, config, {}, ports), store, requests, events, paid,
        get cut() { return cut; }, texts: () => store.getMessages().map(said),
    };
}

describe('a chat with no page', () => {
    it('has no document', () => expect(typeof document).toBe('undefined'));

    it('sends, and answers', async () => {
        const c = chat([says('hello')]);
        await c.session.send({ content: 'hi' });
        expect(c.texts()).toEqual(['hi', 'hello']);
        expect(c.store.getMessages()[1]).toMatchObject({ status: 'completed', isStreaming: false });
        expect(c.events).toEqual(['start', 'done', 'over']);
        expect(c.session.busy).toBe(false);
    });

    it('runs a tool once a person said yes, and tells the model', async () => {
        const c = chat([calls, says('done')]);
        await c.session.send({ content: 'pay' });
        expect(c.paid).toEqual([3]);
        expect(c.texts()).toEqual(['pay', '<resolved>done']);
        expect(c.requests[1]!.messages.at(-1)).toMatchObject({ role: 'tool', content: 'paid' });
    });

    it('ends the turn when nobody can be asked: the call does not run, nothing waits', async () => {
        const c = chat([calls, says('never')], async () => { throw Object.assign(new Error('nobody here'), { name: 'AbortError', reason: 'no-presenter' }); });
        await c.session.send({ content: 'pay' });
        expect(c.paid).toEqual([]);
        expect(c.requests).toHaveLength(1);
        expect(c.texts()[1]).toBe('<aborted>');
        expect(c.store.streamingId).toBeNull();
        expect(c.session.busy).toBe(false);
    });

    it('stops: the request is cut, what was written stays', async () => {
        const c = chat(['open']);
        const turn = c.session.send({ content: 'hi' });
        await vi.waitFor(() => expect(c.texts()[1]).toBe('Half'));
        expect(c.session.busy).toBe(true);
        c.session.stop();
        await turn;
        expect(c.cut).toBe(true);
        expect(c.texts()).toEqual(['hi', 'Half']);
        expect(c.events).toEqual(['start', 'aborted']);
    });

    it('regenerates beside the reply, and carries on one that was cut', async () => {
        const c = chat([says('first'), says('second', 'length'), says(' and more')]);
        await c.session.send({ content: 'hi' });
        await c.session.retry(c.store.headId!);
        expect(c.texts()).toEqual(['hi', 'second']);
        expect(c.store.getBranches(c.store.headId!)).toHaveLength(2);
        await c.session.continue(c.store.headId!);
        expect(c.texts()).toEqual(['hi', 'second and more']);
        expect(c.requests[2]!.messages.at(-1)).toEqual({ role: 'assistant', content: 'second' });
    });

    it('edits a question: what followed it goes', async () => {
        const c = chat([says('one'), says('two')]);
        await c.session.send({ content: 'hi' });
        await c.session.edit(c.store.getMessages()[0]!.id, 'hello');
        expect(c.texts()).toEqual(['hello', 'two']);
        expect(c.requests[1]!.messages).toEqual([{ role: 'user', content: 'hello' }]);
    });
});
