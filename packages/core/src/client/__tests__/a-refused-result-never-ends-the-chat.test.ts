/**
 * A tool gives a result the provider refuses, and its error names no code aparté knows. Every request
 * after it carries that result: the conversation must not be refused for ever (R7).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AparteLogicConfig } from '../../config/logic-config.js';
import { AparteError, AparteErrorCode } from '../../types/errors.js';
import type { AparteChatRequest, AparteStreamEvent } from '../../types/chat.js';
import { chat, says, settle, type Turn } from '../../session/__tests__/a-chat-in-node.js';
import { callsLeftOut, DROPPED_RESULT_TEXT, REFUSED_RESULT_TEXT } from '../wire-history.js';

beforeEach(() => { vi.spyOn(console, 'warn').mockImplementation(() => {}); });
afterEach(() => { vi.restoreAllMocks(); });

const LONG = 'line\n'.repeat(400).trim();
const call = (id: string): AparteStreamEvent => ({ type: 'tool_use', id, name: 'read', input: {} }) as AparteStreamEvent;
const once = { maxRetries: 0 };
/** `refuse` says how a request that carries the long result fails. `null`: it is answered. */
function provider(turns: Turn[], refuse: (request: AparteChatRequest) => Turn | null, run: () => Promise<string> = async () => LONG) {
    const config = new AparteLogicConfig();
    config.registerTool({ name: 'read', description: 'Read', inputSchema: { type: 'object', properties: {} } }, async (c) => ({ toolCallId: c.id, content: await run() }));
    const made = chat(turns, once, config);
    const inner = config.getTransport();
    config.setTransport({ chat: async (...args: Parameters<typeof inner.chat>) => {
        const request = args[1] as AparteChatRequest;
        const refused = refuse(request);
        if (typeof refused !== 'function') return inner.chat(...args);
        made.requests.push(request);
        return refused();
    } } as never);
    return made;
}
const holdsIt = (request: AparteChatRequest): boolean => request.messages.some((m) => m.role === 'tool' && m.content === LONG);
const throws = (error: object): Turn => () => { throw Object.assign(new Error('Request exceeds the maximum size'), error); };
const inTheStream: Turn = () => new ReadableStream({ start(c) { c.enqueue({ type: 'error', message: 'Bad Request' }); c.close(); } });
const read = (request: AparteChatRequest | undefined): string[] => (request?.messages ?? []).map((m) => `${m.role}: ${[m.content, ...(m.toolCalls ?? []).map((c) => `${c.name}()`)].filter(Boolean).join(' ')}`);
const statuses = (session: ReturnType<typeof chat>['session']): unknown[] => session.getMessages().filter((m) => m.role === 'assistant').map((m) => m.status);

describe('the result of a tool is refused for a reason nobody named', () => {
    it.each([
        ['thrown', throws({})],
        ['written in the stream', inTheStream],
        ['said by an agent on a server', throws(new AparteError('The agent run failed.', AparteErrorCode.PROVIDER_ERROR, { code: 'AGENT_RUN_FAILED' }))],
    ] as [string, Turn][])('%s: one message is lost, and the next goes through without the result', async (_how, refusal) => {
        const { session, requests } = provider([[call('c1')], [says('ok')], [says('ok again')]], (r) => (holdsIt(r) ? refusal : null));
        await session.send('one');
        await session.send('two');
        await session.send('three');
        expect(statuses(session)).toEqual(['error', 'error', 'completed']);
        expect(read(requests.at(-1))).toEqual(['user: one', 'assistant: read()', `tool: ${REFUSED_RESULT_TEXT}`, 'user: two\n\nthree']);
        // And for good: a request never holds it again.
        await session.send('four');
        expect(statuses(session).at(-1)).toBe('completed');
        expect(holdsIt(requests.at(-1)!)).toBe(false);
    });

    it.each([
        ['a short one, which nothing replaces', (r: AparteChatRequest) => r.messages.some((m) => m.role === 'tool' && m.content === 'bad\u0000byte')],
        ['the call itself', (r: AparteChatRequest) => r.messages.some((m) => m.toolCalls?.length)],
    ])('%s: the calls are only named, and the chat goes on', async (_what, holds) => {
        const { session, requests } = provider([[call('c1')], [says('ok')]], (r) => (holds(r) ? throws({}) : null), async () => 'bad\u0000byte');
        for (const said of ['one', 'two', 'three', 'four']) await session.send(said);
        expect(statuses(session)).toEqual(['error', 'error', 'error', 'completed']);
        // However long the provider then fails for a reason nobody knows, what was called stays known.
        expect(read(requests.at(-1))).toEqual(['user: one', `assistant: ${callsLeftOut(session.getMessages()[1]!)}`, 'user: two\n\nthree\n\nfour']);
    });

    it('Retry on the message that failed goes through too', async () => {
        const { session, requests } = provider([[call('c1')], [says('ok')]], (r) => (holdsIt(r) ? throws({}) : null));
        await session.send('one');
        await session.send('two');
        await session.retry(session.getMessages().at(-1)!.id);
        expect(session.getMessages().at(-1)!.status).toBe('completed');
        expect(read(requests.at(-1))).toEqual(['user: one', 'assistant: read()', `tool: ${REFUSED_RESULT_TEXT}`, 'user: two']);
    });

    it('Retry again and again takes one more thing out each time', async () => {
        const { session, requests } = provider([[call('c1')], [says('ok')]], (r) => (r.messages.some((m) => m.toolCalls?.length) ? throws({}) : null), async () => 'short');
        await session.send('one');
        await session.send('two');
        for (let n = 0; n < 2; n++) await session.retry(session.getMessages().at(-1)!.id);
        expect(statuses(session)).toEqual(['error', 'completed']);
        expect(read(requests.at(-1))[1]).toContain('Tools were called here: read.');
    });

    it('a network that drops takes nothing out, however often', async () => {
        const down = (): never => { throw new TypeError('Failed to fetch'); };
        const { session, requests } = chat([[call('c1')], down, down, down, [says('ok')]], once, (() => {
            const config = new AparteLogicConfig();
            config.registerTool({ name: 'read', description: 'Read', inputSchema: { type: 'object', properties: {} } }, async (c) => ({ toolCallId: c.id, content: LONG }));
            return config;
        })());
        for (const said of ['one', 'two', 'three', 'four']) await session.send(said);
        expect(read(requests.at(-1))).toEqual(['user: one', 'assistant: read()', `tool: ${LONG}`, 'user: two\n\nthree\n\nfour']);
    });

    it('nor does a failure of the page before the request leaves: its key, a file it cannot read', async () => {
        const config = new AparteLogicConfig();
        config.registerTool({ name: 'read', description: 'Read', inputSchema: { type: 'object', properties: {} } }, async (c) => ({ toolCallId: c.id, content: LONG }));
        let locked = false;
        const { session, requests } = chat([[call('c1')], throws({ code: 'NET_ERROR' }), [says('ok')]], { ...once, keyResolver: () => { if (locked) throw new Error('the vault is locked'); return 'k'; } }, config);
        await session.send('one');
        locked = true;
        for (const said of ['two', 'three']) await session.send(said);
        locked = false;
        await session.send('four');
        expect(read(requests.at(-1))).toContain(`tool: ${LONG}`);
    });

    it('a model that answered since has read it: a later failure takes nothing out', async () => {
        let down = false;
        const { session, requests } = provider([[call('c1')], throws({}), [says('I read it.')], [says('ok')]], () => (down ? throws({}) : null));
        await session.send('one');
        await session.send('two');
        down = true;
        await session.send('three');
        down = false;
        await session.send('four');
        expect(read(requests.at(-1))).toContain(`tool: ${LONG}`);
    });
});

describe('messages refused for their own words', () => {
    const own = (r: AparteChatRequest): Turn | null => (String(r.messages.at(-1)!.content).startsWith('forbidden') ? throws({ code: 'PROVIDER_POLICY' }) : null);
    const mailed = async (): Promise<string> => 'mail sent to Bob';
    it('a reply that had nothing to add after its tool was accepted: it stays whole', async () => {
        const { session, requests } = provider([[call('c1')], [], [says('Yes.')]], own, mailed);
        for (const said of ['mail Bob', 'forbidden 1', 'forbidden 2', 'forbidden 3', 'did you mail Bob?']) await session.send(said);
        expect(read(requests.at(-1))).toEqual(['user: mail Bob', 'assistant: read()', 'tool: mail sent to Bob', 'user: did you mail Bob?']);
    });
    it('a reply stopped right after its tool: what it had called stays known', async () => {
        let reading = false;
        const { session, requests } = provider([[call('c1')], () => { reading = true; return new ReadableStream({}); }, [says('Yes.')]], own, mailed);
        const turn = session.send('mail Bob');
        await vi.waitFor(() => expect(reading).toBe(true));
        session.stop();
        await turn;
        for (const said of ['forbidden 1', 'forbidden 2', 'did you mail Bob?']) await session.send(said);
        expect(read(requests.at(-1))).toEqual(['user: mail Bob', `assistant: ${callsLeftOut(session.getMessages()[1]!)}`, 'user: did you mail Bob?']);
    });
});

describe('the result was never read by the model, and the reply did not end on a refusal', () => {
    it('stopped once its tool had answered: refused for its size, the next message goes through', async () => {
        let reading = false;
        const { session, requests } = provider([[call('c1')], () => { reading = true; return new ReadableStream({}); }, [says('ok')]], (r) => (holdsIt(r) && reading ? throws({ status: 413 }) : null));
        const turn = session.send('one');
        await vi.waitFor(() => expect(reading).toBe(true));
        session.stop();
        await turn;
        await session.send('two');
        await session.send('three');
        expect(session.getMessages().at(-1)!.status).toBe('completed');
        expect(read(requests.at(-1))).toEqual(['user: one', 'assistant: read()', `tool: ${REFUSED_RESULT_TEXT}`, 'user: three']);
    });

    it.each([['out of time', { timeoutMs: 20 }], ['past its own turns', { maxTurns: 1 }]])('a tool %s ended the reply, after another had read something long: the next message goes through', async (how, own) => {
        const slow = { type: 'tool_use', id: 'c2', name: 'slow', input: {} } as AparteStreamEvent;
        const { session, requests, config } = provider(how === 'out of time' ? [[call('c1'), slow], [says('ok')]] : [[call('c1')], [call('c3'), slow], [says('ok')]], (r) => (holdsIt(r) && r.messages.at(-1)!.role === 'user' ? throws({ status: 413 }) : null));
        config.registerTool({ name: 'slow', description: 'Slow', inputSchema: { type: 'object', properties: {} }, ...own }, () => new Promise(() => {}));
        await session.send('one');
        expect(session.getMessages().at(-1)!.status).toBe('completed');
        await session.send('two');
        await session.send('three');
        expect(session.getMessages().at(-1)!.status).toBe('completed');
        expect(holdsIt(requests.at(-1)!)).toBe(false);
    });

    it('stopped once its tool had answered, with words written behind the call: the next message goes through', async () => {
        let reading = false;
        const { session, requests } = provider([[call('c1'), says('I read it now.')], () => { reading = true; return new ReadableStream({}); }, [says('ok')]], (r) => (holdsIt(r) && reading ? throws({ status: 413 }) : null));
        const turn = session.send('one');
        await vi.waitFor(() => expect(reading).toBe(true));
        session.stop();
        await turn;
        await session.send('two');
        await session.send('three');
        expect(session.getMessages().at(-1)!.status).toBe('completed');
        expect(holdsIt(requests.at(-1)!)).toBe(false);
    });

    it('cut by the network, then too long for the context: the next message goes through', async () => {
        let first = true;
        const { session, requests } = provider([[call('c1')], [says('ok')]], (r) => {
            if (!holdsIt(r)) return null;
            if (first) { first = false; return () => { throw new TypeError('Failed to fetch'); }; }
            return throws({ code: 'USAGE_CONTEXT_EXCEEDED' });
        });
        await session.send('one');
        await session.send('two');
        await session.send('three');
        await settle();
        expect(session.getMessages().at(-1)!.status).toBe('completed');
        expect(read(requests.at(-1))).toEqual(['user: one', 'assistant: read()', `tool: ${DROPPED_RESULT_TEXT}`, 'user: three']);
    });
});
