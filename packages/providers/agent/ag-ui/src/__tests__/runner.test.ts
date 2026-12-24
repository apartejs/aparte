/**
 * createAgUiRunner — an AG-UI agent's event stream, drawn by aparté.
 *
 * Every test replays a wire from a fake `fetch` and reads what the runner hands the
 * client's adapter: the same events `runStreamAgent` emits for a loop run in the page.
 */
import { describe, it, expect } from 'vitest';
import { RunAgentInputSchema } from '@ag-ui/core/schemas';
import { AparteError, AparteErrorCode } from '@aparte/core';
import type { AparteStreamRunOptions } from '@aparte/core';
import { createAgUiRunner } from '../index.js';
import type { AgUiRunnerOptions } from '../index.js';

type Event = { type: string; [key: string]: unknown };

const sse = (...events: object[]) =>
    new Response(events.map((e) => `data: ${JSON.stringify(e)}\n\n`).join(''), { headers: { 'content-type': 'text/event-stream' } });

function fakeFetch(...responses: (Response | ((body: Record<string, unknown>) => Response))[]) {
    const bodies: Record<string, unknown>[] = [];
    const headers: Record<string, string>[] = [];
    const fetch = (async (_url: string, init: RequestInit) => {
        const body = JSON.parse(String(init.body)) as Record<string, unknown>;
        // Every request the runner sends is a RunAgentInput by the protocol's own schema.
        const checked = RunAgentInputSchema.safeParse(body);
        if (!checked.success) throw new Error(`not a RunAgentInput: ${checked.error.message}`);
        bodies.push(body);
        headers.push(init.headers as Record<string, string>);
        const next = responses.shift();
        if (!next) throw new Error('no scripted response left');
        return typeof next === 'function' ? next(body) : next;
    }) as unknown as typeof globalThis.fetch;
    return { fetch, bodies, headers };
}

const weather = { name: 'ask_user', description: 'Ask the user.', inputSchema: { type: 'object' } };

/** TanStack AI: a RUN_FINISHED per model step, which AG-UI 1.0's framing forbids. */
const olderPeer = { relaxedRunFraming: true };

function run(fetch: typeof globalThis.fetch, extra: Partial<AparteStreamRunOptions> = {}, signal = new AbortController().signal, runner: Partial<AgUiRunnerOptions> = {}) {
    const events: Event[] = [];
    const opts = {
        messageId: 'm1',
        providerId: 'agent',
        baseRequest: { messages: [{ role: 'user', content: 'hi' }], modelId: 'x', stream: true },
        transportCall: async () => { throw new Error('never called'); },
        toolLookup: () => undefined,
        emitter: (e: Event) => events.push(e),
        signal,
        ...extra,
    } as unknown as AparteStreamRunOptions;
    const done = createAgUiRunner({ endpoint: '/agui', fetch, ...runner })(opts);
    return { done, events, types: () => events.map((e) => e.type) };
}

const started = { type: 'RUN_STARTED', threadId: 't', runId: 'r1' };
const finished = (extra: object = {}) => ({ type: 'RUN_FINISHED', threadId: 't', runId: 'r1', ...extra });

describe('createAgUiRunner: the stream', () => {
    it('draws text, reasoning and a server tool the agent ran, then ends the run', async () => {
        const f = fakeFetch(sse(
            started,
            { type: 'REASONING_MESSAGE_START', messageId: 'r', role: 'reasoning' },
            { type: 'REASONING_MESSAGE_CONTENT', messageId: 'r', delta: 'Thinking.' },
            { type: 'REASONING_MESSAGE_END', messageId: 'r' },
            { type: 'TEXT_MESSAGE_START', messageId: 'a1', role: 'assistant' },
            { type: 'TEXT_MESSAGE_CONTENT', messageId: 'a1', delta: 'Let me ' },
            { type: 'TEXT_MESSAGE_CONTENT', messageId: 'a1', delta: 'check.' },
            { type: 'TEXT_MESSAGE_END', messageId: 'a1' },
            { type: 'TOOL_CALL_START', toolCallId: 'c1', toolCallName: 'get_weather' },
            { type: 'TOOL_CALL_ARGS', toolCallId: 'c1', delta: '{"city":' },
            { type: 'TOOL_CALL_ARGS', toolCallId: 'c1', delta: '"Lille"}' },
            { type: 'TOOL_CALL_END', toolCallId: 'c1' },
            { type: 'TOOL_CALL_RESULT', messageId: 'tr', toolCallId: 'c1', content: 'Cloudy' },
            { type: 'TEXT_MESSAGE_START', messageId: 'a2', role: 'assistant' },
            { type: 'TEXT_MESSAGE_CONTENT', messageId: 'a2', delta: 'Cloudy in Lille.' },
            { type: 'TEXT_MESSAGE_END', messageId: 'a2' },
            { type: 'STATE_SNAPSHOT', snapshot: {} },
            finished(),
        ));
        const r = run(f.fetch);
        await r.done;
        // Text after a tool is the next model step: a turn of its own.
        expect(r.types()).toEqual([
            'run-start', 'turn-start', 'thinking-delta', 'text-delta', 'text-delta', 'text-flush',
            'tool-start', 'tool-resolved', 'turn-start', 'text-delta', 'text-flush', 'run-done',
        ]);
        expect(r.events.find((e) => e.type === 'tool-start')).toMatchObject({ toolCallId: 'c1', name: 'get_weather', input: { city: 'Lille' } });
        expect(r.events.find((e) => e.type === 'tool-resolved')).toMatchObject({ toolCallId: 'c1', result: 'Cloudy' });
    });

    it('posts a RunAgentInput: the history with ids, the page tools, an SSE accept', async () => {
        const f = fakeFetch(sse(started, finished()));
        const r = run(f.fetch, {
            baseRequest: {
                messages: [
                    { role: 'system', content: 'Be brief.' },
                    { role: 'user', content: 'read it' },
                    { role: 'assistant', content: '', toolCalls: [{ id: 'k1', name: 'read_file', input: { path: 'a' } }] },
                    { role: 'tool', content: 'A', toolCallId: 'k1' },
                ],
                modelId: 'x', stream: true, tools: [weather],
            },
        } as never);
        await r.done;
        const body = f.bodies[0]!;
        expect(body).toMatchObject({ state: {}, context: [], forwardedProps: {} });
        expect(typeof body['threadId']).toBe('string');
        expect(body['messages']).toEqual([
            { id: 'aparte-0', role: 'system', content: 'Be brief.' },
            { id: 'aparte-1', role: 'user', content: 'read it' },
            { id: 'aparte-2', role: 'assistant', toolCalls: [{ id: 'k1', type: 'function', function: { name: 'read_file', arguments: '{"path":"a"}' } }] },
            { id: 'aparte-3', role: 'tool', content: 'A', toolCallId: 'k1' },
        ]);
        expect(body['tools']).toEqual([{ name: 'ask_user', description: 'Ask the user.', parameters: { type: 'object' } }]);
        expect(f.headers[0]!['Accept']).toBe('text/event-stream');
    });

    it('reads a call with no ARGS as an empty input, and chunked calls and text', async () => {
        const f = fakeFetch(sse(
            started,
            { type: 'TEXT_MESSAGE_CHUNK', messageId: 'a', role: 'assistant', delta: 'Hi' },
            { type: 'TOOL_CALL_START', toolCallId: 'c0', toolCallName: 'ping' },
            { type: 'TOOL_CALL_END', toolCallId: 'c0' },
            { type: 'TOOL_CALL_CHUNK', toolCallId: 'c2', toolCallName: 'sum', delta: '{"a":1' },
            { type: 'TOOL_CALL_CHUNK', toolCallId: 'c2', delta: ',"b":2}' },
            { type: 'TOOL_CALL_RESULT', toolCallId: 'c0', content: { ok: true } },
            { type: 'TOOL_CALL_RESULT', toolCallId: 'c2', content: 3 },
            finished(),
        ));
        const r = run(f.fetch);
        await r.done;
        const starts = r.events.filter((e) => e.type === 'tool-start');
        expect(starts.map((e) => [e['toolCallId'], e['name'], e['input']])).toEqual([['c0', 'ping', {}], ['c2', 'sum', { a: 1, b: 2 }]]);
        expect(r.events.filter((e) => e.type === 'tool-resolved').map((e) => e['result'])).toEqual(['{"ok":true}', '3']);
        expect(r.types()[2]).toBe('text-delta');
    });

    it('keeps an error\'s content parts for its row, as a result\'s, and the run goes on', async () => {
        const parts = [{ type: 'text', text: 'Path outside the project.' }];
        const error = { tanstack: { state: 'output-error' } };
        const f = fakeFetch(sse(
            started,
            { type: 'TOOL_CALL_START', toolCallId: 'c1', toolCallName: 'list_files' },
            { type: 'TOOL_CALL_END', toolCallId: 'c1' },
            { type: 'TOOL_CALL_RESULT', toolCallId: 'c1', content: parts, metadata: error },
            { type: 'TOOL_CALL_START', toolCallId: 'c2', toolCallName: 'list_files' },
            { type: 'TOOL_CALL_END', toolCallId: 'c2' },
            { type: 'TOOL_CALL_RESULT', toolCallId: 'c2', content: 'No such folder.', metadata: error },
            { type: 'TEXT_MESSAGE_CHUNK', messageId: 'a', role: 'assistant', delta: 'That folder is outside the project.' },
            finished(),
        ));
        const r = run(f.fetch);
        await r.done;
        const failed = r.events.filter((e) => e.type === 'tool-failed');
        expect(failed[0]).toMatchObject({ toolCallId: 'c1', structuredResult: parts });
        expect(failed[1]).toMatchObject({ toolCallId: 'c2', error: 'No such folder.' });
        expect(failed[1]).not.toHaveProperty('structuredResult');
        expect(r.types().at(-1)).toBe('run-done');
    });

    it('reports the last step of usage reported as an array of steps (TanStack AI), as the page loop does', async () => {
        // The context gauge reads it as the size of what the model last saw: summed, a
        // two-step run read as twice the context.
        const f = fakeFetch(sse(started, finished({ usage: [{ inputTokens: 3, outputTokens: 2, totalTokens: 5 }, { inputTokens: 4, outputTokens: 1, totalTokens: 5, cachedInputTokens: 2 }] })));
        const r = run(f.fetch);
        expect(await r.done).toEqual({ inputTokens: 4, outputTokens: 1, totalTokens: 5, cacheReadTokens: 2 });
        expect(r.events.at(-1)).toMatchObject({ type: 'run-done', usage: { inputTokens: 4 } });
    });

    it('reads an NDJSON body the same way, and skips what is not an event', async () => {
        const body = [started, { nope: 1 }, { type: 'TEXT_MESSAGE_START', messageId: 'a', role: 'assistant' }, { type: 'TEXT_MESSAGE_CONTENT', messageId: 'a', delta: 'ok' }, { type: 'TEXT_MESSAGE_END', messageId: 'a' }, finished()].map((e) => JSON.stringify(e)).join('\n') + '\nnot json\n';
        const f = fakeFetch(new Response(body, { headers: { 'content-type': 'application/x-ndjson' } }));
        const r = run(f.fetch);
        await r.done;
        expect(r.types()).toEqual(['run-start', 'turn-start', 'text-delta', 'text-flush', 'run-done']);
    });

    it('turns RUN_ERROR and an HTTP failure into an AparteError', async () => {
        const failing = run(fakeFetch(sse(started, { type: 'RUN_ERROR', message: 'Model overloaded', code: 'overloaded' })).fetch);
        await expect(failing.done).rejects.toMatchObject({ message: 'Model overloaded' });
        await expect(failing.done).rejects.toBeInstanceOf(AparteError);
        const http = run(fakeFetch(new Response('Unauthorized agent', { status: 401 })).fetch);
        await expect(http.done).rejects.toMatchObject({ message: 'Unauthorized agent' });
    });

    it("sends an attached image as AG-UI 1.0 content: a data URL as a data source", async () => {
        const f = fakeFetch(sse(started, finished()));
        await run(f.fetch, {
            baseRequest: {
                messages: [{ role: 'user', content: [{ type: 'text', text: 'What is this?' }, { type: 'image', image: 'data:image/png;base64,iVBORw0KGgo=' }] }],
                modelId: 'x', stream: true,
            },
        } as never).done;
        expect((f.bodies[0]!['messages'] as unknown[])[0]).toEqual({
            id: 'aparte-0',
            role: 'user',
            content: [
                { type: 'text', text: 'What is this?' },
                { type: 'image', source: { type: 'data', value: 'iVBORw0KGgo=', mimeType: 'image/png' } },
            ],
        });
    });

    it('sends base64 data URLs as data sources, whatever their parameters, and any other data URL as a url source', async () => {
        const f = fakeFetch(sse(started, finished()));
        await run(f.fetch, {
            baseRequest: {
                messages: [{ role: 'user', content: [
                    { type: 'image', image: 'data:image/png;name=cat.png;base64,iVBORw0KGgo=' },
                    { type: 'image', image: 'data:image/svg+xml,%3Csvg%3E%3C/svg%3E' },
                ] }],
                modelId: 'x', stream: true,
            },
        } as never).done;
        const content = ((f.bodies[0]!['messages'] as { content: unknown[] }[])[0]!).content;
        expect(content).toEqual([
            { type: 'image', source: { type: 'data', value: 'iVBORw0KGgo=', mimeType: 'image/png' } },
            { type: 'image', source: { type: 'url', value: 'data:image/svg+xml,%3Csvg%3E%3C/svg%3E' } },
        ]);
    });

    it('reads on past a RUN_ERROR, keeps what was drawn, and reports the failure at the end', async () => {
        const r = run(fakeFetch(sse(
            started,
            { type: 'TEXT_MESSAGE_START', messageId: 'a1', role: 'assistant' },
            { type: 'TEXT_MESSAGE_CONTENT', messageId: 'a1', delta: 'Checking.' },
            { type: 'TEXT_MESSAGE_END', messageId: 'a1' },
            { type: 'TOOL_CALL_START', toolCallId: 'c1', toolCallName: 'get_weather' },
            { type: 'TOOL_CALL_END', toolCallId: 'c1' },
            { type: 'RUN_ERROR', message: 'Model overloaded', code: 'overloaded' },
        )).fetch);
        await expect(r.done).rejects.toMatchObject({ message: 'Model overloaded', data: { agUi: 'run-error', code: 'overloaded' } });
        // The text stays, and the call nobody will answer stops waiting.
        expect(r.types()).toContain('text-delta');
        expect(r.events).toContainEqual({ type: 'tool-aborted', toolCallId: 'c1' });
    });

    it("keeps a RUN_ERROR code that is one of aparté's, as its own agent wire does: the card says what happened", async () => {
        // A refusal the agent finds mid-run (a quota a tool hits) arrives after the 200, so no
        // status can say it; the code is the only word the protocol gives it.
        const limited = run(fakeFetch(sse(started, { type: 'RUN_ERROR', message: 'Daily quota reached.', code: AparteErrorCode.USAGE_RATE_LIMIT })).fetch);
        await expect(limited.done).rejects.toMatchObject({
            message: 'Daily quota reached.',
            code: AparteErrorCode.USAGE_RATE_LIMIT,
            data: { agUi: 'run-error', code: 'USAGE_RATE_LIMIT' },
        });
        // Any other code is the agent's own: a provider error, the raw value kept in `data`.
        const own = run(fakeFetch(sse(started, { type: 'RUN_ERROR', message: 'Model overloaded', code: 'overloaded' })).fetch);
        await expect(own.done).rejects.toMatchObject({ code: AparteErrorCode.PROVIDER_ERROR, data: { agUi: 'run-error', code: 'overloaded' } });
        const none = run(fakeFetch(sse(started, { type: 'RUN_ERROR', message: 'Model overloaded' })).fetch);
        await expect(none.done).rejects.toMatchObject({ code: AparteErrorCode.PROVIDER_ERROR });
    });

    it('lets a later run supersede a failed one: its pause stands, and the failure goes to onWarning', async () => {
        const warnings: string[] = [];
        const r = run(fakeFetch(sse(
            started,
            { type: 'RUN_ERROR', message: 'first attempt failed' },
            { type: 'RUN_STARTED', threadId: 't', runId: 'r2' },
            { type: 'TOOL_CALL_START', toolCallId: 'q1', toolCallName: 'ask_user' },
            { type: 'TOOL_CALL_END', toolCallId: 'q1' },
            { type: 'RUN_FINISHED', threadId: 't', runId: 'r2' },
        )).fetch, { baseRequest: { messages: [{ role: 'user', content: 'hi' }], modelId: 'x', stream: true, tools: [weather] } } as never,
        undefined, { onWarning: (w: string) => { warnings.push(w); } });
        await r.done;
        expect(r.events.at(-1)).toMatchObject({ type: 'run-suspended', pending: [{ toolCallId: 'q1', reason: 'external' }] });
        expect(warnings.join(' ')).toContain('first attempt failed');
    });

    it('holds a relaxed run framing to closing what it opened, by the end of the stream', async () => {
        const r = run(fakeFetch(sse(
            started,
            { type: 'TEXT_MESSAGE_START', messageId: 'a', role: 'assistant' },
            { type: 'TEXT_MESSAGE_CONTENT', messageId: 'a', delta: 'never closed' },
            finished(),
        )).fetch, {}, undefined, { relaxedRunFraming: true });
        await expect(r.done).rejects.toThrow('still running at the end of the stream');
    });

    it('rejects a RUN_FINISHED per step by default, naming the option that reads it', async () => {
        const perStep = () => fakeFetch(sse(
            started,
            { type: 'TOOL_CALL_START', toolCallId: 'c1', toolCallName: 'get_weather' },
            { type: 'TOOL_CALL_END', toolCallId: 'c1' },
            finished(),
            { type: 'TOOL_CALL_RESULT', toolCallId: 'c1', content: 'Cloudy' },
            finished(),
        )).fetch;
        await expect(run(perStep()).done).rejects.toThrow('relaxedRunFraming');
        await expect(run(perStep(), {}, undefined, { relaxedRunFraming: true }).done).resolves.toBeUndefined();
    });

    it('opens a turn per model step: a second step reasons in a block of its own', async () => {
        const r = run(fakeFetch(sse(
            started,
            { type: 'REASONING_MESSAGE_START', messageId: 'r1' },
            { type: 'REASONING_MESSAGE_CONTENT', messageId: 'r1', delta: 'Look it up.' },
            { type: 'REASONING_MESSAGE_END', messageId: 'r1' },
            { type: 'TOOL_CALL_START', toolCallId: 'c1', toolCallName: 'get_weather' },
            { type: 'TOOL_CALL_END', toolCallId: 'c1' },
            finished({ metadata: { tanstack: { finishReason: 'tool_calls' } } }),
            { type: 'TOOL_CALL_RESULT', toolCallId: 'c1', content: 'Cloudy' },
            { type: 'REASONING_MESSAGE_START', messageId: 'r2' },
            { type: 'REASONING_MESSAGE_CONTENT', messageId: 'r2', delta: 'Now answer.' },
            { type: 'REASONING_MESSAGE_END', messageId: 'r2' },
            { type: 'TEXT_MESSAGE_START', messageId: 'a2', role: 'assistant' },
            { type: 'TEXT_MESSAGE_CONTENT', messageId: 'a2', delta: 'Cloudy.' },
            { type: 'TEXT_MESSAGE_END', messageId: 'a2' },
            finished(),
        )).fetch, {}, undefined, olderPeer);
        await r.done;
        // The step's reasoning and its text share one turn; the next step opens another.
        expect(r.types()).toEqual([
            'run-start', 'turn-start', 'thinking-delta', 'tool-start', 'tool-resolved',
            'turn-start', 'thinking-delta', 'text-delta', 'text-flush', 'run-done',
        ]);
    });

    it('fails a stream cut between two steps, after a RUN_FINISHED', async () => {
        const r = run(fakeFetch(sse(
            started,
            { type: 'TOOL_CALL_START', toolCallId: 'c1', toolCallName: 'get_weather' },
            { type: 'TOOL_CALL_END', toolCallId: 'c1' },
            finished(),
            { type: 'TOOL_CALL_RESULT', toolCallId: 'c1', content: 'Cloudy' },
            { type: 'TEXT_MESSAGE_START', messageId: 'a2', role: 'assistant' },
            { type: 'TEXT_MESSAGE_CONTENT', messageId: 'a2', delta: 'Cloudy in' },
        )).fetch, {}, undefined, olderPeer);
        await expect(r.done).rejects.toThrow('was cut');
    });

    it('stops a row nobody will answer, and hands the page the calls the agent names', async () => {
        const left = run(fakeFetch(sse(
            started,
            { type: 'TOOL_CALL_START', toolCallId: 's1', toolCallName: 'search' },
            { type: 'TOOL_CALL_END', toolCallId: 's1' },
            finished(),
        )).fetch);
        await left.done;
        expect(left.types().slice(-2)).toEqual(['tool-aborted', 'run-done']);

        const named = run(fakeFetch(sse(
            started,
            { type: 'TOOL_CALL_START', toolCallId: 'x1', toolCallName: 'open_tab' },
            { type: 'TOOL_CALL_END', toolCallId: 'x1' },
            finished({ outcome: { type: 'success', pendingToolCallIds: ['x1'] } }),
        )).fetch);
        await named.done;
        expect(named.events.at(-1)).toMatchObject({ type: 'run-suspended', pending: [{ toolCallId: 'x1', name: 'open_tab', reason: 'external' }] });

        const cancelled = run(fakeFetch(sse(
            started,
            { type: 'TOOL_CALL_START', toolCallId: 'q1', toolCallName: 'ask_user' },
            { type: 'TOOL_CALL_END', toolCallId: 'q1' },
            finished({ outcome: { type: 'cancelled' } }),
        )).fetch, { baseRequest: { messages: [{ role: 'user', content: 'hi' }], modelId: 'x', stream: true, tools: [weather] } } as never);
        await cancelled.done;
        expect(cancelled.types().slice(-2)).toEqual(['tool-aborted', 'run-done']);
    });

    it('fails a stream that ends without RUN_FINISHED, but not a stopped one', async () => {
        const cut = run(fakeFetch(sse(started, { type: 'TEXT_MESSAGE_START', messageId: 'a', role: 'assistant' }, { type: 'TEXT_MESSAGE_CONTENT', messageId: 'a', delta: 'Hal' })).fetch);
        await expect(cut.done).rejects.toThrow('without RUN_FINISHED');
        const controller = new AbortController();
        controller.abort();
        const stopped = run(fakeFetch(sse(started)).fetch, {}, controller.signal);
        await expect(stopped.done).resolves.toBeUndefined();
    });
});

describe('createAgUiRunner: pauses and resumes', () => {
    // A factory: a Response body can be read once, and each test reads its own.
    const interruptRun = () => sse(
        started,
        { type: 'TOOL_CALL_START', toolCallId: 'd1', toolCallName: 'delete_file' },
        { type: 'TOOL_CALL_ARGS', toolCallId: 'd1', delta: '{"path":"/x"}' },
        { type: 'TOOL_CALL_END', toolCallId: 'd1' },
        finished({ outcome: { type: 'interrupt', interrupts: [{ id: 'i1', reason: 'tool_call', toolCallId: 'd1' }] } }),
    );

    it('suspends on an approval interrupt, with a ticket for the resume', async () => {
        const f = fakeFetch(interruptRun());
        const r = run(f.fetch);
        await r.done;
        expect(r.types()).toEqual(['run-start', 'turn-start', 'tool-start', 'tool-awaiting-approval', 'run-suspended']);
        const suspended = r.events.at(-1)!;
        expect(suspended['pending']).toEqual([{ toolCallId: 'd1', name: 'delete_file', input: { path: '/x' }, reason: 'approval' }]);
        expect(JSON.parse(String(suspended['ticket']))).toMatchObject({ v: 1, runId: 'r1', interrupts: [{ id: 'i1', toolCallId: 'd1', kind: 'approval' }] });
    });

    it('resumes in the same thread with ONE resume batch, and settles the approved row', async () => {
        const first = fakeFetch(interruptRun());
        const a = run(first.fetch);
        await a.done;
        const ticket = String(a.events.at(-1)!['ticket']);
        const threadId = first.bodies[0]!['threadId'];

        const second = fakeFetch(sse(
            { type: 'RUN_STARTED', threadId, runId: 'r2' },
            { type: 'TOOL_CALL_RESULT', toolCallId: 'd1', content: 'deleted' },
            { type: 'TEXT_MESSAGE_START', messageId: 'a', role: 'assistant' },
            { type: 'TEXT_MESSAGE_CONTENT', messageId: 'a', delta: 'Done.' },
            { type: 'TEXT_MESSAGE_END', messageId: 'a' },
            { type: 'RUN_FINISHED', threadId, runId: 'r2' },
        ));
        const b = run(second.fetch, {
            baseRequest: { messages: [{ role: 'user', content: 'hi' }, { role: 'assistant', content: '', toolCalls: [{ id: 'd1', name: 'delete_file', input: { path: '/x' } }] }], modelId: 'x', stream: true },
            deferral: { token: ticket, outcomes: { d1: { kind: 'decision', approved: true } } },
        } as never);
        await b.done;
        expect(second.bodies[0]).toMatchObject({ threadId, parentRunId: 'r1', resume: [{ interruptId: 'i1', status: 'resolved', payload: { approved: true } }] });
        // No second row for the paused call: its row exists from the run that paused.
        expect(b.types()).toEqual(['run-start', 'turn-start', 'tool-approved', 'tool-resolved', 'text-delta', 'text-flush', 'run-done']);
    });

    it('sends a refusal and keeps the row refused, whatever the agent replies about it', async () => {
        const a = run(fakeFetch(interruptRun()).fetch);
        await a.done;
        const second = fakeFetch(sse(
            { type: 'RUN_STARTED', runId: 'r2' },
            { type: 'TOOL_CALL_RESULT', toolCallId: 'd1', content: 'The user declined.' },
            { type: 'RUN_FINISHED', runId: 'r2' },
        ));
        const b = run(second.fetch, {
            baseRequest: { messages: [{ role: 'assistant', content: '', toolCalls: [{ id: 'd1', name: 'delete_file', input: {} }] }], modelId: 'x', stream: true },
            deferral: { token: String(a.events.at(-1)!['ticket']), outcomes: { d1: { kind: 'decision', approved: false, reason: 'Not that one.' } } },
        } as never);
        await b.done;
        expect(second.bodies[0]!['resume']).toEqual([{ interruptId: 'i1', status: 'resolved', payload: { approved: false } }]);
        expect(b.events.find((e) => e.type === 'tool-rejected')).toMatchObject({ toolCallId: 'd1', reason: 'Not that one.' });
        expect(b.types()).not.toContain('tool-resolved');
    });

    it('a refusal tells the row who refused and what they said, in the sentence core writes', async () => {
        const a = run(fakeFetch(interruptRun()).fetch);
        await a.done;
        const second = fakeFetch(sse(
            { type: 'RUN_STARTED', runId: 'r2' },
            { type: 'RUN_FINISHED', runId: 'r2' },
        ));
        const b = run(second.fetch, {
            baseRequest: { messages: [{ role: 'assistant', content: '', toolCalls: [{ id: 'd1', name: 'delete_file', input: {} }] }], modelId: 'x', stream: true },
            deferral: { token: String(a.events.at(-1)!['ticket']), outcomes: { d1: { kind: 'decision', approved: false, instruction: 'use the staging bucket', by: 'person' } } },
        } as never);
        await b.done;
        expect(b.events.find((e) => e.type === 'tool-rejected')).toEqual({
            type: 'tool-rejected',
            toolCallId: 'd1',
            reason: 'The user rejected this tool call and said: use the staging bucket',
            by: 'person',
            instruction: 'use the staging bucket',
        });
        expect(second.bodies[0]!['resume']).toEqual([
            { interruptId: 'i1', status: 'resolved', payload: { approved: false, instruction: 'use the staging bucket' } },
        ]);
    });

    it('asks for an approval on the reason the Laravel AI SDK sends', async () => {
        const f = fakeFetch(sse(
            started,
            { type: 'TOOL_CALL_START', toolCallId: 'd1', toolCallName: 'delete_file' },
            { type: 'TOOL_CALL_ARGS', toolCallId: 'd1', delta: '{}' },
            { type: 'TOOL_CALL_END', toolCallId: 'd1' },
            finished({ outcome: { type: 'interrupt', interrupts: [{ id: 'i1', reason: 'approval_required', toolCallId: 'd1' }] } }),
        ));
        const r = run(f.fetch);
        await r.done;
        expect(r.types()).toContain('tool-awaiting-approval');
    });

    it('ends on an interrupt the page cannot answer, and cancels it on the next run of the thread', async () => {
        const f = fakeFetch(
            sse(started, finished({ outcome: { type: 'interrupt', interrupts: [{ id: 'i9', reason: 'approval', message: 'Approve the transfer?' }] } })),
            sse(started, finished()),
        );
        const runner = createAgUiRunner({ endpoint: '/agui', fetch: f.fetch, threadId: 'conv' });
        const events: Event[] = [];
        const opts = {
            messageId: 'm1', providerId: 'agent', baseRequest: { messages: [{ role: 'user', content: 'pay' }], modelId: 'x', stream: true },
            transportCall: async () => { throw new Error('never called'); }, toolLookup: () => undefined,
            emitter: (e: Event) => events.push(e), signal: new AbortController().signal,
        } as unknown as AparteStreamRunOptions;
        await runner(opts);
        expect(events.at(-1)).toMatchObject({ type: 'run-done' });
        await runner(opts);
        expect(f.bodies[1]!['resume']).toEqual([{ interruptId: 'i9', status: 'cancelled' }]);
    });

    it("gives a paused run its agent's state back when it resumes, on a thread minted for the turn", async () => {
        const f = fakeFetch(
            sse(started, { type: 'STATE_SNAPSHOT', snapshot: { step: 'asked' } },
                { type: 'TOOL_CALL_START', toolCallId: 'q1', toolCallName: 'ask_user' }, { type: 'TOOL_CALL_END', toolCallId: 'q1' }, finished()),
            sse(started, finished()),
        );
        const runner = createAgUiRunner({ endpoint: '/agui', fetch: f.fetch });
        const events: Event[] = [];
        const base = {
            messageId: 'm1', providerId: 'agent', transportCall: async () => { throw new Error('never called'); },
            toolLookup: () => undefined, emitter: (e: Event) => events.push(e), signal: new AbortController().signal,
        };
        const request = { messages: [{ role: 'user', content: 'hi' }], modelId: 'x', stream: true, tools: [weather] };
        await runner({ ...base, baseRequest: request } as unknown as AparteStreamRunOptions);
        const ticket = String(events.at(-1)!['ticket']);
        await runner({ ...base, baseRequest: request, deferral: { token: ticket, outcomes: { q1: { kind: 'result', content: 'Blue.' } } } } as unknown as AparteStreamRunOptions);
        expect(f.bodies[1]!['state']).toEqual({ step: 'asked' });
    });

    it('hands a frontend tool the agent called to the page, and sends its result back as a tool message', async () => {
        const f = fakeFetch(sse(
            started,
            { type: 'TOOL_CALL_START', toolCallId: 'q1', toolCallName: 'ask_user' },
            { type: 'TOOL_CALL_ARGS', toolCallId: 'q1', delta: '{"question":"Which?"}' },
            { type: 'TOOL_CALL_END', toolCallId: 'q1' },
            finished(),
        ));
        const a = run(f.fetch, { baseRequest: { messages: [{ role: 'user', content: 'hi' }], modelId: 'x', stream: true, tools: [weather] } } as never);
        await a.done;
        expect(a.events.at(-1)).toMatchObject({ type: 'run-suspended', pending: [{ toolCallId: 'q1', name: 'ask_user', reason: 'external' }] });

        const second = fakeFetch(sse({ type: 'RUN_STARTED' }, { type: 'TEXT_MESSAGE_START', messageId: 'a', role: 'assistant' }, { type: 'TEXT_MESSAGE_CONTENT', messageId: 'a', delta: 'Blue it is.' }, { type: 'TEXT_MESSAGE_END', messageId: 'a' }, { type: 'RUN_FINISHED' }));
        const b = run(second.fetch, {
            baseRequest: { messages: [{ role: 'user', content: 'hi' }, { role: 'assistant', content: '', toolCalls: [{ id: 'q1', name: 'ask_user', input: { question: 'Which?' } }] }], modelId: 'x', stream: true, tools: [weather] },
            deferral: { token: String(a.events.at(-1)!['ticket']), outcomes: { q1: { kind: 'result', content: 'The blue one.' } } },
        } as never);
        await b.done;
        const messages = second.bodies[0]!['messages'] as { role: string }[];
        expect(messages.at(-1)).toEqual({ id: 'aparte-result-q1', role: 'tool', toolCallId: 'q1', content: 'The blue one.' });
        expect(second.bodies[0]!['resume']).toBeUndefined();
        // The agent echoes nothing for a frontend tool: the runner settles the row itself,
        // with the result the page holds (a receipt reads it), before the agent's answer.
        expect(b.types().slice(0, 4)).toEqual(['run-start', 'turn-start', 'tool-resolved', 'text-delta']);
        expect(b.events.find((e) => e.type === 'tool-resolved')).toMatchObject({ toolCallId: 'q1', result: 'The blue one.' });
    });

    it('sends a frontend tool the page refused back as its tool message, and marks the row refused', async () => {
        const second = fakeFetch(sse({ type: 'RUN_STARTED' }, { type: 'TEXT_MESSAGE_START', messageId: 'a', role: 'assistant' }, { type: 'TEXT_MESSAGE_CONTENT', messageId: 'a', delta: 'Understood.' }, { type: 'TEXT_MESSAGE_END', messageId: 'a' }, { type: 'RUN_FINISHED' }));
        const b = run(second.fetch, {
            baseRequest: { messages: [{ role: 'user', content: 'hi' }, { role: 'assistant', content: '', toolCalls: [{ id: 'q1', name: 'ask_user', input: {} }] }], modelId: 'x', stream: true, tools: [weather] },
            deferral: { token: JSON.stringify({ v: 1, threadId: 't', runId: 'r', interrupts: [] }), outcomes: { q1: { kind: 'decision', approved: false, reason: 'Not now.' } } },
        } as never);
        await b.done;
        const messages = second.bodies[0]!['messages'] as { role: string }[];
        expect(messages.at(-1)).toEqual({ id: 'aparte-result-q1', role: 'tool', toolCallId: 'q1', content: 'Not now.' });
        expect(b.events.find((e) => e.type === 'tool-rejected')).toMatchObject({ toolCallId: 'q1', reason: 'Not now.' });
    });

    it('answers a client-tool interrupt (TanStack AI) in the resume batch, a failure marked as one', async () => {
        const a = run(fakeFetch(sse(
            started,
            { type: 'TOOL_CALL_START', toolCallId: 'q1', toolCallName: 'ask_user' },
            { type: 'TOOL_CALL_END', toolCallId: 'q1' },
            finished({ outcome: { type: 'interrupt', interrupts: [{ id: 'i9', reason: 'tanstack:client_tool_execution', toolCallId: 'q1' }] } }),
        )).fetch);
        await a.done;
        expect(a.events.at(-1)).toMatchObject({ type: 'run-suspended', pending: [{ toolCallId: 'q1', reason: 'external' }] });
        const ticket = String(a.events.at(-1)!['ticket']);
        const ok = fakeFetch(sse({ type: 'RUN_STARTED' }, { type: 'RUN_FINISHED' }));
        await run(ok.fetch, { deferral: { token: ticket, outcomes: { q1: { kind: 'result', content: 'Blue', structuredContent: { color: 'blue' } } } } } as never).done;
        expect(ok.bodies[0]!['resume']).toEqual([{ interruptId: 'i9', status: 'resolved', payload: { color: 'blue' } }]);
        const failed = fakeFetch(sse({ type: 'RUN_STARTED' }, { type: 'RUN_FINISHED' }));
        await run(failed.fetch, { deferral: { token: ticket, outcomes: { q1: { kind: 'failed', error: 'No answer.' } } } } as never).done;
        expect(failed.bodies[0]!['resume']).toEqual([{ interruptId: 'i9', status: 'resolved', payload: { error: 'No answer.' }, metadata: { tanstack: { state: 'output-error' } } }]);
        // A tool of the page that says it failed (`isError`), or threw: the same, in the words the page gives.
        const said = fakeFetch(sse({ type: 'RUN_STARTED' }, { type: 'RUN_FINISHED' }));
        const c = run(said.fetch, { deferral: { token: ticket, outcomes: { q1: { kind: 'result', content: 'No such date.', isError: true } } } } as never);
        await c.done;
        expect(said.bodies[0]!['resume']).toEqual([{ interruptId: 'i9', status: 'resolved', payload: { error: 'No such date.' }, metadata: { tanstack: { state: 'output-error' } } }]);
        expect(c.events.find((e) => e.type === 'tool-failed')).toMatchObject({ toolCallId: 'q1', error: 'No such date.', read: true });
    });

    it('names a call paused again in a later run, from the history or from the interrupt', async () => {
        const a = run(fakeFetch(interruptRun()).fetch);
        await a.done;
        // TanStack AI: approved, the same call now asks the page to run it.
        const again = run(fakeFetch(sse(
            { type: 'RUN_STARTED', runId: 'r2' },
            { type: 'RUN_FINISHED', runId: 'r2', outcome: { type: 'interrupt', interrupts: [{ id: 'client_tool_d1', reason: 'tanstack:client_tool_execution', toolCallId: 'd1' }] } },
        )).fetch, {
            baseRequest: { messages: [{ role: 'assistant', content: '', toolCalls: [{ id: 'd1', name: 'delete_file', input: { path: '/x' } }] }], modelId: 'x', stream: true },
            deferral: { token: String(a.events.at(-1)!['ticket']), outcomes: { d1: { kind: 'decision', approved: true } } },
        } as never);
        await again.done;
        expect(again.events.at(-1)).toMatchObject({ type: 'run-suspended', pending: [{ toolCallId: 'd1', name: 'delete_file', input: { path: '/x' }, reason: 'external' }] });

        // Nothing streamed and nothing in the history: the interrupt describes the call.
        const described = run(fakeFetch(sse(started, finished({
            outcome: { type: 'interrupt', interrupts: [{ id: 'i2', reason: 'tool_call', toolCallId: 'w1', metadata: { toolName: 'get_weather', input: { city: 'Lille' } } }] },
        }))).fetch);
        await described.done;
        expect(described.events.find((e) => e.type === 'tool-awaiting-approval')).toMatchObject({ toolCallId: 'w1', name: 'get_weather', input: { city: 'Lille' } });
    });

    it('reads a damaged ticket as no ticket, rather than failing on it', async () => {
        const f = fakeFetch(sse(started, finished()));
        const r = run(f.fetch, { deferral: { token: '{"v":1,"threadId":"t","runId":"r","interrupts":"x"}', outcomes: {} } } as never);
        await expect(r.done).resolves.toBeUndefined();
        expect(f.bodies[0]!['resume']).toBeUndefined();
        expect(f.bodies[0]!['threadId']).not.toBe('t');
    });

    it('answers an interrupt it cannot handle as cancelled, in the same batch as the ones it can', async () => {
        const a = run(fakeFetch(sse(
            started,
            { type: 'TOOL_CALL_START', toolCallId: 'd1', toolCallName: 'delete_file' },
            { type: 'TOOL_CALL_END', toolCallId: 'd1' },
            finished({ outcome: { type: 'interrupt', interrupts: [
                { id: 'i1', reason: 'tool_call', toolCallId: 'd1' },
                { id: 'i2', reason: 'input_required', message: 'Which account?' },
            ] } }),
        )).fetch);
        await a.done;
        expect(a.events.at(-1)).toMatchObject({ type: 'run-suspended', pending: [{ toolCallId: 'd1', reason: 'approval' }] });

        const second = fakeFetch(sse(started, finished()));
        const b = run(second.fetch, { deferral: { token: String(a.events.at(-1)!['ticket']), outcomes: { d1: { kind: 'decision', approved: true } } } } as never);
        await b.done;
        // The protocol refuses a partial batch: both interrupts are answered.
        expect(second.bodies[0]!['resume']).toEqual([
            { interruptId: 'i1', status: 'resolved', payload: { approved: true } },
            { interruptId: 'i2', status: 'cancelled' },
        ]);
    });
});

describe('createAgUiRunner: who wrote a message', () => {
    it("sends a message's name on the user and assistant messages AG-UI gives a place for it", async () => {
        const f = fakeFetch(sse(started, finished()));
        await run(f.fetch, {
            baseRequest: {
                messages: [
                    { role: 'user', content: 'hi', name: 'Alex' },
                    { role: 'assistant', content: 'Marie here.', name: 'Marie' },
                    { role: 'user', content: 'ok' },
                ],
                modelId: 'x', stream: true,
            },
        } as never).done;
        const sent = f.bodies[0]!['messages'] as { role: string; name?: string }[];
        expect(sent[0]).toMatchObject({ role: 'user', name: 'Alex' });
        expect(sent[1]).toMatchObject({ role: 'assistant', name: 'Marie' });
        expect(sent[2]!.name).toBeUndefined();
    });
});
