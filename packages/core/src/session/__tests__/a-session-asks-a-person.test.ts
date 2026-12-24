/**
 * What waits for a person, in a session with no page: an approval, a tool's question, and who can
 * answer them.
 *
 * @vitest-environment node
 */
import { describe, expect, it, vi } from 'vitest';
import type { AparteLogicConfig } from '../../config/logic-config.js';
import { requestUserInput } from '../../elicitation/index.js';
import type { AparteElicitationResult } from '../../elicitation/types.js';
import type { AparteStreamEvent } from '../../types/chat.js';
import type { AparteToolContext } from '../../types/tools.js';
import type { AparteChatSession, AparteSessionOptions, AparteWaiting, AparteWaitingAnswer } from '../../types/session.js';
import { chat, open, says, settle } from './a-chat-in-node.js';

const calls = (id: string, name: string, input = {}): AparteStreamEvent => ({ type: 'tool_use', id, name, input }) as AparteStreamEvent;
const statuses = (session: AparteChatSession): unknown[] => session.getMessages().at(-1)!.segments!.map((s) => (s as { status?: string }).status ?? (s as { content?: string }).content);
/** Two tools: one needs a yes, the other asks which colour. */
function shop(turns: Parameters<typeof chat>[0], options: Partial<AparteSessionOptions> = {}) {
    const ran: unknown[] = [], answers: (AparteElicitationResult | string)[] = [];
    const made = chat(turns, options);
    made.config.registerTool({ name: 'pay', description: 'Pay', inputSchema: { type: 'object', properties: {} }, needsApproval: true }, async (call) => { ran.push(call.input); return { toolCallId: call.id, content: 'paid' }; });
    const ask = async (config: AparteLogicConfig, context: AparteToolContext | undefined, signal?: AbortSignal): Promise<string> => {
        const answer = await config.requestUserInput({ message: 'Which?', target: context!.target!, options: [{ value: 'red', label: 'Red' }], ...(signal ? { signal } : {}) })
            .catch((error: { reason: string }) => error.reason);
        answers.push(answer);
        return typeof answer === 'string' ? answer : answer.action === 'accept' ? String(answer.content) : answer.action;
    };
    made.config.registerTool({ name: 'colour', description: 'Ask', inputSchema: { type: 'object', properties: {} } }, async (call, signal, context) =>
        ({ toolCallId: call.id, content: await ask(context!.config as AparteLogicConfig, context, signal) }));
    made.config.registerTool({ name: 'careless', description: 'Ask', inputSchema: { type: 'object', properties: {} } }, async (call, _signal, context) =>
        ({ toolCallId: call.id, content: await ask(made.config, context) }));
    /** Answer everything from the list, as an inbox does. */
    const inbox = (answer: (w: AparteWaiting) => AparteWaitingAnswer): AparteWaiting[] => {
        const seen: AparteWaiting[] = [];
        made.session.subscribe(() => { for (const w of made.session.getSnapshot().waiting) { seen.push(w); void made.session.answer(w.id, answer(w)); } });
        return seen;
    };
    return { ...made, ran, answers, inbox };
}

describe('a session that waits for a person', () => {
    it('an approval waits in the snapshot; a yes runs the call with what the answer adds, a no reaches the model', async () => {
        const { session, ran, requests } = shop([[calls('c1', 'pay', { euros: 3 })], [says('Paid.')], [calls('c2', 'pay')], [says('Fine.')]]);
        session.subscribe(() => {});
        const first = session.send('pay');
        await vi.waitFor(() => expect(session.getSnapshot().status).toBe('waiting'));
        const { waiting, runningId } = session.getSnapshot();
        expect(waiting).toMatchObject([{ kind: 'approval', id: 'c1', name: 'pay', input: { euros: 3 }, messageId: runningId, origin: 'live' }]);
        expect(await session.answer('c1', { action: 'accept', content: { note: 'ok' } })).toBe(true);
        expect(await session.answer('c1', { action: 'accept' })).toBe(false);
        await first;
        expect(ran).toEqual([{ euros: 3, note: 'ok' }]);
        expect(statuses(session)).toEqual(['resolved', 'Paid.']);

        const second = session.send('again');
        await vi.waitFor(() => expect(session.getSnapshot().waiting).toHaveLength(1));
        await session.answer(session.getSnapshot().waiting[0]!.id, { action: 'decline', reason: 'not today' });
        await second;
        expect(ran).toHaveLength(1);
        expect(JSON.stringify(requests.at(-1)!.messages)).toContain('not today');
    });

    it('a tool’s question waits there too, on a config with no page', async () => {
        const { session, answers, inbox } = shop([[calls('c1', 'colour')], [says('Red it is.')]]);
        const seen = inbox(() => ({ action: 'accept', content: 'red' }));
        await session.send('which');
        expect(seen).toMatchObject([{ kind: 'question', message: 'Which?', schema: { type: 'enum', options: [{ value: 'red', label: 'Red' }] } }]);
        expect(answers).toEqual([{ action: 'accept', content: 'red' }]);
        expect(statuses(session)).toEqual(['resolved', 'Red it is.']);
    });

    it('`requestUserInput`, the function a plugin calls, finds the same list', async () => {
        const { session, config } = shop([[calls('c1', 'plugin')], [says('ok')]]);
        let answer: unknown;
        config.registerTool({ name: 'plugin', description: 'Ask', inputSchema: { type: 'object', properties: {} } }, async (call, _signal, context) => {
            answer = await requestUserInput({ kind: 'approval', message: 'Sure?', target: context!.target!, options: [{ value: 'always', label: () => 'Always' }] });
            return { toolCallId: call.id, content: 'asked' };
        });
        session.subscribe(() => { for (const w of session.getSnapshot().waiting) void session.answer(w.id, { action: 'accept', content: 'always' }); });
        await session.send('go');
        expect(answer).toEqual({ action: 'accept', content: { option: 'always' } });
    });

    it('nobody reads the list: the question and the approval end, and the reply with them', async () => {
        const warn = vi.fn();
        const { session, ran, answers } = shop([[calls('c1', 'colour')], [calls('c2', 'pay')]], { ports: { warn } });
        expect((await session.send('go')).outcome).toBe('ended');
        expect(answers).toEqual(['no-presenter']);
        expect(ran).toEqual([]);
        expect(warn).toHaveBeenCalledWith(expect.stringContaining('nobody can be asked'));
        expect(session.getSnapshot()).toMatchObject({ status: 'idle', waiting: [] });
    });

    it('whoever read the list once may come back: it waits, until an answer or a Stop', async () => {
        const { session, ran } = shop([[calls('c1', 'pay')]]);
        session.subscribe(() => {})();
        const turn = session.send('pay');
        await settle(20);
        expect(session.getSnapshot().waiting).toHaveLength(1);
        session.stop();
        await turn;
        expect(ran).toEqual([]);
        expect(session.getSnapshot()).toMatchObject({ status: 'idle', waiting: [] });
    });

    it('Stop, and dispose, end a question that was asked with no signal', async () => {
        for (const end of ['stop', 'dispose'] as const) {
            const { session, answers } = shop([[calls('c1', 'careless')]]);
            session.subscribe(() => {});
            const turn = session.send('which');
            await vi.waitFor(() => expect(session.getSnapshot().waiting).toHaveLength(1));
            session[end]();
            await turn;
            expect(answers).toEqual(['aborted']);
            expect(session.getSnapshot().waiting).toEqual([]);
        }
    });

    it('a resolver of the app’s own is told which session asks', async () => {
        const about: unknown[] = [];
        const { session, ran } = shop([[calls('c1', 'pay')], [says('ok')]], { id: 'mine', approvalResolver: async (_call, _signal, context) => { about.push(context?.targetId); return { approved: true }; } });
        await session.send('pay');
        expect(about).toEqual(['mine']);
        expect(ran).toHaveLength(1);
    });

    it('`resume` has nothing to do in a conversation nothing waits in, and moves nothing', async () => {
        const one = open();
        const { session } = shop([one.turn]);
        const told = vi.fn();
        session.subscribe(told);
        expect(await session.resume()).toEqual({ outcome: 'refused', messageId: null });
        await settle();
        expect(told).not.toHaveBeenCalled();
    });
});
