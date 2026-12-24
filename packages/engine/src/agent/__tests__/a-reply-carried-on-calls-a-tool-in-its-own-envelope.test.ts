/**
 * A reply that was cut is carried on from what it had written: the request ends on it. The model then
 * calls a tool: the words and the call are one assistant message, as they are when nothing was cut. Two
 * in a row are refused by the strict chat templates (Gemma, Mistral, llama.cpp with `--jinja`).
 */
import { expect, it, vi } from 'vitest';
import { runStreamAgent } from '../stream-run';
import type { StreamAgentMessage } from '../stream-events';
import { ask, done, recorder, scripted, text, toolUse, type ScriptStep } from './sub-agent-script';

async function play(messages: StreamAgentMessage[], turns: ScriptStep[][]) {
    const { emitter } = recorder();
    const { transportCall, requests } = scripted({ m: turns });
    const history = vi.fn();
    await runStreamAgent({
        messageId: 'r', baseRequest: { ...ask('m'), messages } as never, transportCall, emitter, signal: new AbortController().signal,
        onHistoryAppend: history, toolLookup: () => async () => ({ content: 'seen' }),
    });
    const read = (request: unknown): string[] => (request as { messages: StreamAgentMessage[] }).messages.map((m) => `${m.role}: ${[m.content, ...(m.toolCalls ?? []).map((c) => `${c.name}()`)].filter(Boolean).join(' ')}`);
    return { requests, read, history };
}
const cut: StreamAgentMessage[] = [{ role: 'user', content: 'go' }, { role: 'assistant', content: 'I will lo' }];

it('the words so far, those that came and the call are one message', async () => {
    const { requests, read, history } = await play(structuredClone(cut), [[text('ok. '), toolUse('c1', 'look'), toolUse('c2', 'look'), done], [text('Done.'), done]]);
    expect(read(requests[1])).toEqual(['user: go', 'assistant: I will look. look() look()', 'tool: seen', 'tool: seen']);
    // A caller that keeps the history is handed that message, whole, to put in place of the cut one.
    expect(history.mock.calls.map(([m]) => (m as StreamAgentMessage).role)).toEqual(['assistant', 'tool', 'tool']);
    expect(history.mock.calls[0]![0]).toMatchObject({ content: 'I will look.' });
});

it('the next step has a message of its own', async () => {
    const { requests, read } = await play(structuredClone(cut), [[toolUse('c1', 'look'), done], [text('Once more. '), toolUse('c2', 'look', { page: 2 }), done], [text('Done.'), done]]);
    expect(read(requests[2])).toEqual(['user: go', 'assistant: I will lo look()', 'tool: seen', 'assistant: Once more. look()', 'tool: seen']);
});

it('a request that ends on a call and its result is added to, as before', async () => {
    const { requests, read } = await play([{ role: 'user', content: 'go' }, { role: 'assistant', content: 'A', toolCalls: [{ id: 'z', name: 'look', input: {} }] }, { role: 'tool', content: 'seen', toolCallId: 'z', toolName: 'look' }], [[toolUse('c1', 'look'), done], [text('Done.'), done]]);
    expect(read(requests[1])).toEqual(['user: go', 'assistant: A look()', 'tool: seen', 'assistant: look()', 'tool: seen']);
});
