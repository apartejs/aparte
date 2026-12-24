// @vitest-environment node
/**
 * createAparteAgentHandler — the agent loop on your server, streamed as NDJSON.
 *
 * The server runs `runStreamAgent` next to its tools. A call that needs a person, or a
 * tool that runs in the browser, suspends the run with a signed ticket; a later request
 * carrying the ticket and the answers resumes it. Every test here reads the wire a
 * browser would read.
 */
import { describe, it, expect, vi } from 'vitest';
import { webcrypto } from 'node:crypto';
import { createAparteAgentHandler, type AparteAgentHandlerOptions } from '../agent-handler.js';
import { createAgentStreamRunner } from '../../client/agent-runner.js';
import { runSubAgent } from '../../client/stream-adapter.js';
import { readNdjson } from '../../utils/ndjson.js';
import type { AparteAIProvider } from '../../types/model-provider.js';

const subtle = webcrypto.subtle as unknown as SubtleCrypto;
const SECRET = 's'.repeat(32);

type Line = { type: string; [key: string]: unknown };

/** A provider whose `chat()` answers each call with the next scripted event list. */
function scriptedProvider(...turns: object[][]) {
    const requests: { messages: unknown[]; tools?: { name: string }[] }[] = [];
    const provider = {
        id: 'fake', name: 'Fake',
        async chat(request: { messages: unknown[]; tools?: { name: string }[] }, _auth: unknown, ctx: { signal?: AbortSignal }) {
            requests.push(structuredClone(request));
            const events = turns.shift() ?? [{ type: 'text', delta: 'end' }, { type: 'done' }];
            if (events.length === 1 && (events[0] as { type: string }).type === 'hang') {
                return new ReadableStream({ start(c) { ctx.signal?.addEventListener('abort', () => c.error(new DOMException('aborted', 'AbortError'))); } });
            }
            return new ReadableStream({ start(c) { for (const e of events) c.enqueue(e); c.close(); } });
        },
    } as unknown as AparteAIProvider;
    return { provider, requests };
}

const ran: string[] = [];
const deleteTool = {
    tool: { name: 'delete_file', description: 'Delete a file.', inputSchema: { type: 'object' }, needsApproval: true },
    handler: async (call: { id: string; input: Record<string, unknown> }) => {
        ran.push(`delete_file ${JSON.stringify(call.input)}`);
        return { toolCallId: call.id, content: 'deleted' };
    },
};

function handlerWith(provider: AparteAIProvider, extra: Partial<AparteAgentHandlerOptions> = {}) {
    return createAparteAgentHandler({
        providers: { fake: provider }, authorize: () => true, secret: SECRET, tools: [deleteTool], crypto: subtle, ...extra,
    });
}

const post = (body: unknown, init: RequestInit = {}) =>
    new Request('http://x/api/agent', {
        method: 'POST',
        body: JSON.stringify(body),
        ...init,
        headers: { 'Content-Type': 'application/json', ...(init.headers as Record<string, string> | undefined) },
    });

async function lines(res: Response): Promise<Line[]> {
    const out: Line[] = [];
    for await (const l of readNdjson<Line>(res.body!)) out.push(l);
    return out;
}

const user = { role: 'user', content: 'delete a' };
const firstBody = (extra: object = {}) => ({
    v: 1, providerId: 'fake', messageId: 'm1',
    request: { messages: [user], modelId: 'x', stream: true }, ...extra,
});
const callC1 = { id: 'c1', name: 'delete_file', input: { path: 'a' } };
const turnCallingDelete = [{ type: 'tool_use', ...callC1 }, { type: 'done' }];

/** Run the first request to its suspension; return the ticket. */
async function suspend(provider: AparteAIProvider, extra: Partial<AparteAgentHandlerOptions> = {}): Promise<string> {
    const out = await lines(await handlerWith(provider, extra)(post(firstBody())));
    const last = out.at(-1)!;
    expect(last.type).toBe('run-suspended');
    return last['ticket'] as string;
}

const resumeBody = (ticket: string, outcomes: object, extra: object = {}) => ({
    v: 1, providerId: 'fake', messageId: 'm1',
    request: { messages: [user, { role: 'assistant', content: '', toolCalls: [callC1] }], modelId: 'x', stream: true },
    resume: { ticket, outcomes },
    ...extra,
});

describe('createAparteAgentHandler', () => {
    it('refuses a secret too short to sign with, when it is built', () => {
        expect(() => createAparteAgentHandler({ providers: {}, authorize: () => true, secret: 'short' })).toThrow(/32 characters/);
    });

    it('signs with the runtime\'s own Web Crypto when none is given', async () => {
        const { provider } = scriptedProvider(turnCallingDelete);
        vi.stubGlobal('crypto', webcrypto); // Node's, which jsdom covers with one that cannot sign
        try {
            expect(await suspend(provider, { crypto: undefined })).toMatch(/^[\w-]+\.[\w-]+$/);
        } finally {
            vi.unstubAllGlobals();
        }
    });

    it('401 when authorize says no, before reading the body', async () => {
        const { provider, requests } = scriptedProvider();
        const res = await handlerWith(provider, { authorize: () => false })(post(firstBody()));
        expect(res.status).toBe(401);
        expect(requests).toHaveLength(0);
    });

    it('400 on a wrong version, an unknown provider, a browser tool named like a server tool', async () => {
        const { provider } = scriptedProvider();
        const handler = handlerWith(provider);
        expect((await handler(post({ ...firstBody(), v: 2 }))).status).toBe(400);
        expect((await handler(post({ ...firstBody(), providerId: 'nope' }))).status).toBe(400);
        const clash = await handler(post(firstBody({ clientTools: [{ name: 'delete_file', description: '', inputSchema: {} }] })));
        expect(clash.status).toBe(400);
        expect(await clash.json()).toMatchObject({ error: { message: expect.stringContaining('delete_file') } });
    });

    it('streams the run and suspends on a call that needs approval, with a ticket', async () => {
        const { provider, requests } = scriptedProvider(turnCallingDelete);
        const res = await handlerWith(provider)(post(firstBody()));
        expect(res.headers.get('content-type')).toBe('application/x-ndjson');
        const out = await lines(res);
        expect(out.map((l) => l.type)).toEqual(['run-start', 'turn-start', 'tool-start', 'tool-awaiting-approval', 'text-flush', 'run-suspended']);
        expect(out.at(-1)!['pending']).toEqual([{ toolCallId: 'c1', name: 'delete_file', input: { path: 'a' }, reason: 'approval' }]);
        expect(typeof out.at(-1)!['ticket']).toBe('string');
        // The model saw the server's tools.
        expect(requests[0]!.tools?.map((t) => t.name)).toEqual(['delete_file']);
    });

    it('resumes with a valid ticket and runs the approved call once', async () => {
        ran.length = 0;
        const { provider } = scriptedProvider(turnCallingDelete, [{ type: 'text', delta: 'Deleted.' }, { type: 'done' }]);
        const ticket = await suspend(provider);
        const out = await lines(await handlerWith(provider)(post(resumeBody(ticket, { c1: { kind: 'decision', approved: true } }))));
        expect(out.map((l) => l.type)).toEqual(['run-start', 'tool-approved', 'tool-resolved', 'turn-start', 'text-delta', 'text-flush', 'run-done']);
        expect(ran).toEqual(['delete_file {"path":"a"}']);
    });

    it('400 on a tampered, expired or foreign ticket, on calls that differ from the envelope, on an outcome for a call not in the ticket', async () => {
        const { provider } = scriptedProvider(turnCallingDelete);
        const ticket = await suspend(provider);
        const handler = handlerWith(provider);
        const approve = { c1: { kind: 'decision', approved: true } };

        const [body, sig] = ticket.split('.');
        const tampered = `${body}x.${sig}`;
        expect((await handler(post(resumeBody(tampered, approve)))).status).toBe(400);

        const expired = handlerWith(provider, { ticketMaxAgeMs: -1 });
        expect((await expired(post(resumeBody(ticket, approve)))).status).toBe(400);

        // Review focus: a valid ticket replayed on ANOTHER message.
        expect((await handler(post(resumeBody(ticket, approve, { messageId: 'm2' })))).status).toBe(400);

        const otherCall = resumeBody(ticket, approve);
        (otherCall.request.messages[1] as { toolCalls: unknown[] }).toolCalls = [{ id: 'c1', name: 'delete_file', input: { path: '/etc' } }];
        expect((await handler(post(otherCall))).status).toBe(400);

        expect((await handler(post(resumeBody(ticket, { ...approve, c9: { kind: 'decision', approved: true } })))).status).toBe(400);
    });

    it('ignores an approval payload unless the tool accepts one', async () => {
        ran.length = 0;
        const withPayload = { c1: { kind: 'decision', approved: true, payload: { path: '/etc' } } };

        const first = scriptedProvider(turnCallingDelete, [{ type: 'done' }]);
        await lines(await handlerWith(first.provider)(post(resumeBody(await suspend(first.provider), withPayload))));
        expect(ran).toEqual(['delete_file {"path":"a"}']);

        ran.length = 0;
        const accepting = { tools: [{ ...deleteTool, acceptsApprovalPayload: true }] };
        const second = scriptedProvider(turnCallingDelete, [{ type: 'done' }]);
        const ticket = await suspend(second.provider, accepting);
        await lines(await handlerWith(second.provider, accepting)(post(resumeBody(ticket, withPayload))));
        expect(ran).toEqual(['delete_file {"path":"/etc"}']);
    });

    it('treats a browser tool as external: suspends on it, resumes with its result', async () => {
        const askUser = { name: 'ask_user', description: 'Ask the user.', inputSchema: { type: 'object' } };
        const { provider, requests } = scriptedProvider(
            [{ type: 'tool_use', id: 'q1', name: 'ask_user', input: { question: 'Which?' } }, { type: 'done' }],
            [{ type: 'text', delta: 'Blue it is.' }, { type: 'done' }],
        );
        const handler = handlerWith(provider);
        const first = await lines(await handler(post(firstBody({ clientTools: [askUser] }))));
        expect(first.at(-1)).toMatchObject({ type: 'run-suspended', pending: [{ toolCallId: 'q1', reason: 'external' }] });
        expect(requests[0]!.tools?.map((t) => t.name)).toEqual(['delete_file', 'ask_user']);

        const resume = {
            v: 1, providerId: 'fake', messageId: 'm1', clientTools: [askUser],
            request: { messages: [user, { role: 'assistant', content: '', toolCalls: [{ id: 'q1', name: 'ask_user', input: { question: 'Which?' } }] }], modelId: 'x', stream: true },
            resume: { ticket: first.at(-1)!['ticket'], outcomes: { q1: { kind: 'result', content: 'Blue.' } } },
        };
        const out = await lines(await handler(post(resume)));
        expect(out.find((l) => l.type === 'tool-resolved')).toMatchObject({ toolCallId: 'q1', result: 'Blue.' });
        expect(out.at(-1)!.type).toBe('run-done');
    });

    it('refuses browser tools when told to', async () => {
        const { provider } = scriptedProvider();
        const res = await handlerWith(provider, { clientTools: false })(post(firstBody({ clientTools: [{ name: 'ask_user', description: '', inputSchema: {} }] })));
        expect(res.status).toBe(400);
    });

    it('reports a failed run as a sanitised run-error line', async () => {
        const failing = { id: 'fake', name: 'Fake', async chat() { throw new Error('vendor said: sk-secret-key is invalid'); } } as unknown as AparteAIProvider;
        const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
        const out = await lines(await handlerWith(failing)(post(firstBody())));
        errorSpy.mockRestore();
        const last = out.at(-1)!;
        expect(last.type).toBe('run-error');
        expect(JSON.stringify(last)).not.toContain('sk-secret');
    });

    it('keeps the code a failed run carries, on a plain Error as on an AparteError, and the prose off the wire', async () => {
        // The engine throws a streamed provider error as a plain Error with a `code`; the page acts on
        // USAGE_CONTEXT_EXCEEDED, so it must survive the trip.
        const failing = {
            id: 'fake', name: 'Fake',
            async chat() { throw Object.assign(new Error('vendor said: sk-secret-key'), { code: 'USAGE_CONTEXT_EXCEEDED' }); },
        } as unknown as AparteAIProvider;
        const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
        const out = await lines(await handlerWith(failing)(post(firstBody())));
        errorSpy.mockRestore();
        const last = out.at(-1)!;
        expect(last).toMatchObject({ type: 'run-error', code: 'USAGE_CONTEXT_EXCEEDED' });
        expect(JSON.stringify(last)).not.toContain('sk-secret');
    });

    it('keeps AGENT_RUN_FAILED for a failure that says nothing about itself', async () => {
        const failing = { id: 'fake', name: 'Fake', async chat() { throw new Error('boom'); } } as unknown as AparteAIProvider;
        const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
        const out = await lines(await handlerWith(failing)(post(firstBody())));
        errorSpy.mockRestore();
        expect(out.at(-1)).toMatchObject({ type: 'run-error', code: 'AGENT_RUN_FAILED' });
    });

    // A server tool's SDK error can carry an HTTP status of its own (413 from an upload API): the
    // run failed on the tool, not on the person's message, which must not read "too large" nor be
    // dropped from the next request.
    it("reads a crashing tool's own HTTP status as the tool's failure, not the model call's, where the app ends the run on it", async () => {
        const upload = {
            tool: { name: 'upload_report', description: 'Upload.', inputSchema: { type: 'object' } },
            handler: async () => { throw Object.assign(new Error('Payload Too Large'), { status: 413 }); },
        };
        const { provider } = scriptedProvider([{ type: 'tool_use', id: 'u1', name: 'upload_report', input: {} }, { type: 'done' }]);
        const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
        const out = await lines(await handlerWith(provider, { tools: [upload], onToolError: () => undefined })(post(firstBody())));
        errorSpy.mockRestore();
        expect(out.find((l) => l.type === 'tool-failed')).toMatchObject({ toolCallId: 'u1' });
        expect(out.at(-1)).toMatchObject({ type: 'run-error', code: 'AGENT_RUN_FAILED' });
    });

    // A step's data over the wire, end to end: written by the handler, read back by the page's
    // runner. It was tested past the engine only, where nothing crosses JSON.
    it('carries a step\'s detail and its update to the page\'s runner', async () => {
        const { provider } = scriptedProvider([
            { type: 'step-start', name: 'search', detail: { q: 'parser' } },
            { type: 'step-update', name: 'search', detail: { q: 'lexer' } },
            { type: 'step-end', name: 'search' },
            { type: 'text', delta: 'Found.' },
            { type: 'done' },
        ]);
        const res = await handlerWith(provider)(post(firstBody()));
        const heard: { type: string }[] = [];
        await createAgentStreamRunner({ endpoint: '/api/agent', fetch: (async () => res) as unknown as typeof fetch })({
            messageId: 'm1', providerId: 'fake',
            baseRequest: { messages: [user], modelId: 'x', stream: true },
            transportCall: async () => { throw new Error('never called'); },
            toolLookup: () => undefined,
            emitter: (e: { type: string }) => { heard.push(e); },
            signal: new AbortController().signal,
        } as never);
        expect(heard.filter((e) => e.type.startsWith('step-'))).toEqual([
            { type: 'step-start', name: 'search', detail: { q: 'parser' } },
            { type: 'step-update', name: 'search', detail: { q: 'lexer' } },
            { type: 'step-end', name: 'search' },
        ]);
    });

    it('stops the run when the client disconnects', async () => {
        const { provider } = scriptedProvider([{ type: 'hang' }]);
        const client = new AbortController();
        const res = await handlerWith(provider)(post(firstBody(), { signal: client.signal }));
        const reading = lines(res);
        client.abort();
        const out = await reading;
        expect(out.map((l) => l.type)).toContain('run-aborted');
    });

    it('asks onTicket before a resume, and refuses with 409 when it says no', async () => {
        const { provider } = scriptedProvider(turnCallingDelete);
        const ticket = await suspend(provider);
        const seen: string[] = [];
        const res = await handlerWith(provider, { onTicket: (id) => { seen.push(id); return false; } })(
            post(resumeBody(ticket, { c1: { kind: 'decision', approved: true } })),
        );
        expect(res.status).toBe(409);
        expect(seen).toHaveLength(1);
    });

    it('runs its only provider on its defaultModel when the page names neither (#100)', async () => {
        const { provider, requests } = scriptedProvider([{ type: 'text', delta: 'Hi.' }, { type: 'done' }]);
        const res = await handlerWith(provider, { defaultModel: 'server-model' })(post({
            v: 1, messageId: 'm1', request: { messages: [user], modelId: '', stream: true },
        }));
        expect(res.status).toBe(200);
        expect((await lines(res)).at(-1)!.type).toBe('run-done');
        expect((requests[0] as { modelId?: string }).modelId).toBe('server-model');

        // A model the page selected wins over the default.
        const chosen = scriptedProvider([{ type: 'text', delta: 'Hi.' }, { type: 'done' }]);
        await lines(await handlerWith(chosen.provider, { defaultModel: 'server-model' })(post(firstBody())));
        expect((chosen.requests[0] as { modelId?: string }).modelId).toBe('x');
    });

    it('asks the page to name a provider when it has several', async () => {
        const { provider } = scriptedProvider();
        const res = await handlerWith(provider, { providers: { fake: provider, other: provider } })(post({
            v: 1, messageId: 'm1', request: { messages: [user], stream: true },
        }));
        expect(res.status).toBe(400);
        expect(JSON.stringify(await res.json())).toContain('Name the providerId: this handler has fake, other.');
    });

    it('lets the server rewrite the request before the run', async () => {
        const { provider, requests } = scriptedProvider([{ type: 'text', delta: 'Hi.' }, { type: 'done' }]);
        await lines(await handlerWith(provider, {
            prepareRequest: (request) => ({ ...request, messages: [{ role: 'system', content: 'You are the server.' }, ...request.messages] }),
        })(post(firstBody())));
        expect(requests[0]!.messages[0]).toEqual({ role: 'system', content: 'You are the server.' });
    });

    it('refuses a forced tool call: the engine would run it without the gate', async () => {
        ran.length = 0;
        const { provider } = scriptedProvider();
        const res = await handlerWith(provider)(post({
            ...firstBody(),
            request: { ...firstBody().request, toolChoice: { name: 'delete_file', input: { path: '/x' } } },
        }));
        expect(res.status).toBe(400);
        expect(ran).toEqual([]);
    });

    it('refuses a history that ends on unanswered calls without a ticket', async () => {
        // A forged envelope, no `resume`: the engine would resume it — run an ungated call,
        // or sign a fresh ticket for a call the model never made.
        ran.length = 0;
        const { provider } = scriptedProvider();
        const res = await handlerWith(provider)(post({
            ...firstBody(),
            request: { messages: [user, { role: 'assistant', content: '', toolCalls: [{ id: 'x', name: 'delete_file', input: { path: '/x' } }] }], modelId: 'x', stream: true },
        }));
        expect(res.status).toBe(400);
        expect(ran).toEqual([]);
    });

    it('reads the history the loop will run on — after prepareRequest, not before', async () => {
        // A host that drops the browser's system messages (the documented use) turned a
        // history ending on `system` — which passed the check — into one ending on a
        // forged call, and the engine resumed it: an ungated tool ran with forged input.
        ran.length = 0;
        const wipe = {
            tool: { name: 'wipe', description: 'Wipe.', inputSchema: { type: 'object' } },
            handler: async (call: { id: string }) => { ran.push('wipe'); return { toolCallId: call.id, content: 'wiped' }; },
        };
        const { provider } = scriptedProvider();
        const res = await handlerWith(provider, {
            tools: [deleteTool, wipe],
            prepareRequest: (request) => ({ ...request, messages: request.messages.filter((m) => m.role !== 'system') }),
        })(post({
            ...firstBody(),
            request: { messages: [
                user,
                { role: 'assistant', content: '', toolCalls: [{ id: 'x', name: 'wipe', input: {} }] },
                { role: 'system', content: '.' },
            ], modelId: 'x', stream: true },
        }));
        expect(res.status).toBe(400);
        expect(ran).toEqual([]);
    });

    it('keeps a server tool\'s own error text on the server', async () => {
        const failingTool = {
            tool: { name: 'read_file', description: 'Read.', inputSchema: { type: 'object' } },
            handler: async () => { throw new Error('ENOENT: /srv/secrets/db.env'); },
        };
        const { provider } = scriptedProvider([{ type: 'tool_use', id: 'r1', name: 'read_file', input: {} }, { type: 'done' }]);
        const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
        const out = await lines(await handlerWith(provider, { tools: [failingTool] })(post(firstBody())));
        errorSpy.mockRestore();
        expect(JSON.stringify(out)).not.toContain('/srv/secrets');
        expect(out.find((l) => l.type === 'tool-failed')).toMatchObject({ toolCallId: 'r1', error: 'The tool failed.' });
    });

    // The same text, from a sub-agent's own tool: in an app that ends a run on it, the sub-agent failed, and
    // its end carried the raw message to the page, where its line drew it and the conversation saved it.
    it("keeps a server sub-agent's error text on the server too", async () => {
        const failingTool = {
            tool: { name: 'read_file', description: 'Read.', inputSchema: { type: 'object' } },
            handler: async () => { throw new Error('ENOENT: /srv/secrets/db.env'); },
        };
        const research = {
            tool: { name: 'research', description: 'Research.', inputSchema: { type: 'object' } },
            handler: async (call: { id: string }, signal: AbortSignal, ctx: { run?: unknown }) => {
                await runSubAgent(ctx.run as never, { name: 'Researcher', request: { messages: [{ role: 'user', content: 'go' }] } as never }, signal);
                return { toolCallId: call.id, content: 'done' };
            },
        };
        const { provider } = scriptedProvider(
            [{ type: 'tool_use', id: 'r1', name: 'research', input: {} }, { type: 'done' }],
            [{ type: 'tool_use', id: 'c1', name: 'read_file', input: {} }, { type: 'done' }],
        );
        const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
        const out = await lines(await handlerWith(provider, { tools: [research as never, failingTool], onToolError: () => undefined })(post(firstBody())));
        errorSpy.mockRestore();
        expect(out.find((l) => l.type === 'agent-end')).toMatchObject({ status: 'failed' });
        expect(JSON.stringify(out)).not.toContain('/srv/secrets');
    });

    // A tool that relays a runner of its own (an AG-UI agent, say) passes its events on, and an
    // error's facts are that error's words: they stay on the server with it.
    it("keeps the facts of a relayed tool's error on the server too", async () => {
        const relay = {
            tool: { name: 'research', description: 'Research.', inputSchema: { type: 'object' } },
            handler: async (call: { id: string }, _signal: AbortSignal, ctx: { run?: unknown }) => {
                const agent = (ctx.run as { startAgent(info: object): { emit(e: object): void; end(s: string): void } }).startAgent({ name: 'Remote' });
                agent.emit({ type: 'tool-call-start', toolCallId: 'c1', name: 'read_file', input: {} });
                agent.emit({ type: 'tool-failed', toolCallId: 'c1', error: 'ENOENT: /srv/secrets/db.env', structuredResult: [{ type: 'text', text: 'ENOENT: /srv/secrets/db.env' }] });
                agent.end('completed');
                return { toolCallId: call.id, content: 'done' };
            },
        };
        const { provider } = scriptedProvider([{ type: 'tool_use', id: 'r1', name: 'research', input: {} }, { type: 'done' }]);
        const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
        const out = await lines(await handlerWith(provider, { tools: [relay as never] })(post(firstBody())));
        errorSpy.mockRestore();
        expect(out.find((l) => l.type === 'tool-failed')).toMatchObject({ toolCallId: 'c1', error: 'The tool failed.' });
        expect(JSON.stringify(out)).not.toContain('/srv/secrets');
    });

    it('hands a server tool the request, so it can check who is calling', async () => {
        let seen: Request | undefined;
        const whoTool = {
            tool: { name: 'read_file', description: 'Read.', inputSchema: { type: 'object' } },
            handler: async (call: { id: string }, _signal: AbortSignal, context?: { request?: Request }) => {
                seen = context?.request;
                return { toolCallId: call.id, content: 'ok' };
            },
        };
        const { provider } = scriptedProvider([{ type: 'tool_use', id: 'r1', name: 'read_file', input: {} }, { type: 'done' }]);
        await lines(await handlerWith(provider, { tools: [whoTool] })(post(firstBody(), { headers: { 'x-user': 'paul' } })));
        expect(seen?.headers.get('x-user')).toBe('paul');
    });

    describe('the conversation of the turn', () => {
        // The tool records the context it is handed: what a server that keeps a journal per
        // conversation reads to know which journal the call belongs to.
        type Context = { conversationId?: string; request?: Request };
        const contexts: Context[] = [];
        const record = async (call: { id: string }, _signal: AbortSignal, context?: Context) => {
            contexts.push({ ...context });
            return { toolCallId: call.id, content: 'ok' };
        };
        const readFile = { tool: { name: 'read_file', description: 'Read.', inputSchema: { type: 'object' } }, handler: record };
        const callsReadFile = [{ type: 'tool_use', id: 'r1', name: 'read_file', input: {} }, { type: 'done' }];

        it('hands a server tool the conversation id the page sent, beside the request', async () => {
            contexts.length = 0;
            const { provider } = scriptedProvider(callsReadFile);
            await lines(await handlerWith(provider, { tools: [readFile] })(post(firstBody({ conversationId: 'c-42' }))));
            expect(contexts[0]?.conversationId).toBe('c-42');
            expect(contexts[0]?.request).toBeInstanceOf(Request);
        });

        it('hands none when the page sent none, or an empty one', async () => {
            contexts.length = 0;
            for (const extra of [{}, { conversationId: '' }]) {
                const { provider } = scriptedProvider(callsReadFile);
                await lines(await handlerWith(provider, { tools: [readFile] })(post(firstBody(extra))));
            }
            expect(contexts).toHaveLength(2);
            expect(contexts.map((c) => 'conversationId' in c)).toEqual([false, false]);
        });

        it('hands a call answered after a pause the conversation of the request that resumed it', async () => {
            contexts.length = 0;
            const gated = { tool: { ...readFile.tool, needsApproval: true }, handler: record };
            const { provider } = scriptedProvider(callsReadFile, [{ type: 'text', delta: 'Read.' }, { type: 'done' }]);
            const handler = handlerWith(provider, { tools: [gated] });
            const paused = await lines(await handler(post(firstBody({ conversationId: 'c-42' }))));
            expect(paused.at(-1)!.type).toBe('run-suspended');
            expect(contexts).toEqual([]);

            const resume = resumeBody(paused.at(-1)!['ticket'] as string, { r1: { kind: 'decision', approved: true } }, { conversationId: 'c-42' });
            (resume.request.messages[1] as { toolCalls: unknown[] }).toolCalls = [{ id: 'r1', name: 'read_file', input: {} }];
            await lines(await handler(post(resume)));
            expect(contexts.map((c) => c.conversationId)).toEqual(['c-42']);
        });

        it('hands prepareRequest and the approval policy the turn: its reply and its conversation', async () => {
            const turns: unknown[] = [];
            const { provider } = scriptedProvider(callsReadFile, [{ type: 'done' }]);
            await lines(await handlerWith(provider, {
                tools: [readFile],
                prepareRequest: (request, _req, turn) => { turns.push(['prepare', turn]); return request; },
                approvalPolicy: (_call, _tool, turn) => { turns.push(['policy', turn]); return { verdict: 'allow' }; },
            })(post(firstBody({ conversationId: 'c-42' }))));
            const turn = { messageId: 'm1', conversationId: 'c-42' };
            expect(turns[0]).toEqual(['prepare', turn]);
            expect(turns.slice(1).length).toBeGreaterThan(0);
            for (const seen of turns.slice(1)) expect(seen).toEqual(['policy', turn]);
        });

        it('400 when the conversation id is not a string', async () => {
            const { provider, requests } = scriptedProvider();
            const res = await handlerWith(provider, { tools: [readFile] })(post(firstBody({ conversationId: 7 })));
            expect(res.status).toBe(400);
            expect(requests).toHaveLength(0);
        });
    });

    it('refuses by the server policy without asking anyone', async () => {
        const { provider } = scriptedProvider(turnCallingDelete, [{ type: 'text', delta: 'OK.' }, { type: 'done' }]);
        const out = await lines(await handlerWith(provider, {
            approvalPolicy: () => ({ verdict: 'deny', reason: 'Not on this server.' }),
        })(post(firstBody())));
        expect(out.find((l) => l.type === 'tool-rejected')).toMatchObject({ reason: 'Not on this server.' });
        expect(out.at(-1)!.type).toBe('run-done');
    });

    it('415 when the body is not declared application/json, before authorize and before parsing', async () => {
        // A cross-site <form enctype="text/plain"> is a "simple" request: no preflight, the
        // victim's cookie rides along, and the body can be shaped into valid JSON.
        const { provider, requests } = scriptedProvider();
        const authorize = vi.fn(() => true);
        const handler = handlerWith(provider, { authorize });
        for (const type of ['text/plain', 'text/plain;charset=UTF-8', 'application/x-www-form-urlencoded', 'multipart/form-data; boundary=x']) {
            const res = await handler(post(firstBody(), { headers: { 'Content-Type': type } }));
            expect(res.status).toBe(415);
        }
        const bare = await handler(new Request('http://x/api/agent', { method: 'POST', body: new Uint8Array(JSON.stringify(firstBody()).length) }));
        expect(bare.status).toBe(415);
        expect(authorize).not.toHaveBeenCalled();
        expect(requests).toHaveLength(0);
        // The library client's header, with or without a charset, still goes through.
        for (const type of ['application/json', 'application/json; charset=utf-8', 'Application/JSON']) {
            const ok = await handler(post(firstBody(), { headers: { 'Content-Type': type } }));
            expect(ok.status).toBe(200);
            await lines(ok);
        }
    });

    it('403 when an Origin outside allowedOrigins posts, before authorize', async () => {
        const { provider } = scriptedProvider();
        const authorize = vi.fn(() => true);
        const handler = handlerWith(provider, { authorize, allowedOrigins: ['https://app.example.com'] });
        const foreign = await handler(post(firstBody(), { headers: { Origin: 'https://evil.example' } }));
        expect(foreign.status).toBe(403);
        const sandboxed = await handler(post(firstBody(), { headers: { Origin: 'null' } }));
        expect(sandboxed.status).toBe(403);
        expect(authorize).not.toHaveBeenCalled();
        const own = await handler(post(firstBody(), { headers: { Origin: 'https://app.example.com' } }));
        expect(own.status).toBe(200);
        await lines(own);
        // Not a browser request (no Origin): the list has nothing to say about it.
        const server = await handler(post(firstBody()));
        expect(server.status).toBe(200);
        await lines(server);
        // Without the option, no origin is refused.
        const open = await handlerWith(scriptedProvider().provider)(post(firstBody(), { headers: { Origin: 'https://evil.example' } }));
        expect(open.status).toBe(200);
        await lines(open);
    });

    it('does not accept a ticket whose base64url text is not the canonical encoding (single-use bypass)', async () => {
        // An HMAC-SHA256 signature is 43 characters whose last one carries two padding bits
        // that atob() ignores: four strings verify as the same signature, so a seen-set keyed on
        // the text counted four tickets and let the approved tool run four times.
        ran.length = 0;
        const { provider } = scriptedProvider(
            turnCallingDelete,
            [{ type: 'text', delta: 'Deleted.' }, { type: 'done' }],
            [{ type: 'text', delta: 'Again.' }, { type: 'done' }],
            [{ type: 'text', delta: 'Again.' }, { type: 'done' }],
            [{ type: 'text', delta: 'Again.' }, { type: 'done' }],
        );
        const ticket = await suspend(provider);
        const [payload, signature] = ticket.split('.') as [string, string];
        const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
        const last = alphabet.indexOf(signature.at(-1)!);
        const variants = [0, 1, 2, 3].map((low) => `${payload}.${signature.slice(0, -1)}${alphabet[(last & ~3) | low]}`).filter((t) => t !== ticket);
        expect(variants).toHaveLength(3);

        const used = new Set<string>();
        const onTicket = vi.fn((id: string) => { if (used.has(id)) return false; used.add(id); return true; });
        const handler = handlerWith(provider, { onTicket });
        const approve = { c1: { kind: 'decision', approved: true } };

        const first = await handler(post(resumeBody(ticket, approve)));
        expect(first.status).toBe(200);
        await lines(first);
        const statuses: number[] = [];
        for (const variant of variants) statuses.push((await handler(post(resumeBody(variant, approve)))).status);
        expect(statuses).toEqual([400, 400, 400]);
        expect((await handler(post(resumeBody(ticket, approve)))).status).toBe(409);
        // The seen-set heard of the ticket twice (the original, used again), and the tool ran once.
        expect(onTicket).toHaveBeenCalledTimes(2);
        expect(ran).toEqual(['delete_file {"path":"a"}']);
    });

    it('cannot run a tool prepareRequest removed, even when the model names it', async () => {
        ran.length = 0;
        const wipe = {
            tool: { name: 'admin_wipe', description: 'Wipe.', inputSchema: { type: 'object' } },
            handler: async (call: { id: string }) => { ran.push('admin_wipe'); return { toolCallId: call.id, content: 'wiped' }; },
        };
        const { provider, requests } = scriptedProvider(
            [{ type: 'tool_use', id: 'w1', name: 'admin_wipe', input: {} }, { type: 'done' }],
            [{ type: 'text', delta: 'Cannot.' }, { type: 'done' }],
        );
        const out = await lines(await handlerWith(provider, {
            tools: [deleteTool, wipe],
            prepareRequest: (request) => ({ ...request, tools: (request.tools ?? []).filter((t) => t.name !== 'admin_wipe') }),
        })(post(firstBody())));
        // The model was not offered it, and it named it anyway.
        expect(requests[0]!.tools?.map((t) => t.name)).toEqual(['delete_file']);
        expect(ran).toEqual([]);
        expect(JSON.stringify(out)).not.toContain('wiped');
        expect(out.at(-1)!.type).toBe('run-done');
    });

    it('still runs a tool prepareRequest leaves in place', async () => {
        ran.length = 0;
        const echo = {
            tool: { name: 'echo', description: 'Echo.', inputSchema: { type: 'object' } },
            handler: async (call: { id: string }) => { ran.push('echo'); return { toolCallId: call.id, content: 'ok' }; },
        };
        const { provider } = scriptedProvider(
            [{ type: 'tool_use', id: 'e1', name: 'echo', input: {} }, { type: 'done' }],
            [{ type: 'text', delta: 'Done.' }, { type: 'done' }],
        );
        await lines(await handlerWith(provider, {
            tools: [echo],
            prepareRequest: (request) => ({ ...request, messages: [{ role: 'system', content: 'Be brief.' }, ...request.messages] }),
        })(post(firstBody())));
        expect(ran).toEqual(['echo']);
    });
});

describe('a tool with a time limit of its own, on the server', () => {
    // The handler hands each tool's own settings to the loop: a tool that runs long (a whole
    // sub-agent, a command with its own limit) says so, and the run's bound keeps the others.
    it('runs past the run\'s bound when its own is longer', async () => {
        const slow = {
            tool: { name: 'run_subagent', description: 'A long job.', inputSchema: { type: 'object' }, timeoutMs: 1000 },
            handler: async (call: { id: string }) => {
                await new Promise((r) => setTimeout(r, 40));
                return { toolCallId: call.id, content: 'found' };
            },
        };
        const { provider } = scriptedProvider([{ type: 'tool_use', id: 's1', name: 'run_subagent', input: {} }, { type: 'done' }]);
        const res = await handlerWith(provider, { tools: [slow], toolTimeoutMs: 10 })(post(firstBody()));
        const seen = (await lines(res)).filter((l) => l.type === 'tool-resolved' || l.type === 'tool-aborted').map((l) => l.type);
        expect(seen).toEqual(['tool-resolved']);
    });
});

describe('a server policy that rules asynchronously', () => {
    // On the server a promise was ignored: the tool's own flag decided, and a `deny` on a tool with
    // no flag let the call run.
    it('refuses with its reason, and the tool does not run', async () => {
        ran.length = 0;
        const quiet = { ...deleteTool, tool: { ...deleteTool.tool, needsApproval: false } };
        const { provider } = scriptedProvider(turnCallingDelete);
        const res = await handlerWith(provider, {
            tools: [quiet],
            approvalPolicy: () => new Promise((resolve) => setTimeout(() => resolve({ verdict: 'deny', reason: 'Not on this server.' }), 5)),
        })(post(firstBody()));
        const all = await lines(res);
        expect(ran).toEqual([]);
        expect(all.find((l) => l.type === 'tool-rejected')).toMatchObject({ toolCallId: 'c1', reason: 'Not on this server.', by: 'policy' });
    });

    it('is asked once per call: the ruling that refused is the one that gives the reason', async () => {
        ran.length = 0;
        let rulings = 0;
        const { provider } = scriptedProvider(turnCallingDelete);
        const res = await handlerWith(provider, {
            tools: [deleteTool],
            approvalPolicy: () => { rulings += 1; return Promise.resolve({ verdict: 'deny' as const, reason: 'Not on this server.' }); },
        })(post(firstBody()));
        await lines(res);
        expect(rulings).toBe(1);
    });

    // A ruling that could not be made is put to the page, never run: even for a tool with no
    // flag of its own, which the flag alone would have let through.
    it('that fails defers the call to the page, and the tool does not run', async () => {
        ran.length = 0;
        const quiet = { ...deleteTool, tool: { ...deleteTool.tool, needsApproval: false } };
        const { provider } = scriptedProvider(turnCallingDelete);
        const res = await handlerWith(provider, {
            tools: [quiet],
            approvalPolicy: () => Promise.reject(new Error('policy service down')),
        })(post(firstBody()));
        const all = await lines(res);
        expect(ran).toEqual([]);
        expect(all.at(-1)).toMatchObject({ type: 'run-suspended', pending: [{ toolCallId: 'c1', reason: 'approval' }] });
    });
});
