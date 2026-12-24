// @vitest-environment jsdom
/**
 * `backgroundReplies: false`, a server's loop that waits for a tool of the page, about to begin. The person opens another conversation
 * and comes back at once, on a store that is still writing: the tool runs once, and the server is answered.
 */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { AparteStreamRunOptions } from '../../../client/run-events.js';
import type { AparteConfig } from '../../../index.js';
import { closePages, page, tick, until, type Page } from './bench.js';

beforeEach(() => { vi.spyOn(console, 'warn').mockImplementation(() => {}); });
afterEach(() => { closePages(); vi.restoreAllMocks(); });
const tool = (name: string, needsApproval: boolean, ran: string[]) => (config: AparteConfig): void =>
    config.registerTool({ name, description: name, inputSchema: { type: 'object', properties: {} }, needsApproval }, async (call) => { ran.push(call.id); return { toolCallId: call.id, content: 'done' }; });
/** From here on the store takes this long to answer. */
function slow(p: Page, ms: number): void {
    const { adapter } = p.manager;
    const save = adapter.save.bind(adapter), loadAll = adapter.loadAll.bind(adapter);
    adapter.save = async (c) => { const copy = structuredClone(c); await tick(ms); return save(copy); };
    adapter.loadAll = async () => { await tick(ms); return loadAll(); };
}

it('left as it is about to begin, and back at once: it runs once, and the server is answered', async () => {
    const ran: string[] = [], answers: unknown[] = [];
    let plain = true;
    const streamRunner = async (run: AparteStreamRunOptions) => {
        const emit = (...events: object[]): void => { for (const e of events) (run.emitter as (e: object) => void)(e); };
        await tick(1);
        if (plain) { emit({ type: 'run-start' }, { type: 'turn-start' }, { type: 'text-delta', delta: 'hi' }, { type: 'text-flush' }, { type: 'run-done' }); return undefined; }
        if (run.signal.aborted) { emit({ type: 'run-aborted' }); return undefined; }
        if (run.deferral) { answers.push(run.deferral.outcomes); emit({ type: 'run-start' }, { type: 'tool-resolved', toolCallId: 'c1', result: 'sent' }, { type: 'run-done' }); return undefined; }
        emit({ type: 'run-start' }, { type: 'turn-start' }, { type: 'tool-start', toolCallId: 'c1', name: 'mail', input: {} }, { type: 'run-suspended', ticket: 'T', pending: [{ toolCallId: 'c1', name: 'mail', input: {}, reason: 'external' }] });
        return undefined;
    };
    const p = await page({ manager: { backgroundReplies: false }, client: { streamRunner }, tools: tool('mail', false, ran) });
    const said = async (text: string): Promise<string> => { p.send(text); await until(() => expect(p.controller.activeId).not.toBeNull()); const id = p.controller.activeId!; await until(() => expect(p.saved(id).at(-1)).toBe('a:hi')); return id; };
    const other = await said('hello');
    await p.open(null);
    const id = await said('second');
    plain = false;
    slow(p, 60);
    p.send('write to them');
    await until(() => expect(p.seen().at(-1)).toContain('<mail:'));
    await tick(20);
    expect(ran).toEqual([]);
    await p.open(other);
    await p.open(id);
    await tick(1200);
    expect({ ran, answers: answers.length }).toEqual({ ran: ['c1'], answers: 1 });
});
