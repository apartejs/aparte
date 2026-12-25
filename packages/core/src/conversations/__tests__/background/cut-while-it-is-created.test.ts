// @vitest-environment jsdom
/**
 * `backgroundReplies: false`: a conversation left is cut. The store still creates this one when the person opens another: its
 * question is asked again on return, an answer given just before included, and what waited is in its field, as in any other.
 */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { AparteConfig } from '../../../index.js';
import { appOn, closeApps } from './app.js';
import { asked, closePages, holdWrites, nth, page, tick, until } from './bench.js';

beforeEach(() => { vi.spyOn(console, 'warn').mockImplementation(() => {}); });
afterEach(() => { closeApps(); closePages(); vi.restoreAllMocks(); });
const tools = (ran: string[]) => (config: AparteConfig): void =>
    config.registerTool({ name: 'pay', description: 'Pay', inputSchema: { type: 'object', properties: {} }, needsApproval: true }, async (call) => { ran.push(call.id); return { toolCallId: call.id, content: 'paid' }; });

it.each([['with its question open', false], ['right after a yes', true]] as const)('left %s: it is asked on return', async (_how, yes) => {
    const ran: string[] = [];
    const p = await page({ manager: { backgroundReplies: false }, tools: tools(ran) });
    const other = await asked(p, 'other');
    await p.open(null);
    const landed = holdWrites(p);
    p.send('buy');
    const reply = await nth(p, 2);
    await reply.call('c1', 'pay');
    void reply.end();
    await until(() => expect(p.panel()).toContain('pay'));
    const id = p.controller.pendingId!;
    if (yes) p.press('Approve');
    await tick(5);
    void p.open(other);
    await tick(20);
    landed();
    await tick(40);
    await p.open(id);
    await tick(40);
    expect({ ran, asks: p.panel().includes('pay') }).toEqual({ ran: [], asks: true });
});

it.each([['plain HTML', false], ['a wrapper', true]] as const)('%s, left while a message waits: it is not in the other conversation, and is back in its own', async (_how, wrapped) => {
    const p = await page({ manager: { backgroundReplies: false } });
    const other = await asked(p, 'other');
    await p.open(null);
    const app = wrapped ? appOn(p.config) : null;
    const composer = (): any => (app ? app.composer : p.composer());
    const landed = holdWrites(p);
    const n = p.replies.length;
    composer().setValue('q1');
    composer().submit();
    const reply = await nth(p, n + 1);
    await reply.text('half');
    composer().setValue('and this, after');
    composer().queue();
    const id = (app ? app.host.getConversationId() : p.controller.pendingId)!;
    const open = (to: string): void => { if (app) app.name(to); else void p.open(to); };
    open(other);
    await tick(20);
    landed();
    await tick(40);
    const there = composer().value;
    open(id);
    await tick(40);
    expect({ there, back: composer().value }).toEqual({ there: '', back: 'and this, after' });
});
