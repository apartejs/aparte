// @vitest-environment jsdom
/**
 * A chat in a panel goes full page (another chat takes its place) while the store, which takes its time, writes that a call is
 * taken: a yes just given, or a tool of the page a server waits for. The call was given back for whoever opens the conversation:
 * a second yes counts, and the tool runs, once.
 */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { AparteStreamRunOptions } from '../../../client/run-events.js';
import type { AparteConfig } from '../../../index.js';
import { closePages, nth, page, tick, until, type Page } from './bench.js';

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

it('a yes, another chat in the place of this one, and yes again there: it is paid once', async () => {
    const ran: string[] = [];
    const p = await page({ tools: tool('pay', true, ran) });
    p.send('buy');
    const reply = await nth(p, 1);
    await reply.call('c1', 'pay');
    void reply.end();
    await until(() => expect(p.panel()).toContain('pay'));
    await tick(30);
    const id = p.controller.activeId!;
    slow(p, 60);
    p.press('Approve');
    await tick(10);
    p.el.remove();
    p.unbind();
    const full = await p.chat('full-page');
    await full.open(id);
    await until(() => expect(full.panel()).toContain('pay'));
    full.press('Approve');
    await tick(900);
    expect({ ran, row: full.seen().at(-1) }).toEqual({ ran: ['c1'], row: 'a:<pay:resolved>~' });
});

it('a tool of the page a server waits for, about to begin, and another chat in the place of this one: it runs once, and the server is answered', async () => {
    const ran: string[] = [], answers: unknown[] = [];
    const streamRunner = async (run: AparteStreamRunOptions) => {
        const emit = (...events: object[]): void => { for (const e of events) (run.emitter as (e: object) => void)(e); };
        await tick(1);
        if (run.signal.aborted) { emit({ type: 'run-aborted' }); return undefined; }
        if (run.deferral) { answers.push(run.deferral.outcomes); emit({ type: 'run-start' }, { type: 'tool-resolved', toolCallId: 'c1', result: 'sent' }, { type: 'run-done' }); return undefined; }
        emit({ type: 'run-start' }, { type: 'turn-start' }, { type: 'tool-start', toolCallId: 'c1', name: 'mail', input: {} }, { type: 'run-suspended', ticket: 'T', pending: [{ toolCallId: 'c1', name: 'mail', input: {}, reason: 'external' }] });
        return undefined;
    };
    const p = await page({ client: { streamRunner }, tools: tool('mail', false, ran) });
    slow(p, 60);
    p.send('write to them');
    await until(() => expect(p.controller.activeId).not.toBeNull());
    const id = p.controller.activeId!;
    await until(() => expect(p.seen().at(-1)).toContain('<mail:'));
    await tick(20);
    expect(ran).toEqual([]);
    p.el.remove();
    p.unbind();
    await tick(40);
    const full = await p.chat('full-page');
    await full.open(id);
    await tick(1200);
    expect({ ran, answers: answers.length }).toEqual({ ran: ['c1'], answers: 1 });
});
