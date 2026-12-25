// @vitest-environment jsdom
/**
 * `client.stop()` is the page that goes: what waited for an answer is asked again (upgrading guide). A sign-out stops the client and
 * awaits its server before it leaves the chat; an app stops its client and starts another. No answer was given to the question.
 */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { AparteClient, type AparteConfig } from '../../../index.js';
import { closePages, nth, page, tick, until } from './bench.js';

beforeEach(() => { vi.spyOn(console, 'warn').mockImplementation(() => {}); });
afterEach(() => { closePages(); vi.restoreAllMocks(); });
const tools = (config: AparteConfig): void =>
    config.registerTool({ name: 'pay', description: 'Pay', inputSchema: { type: 'object', properties: {} }, needsApproval: true }, async (call) => ({ toolCallId: call.id, content: 'paid' }));
async function asking() {
    const p = await page({ tools });
    p.send('buy');
    const reply = await nth(p, 1);
    await reply.call('c1', 'pay');
    void reply.end();
    await until(() => expect(p.panel()).toContain('pay'));
    await tick(30);
    return { p, id: p.controller.activeId! };
}

it('the client stopped, the chat let go of a moment later: the next page asks', async () => {
    const { p, id } = await asking();
    p.client.stop();
    await tick(20);
    p.unbind();
    await tick(20);
    const next = await page({ disk: p.disk, tools });
    await next.open(id);
    await tick(30);
    expect(next.panel()).toContain('pay');
});

it('the client stopped, and another started: the conversation opened again asks', async () => {
    const { p, id } = await asking();
    p.client.stop();
    await tick(20);
    const again = new AparteClient({ config: p.config });
    again.start();
    await p.open(id);
    await tick(30);
    const asks = p.panel();
    again.stop();
    expect(asks).toContain('pay');
});
