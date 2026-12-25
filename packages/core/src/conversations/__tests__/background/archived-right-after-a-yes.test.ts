// @vitest-environment jsdom
/** A payment that waits for a yes, or was allowed a moment ago, and its conversation archived before the store has written it. */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { sessionOf } from '../../../index.js';
import { asked, closePages, nth, page, tick, until } from './bench.js';

beforeEach(() => { vi.spyOn(console, 'warn').mockImplementation(() => {}); });
afterEach(() => { closePages(); vi.restoreAllMocks(); });

it.each([['with no answer yet', false, 3], ['in the same breath as a yes', true, 0], ['right after a yes', true, 3]] as const)('archived %s: the tool has not run, the disk does not say that it may have, and it is asked again once out of the archive', async (_how, yes, after) => {
    let ran = 0;
    const p = await page({ tools: (config) => config.registerTool({ name: 'pay', description: 'Pay', inputSchema: { type: 'object', properties: {} }, needsApproval: true }, async (call) => { ran++; return { toolCallId: call.id, content: 'paid' }; }) });
    const id = await asked(p, 'zero');
    p.send('buy');
    const reply = await nth(p, 2);
    await reply.call('c1', 'pay');
    void reply.end();
    await until(() => expect(p.panel()).toContain('pay'));
    const save = p.manager.adapter.save.bind(p.manager.adapter);
    p.manager.adapter.save = async (c) => { const copy = structuredClone(c); await tick(15); await save(copy); };
    if (yes) p.press('Approve');
    // The yes is not written yet: the store takes 15 ms.
    if (after) await tick(after);
    await p.manager.archive(id);
    await tick(150);
    const row = p.disk.get(id).messages.at(-1).segments.find((s: any) => s.type === 'tool_call');
    expect([ran, row.approved]).toEqual([0, undefined]);
    await p.manager.unarchive(id);
    await p.open(id);
    await tick(60);
    const waiting = sessionOf(p.el)!.getSnapshot().waiting.map((x) => (x as { mayHaveRun?: boolean }).mayHaveRun ?? false);
    expect({ ran, waiting }).toEqual({ ran: 0, waiting: [false] });
});
