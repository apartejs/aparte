/**
 * A command that runs for a minute is watched while it runs: what a tool writes goes out as it writes it,
 * a few times a second and never after the call has ended. The model reads the call's result, not this.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { runStreamAgent, type StreamRunOptions } from '../stream-run';
import { runSubAgent } from '../sub-agent';
import type { StreamRunEvent, StreamToolRun } from '../stream-events';
import { ask, done, recorder, scripted, text, toolUse } from './sub-agent-script';

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); });

type Handler = (run: StreamToolRun, signal: AbortSignal) => Promise<{ content: string }>;
const wait = (ms: number): Promise<void> => new Promise((r) => { setTimeout(r, ms); });

async function play(handler: Handler, options: Partial<StreamRunOptions> = {}) {
    const { events, emitter } = recorder();
    const { transportCall, requests } = scripted({ m: [[toolUse('c1', 'build'), done], [text('Built.'), done]] });
    const over = runStreamAgent({
        messageId: 'r', baseRequest: ask('m'), transportCall, emitter, signal: new AbortController().signal, ...options,
        toolLookup: () => async (_call, signal, run) => handler(run as StreamToolRun, signal),
    });
    await vi.runAllTimersAsync();
    await over;
    const written = events.filter((e): e is Extract<StreamRunEvent, { type: 'tool-output' }> => e.type === 'tool-output');
    return { events, requests, written, said: written.map((e) => e.delta).join('') };
}

it('20,000 lines in half a second: ten events at most, every line, in order', async () => {
    const p = await play(async (run) => {
        for (let i = 0; i < 20_000; i++) {
            run.output(`${i}\n`);
            if (i % 200 === 199) await wait(5);
        }
        return { content: 'ok' };
    });
    expect(p.written.length).toBeLessThanOrEqual(11);
    expect(p.said).toBe(Array.from({ length: 20_000 }, (_, i) => `${i}\n`).join(''));
});

it('a flood between two sends keeps its end', async () => {
    const p = await play(async (run) => { run.output('start'); run.output('x'.repeat(150_000)); run.output('the end'); return { content: 'ok' }; });
    expect(p.said).toHaveLength(100_000);
    expect(p.said.endsWith('the end')).toBe(true);
});

describe('the last line goes before the call says its end, and nothing after', () => {
    const last = (events: StreamRunEvent[]): string[] => events.filter((e) => e.type.startsWith('tool-')).map((e) => e.type).slice(-2);

    it('a result, and a handler that goes on writing', async () => {
        let run!: StreamToolRun;
        const p = await play(async (r) => { run = r; r.output('last line'); return { content: 'ok' }; });
        run.output('too late');
        await vi.runAllTimersAsync();
        expect(p.said).toBe('last line');
        expect(last(p.events)).toEqual(['tool-output', 'tool-resolved']);
    });

    it('a failure, a timeout, a Stop', async () => {
        const failed = await play(async (r) => { r.output('half'); throw new Error('no'); });
        expect(last(failed.events)).toEqual(['tool-output', 'tool-failed']);
        const late = await play(async (r) => { r.output('half'); return new Promise(() => {}); }, { toolTimeoutMs: 20 });
        expect(last(late.events)).toEqual(['tool-output', 'tool-aborted']);
        const stop = new AbortController();
        const stopped = await play(async (r) => { r.output('half'); setTimeout(() => stop.abort(), 10); return new Promise(() => {}); }, { signal: stop.signal });
        expect(last(stopped.events)).toEqual(['tool-output', 'tool-aborted']);
    });
});

it('an emitter that throws on it costs the call nothing: neither its end nor its sub-agent\'s', async () => {
    const heard: string[] = [];
    const { transportCall } = scripted({ m: [[toolUse('c1', 'build'), done], [text('Built.'), done]] });
    await runStreamAgent({
        messageId: 'r', baseRequest: ask('m'), transportCall, signal: new AbortController().signal,
        emitter: (e) => { if (e.type === 'tool-output') throw new Error('unknown event'); heard.push(e.type); },
        toolLookup: () => async (_call, _signal, run) => { (run as StreamToolRun).startAgent({ name: 'a' }); (run as StreamToolRun).output('x'); return { content: 'ok' }; },
    });
    expect(heard).toEqual(expect.arrayContaining(['agent-end', 'tool-resolved', 'run-done']));
});

it('the model reads the result, and nothing of what was written', async () => {
    const p = await play(async (r) => { r.output('line 1\nline 2'); return { content: 'exit 0' }; });
    expect(p.requests[1]!.messages.at(-1)).toMatchObject({ role: 'tool', content: 'exit 0' });
    expect(JSON.stringify(p.requests)).not.toContain('line 1');
});

it('a sub-agent\'s call: it carries the sub-agent\'s id', async () => {
    const { events, emitter } = recorder();
    const { transportCall } = scripted({ m: [[toolUse('c1', 'delegate'), done], [text('ok'), done]], sub: [[toolUse('s1', 'build'), done], [text('Built.'), done]] });
    const over = runStreamAgent({
        messageId: 'r', baseRequest: ask('m'), transportCall, emitter, signal: new AbortController().signal,
        toolLookup: (name) => async (_call, signal, run) => {
            if (name === 'build') { (run as StreamToolRun).output('compiling'); return { content: 'ok' }; }
            return { content: (await runSubAgent(run as StreamToolRun, { request: ask('sub') }, signal)).text };
        },
    });
    await vi.runAllTimersAsync();
    await over;
    const { agentId } = events.find((e) => e.type === 'agent-start') as { agentId: string };
    expect(events.filter((e) => e.type === 'tool-output')).toEqual([{ type: 'tool-output', toolCallId: 's1', delta: 'compiling', agentId }]);
});
