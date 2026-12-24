/**
 * An agent that runs elsewhere, whose server numbers its calls anew in every reply (`call-1`). The sub-agent
 * of the second reply is drawn on the second reply's row, and the work of the first stays its own (R8).
 */
import { afterEach, expect, it, vi } from 'vitest';
import { AparteClient, AparteConfig, attachConfig, type AparteChat, type AparteMessage, type AparteStreamRunEvent } from '@aparte/core';
import { setupSubagents, type AparteSubagent } from '../index.js';

const undo: (() => void)[] = [];
afterEach(() => { for (const u of undo.splice(0).reverse()) u(); document.body.replaceChildren(); vi.restoreAllMocks(); });

type Emit = (event: AparteStreamRunEvent) => void;
/** What each run is asked, and the replies it writes: `hold` leaves the reply open. */
async function page(work: (emit: Emit, task: string, signal: AbortSignal) => Promise<void>) {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const config = new AparteConfig();
    undo.push(setupSubagents({}, config));
    const chat = document.createElement('aparte-chat') as AparteChat;
    chat.id = 'c';
    document.body.append(chat);
    attachConfig(chat, config);
    const asked: { role: string; content: unknown }[][] = [];
    const client = new AparteClient({ config, streamRunner: (async (run: { emitter: Emit; signal: AbortSignal; baseRequest: { messages: { role: string; content: unknown }[] } }) => {
        asked.push(structuredClone(run.baseRequest.messages));
        const task = String(run.baseRequest.messages.at(-1)!.content);
        const emit = run.emitter as (event: object) => void;
        emit({ type: 'run-start' });
        emit({ type: 'tool-start', toolCallId: 'call-1', name: 'delegate', input: { task } });
        emit({ type: 'agent-start', agentId: `agent-${task}`, name: task, toolCallId: 'call-1' });
        await work(run.emitter, task, run.signal);
        if (run.signal.aborted) { emit({ type: 'run-aborted' }); return undefined; }
        emit({ type: 'agent-end', agentId: `agent-${task}`, status: 'done', result: `found ${task}` });
        emit({ type: 'tool-resolved', toolCallId: 'call-1', result: `found ${task}` });
        emit({ type: 'run-done' });
        return undefined;
    }) as never });
    client.start();
    undo.push(() => client.stop());
    const messages = (): AparteMessage[] => chat.viewport!.getMessages();
    const send = (content: string): void => { chat.dispatchEvent(new CustomEvent('aparte-send', { bubbles: true, composed: true, detail: { content, targetId: 'c' } })); };
    const over = (replies: number) => vi.waitFor(() => {
        expect(messages().filter((m) => m.role === 'assistant').map((m) => m.status)).toEqual(Array(replies).fill('completed'));
    });
    /** The row of each reply's call: how it stands, and the sub-agent drawn on it. */
    const rows = () => messages().flatMap((m) => (m.segments ?? []).flatMap((s) => {
        if (s.type !== 'tool_call') return [];
        const { status, result, subagent } = s as { status?: string; result?: string; subagent?: AparteSubagent };
        return [{ status, result, agent: subagent && `${subagent.name}: ${subagent.status}` }];
    }));
    return { client, asked, send, over, rows };
}

it('each reply keeps the sub-agent it opened', async () => {
    const { send, over, rows } = await page(async () => {});
    send('Paris'); await over(1);
    send('Rome'); await over(2);
    expect(rows()).toEqual([
        { status: 'resolved', result: 'found Paris', agent: 'Paris: done' },
        { status: 'resolved', result: 'found Rome', agent: 'Rome: done' },
    ]);
});

it('the second one asks a person, and is stopped: the finished call of the first stays finished', async () => {
    const { client, asked, send, over, rows } = await page(async (emit, task, signal) => {
        if (task !== 'Rome') return;
        const own = (event: object): void => emit({ ...event, agentId: 'agent-Rome' } as never);
        own({ type: 'tool-start', toolCallId: 'x', name: 'pay', input: {} });
        own({ type: 'tool-awaiting-approval', toolCallId: 'x', name: 'pay', input: {} });
        await new Promise<void>((stopped) => { signal.addEventListener('abort', () => { stopped(); }); });
    });
    send('Paris'); await over(1);
    send('Rome');
    await vi.waitFor(() => expect(rows()[1]?.status).toBe('awaiting-approval'));
    client.abort(); await over(2);
    expect(rows()[0]).toEqual({ status: 'resolved', result: 'found Paris', agent: 'Paris: done' });
    send('Oslo'); await over(3);
    expect(asked.at(-1)!.find((m) => m.role === 'tool')!.content).toBe('found Paris');
});
