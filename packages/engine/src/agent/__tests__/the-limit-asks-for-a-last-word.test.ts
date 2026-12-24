/**
 * A reply that has used its steps does not stop on an error: the model is asked once more, without
 * tools, to say what is done and what is left. The person then writes to go on.
 */
import { describe, expect, it, vi } from 'vitest';
import { runStreamAgent, type StreamRunOptions } from '../stream-run';
import { runSubAgent, startSubAgent } from '../sub-agent';
import type { StreamToolRun } from '../stream-events';
import { ask, done, recorder, scripted, text, toolUse, type ScriptStep } from './sub-agent-script';

const TOOLS = [{ name: 'look', description: 'Look', inputSchema: {} }];
/** `count` steps, each a different call, then a last word. */
const steps = (count: number, last: ScriptStep[] = [text('Two files are left.'), done]): ScriptStep[][] =>
    [...Array.from({ length: count }, (_, i): ScriptStep[] => [toolUse(`c${i}`, 'look', { page: i }), done]), last];

async function play(turns: ScriptStep[][], options: Partial<StreamRunOptions> = {}, answer: (page: unknown) => string = String) {
    const { events, emitter } = recorder();
    const { transportCall, requests } = scripted({ m: turns });
    const ran: unknown[] = [];
    const history = vi.fn();
    await runStreamAgent({
        messageId: 'r', baseRequest: { ...ask('m'), tools: TOOLS } as never, transportCall, emitter, signal: new AbortController().signal, onHistoryAppend: history, ...options,
        toolLookup: () => async (call) => { ran.push(call.input); return { content: answer((call.input as { page?: unknown }).page) }; },
    });
    const limits = events.filter((e) => e.type === 'turn-limit-exceeded');
    const words = events.flatMap((e) => (e.type === 'text-delta' ? [e.delta] : [])).join('');
    return { events, requests, ran, limits, words };
}

it('after 25 steps, a 26th request that may call no tool: what the model says is the end of the reply', async () => {
    const p = await play(steps(25));
    expect(p.requests).toHaveLength(26);
    expect(p.ran).toHaveLength(25);
    const last = p.requests.at(-1)! as unknown as { toolChoice?: unknown; tools?: unknown; messages: { role: string; content: string }[] };
    // Its list stays: some APIs refuse a history of calls without it.
    expect([last.toolChoice, last.tools]).toEqual(['none', TOOLS]);
    expect(last.messages.at(-1)).toEqual({ role: 'user', content: 'You have used the 25 steps one reply allows. Do not call a tool now: say what is done, what is left, and what you need.' });
    expect((p.requests[24] as { toolChoice?: unknown }).toolChoice).toBeUndefined();
    expect(p.limits).toEqual([{ type: 'turn-limit-exceeded', scope: 'global', limit: 25 }]);
});

it('the limit is said after the last word, and once', async () => {
    const p = await play(steps(3), { maxTurns: 3 });
    expect(p.words).toBe('Two files are left.');
    const at = (type: string): number => p.events.map((e) => e.type).lastIndexOf(type as never);
    expect(at('turn-limit-exceeded')).toBeGreaterThan(at('text-delta'));
    expect(at('run-done')).toBeGreaterThan(at('turn-limit-exceeded'));
    expect(p.limits).toHaveLength(1);
});

it('a tool called there all the same does not run, and nothing more is asked', async () => {
    const p = await play(steps(3, [toolUse('late', 'look', { page: 'late' }), done]), { maxTurns: 3 });
    expect(p.ran).not.toContainEqual({ page: 'late' });
    expect(p.requests).toHaveLength(4);
    expect(p.limits.filter((e) => (e as { scope: string }).scope === 'global')).toHaveLength(1);
    // Its row is told: it does not wait for ever.
    expect(p.limits.some((e) => (e as { toolCallId?: string }).toolCallId === 'late')).toBe(true);
});

it('`maxTurns: 1` leaves one step of tools, then the last word', async () => {
    const p = await play(steps(1), { maxTurns: 1 });
    expect([p.ran.length, p.requests.length, p.words]).toEqual([1, 2, 'Two files are left.']);
});

it('a reply that ends before its limit is asked nothing more', async () => {
    const p = await play(steps(2), { maxTurns: 3 });
    expect([p.requests.length, p.limits.length]).toEqual([3, 0]);
});

describe('the same step, again and again', () => {
    const same: ScriptStep[] = [toolUse('c', 'look', { page: 1 }), done];

    it('three times with the same results: the same end, sooner, and it says why', async () => {
        const p = await play([same, same, same, [text('I am stuck.'), done]]);
        expect(p.requests).toHaveLength(4);
        expect(p.requests.at(-1)!.messages.at(-1)!.content).toContain('You made the same tool calls 3 times in a row and got the same results.');
        expect(p.words).toBe('I am stuck.');
        expect(p.limits).toEqual([{ type: 'turn-limit-exceeded', scope: 'global', limit: 3, reason: 'repeat' }]);
    });

    it('not when what comes back changes: a build that is watched', async () => {
        let n = 0;
        const p = await play([same, same, same, same, [text('Built.'), done]], {}, () => `${++n} files`);
        expect(p.limits).toEqual([]);
        expect(p.words).toBe('Built.');
    });
});

it.each([
    ['its tool has no limit of its own', { maxTurns: 1, toolConfigLookup: () => ({ maxTurns: Infinity }) }, steps(1, [toolUse('late', 'look', { page: 'late' }), done])],
    ['the reply has none, and repeats itself', { maxTurns: Infinity }, [...Array.from({ length: 3 }, (): ScriptStep[] => [toolUse('c', 'look', { page: 1 }), done]), [toolUse('late', 'look', { page: 'late' }), done]]],
] as const)('no tool runs at the last word, even where %s', async (_what, options, turns) => {
    const p = await play(turns as ScriptStep[][], options);
    expect(JSON.stringify(p.ran)).not.toContain('late');
    expect(p.limits.at(-1)).toMatchObject({ scope: 'global' });
    expect(p.limits.every((l) => Number.isFinite((l as { limit: number }).limit))).toBe(true);
});

it('the note that asks for it is the loop\'s own: a host that keeps the history is never handed it', async () => {
    const kept: unknown[] = [];
    const p = await play(steps(2), { maxTurns: 2, onHistoryAppend: (m) => kept.push(m) });
    expect(JSON.stringify(p.requests.at(-1)!.messages)).toContain('Do not call a tool now');
    expect(JSON.stringify(kept)).not.toContain('Do not call a tool now');
});

describe('with a sub-agent at work in the background', () => {
    /** `bg` starts it, `look` always gives the same; it answers when the test says so. */
    async function wait(turns: ScriptStep[][], options: Partial<StreamRunOptions> = {}) {
        const { events, emitter } = recorder();
        const { transportCall, requests } = scripted({ m: turns });
        let answer!: () => void;
        const back = new Promise<void>((resolve) => { answer = resolve; });
        const kept: string[] = [];
        const over = runStreamAgent({
            messageId: 'r', baseRequest: ask('m'), transportCall: async (request, signal) => { const response = await transportCall(request); requests[requests.length - 1] = structuredClone(request); void signal; return response; },
            emitter, signal: new AbortController().signal, onHistoryAppend: (m) => kept.push(String(m.content)), ...options,
            toolLookup: (name) => async (_call, _signal, run) => {
                if (name === 'bg') startSubAgent(run as StreamToolRun, { name: 'Reader', request: ask('sub'), transportCall: async () => { await back; return 'THE ANSWER'; } });
                return { content: 'same' };
            },
        });
        await new Promise((r) => { setTimeout(r, 20); });
        answer();
        await over;
        return { requests, kept, limits: events.filter((e) => e.type === 'turn-limit-exceeded') };
    }
    const poll: ScriptStep[] = [toolUse('p', 'look'), done];

    it('a model that asks again and again while it waits is told what it waits for, not that it repeats itself', async () => {
        const p = await wait([[toolUse('b', 'bg'), done], poll, poll, poll, [text('It says yes.'), done]]);
        expect(p.limits).toEqual([]);
        expect(JSON.stringify(p.requests.at(-1)!.messages.at(-1))).toContain('THE ANSWER');
        expect(p.requests).toHaveLength(5);
    });

    it('at the limit it is stopped, the last word knows of it, and the limit is said once', async () => {
        const p = await wait([[toolUse('b', 'bg'), done], [text('Not back yet.'), done]], { maxTurns: 1 });
        expect(p.limits).toHaveLength(1);
        const last = p.requests.at(-1)!.messages.at(-1)!;
        expect(last.content).toMatch(/"Reader" was stopped before it answered[^]*Do not call a tool now/);
        expect(p.kept.at(-1)).toContain('was stopped before it answered');
        expect(p.kept.join()).not.toContain('Do not call a tool now');
    });
});

describe('a sub-agent at its limit', () => {
    async function delegate(sub: ScriptStep[][]) {
        const { emitter, events } = recorder();
        const { transportCall } = scripted({ m: [[toolUse('c1', 'delegate'), done], [text('ok'), done]], sub });
        let result!: Awaited<ReturnType<typeof runSubAgent>>;
        await runStreamAgent({
            messageId: 'r', baseRequest: ask('m'), transportCall, emitter, signal: new AbortController().signal,
            toolLookup: (name) => (name === 'look' ? async (call) => ({ content: JSON.stringify(call.input) })
                : async (_call, signal, run) => { result = await runSubAgent(run as StreamToolRun, { request: ask('sub'), maxTurns: 2 }, signal); return { content: result.text }; }),
        });
        return { result, end: events.find((e) => e.type === 'agent-end') };
    }

    it('comes back `partial`, with its last word', async () => {
        const { result, end } = await delegate(steps(2));
        expect(result).toMatchObject({ status: 'partial', reason: 'turn-limit', text: 'Two files are left.' });
        expect(end).toMatchObject({ status: 'partial', result: 'Two files are left.' });
    });

    it('or, when that is empty, with what it had written before', async () => {
        const { result } = await delegate([[text('Read a.ts.'), toolUse('c0', 'look', { page: 0 }), done], [toolUse('c1', 'look', { page: 1 }), done], [done]]);
        expect(result).toMatchObject({ status: 'partial', text: 'Read a.ts.' });
    });
});
