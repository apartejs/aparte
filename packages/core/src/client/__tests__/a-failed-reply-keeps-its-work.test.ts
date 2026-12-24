/**
 * A reply that fails after its tools have worked: a file is written, a command has run. What the model
 * reads next says so, or it starts the work again.
 */
import { describe, expect, it } from 'vitest';
import { AparteLogicConfig } from '../../config/logic-config.js';
import { measureContext } from '../../context/measure.js';
import type { AparteChatRequest, AparteStreamEvent } from '../../types/chat.js';
import type { AparteChatSession } from '../../types/session.js';
import { chat, open, says, settle, type Turn } from '../../session/__tests__/a-chat-in-node.js';
import { callsLeftOut, CUT_TOOL_TEXT, DROPPED_RESULT_TEXT, REFUSED_RESULT_TEXT } from '../wire-history.js';

const LONG = 'line\n'.repeat(400).trim();
const call = (id: string, name = 'read'): AparteStreamEvent => ({ type: 'tool_use', id, name, input: {} }) as AparteStreamEvent;
const fails = (status: number, code?: string): Turn => () => { throw Object.assign(new Error('no'), { status, ...(code ? { code } : {}) }); };
function withTools(run: (signal: AbortSignal) => Promise<string> = async () => LONG): AparteLogicConfig {
    const config = new AparteLogicConfig();
    for (const name of ['read', 'write']) {
        config.registerTool({ name, description: name, inputSchema: { type: 'object', properties: {} } }, async (c, signal) => ({ toolCallId: c.id, content: name === 'write' ? 'written' : await run(signal) }));
    }
    return config;
}
/** `role: words`, a call as `name()`, as the request carried them. */
const read = (request: AparteChatRequest | undefined): string[] => (request?.messages ?? []).map((m) => {
    const calls = (m.toolCalls ?? []).map((c) => `${c.name}()`).join(' ');
    return `${m.role}: ${[m.content, calls].filter(Boolean).join(' ')}`;
});
const once = { maxRetries: 0 };

describe('what the model reads after a reply that failed', () => {
    it('after a tool, for a reason that passes: its calls and their results, as of any reply', async () => {
        const { session, requests } = chat([[call('c1', 'write')], fails(503), [says('ok')]], once, withTools());
        await session.send('Fix the bug.');
        await session.send('continue');
        expect(read(requests[2])).toEqual(['user: Fix the bug.', 'assistant: write()', 'tool: written', 'user: continue']);
    });

    it('with no tool: nothing of it, as before', async () => {
        const { session, requests } = chat([fails(503), [says('ok')]], once);
        await session.send('one');
        await session.send('two');
        expect(read(requests[1])).toEqual(['user: one\n\ntwo']);
    });

    it('having filled the context: the question and the calls, and a word in place of each long result', async () => {
        const { session, requests } = chat([[call('c1'), call('c2', 'write')], fails(400, 'USAGE_CONTEXT_EXCEEDED'), [says('ok')]], once, withTools());
        await session.send('Fix the bug.');
        await session.send('continue');
        expect(read(requests[2])).toEqual(['user: Fix the bug.', 'assistant: read() write()', `tool: ${DROPPED_RESULT_TEXT}`, 'tool: written', 'user: continue']);
    });

    it('refused for what it holds: kept without its results, then with its calls only named, then gone, so the conversation is never stuck', async () => {
        const { session, requests } = chat([[call('c1')], fails(400), fails(400), fails(400), [says('ok')]], once, withTools());
        await session.send('one');
        await session.send('two');
        expect(read(requests[2])).toEqual(['user: one', 'assistant: read()', `tool: ${REFUSED_RESULT_TEXT}`, 'user: two']);
        await session.send('three');
        expect(read(requests[3])).toEqual(['user: one', `assistant: ${callsLeftOut(session.getMessages()[1]!)}`, 'user: three']);
        expect(callsLeftOut(session.getMessages()[1]!)).toContain('read.');
        await session.send('four');
        expect(read(requests[4])).toEqual(['user: four']);
    });

    it.each([
        ['stopped before its first word', async (session: AparteChatSession) => { const turn = session.send('two'); await settle(10); session.stop(); await turn; }, open().turn],
        ['that failed with its file', async (session: AparteChatSession) => { await session.send({ content: 'two', files: [new File(['x'], 'a.png', { type: 'image/png' })] }); }, () => { throw new TypeError('Failed to fetch'); }],
    ] as [string, (session: AparteChatSession) => Promise<void>, Turn][])('nor is it by a message %s in between: that says nothing of what is refused', async (how, between, turn) => {
        const config = withTools();
        const { session, requests } = chat([[call('c1')], fails(400), turn], once, config);
        const inner = config.getTransport();
        let refuses = false;
        config.setTransport({ chat: (...args: Parameters<typeof inner.chat>) => {
            const request = args[1] as AparteChatRequest;
            if (!refuses) return inner.chat(...args);
            requests.push(request);
            return request.messages.some((m) => m.toolCalls?.length) ? Promise.reject(Object.assign(new Error('no'), { status: 400 })) : Promise.resolve('ok');
        } } as never);
        await session.send('one');
        await between(session);
        expect(session.getMessages().at(-1)).toMatchObject(how.startsWith('stopped') ? { interrupted: 'user' } : { status: 'error' });
        // From here the provider refuses every history that holds the call.
        refuses = true;
        await session.send('three');
        expect(session.getMessages().at(-1)!.status).toBe('error');
        await session.send('four');
        expect(session.getMessages().at(-1)!.status).toBe('completed');
        expect(read(requests.at(-1)).join()).not.toContain('read()');
    });

    it.each(['stopped', 'out of time'] as const)('a call %s while it ran: it may have changed something', async (how) => {
        const config = withTools((signal) => new Promise((_, reject) => { signal.addEventListener('abort', () => reject(new DOMException('', 'AbortError'))); }));
        const { session, requests } = chat([[call('c1')], [says('ok')]], { ...once, ...(how === 'out of time' ? { toolTimeoutMs: 10 } : {}) }, config);
        const turn = session.send('one');
        await settle(30);
        if (how === 'stopped') session.stop();
        await turn;
        await session.send('two');
        expect(read(requests[1])).toEqual(['user: one', 'assistant: read()', `tool: ${CUT_TOOL_TEXT}`, 'user: two']);
    });
});

it('a send, a retry, an edit and the gauge read the same', async () => {
    const { session, requests, config } = chat([[call('c1')], fails(503), [says('a2')], [says('a2 again')], [says('a2 edited')], [says('a3')]], once, withTools());
    await session.send('u1');
    await session.send('u2');
    const [, , asked, reply] = session.getMessages();
    const before = ['user: u1', 'assistant: read()', `tool: ${LONG}`];
    await session.retry(reply!.id);
    await session.edit(asked!.id, 'u2 bis');
    await session.send('u3');
    expect(requests.slice(2).map((r) => read(r).slice(0, 3))).toEqual([before, before, before, before]);
    const { parts } = measureContext({ messages: session.getMessages().slice(0, 2), config });
    expect(parts.messages).toBeGreaterThan(LONG.length / 8);
});
