// @vitest-environment jsdom
/**
 * A chat let go of (`unbind()`) while the store still creates its conversation. What it held then is its last word:
 * what the cut closes after it is not, and it is there for whoever opens the conversation before the store answers.
 */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { AparteConfig } from '../../../index.js';
import { closePages, holdWrites, nth, page, tick, until, type Page } from './bench.js';
import { appOn, closeApps, settle, workspace } from './app.js';

beforeEach(() => { vi.spyOn(console, 'warn').mockImplementation(() => {}); });
afterEach(() => { closePages(); closeApps(); vi.restoreAllMocks(); });
const pay = (config: AparteConfig): void =>
    config.registerTool({ name: 'pay', description: 'Pay', inputSchema: { type: 'object', properties: {} }, needsApproval: true }, async (call) => ({ toolCallId: call.id, content: 'paid' }));
const call = (p: Page, id: string) => p.disk.get(id)?.messages.at(-1).segments?.find((s: any) => s.type === 'tool_call');
/** A first question whose reply asks for a payment. */
async function asking(slow: boolean) {
    const p = await page({ tools: pay });
    const landed = slow ? holdWrites(p) : () => {};
    p.send('buy');
    const reply = await nth(p, 1);
    await reply.text('I pay. ');
    await reply.call('c1', 'pay');
    void reply.end();
    await until(() => expect(p.panel()).toContain('pay'));
    return { p, landed, id: p.controller.activeId ?? p.controller.pendingId! };
}

it('its question is asked again when the conversation is opened', async () => {
    const { p, landed, id } = await asking(true);
    p.unbind();
    landed();
    await tick(40);
    expect(call(p, id).status).toBe('awaiting-approval');
});

it('hidden and shown again (React\'s `<Activity>`) before the store has answered: the question and what came of its reply are there', async () => {
    const w = await workspace(false);
    const chat = appOn(w.config);
    const landed = w.hold();
    (await chat.send(w.replies, 'q1')).say('half');
    await settle();
    chat.hide();
    await settle();
    chat.show();
    await settle();
    expect(chat.shown()).toEqual(['q1', 'half']);
    landed();
    await settle(30);
    expect(chat.shown()).toEqual(['q1', 'half']);
});

it('let go of twice: what the first one kept stays as it was', async () => {
    const { p, id } = await asking(false);
    p.unbind();
    await tick(20);
    p.unbind();
    await tick(20);
    expect(call(p, id).status).toBe('awaiting-approval');
});
