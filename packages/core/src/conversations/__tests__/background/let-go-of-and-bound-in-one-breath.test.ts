// @vitest-environment jsdom
/** Plain HTML: `const stop = controller.bind(); … stop(); … controller.bind()`, the same controller for the life of the chat. */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { AparteConfig } from '../../../index.js';
import { closePages, holdWrites, nth, page, tick, until } from './bench.js';

beforeEach(() => { vi.spyOn(console, 'warn').mockImplementation(() => {}); });
afterEach(() => { closePages(); vi.restoreAllMocks(); });

it.each(['delete', 'archive'] as const)('let go of while the store creates its conversation, bound again once it has; then %s, and another message: it begins a conversation of its own', async (gesture) => {
    const p = await page();
    const landed = holdWrites(p);
    p.send('q1');
    await (await nth(p, 1)).text('half');
    p.unbind();
    await tick();
    landed();
    await tick(30);
    p.controller.bind();
    await tick();
    const id = p.controller.activeId!;
    await p.manager[gesture](id);
    await tick(20);
    p.send('q2');
    const reply = await nth(p, 2);
    await reply.text('answer');
    await reply.end();
    await tick(30);
    const made = [...p.disk.keys()].filter((one) => one !== id);
    p.controller.unbind();
    expect({ first: gesture === 'archive' ? p.saved(id) : null, made: made.map((one) => p.saved(one)) }).toEqual({ first: gesture === 'archive' ? ['u:q1', 'a:half!page'] : null, made: [['u:q2', 'a:answer']] });
});

it('let go of and bound again in one breath (an element of the app\'s moves its chat), a question open: the next page asks', async () => {
    const tools = (config: AparteConfig): void =>
        config.registerTool({ name: 'pay', description: 'Pay', inputSchema: { type: 'object', properties: {} }, needsApproval: true }, async (call) => ({ toolCallId: call.id, content: 'paid' }));
    const p = await page({ tools });
    p.send('buy');
    const reply = await nth(p, 1);
    await reply.call('c1', 'pay');
    void reply.end();
    await until(() => expect(p.panel()).toContain('pay'));
    await tick(30);
    const id = p.controller.activeId!;
    p.unbind();
    const off = p.controller.bind();
    await tick(30);
    off();
    await tick(20);
    const next = await page({ disk: p.disk, tools });
    await next.open(id);
    await tick(30);
    expect(next.panel()).toContain('pay');
});
