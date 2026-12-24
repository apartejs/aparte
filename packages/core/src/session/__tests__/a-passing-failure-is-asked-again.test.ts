/**
 * The model's server lets go for a second in the middle of a long piece of work. The same step is asked
 * again, and the person sees a reply that took a little longer.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { runSubAgent, type StreamToolRun } from '@aparte/engine';
import { AparteLogicConfig } from '../../config/logic-config.js';
import type { AparteStreamEvent } from '../../types/chat.js';
import { chat, open, says, texts, type Turn } from './a-chat-in-node.js';

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); });

const refused = (status: number): Turn => () => { throw Object.assign(new Error(`HTTP ${status}`), { status }); };
const down: Turn = () => { throw new TypeError('Failed to fetch'); };
/** A 200 whose stream opens on an error, as OpenAI and OpenRouter say an overload. */
const opensOn = (code: string): Turn => [{ type: 'error', message: 'overloaded', code } as AparteStreamEvent];
const look: AparteStreamEvent = { type: 'tool_use', id: 'c1', name: 'look', input: {} } as AparteStreamEvent;
const withTool = (ran: string[] = []): AparteLogicConfig => {
    const config = new AparteLogicConfig();
    config.registerTool({ name: 'look', description: 'Look', inputSchema: { type: 'object', properties: {} } }, async (call) => { ran.push(call.id); return { toolCallId: call.id, content: 'seen' }; });
    return config;
};
const ends = (turn: Promise<unknown>): Promise<unknown> => vi.runAllTimersAsync().then(() => turn);

describe('a model call that fails before it says a word', () => {
    it.each([['429', refused(429)], ['503', refused(503)], ['500', refused(500)], ['the network', down], ['an error the stream opens on', opensOn('PROVIDER_UNAVAILABLE')]])('%s: asked again after a second, and the reply goes on', async (_what, failure) => {
        const { session, requests } = chat([failure, [says('here')]]);
        const turn = session.send('hi');
        await vi.advanceTimersByTimeAsync(990);
        expect(requests).toHaveLength(1);
        expect(session.getSnapshot().status).toBe('running');
        await vi.advanceTimersByTimeAsync(20);
        expect(requests).toHaveLength(2);
        await ends(turn);
        expect(texts(session)).toEqual(['hi', 'here']);
    });

    it('in the third step: each tool runs once, and the step asked again reads the same', async () => {
        const ran: string[] = [];
        const { session, requests } = chat([[look], [{ ...look, id: 'c2' } as AparteStreamEvent], down, refused(503), [says('done')]], {}, withTool(ran));
        await ends(session.send('work'));
        expect(ran).toEqual(['c1', 'c2']);
        expect(requests).toHaveLength(5);
        expect(requests[4]!.messages).toEqual(requests[2]!.messages);
        expect(texts(session)).toEqual(['work', 'done']);
    });

    it('three times: the reply ends on the error, after five seconds', async () => {
        const { session, requests } = chat([down, down, down, [says('never')]]);
        const turn = session.send('hi');
        await vi.advanceTimersByTimeAsync(5_010);
        await turn;
        expect(requests).toHaveLength(3);
        expect(session.getMessages().at(-1)).toMatchObject({ status: 'error' });
    });

    it.each([400, 401, 413])('%s says it will fail again: asked once', async (status) => {
        const { session, requests } = chat([refused(status), [says('never')]]);
        await ends(session.send('hi'));
        expect(requests).toHaveLength(1);
    });

    it.each([[0, 1], [1, 2], [4, 5]])('`maxRetries: %s`: %s requests', async (maxRetries, count) => {
        const { session, requests } = chat([down, down, down, down, down, down], { maxRetries });
        await ends(session.send('hi'));
        expect(requests).toHaveLength(count);
    });
});

describe('one that had begun', () => {
    it.each([['a word', says('half')], ['a tool call', look]])('%s: never asked again', async (_what, first) => {
        const broken = open();
        const { session, requests } = chat([broken.turn, [says('never')]], {}, withTool());
        const turn = session.send('hi');
        await vi.advanceTimersByTimeAsync(1);
        broken.put(first);
        await vi.advanceTimersByTimeAsync(1);
        broken.fail(new TypeError('Failed to fetch'));
        await ends(turn);
        expect(requests).toHaveLength(1);
        expect(session.getMessages().at(-1)).toMatchObject({ status: 'error' });
    });
});

it('Stop while it waits: nothing more is asked, at once', async () => {
    const { session, requests } = chat([down, [says('never')]]);
    const turn = session.send('hi');
    await vi.advanceTimersByTimeAsync(300);
    session.stop();
    await vi.advanceTimersByTimeAsync(0);
    await turn;
    expect(session.getMessages().at(-1)).toMatchObject({ status: 'completed', interrupted: 'user' });
    await vi.runAllTimersAsync();
    expect(requests).toHaveLength(1);
});

it('a call out of time ends the wait of the sub-agent it holds: its model is asked nothing more', async () => {
    const config = new AparteLogicConfig();
    config.registerTool({ name: 'delegate', description: 'Delegate', inputSchema: { type: 'object', properties: {} }, timeoutMs: 50 }, async (call, signal, context) => {
        const { text } = await runSubAgent((context as unknown as { run: StreamToolRun }).run, { request: { modelId: 'sub', messages: [{ role: 'user', content: 'x' }] } }, signal);
        return { toolCallId: call.id, content: text };
    });
    vi.spyOn(console, 'warn').mockImplementation(() => { /* the developer's */ });
    const { session, requests } = chat([[{ type: 'tool_use', id: 'a', name: 'delegate', input: {} } as AparteStreamEvent], down, [says('late')]], {}, config);
    await ends(session.send('go'));
    expect(requests).toHaveLength(2);
});
