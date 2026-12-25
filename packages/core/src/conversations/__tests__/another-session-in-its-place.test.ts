// @vitest-environment node
/**
 * Two sessions of one page on the same conversation, for a moment: a panel, and the full page that takes its place. What the
 * first leaves is the second's to go on with, whenever the first goes: a payment nobody saw end is asked about, a tool of the
 * page a server waits for is told, a question is asked.
 */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { AparteStreamRunOptions } from '../../client/run-events.js';
import type { AparteLogicConfig } from '../../config/logic-config.js';
import { Disk, openPage, payment, says, settle, tool, type Page } from './saved-pages.js';

beforeEach(() => { vi.spyOn(console, 'warn').mockImplementation(() => {}); });
afterEach(() => { vi.restoreAllMocks(); });

/** `pay` waits for a yes, `slow` too and takes for ever, `export` is a tool of the page that takes for ever. */
const tools = (config: AparteLogicConfig, page: Page): void => {
    const run = (long: boolean) => async (call: { id: string }) => { page.ran.push(call.id); if (long) await new Promise(() => {}); return { toolCallId: call.id, content: 'done' }; };
    config.registerTool({ ...payment }, run(false));
    config.registerTool({ ...payment, name: 'slow' }, run(true));
    config.registerTool({ ...payment, name: 'export', needsApproval: false }, run(true));
};
const moments = [0, 1, 2, 5, 10, 30, 100];

it.each(moments.flatMap((both) => (['pay', 'slow'] as const).map((name) => [name, both] as const)))('%s, both there for %i ms: the second asks', async (name, both) => {
    const disk = new Disk(), first = await openPage(disk, [[{ ...tool('c1'), name } as never]], { tools });
    void first.session.send('buy');
    await first.until((now) => now.waiting.length === 1);
    if (name === 'slow') { void first.session.answer('c1', { action: 'accept' }); await vi.waitFor(() => expect(first.ran).toEqual(['c1'])); }
    await settle(20);
    const second = await openPage(disk, [[says('Done.')]], { tools, manager: first.manager, link: { id: first.manager.activeId! } });
    if (both) await settle(both);
    first.session.dispose();
    await settle(80);
    expect(second.session.getSnapshot().waiting.map((w) => [w.id, (w as { mayHaveRun?: true }).mayHaveRun ?? false])).toEqual([['c1', name === 'slow']]);
    second.session.dispose();
});

it.each(moments)('a tool of the page at work, under a server, both there for %i ms: the server is told', async (both) => {
    const told: unknown[] = [];
    const streamRunner = (async (run: AparteStreamRunOptions) => {
        const emit = run.emitter as (event: unknown) => void;
        if (run.deferral) { told.push(run.deferral.outcomes); emit({ type: 'run-start' }); emit({ type: 'run-done' }); return undefined; }
        for (const event of [{ type: 'run-start' }, { type: 'turn-start' }, { type: 'tool-start', toolCallId: 'c1', name: 'export', input: {} }, { type: 'run-suspended', ticket: 'T', pending: [{ toolCallId: 'c1', name: 'export', input: {}, reason: 'external' }] }]) emit(event);
        return undefined;
    }) as never;
    const disk = new Disk(), first = await openPage(disk, [], { tools, streamRunner });
    void first.session.send('export it');
    await vi.waitFor(() => expect(first.ran).toEqual(['c1']));
    await settle(20);
    const second = await openPage(disk, [], { tools, streamRunner, manager: first.manager, link: { id: first.manager.activeId! } });
    if (both) await settle(both);
    first.session.dispose();
    await settle(80);
    expect({ told: told.length, ran: [...first.ran, ...second.ran] }).toEqual({ told: 1, ran: ['c1'] });
    second.session.dispose();
});
