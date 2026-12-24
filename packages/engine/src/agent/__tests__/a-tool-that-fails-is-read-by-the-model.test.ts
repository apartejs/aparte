/**
 * A tool that fails is something the model reads, as a person reads an error message: it tries another
 * way, or says what went wrong. The reply does not end on it.
 */
import { describe, expect, it, vi } from 'vitest';
import { runStreamAgent, type StreamRunOptions } from '../stream-run';
import { runSubAgent } from '../sub-agent';
import type { StreamDeferredOutcome, StreamToolConfig, StreamToolHandler, StreamToolRun } from '../stream-events';
import { ask, done, recorder, scripted, text, toolUse, type ScriptStep } from './sub-agent-script';

interface Tool { run?: StreamToolHandler; config?: StreamToolConfig }
const boom = (message = 'ENOENT: no such file'): Tool => ({ run: async () => { throw new Error(message); } });
const ok = (content = 'ok', after = 0): Tool => ({ run: async () => { await new Promise((r) => { setTimeout(r, after); }); return { content }; } });

async function play(tools: Record<string, Tool>, turns: ScriptStep[][], options: Partial<StreamRunOptions> = {}) {
    const { events, emitter } = recorder();
    const { transportCall, requests } = scripted({ m: turns });
    const ran: string[] = [];
    const run = runStreamAgent({
        messageId: 'r', baseRequest: ask('m'), transportCall, emitter, signal: new AbortController().signal, ...options,
        toolLookup: (name) => {
            const tool = tools[name]?.run;
            return tool && (async (call, signal, r) => { ran.push(name); return tool(call, signal, r); });
        },
        toolConfigLookup: (name) => tools[name]?.config,
    });
    const error = await run.then(() => undefined, (e: Error) => e);
    /** What the model read of the first step. */
    const read = (requests[1]?.messages ?? []).filter((m) => m.role === 'tool').map((m) => [m.toolName, m.content]);
    /** How each row ended. */
    const rows = events.filter((e) => /^tool-(resolved|failed|aborted|rejected)$/.test(e.type)).map((e) => [(e as { toolCallId: string }).toolCallId, e.type.slice(5)]);
    return { events, requests, ran, error, read, rows };
}
const goesOn: ScriptStep[] = [text('Another way, then.'), done];

describe('a tool that fails', () => {
    it('by throwing: the model reads that it failed, and answers. Not the error: this loop also runs on servers', async () => {
        const p = await play({ look: boom('ENOENT: /srv/secret') }, [[toolUse('c1', 'look'), done], goesOn]);
        expect(p.error).toBeUndefined();
        expect(p.read).toEqual([['look', 'The tool failed.']]);
        expect(p.events.find((e) => e.type === 'tool-failed')).toMatchObject({ toolCallId: 'c1', error: 'The tool failed.', read: true });
        expect(p.events.at(-1)).toMatchObject({ type: 'run-done' });
        expect(JSON.stringify([p.events, p.requests])).not.toContain('/srv/secret');
    });

    it('with an `onToolError` that throws in its turn: the call still ends, and the run goes on', async () => {
        const p = await play({ look: boom() }, [[toolUse('c1', 'look'), done], goesOn], { onToolError: () => { throw new Error('mine'); } });
        expect(p.error).toBeUndefined();
        expect(p.rows).toEqual([['c1', 'failed']]);
        expect(p.read).toEqual([['look', 'The tool failed.']]);
    });

    it('by saying so (`isError`): the model reads its content as it is, the row says failed', async () => {
        const p = await play({ test: { run: async () => ({ content: '2 failed, 40 passed', structuredContent: { exitCode: 1 }, isError: true }) } }, [[toolUse('c1', 'test'), done], goesOn]);
        expect(p.read).toEqual([['test', '2 failed, 40 passed']]);
        expect(p.events.find((e) => e.type === 'tool-failed')).toMatchObject({ error: '2 failed, 40 passed', structuredResult: { exitCode: 1 }, read: true });
    });

    it('that does not exist: the model reads that there is none, the row says it is not available', async () => {
        const p = await play({}, [[toolUse('c1', 'invented'), done], goesOn]);
        expect(p.read).toEqual([['invented', 'There is no tool named invented here.']]);
        expect(p.events.find((e) => e.type === 'tool-aborted')).toMatchObject({ cause: 'no-handler' });
        expect(p.events.some((e) => e.type === 'text-delta')).toBe(true);
    });

    it('in the words of `onToolError`; `undefined` ends the run on the error itself', async () => {
        const said = await play({ look: boom() }, [[toolUse('c1', 'look'), done], goesOn], { onToolError: (error, call) => `${call.name} said no: ${(error as Error).message.slice(0, 6)}` });
        expect(said.read).toEqual([['look', 'look said no: ENOENT']]);
        const ended = await play({ look: boom() }, [[toolUse('c1', 'look'), done], goesOn], { onToolError: () => undefined });
        expect(ended.error?.message).toBe('ENOENT: no such file');
        expect(ended.requests).toHaveLength(1);
        expect(ended.events.find((e) => e.type === 'tool-failed')).toEqual({ type: 'tool-failed', toolCallId: 'c1', error: 'ENOENT: no such file' });
    });
});

describe('the calls beside it in the same step', () => {
    it('the ones after it do not run: a backup that fails, and nothing is deleted', async () => {
        const p = await play({ backup: boom('disk full'), drop_table: ok() }, [[toolUse('c1', 'backup'), toolUse('c2', 'drop_table'), done], goesOn]);
        expect(p.ran).toEqual(['backup']);
        expect(p.rows).toEqual([['c1', 'failed'], ['c2', 'rejected']]);
        expect(p.events.find((e) => e.type === 'tool-rejected')).toMatchObject({ by: 'earlier-failure' });
        expect(p.read).toEqual([['backup', 'The tool failed.'], ['drop_table', 'Not run: an earlier call of the same step failed.']]);
    });

    it.each(['an invented name', '`isError`'] as const)('nor after %s', async (what) => {
        const first: Record<string, Tool> = what === '`isError`' ? { first: { run: async () => ({ content: 'red', isError: true }) } } : {};
        const p = await play({ ...first, deploy: ok() }, [[toolUse('c1', 'first'), toolUse('c2', 'deploy'), done], goesOn]);
        expect(p.ran).not.toContain('deploy');
        // Read or not from the reply, no call is left without its answer: a provider refuses that history.
        const calls = p.requests[1]!.messages.flatMap((m) => m.toolCalls ?? []).map((c) => c.id);
        expect(p.requests[1]!.messages.filter((m) => m.role === 'tool').map((m) => m.toolCallId)).toEqual(calls);
    });

    it('three reads at once, one fails: the two others end, and each is read in its place', async () => {
        const parallel = { config: { parallel: true } };
        const p = await play({ a: { ...ok('A', 15), ...parallel }, b: { ...boom('b is gone'), ...parallel }, c: { ...ok('C', 5), ...parallel } }, [[toolUse('c1', 'a'), toolUse('c2', 'b'), toolUse('c3', 'c'), done], goesOn]);
        expect(p.read).toEqual([['a', 'A'], ['b', 'The tool failed.'], ['c', 'C']]);
    });
});

describe('on a run that resumes a paused step', () => {
    /** The model asked for `a`, then `b`; the run paused, and comes back with these ends. */
    const resumed = (tools: Record<string, Tool>, outcomes: Record<string, StreamDeferredOutcome>) => play(tools, [goesOn], {
        baseRequest: { ...ask('m'), messages: [{ role: 'user', content: 'go' }, { role: 'assistant', content: '', toolCalls: [{ id: 'c1', name: 'a', input: {} }, { id: 'c2', name: 'b', input: {} }] }] },
        deferral: { outcomes },
    });
    const gated: StreamToolConfig = { needsApproval: true };
    const answers = (p: Awaited<ReturnType<typeof play>>) => p.requests[0]!.messages.filter((m) => m.role === 'tool').map((m) => m.content);

    it.each([
        ['approved, fails', { ...boom(), config: gated }, { kind: 'decision', approved: true }],
        ['failed in the page', { config: { external: true } }, { kind: 'failed', error: 'disk full' }],
        ['said so in the page', { config: { external: true } }, { kind: 'result', content: 'disk full', isError: true }],
    ] as const)('a backup that %s: the delete after it does not run, approved or not', async (_how, a, outcome) => {
        for (const b of [ok(), { ...ok(), config: gated }]) {
            const p = await resumed({ a, b }, { c1: outcome, ...(b === undefined ? {} : { c2: { kind: 'decision', approved: true } }) });
            expect(p.ran).not.toContain('b');
            expect(p.rows).toEqual([['c1', 'failed'], ['c2', 'rejected']]);
            expect(answers(p)[1]).toBe('Not run: an earlier call of the same step failed.');
        }
    });

    it('a call that ran in the page keeps its own end, and a person their own words', async () => {
        const ran = await resumed({ a: { ...boom(), config: gated }, b: { config: { external: true } } }, { c1: { kind: 'decision', approved: true }, c2: { kind: 'result', content: 'picked' } });
        expect(answers(ran)).toEqual(['The tool failed.', 'picked']);
        const refused = await resumed({ a: { ...boom(), config: gated }, b: { ...ok(), config: gated } }, { c1: { kind: 'decision', approved: true }, c2: { kind: 'decision', approved: false, instruction: 'not today' } });
        expect(answers(refused)[1]).toContain('not today');
    });
});

describe('a tool the app forces (`toolChoice: { name, input }`)', () => {
    const forced = (tools: Record<string, Tool>, options: Partial<StreamRunOptions> = {}) => play(tools, [goesOn], { baseRequest: { ...ask('m'), toolChoice: { name: 'pay', input: {} } } as never, ...options });
    const answer = (p: Awaited<ReturnType<typeof play>>) => p.requests[0]?.messages.at(-1)?.content;

    it('fails, or does not exist: read by the model, like any other', async () => {
        expect(answer(await forced({ pay: boom() }))).toBe('The tool failed.');
        expect(answer(await forced({}))).toBe('There is no tool named pay here.');
        expect((await forced({ pay: boom() }, { onToolError: () => undefined })).error?.message).toBe('ENOENT: no such file');
    });

    it('stopped while it runs: it may have acted', async () => {
        const stop = new AbortController();
        const p = forced({ pay: { run: () => { queueMicrotask(() => stop.abort()); return new Promise(() => {}); } } }, { signal: stop.signal });
        expect((await p).events.find((e) => e.type === 'tool-aborted')).toMatchObject({ cause: 'stopped', mayHaveRun: true });
    });
});

it('a sub-agent goes on after a name it made up, and says a failure in the run’s own words', async () => {
    const { events, emitter } = recorder();
    const { transportCall, requests } = scripted({
        m: [[toolUse('c1', 'delegate'), done], goesOn],
        sub: [[toolUse('s1', 'invented'), done], [toolUse('s2', 'look'), done], [text('Found it.'), done]],
    });
    const outcome = vi.fn();
    await runStreamAgent({
        messageId: 'r', baseRequest: ask('m'), transportCall, emitter, signal: new AbortController().signal,
        onToolError: () => 'The tool failed.',
        toolLookup: (name) => {
            if (name === 'look') return boom('/srv/secret').run;
            if (name !== 'delegate') return undefined;
            return async (_call, signal, run) => {
                const result = await runSubAgent(run as StreamToolRun, { request: ask('sub') }, signal);
                outcome(result);
                return { content: result.text };
            };
        },
    });
    expect(outcome).toHaveBeenCalledWith(expect.objectContaining({ status: 'done', text: 'Found it.' }));
    expect(JSON.stringify(requests)).not.toContain('/srv/secret');
    expect(JSON.stringify(events)).not.toContain('/srv/secret');
});
