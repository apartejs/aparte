/**
 * What a chat waits for from a person is one list: an approval and a tool's question side by side,
 * each answered once, by whoever answers first.
 *
 * @vitest-environment node
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AparteConfig } from '../../config/aparte-config.js';
import { requestUserInput } from '../../elicitation/index.js';
import type { AparteChatRequest, AparteStreamEvent } from '../../types/chat.js';
import type { AparteToolCallSegment } from '../../types/segments.js';
import { ChatSession } from '../chat-session.js';
import { ChatStore, offerStore } from '../chat-store.js';
import type { ChatWaits } from '../chat-waits.js';
import type { SessionPorts } from '../ports.js';

const use = (id: string, name: string, input: Record<string, unknown> = {}): AparteStreamEvent => ({ type: 'tool_use', id, name, input }) as AparteStreamEvent;
const ask = (id: string, q: string): AparteStreamEvent => use(id, 'ask', { q });
const pay = (id: string): AparteStreamEvent => use(id, 'pay');
const says = (delta: string): AparteStreamEvent => ({ type: 'text', delta }) as AparteStreamEvent;

/** A chat in Node whose tools ask: `ask` a question as `ask_user` does, `pay` an approval. */
function chat(turns: AparteStreamEvent[][], { read = true } = {}) {
    const config = new AparteConfig();
    config.registerAIProvider({ id: 'p', getMetadata: () => ({ id: 'p', name: 'P' }), getModels: () => [{ id: 'm', name: 'M' }], chat: async () => '' } as never);
    config.setModelConfig({ defaultProvider: 'p', defaultModel: 'm' });
    const requests: AparteChatRequest[] = [];
    config.setTransport({
        chat: async (_provider: unknown, request: AparteChatRequest) => {
            requests.push(request);
            const turn = turns[requests.length - 1] ?? [];
            return new ReadableStream({ start(out) { for (const event of [...turn, { type: 'done' }]) out.enqueue(event); out.close(); } });
        },
    } as never);
    const ran: string[] = [];
    config.registerTool({ name: 'ask', description: 'x', inputSchema: { type: 'object' }, parallel: true }, async (call, signal, context) => {
        const answer = await requestUserInput({
            message: String(call.input['q']), schema: { type: 'enum', options: [{ value: 'red' }, { value: 'green' }] }, signal, target: context?.target ?? null,
        });
        ran.push(call.id);
        return { toolCallId: call.id, content: answer.action === 'accept' ? String(answer.content) : 'declined' };
    });
    config.registerTool({ name: 'pay', description: 'x', inputSchema: { type: 'object' }, needsApproval: true, parallel: true }, async (call) => {
        ran.push(call.id + JSON.stringify(call.input));
        return { toolCallId: call.id, content: 'paid' };
    });
    const store = new ChatStore(() => config);
    // What stands for the chat's element where there is none.
    const nowhere = { closest: () => nowhere, parentElement: null, [Symbol.for('aparte.instanceConfig')]: config };
    offerStore(nowhere, () => store);
    const ports: SessionPorts = {
        target: nowhere,
        files: { attach: () => [], reopen: async () => undefined, dataUrl: async () => '', text: async () => '' },
        chatConfig: () => config, chatId: () => undefined, conversationId: () => undefined, autoReplies: () => true, canAsk: () => false,
        emitLifecycleEvent: () => {}, observe: () => false, toolStarting: () => {}, turnDone: () => {}, runsElsewhere: () => false, warn: (message) => console.warn(message),
    };
    const session = new ChatSession(store, config, {}, ports);
    if (read) store.waits.watchedWhile(() => true);
    const toldTheModel = (): unknown[] => requests[1]!.messages.filter((m) => m.role === 'tool').map((m) => m.content);
    return { session, store, waits: store.waits, requests, ran, toldTheModel, send: () => session.send({ content: 'go' }) };
}
const waitingFor = (waits: ChatWaits, ...ids: unknown[]): Promise<void> => vi.waitFor(() => expect(waits.list.map((w) => w.id)).toEqual(ids));

afterEach(() => { vi.restoreAllMocks(); });

describe('what a chat waits for', () => {
    it('a question and an approval wait together in one turn, answered in any order, once each', async () => {
        const c = chat([[ask('q1', 'Which colour?'), pay('c1')], [says('Done.')]]);
        const turn = c.send();
        await vi.waitFor(() => expect(c.waits.list).toHaveLength(2));
        const [question, approval] = c.waits.list;
        expect(question).toMatchObject({ kind: 'question', message: 'Which colour?', schema: { type: 'enum' }, origin: 'live' });
        expect(approval).toMatchObject({ kind: 'approval', id: 'c1', name: 'pay', messageId: c.store.headId, origin: 'live' });
        expect(await c.waits.answer('c1', { action: 'accept', content: { eur: 5 } })).toBe(true);
        expect(await c.waits.answer('c1', { action: 'accept' })).toBe(false);
        expect(c.waits.list).toEqual([question]);
        await vi.waitFor(() => expect(c.ran).toEqual(['c1{"eur":5}']));
        expect(await c.waits.answer(question!.id, { action: 'accept', content: 'green' })).toBe(true);
        expect(await c.waits.answer(question!.id, { action: 'decline' })).toBe(false);
        await turn;
        expect(c.ran).toEqual(['c1{"eur":5}', 'q1']);
        expect(c.toldTheModel()).toEqual(['green', 'paid']);
        expect(c.waits.list).toEqual([]);
    });

    it('two questions at once: two entries, each its own answer', async () => {
        const c = chat([[ask('q1', 'One?'), ask('q2', 'Two?')], [says('Done.')]]);
        const turn = c.send();
        await vi.waitFor(() => expect(c.waits.list).toHaveLength(2));
        const [one, two] = c.waits.list;
        c.waits.answer(two!.id, { action: 'accept', content: 'green' });
        c.waits.answer(one!.id, { action: 'decline' });
        await turn;
        expect(c.toldTheModel()).toEqual(['declined', 'green']);
    });

    it('two approvals of one turn: one after the other, in the order the model wrote them', async () => {
        const c = chat([[pay('c1'), pay('c2')], [says('Done.')]]);
        const turn = c.send();
        await waitingFor(c.waits, 'c1');
        c.waits.answer('c1', { action: 'accept' });
        await waitingFor(c.waits, 'c2');
        c.waits.answer('c2', { action: 'accept' });
        await turn;
        expect(c.ran).toEqual(['c1{}', 'c2{}']);
    });

    it('a refusal hands the model the person’s own words', async () => {
        const c = chat([[pay('c1')], [says('Fine.')]]);
        const turn = c.send();
        await waitingFor(c.waits, 'c1');
        c.waits.answer('c1', { action: 'decline', reason: 'ask Marie first' });
        await turn;
        expect(c.ran).toEqual([]);
        expect(String(c.toldTheModel()[0])).toContain('ask Marie first');
    });

    it('Stop empties the list, both kinds; a late answer is told so', async () => {
        const c = chat([[ask('q1', 'One?'), pay('c1')]]);
        const turn = c.send();
        await vi.waitFor(() => expect(c.waits.list).toHaveLength(2));
        const ids = c.waits.list.map((w) => w.id);
        c.session.stop();
        await turn;
        expect(c.waits.list).toEqual([]);
        expect(await Promise.all(ids.map((id) => c.waits.answer(id, { action: 'accept' })))).toEqual([false, false]);
        expect(c.ran).toEqual([]);
    });

    it('an approval nobody can answer ends the turn, and says why to the developer', async () => {
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
        const c = chat([[says('I will pay. '), pay('c1')]], { read: false });
        await c.send();
        expect(c.ran).toEqual([]);
        expect(c.requests).toHaveLength(1);
        expect((c.store.getMessages().at(-1)!.segments!.at(-1) as AparteToolCallSegment).status).toBe('aborted');
        expect(warn.mock.calls.flat().join(' ')).toContain('nobody can be asked');
    });

    it('a view shows what waits already, and one that leaves takes its panel away: the question stays', async () => {
        const c = chat([[pay('c1')], [says('Done.')]]);
        const turn = c.send();
        await waitingFor(c.waits, 'c1');
        const shown: string[] = [];
        const view = (name: string) => (_item: unknown, _request: unknown, signal: AbortSignal) => {
            shown.push(name);
            signal.addEventListener('abort', () => shown.push(`${name} closed`));
            return new Promise<never>(() => {});
        };
        const leave = c.waits.showIn(view('panel'));
        expect(shown).toEqual(['panel']);
        leave();
        expect(shown).toEqual(['panel', 'panel closed']);
        expect(c.waits.list).toHaveLength(1);
        c.waits.showIn(view('other'));
        c.waits.answer('c1', { action: 'accept' });
        expect(shown.at(-1)).toBe('other closed');
        await turn;
        expect(c.ran).toEqual(['c1{}']);
    });
});
