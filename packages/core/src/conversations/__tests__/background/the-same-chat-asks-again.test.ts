// @vitest-environment jsdom
/**
 * Plain HTML, the same controller for the life of the chat (`stop()`, then `controller.bind()`), hidden on an open question and shown
 * again. The disk keeps the question; the chat in front of the person asks it, and does not say "Stopped".
 */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { AparteConfig } from '../../../index.js';
import { asked, closePages, holdWrites, nth, page, tick, until } from './bench.js';

beforeEach(() => { vi.spyOn(console, 'warn').mockImplementation(() => {}); });
afterEach(() => { closePages(); vi.restoreAllMocks(); });
const tools = (config: AparteConfig): void =>
    config.registerTool({ name: 'pay', description: 'Pay', inputSchema: { type: 'object', properties: {} }, needsApproval: true }, async (call) => ({ toolCallId: call.id, content: 'paid' }));

it('hidden, then shown again: it asks', async () => {
    const p = await page({ tools });
    p.send('buy');
    const reply = await nth(p, 1);
    await reply.call('c1', 'pay');
    void reply.end();
    await until(() => expect(p.panel()).toContain('pay'));
    await tick(20);
    p.unbind();
    await tick(30);
    const off = p.controller.bind();
    await tick(30);
    const asks = p.panel();
    off();
    expect(asks).toContain('pay');
});

it('hidden while the store creates the conversation, shown again, another one opened, then this one again: it asks', async () => {
    const p = await page({ tools });
    const other = await asked(p, 'other');
    await p.open(null);
    const landed = holdWrites(p);
    p.send('buy');
    const reply = await nth(p, 2);
    await reply.call('c1', 'pay');
    void reply.end();
    await until(() => expect(p.panel()).toContain('pay'));
    const id = p.controller.pendingId!;
    p.unbind();
    await tick();
    landed();
    await tick(40);
    const off = p.controller.bind();
    await p.open(other);
    await p.open(id);
    await tick(40);
    const asks = p.panel(), kept = p.saved(id).at(-1);
    off();
    expect({ kept, asks: asks.includes('pay') }).toEqual({ kept: 'a:<pay:awaiting-approval>!page', asks: true });
});
