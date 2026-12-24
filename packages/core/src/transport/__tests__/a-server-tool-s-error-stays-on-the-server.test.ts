// @vitest-environment node
/**
 * A tool that throws on the server: its message can name a path, a host, a key. Neither the page nor the
 * model reads it, since the model may repeat it to whoever asked.
 */
import { webcrypto } from 'node:crypto';
import { afterEach, expect, it, vi } from 'vitest';
import { createAparteAgentHandler, type AparteAgentHandlerOptions } from '../agent-handler.js';
import type { AparteChatRequest } from '../../types/chat.js';

afterEach(() => { vi.restoreAllMocks(); });
const SECRET = 'connect ECONNREFUSED db.internal:5432 password=hunter2';

async function play(options: Partial<AparteAgentHandlerOptions>, handler: () => Promise<{ content: string; isError?: boolean }>) {
    const requests: AparteChatRequest[] = [];
    const said = vi.spyOn(console, 'error').mockImplementation(() => { /* read below */ });
    const handle = createAparteAgentHandler({
        providers: { p: { id: 'p', chat: async () => '' } as never },
        crypto: webcrypto.subtle as unknown as SubtleCrypto,
        authorize: () => true,
        secret: 'x'.repeat(32),
        tools: [{ tool: { name: 'query', description: 'Query', inputSchema: { type: 'object', properties: {} } }, handler: async (call) => ({ toolCallId: call.id, ...await handler() }) }],
        transport: {
            chat: async (_provider: unknown, request: AparteChatRequest) => {
                requests.push(structuredClone(request));
                const events = requests.length === 1 ? [{ type: 'tool_use', id: 'c1', name: 'query', input: {} }] : [{ type: 'text', delta: 'Sorry.' }];
                return new ReadableStream({ start(c) { for (const e of [...events, { type: 'done' }]) c.enqueue(e); c.close(); } });
            },
        } as never,
        ...options,
    } as AparteAgentHandlerOptions);
    const response = await handle(new Request('https://app.test/agent', {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ v: 1, providerId: 'p', messageId: 'r', request: { modelId: 'm', stream: true, messages: [{ role: 'user', content: 'how many?' }] } }),
    }));
    const wire = await response.text();
    return { wire, requests, log: said.mock.calls.flat().map((x) => (x instanceof Error ? x.message : String(x))).join(' ') };
}

it('the page and the model read that it failed, this server’s console reads why, and the reply goes on', async () => {
    const { wire, requests, log } = await play({}, async () => { throw new Error(SECRET); });
    expect(requests[1]!.messages.at(-1)).toMatchObject({ role: 'tool', content: 'The tool failed.' });
    expect(wire).toContain('Sorry.');
    expect(wire + JSON.stringify(requests)).not.toMatch(/hunter2|db\.internal/);
    expect(log).toContain(SECRET);
    expect(log).toContain('query');
});

it('what the handler says itself (`isError`) goes out as it is, to both', async () => {
    const { wire, requests } = await play({}, async () => ({ content: 'No table named users.', isError: true }));
    expect(requests[1]!.messages.at(-1)).toMatchObject({ content: 'No table named users.' });
    expect(wire).toContain('No table named users.');
    expect(wire).toContain('tool-failed');
});

it('`onToolError` says it in the app’s words, or ends the run: the page then reads nothing of the error', async () => {
    const own = await play({ onToolError: (_error, call) => `${call.name} is not available now.` }, async () => { throw new Error(SECRET); });
    expect(own.requests[1]!.messages.at(-1)).toMatchObject({ content: 'query is not available now.' });
    const ended = await play({ onToolError: () => undefined }, async () => { throw new Error(SECRET); });
    expect(ended.requests).toHaveLength(1);
    expect(ended.wire).toContain('run-error');
    expect(ended.wire).not.toMatch(/hunter2|db\.internal/);
});
