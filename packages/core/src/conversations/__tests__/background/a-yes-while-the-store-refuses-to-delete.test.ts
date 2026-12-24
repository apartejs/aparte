// @vitest-environment jsdom
/** A deletion the store takes time to refuse, and a payment the person allows meanwhile. */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { asked, closePages, nth, page, tick, until } from './bench.js';

beforeEach(() => { vi.spyOn(console, 'warn').mockImplementation(() => {}); });
afterEach(() => { closePages(); vi.restoreAllMocks(); });

it('the yes runs the tool, once', async () => {
    let ran = 0;
    const p = await page({ tools: (config) => config.registerTool({ name: 'pay', description: 'Pay', inputSchema: { type: 'object', properties: {} }, needsApproval: true }, async (call) => { ran++; return { toolCallId: call.id, content: 'paid' }; }) });
    const id = await asked(p, 'zero');
    let refuse!: () => void;
    p.manager.adapter.delete = () => new Promise((_done, no) => { refuse = () => no(new Error('403')); });
    const deleting = p.manager.delete(id).catch(() => 'refused');
    p.send('buy');
    const reply = await nth(p, 2);
    await reply.call('c1', 'pay');
    void reply.end();
    await until(() => expect(p.panel()).toContain('pay'));
    await tick(10);
    p.press('Approve');
    await tick(10);
    refuse();
    await deleting;
    await tick(40);
    expect(ran).toBe(1);
});
