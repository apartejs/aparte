// @vitest-environment node
/**
 * A server that sends no ids has its calls numbered anew in each reply (`aparte-call-1`): a local model.
 * The conversation then goes to a vendor that refuses a request where two calls share an id (Anthropic:
 * "`tool_use` ids must be unique"). Each call of a request has its own, in what a chat writes and in what it saved before.
 */
import { expect, it } from 'vitest';
import type { AparteChatRequest, AparteStreamEvent } from '../../types/chat.js';
import type { AparteMessage } from '../../types/models.js';
import { chat, says, settle } from '../../session/__tests__/a-chat-in-node.js';
import { wireMessages } from '../wire-history.js';

const look = (page: number): AparteStreamEvent => ({ type: 'tool_use', id: 'aparte-call-1', name: 'look', input: { page } }) as AparteStreamEvent;
/** The calls a request holds, then the results, each by its id. */
const ids = (request: AparteChatRequest | undefined): [string[], string[]] => [
    (request?.messages ?? []).flatMap((m) => (m.toolCalls ?? []).map((c) => c.id)),
    (request?.messages ?? []).flatMap((m) => (m.role === 'tool' ? [m.toolCallId!] : [])),
];
function page(...turns: AparteStreamEvent[][]) {
    // A message sent past a question goes at once, as in a page.
    const made = chat(turns, { whenBusy: 'replace', maxRetries: 0 });
    made.config.registerTool({ name: 'look', description: 'Look', inputSchema: { type: 'object', properties: {} } }, async (c) => ({ toolCallId: c.id, content: `page ${String(c.input['page'])}` }));
    return made;
}

it('two replies, the same id from the server: two ids, in every request that carries both', async () => {
    const { session, requests } = page([look(1)], [says('one')], [look(2)], [says('two')], [says('three')]);
    await session.send('a');
    await session.send('b');
    await session.send('c');
    for (const request of requests) {
        const [calls, results] = ids(request);
        expect(new Set(calls).size).toBe(calls.length);
        expect(results).toEqual(calls);
    }
    expect(requests.at(-1)!.messages.filter((m) => m.role === 'tool').map((m) => m.content)).toEqual(['page 1', 'page 2']);
    // Said once, for good: a request starts with the messages of the one before.
    const before = requests[3]!.messages, last = requests[4]!.messages;
    expect(last.slice(0, before.length)).toEqual(before);
});

it('a conversation saved before, whose replies share one: the same', async () => {
    const reply = (id: string, n: number): AparteMessage => ({ id, role: 'assistant', content: '', timestamp: n, status: 'completed', segments: [
        { id: 'tool-aparte-call-1', type: 'tool_call', status: 'resolved', result: `page ${n}`, toolCall: { id: 'aparte-call-1', name: 'look', input: { page: n } } },
        { id: `t${n}`, type: 'text', content: `read ${n}` },
    ] as never });
    const { session, requests } = page([look(3)], [says('ok')]);
    session.setMessages([{ id: 'u1', role: 'user', content: 'a', timestamp: 1 }, reply('r1', 1), { id: 'u2', role: 'user', content: 'b', timestamp: 3 }, reply('r2', 2)]);
    await session.send('c');
    const [calls, results] = ids(requests.at(-1));
    expect(calls).toHaveLength(3);
    expect(new Set(calls).size).toBe(3);
    expect(results).toEqual(calls);
    expect(requests.at(-1)!.messages.filter((m) => m.role === 'tool').map((m) => m.content)).toEqual(['page 1', 'page 2', 'page 3']);
});

it('two calls of one step saved under one id: each has its own answer', () => {
    const row = (n: number) => ({ id: `s${n}`, type: 'tool_call', status: 'resolved', result: `page ${n}`, toolCall: { id: 'c1', name: 'look', input: { page: n } } });
    const wire = wireMessages([
        { id: 'u', role: 'user', content: 'go', timestamp: 1 },
        { id: 'a', role: 'assistant', content: '', timestamp: 2, status: 'completed', segments: [row(1), row(2), { id: 't', type: 'text', content: 'ok' }] as never },
    ]);
    const [calls, results] = ids({ messages: wire } as AparteChatRequest);
    expect(new Set(calls).size).toBe(2);
    expect(results).toEqual(calls);
});

it('a reply that goes on, after one that was still being written when it was asked for: its calls keep the ids of its rows', async () => {
    const { session, requests, config } = page([look(1)], [look(2)], [says('two')]);
    // The first reply waits on its question, and the person writes past it.
    config.registerTool({ name: 'look', description: 'Look', inputSchema: { type: 'object', properties: {} }, needsApproval: true }, async (c) => ({ toolCallId: c.id, content: `page ${String(c.input['page'])}` }));
    session.subscribe(() => {});
    const waits = async (): Promise<void> => { for (let n = 0; n < 200 && session.getSnapshot().waiting.length === 0; n++) await settle(2); };
    void session.send('one');
    await waits();
    const down = config.getTransport();
    void session.send('two');
    for (let n = 0; n < 200 && requests.length < 2; n++) await settle(2);
    await settle(10);
    await waits();
    let failing = true;
    config.setTransport({ chat: (...args: Parameters<typeof down.chat>) => { if (failing) { requests.push(args[1] as AparteChatRequest); throw new TypeError('Failed to fetch'); } return down.chat(...args); } } as never);
    void session.answer(session.getSnapshot().waiting[0]!.id, { action: 'accept' });
    for (let n = 0; n < 400 && session.getMessages().at(-1)!.status !== 'error'; n++) await settle(5);
    failing = false;
    await session.continue(session.getMessages().at(-1)!.id);
    const own = session.getMessages().at(-1)!.segments!.flatMap((s) => (s.type === 'tool_call' ? [(s as { toolCall: { id: string } }).toolCall.id] : []));
    const [calls, results] = ids(requests.at(-1));
    expect(new Set(calls).size).toBe(calls.length);
    expect(results).toEqual(calls);
    expect(calls.slice(-1)).toEqual(own);
});
