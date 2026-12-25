// @vitest-environment jsdom
/**
 * Two chats of one page on the same conversation, and a loop on a server that asks for a tool of the page. The tool ran in the
 * panel, its answer left, the reply goes on; the panel is closed. The other chat still holds the pause as it stood.
 */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { AparteStreamRunOptions } from '../../../client/run-events.js';
import { closePages, page, tick, until } from './bench.js';

beforeEach(() => { vi.spyOn(console, 'warn').mockImplementation(() => {}); });
afterEach(() => { closePages(); vi.restoreAllMocks(); });

it.each([['the page still shows it', false], ['the page went to another conversation', true]] as const)('the panel is closed during the reply, %s: the server is answered once, and what it said is kept', async (_w, away) => {
    const answers: unknown[] = [], ran: string[] = [];
    let plain = true;
    const streamRunner = async (run: AparteStreamRunOptions) => {
        const emit = (...events: object[]): void => { for (const e of events) (run.emitter as (e: object) => void)(e); };
        await tick(1);
        if (plain) { emit({ type: 'run-start' }, { type: 'turn-start' }, { type: 'text-delta', delta: 'hi' }, { type: 'text-flush' }, { type: 'run-done' }); return undefined; }
        if (run.signal.aborted) { emit({ type: 'run-aborted' }); return undefined; }
        if (!run.deferral) {
            emit({ type: 'run-start' }, { type: 'turn-start' }, { type: 'text-delta', delta: 'I write. ' }, { type: 'text-flush' }, { type: 'tool-start', toolCallId: 'c1', name: 'mail', input: {} },
                { type: 'run-suspended', ticket: 'T', pending: [{ toolCallId: 'c1', name: 'mail', input: {}, reason: 'external' }] });
            return undefined;
        }
        answers.push(run.deferral.outcomes);
        emit({ type: 'run-start' }, { type: 'tool-resolved', toolCallId: 'c1', result: 'sent' }, { type: 'turn-start' }, { type: 'text-delta', delta: 'Sent. Now' }, { type: 'text-flush' });
        await new Promise<void>((over) => { run.signal.addEventListener('abort', () => over()); });
        emit({ type: 'run-aborted' });
        return undefined;
    };
    const p = await page({
        client: { streamRunner },
        tools: (config) => config.registerTool({ name: 'mail', description: 'Mail', inputSchema: { type: 'object', properties: {} } }, async (call) => { ran.push(call.id); await tick(40); return { toolCallId: call.id, content: 'sent' }; }),
    });
    p.send('hello');
    await until(() => expect(p.controller.activeId).not.toBeNull());
    await until(() => expect(p.saved(p.controller.activeId!).at(-1)).toBe('a:hi'));
    const other = p.controller.activeId!;
    await p.open(null);
    plain = false;
    p.send('write to them');
    await until(() => expect(ran).toEqual(['c1']));
    await until(() => expect(p.controller.activeId).not.toBeNull());
    const id = p.controller.activeId!, second = await p.chat('the-page');
    await second.open(id);
    await until(() => expect(answers).toHaveLength(1));
    await tick(20);
    if (away) { await second.open(other); await tick(10); }
    p.unbind();
    p.el.remove();
    await tick(60);
    expect({ answers: answers.length, kept: p.saved(id).at(-1) }).toEqual({ answers: 1, kept: 'a:I write. |<mail:resolved>|Sent. Now!page' });
});
