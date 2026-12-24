// @vitest-environment jsdom
/**
 * Said in the breath that follows a cut (the chat is moved in the page, the client is stopped and another started): its reply is on
 * the disk when it ends. And a panel that goes on its question, on a store that cannot be read: the page that shows it asks.
 */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { AparteClient, type AparteConfig } from '../../../index.js';
import { asked, closePages, nth, page, tick, until } from './bench.js';

const unhandled: string[] = [];
const ear = (e: unknown): void => { unhandled.push(String(e)); };
beforeEach(() => { vi.spyOn(console, 'warn').mockImplementation(() => {}); unhandled.length = 0; process.on('unhandledRejection', ear); });
afterEach(() => { closePages(); process.off('unhandledRejection', ear); vi.restoreAllMocks(); });

it.each(['the chat let go of and taken back', 'the client stopped and another started'] as const)('during a reply, %s, a message sent at once: its reply is on the disk when it ends', async (how) => {
    const p = await page();
    const id = await asked(p, 'one');
    p.send('two');
    await (await nth(p, 2)).text('half');
    let off = (): void => {};
    if (how.startsWith('the chat')) { p.unbind(); off = p.controller.bind(); }
    else { p.client.stop(); const again = new AparteClient({ config: p.config }); again.start(); off = () => again.stop(); }
    p.send('three');
    const reply = await nth(p, 3);
    await reply.text('re three');
    await reply.end();
    await tick(30);
    const kept = p.saved(id);
    off();
    expect(kept).toEqual(['u:one', 'a:re one', 'u:two', 'a:half!page', 'u:three', 'a:re three']);
});

it('the panel goes on its question while the store cannot be read: the page, which shows it, asks', async () => {
    const tools = (config: AparteConfig): void => config.registerTool({ name: 'pay', description: 'Pay', inputSchema: { type: 'object', properties: {} }, needsApproval: true }, async (call) => ({ toolCallId: call.id, content: 'paid' }));
    const p = await page({ tools });
    p.send('buy');
    const reply = await nth(p, 1);
    await reply.call('c1', 'pay');
    void reply.end();
    await until(() => expect(p.panel()).toContain('pay'));
    await tick(20);
    const id = p.controller.activeId!, second = await p.chat('the-page');
    await second.open(id);
    await tick(10);
    p.manager.adapter.loadAll = async () => { throw new Error('offline'); };
    p.unbind();
    p.el.remove();
    await tick(60);
    expect({ asks: second.panel().includes('pay'), unhandled }).toEqual({ asks: true, unhandled: [] });
});
