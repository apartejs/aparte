// @vitest-environment jsdom
/** Two chats of a page show the same conversation, a panel and a page. What one of them left says nothing over what the other did since. */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { chatStoreNear } from '../../../utils/chat-boundary.js';
import { asked, brief, closePages, nth, page, tick, until } from './bench.js';

beforeEach(() => { vi.spyOn(console, 'warn').mockImplementation(() => {}); });
afterEach(() => { closePages(); vi.restoreAllMocks(); });

const ran: string[] = [];
const pay = { name: 'pay', description: 'Pay', inputSchema: { type: 'object' as const, properties: {} }, needsApproval: true };
/** A payment asked in the panel, and the conversation open in the page too. */
async function twice() {
    ran.length = 0;
    const panel = await page({ tools: (config) => { config.registerTool(pay, async (call) => { ran.push(call.id); return { toolCallId: call.id, content: 'paid' }; }); } });
    const other = await panel.chat('the-page');
    const elsewhere = await asked(panel, 'before');
    await panel.open(null);
    panel.send('buy');
    const first = await nth(panel, 2);
    await first.text('I pay. ');
    await first.call('c1', 'pay');
    await first.end();
    const waits = (chat: { el: HTMLElement }) => chatStoreNear(chat.el)!.waits;
    await until(() => expect(waits(panel).list.map((w) => w.id)).toEqual(['c1']));
    const id = panel.controller.activeId!;
    await tick(20);
    await other.open(id);
    await tick(20);
    return { panel, other, elsewhere, id, waits };
}

it.each(['closed', 'archived'] as const)('paid in the panel, which is %s during the reply, once the page shows something else: what came is kept, and nothing is asked again', async (how) => {
    const { panel, other, elsewhere, id, waits } = await twice();
    void waits(panel).answer('c1', { action: 'accept' });
    const second = await nth(panel, 3);
    await tick(20);
    await other.open(elsewhere);
    await second.text('Paid. Now');
    if (how === 'closed') { panel.unbind(); panel.el.remove(); }
    else { await panel.manager.archive(id); await tick(20); await panel.manager.unarchive(id); }
    await tick(40);
    expect(panel.saved(id)).toEqual(['u:buy', 'a:I pay. |<pay:resolved>|Paid. Now!page']);
    await other.open(id);
    await tick(40);
    expect({ asks: waits(other).list.map((w) => w.id), ran }).toEqual({ asks: [], ran: ['c1'] });
});

it('the panel is closed on the question, once the page shows something else: it is asked when the conversation is opened again', async () => {
    const { panel, other, elsewhere, id, waits } = await twice();
    await other.open(elsewhere);
    panel.unbind();
    panel.el.remove();
    await tick(40);
    await other.open(id);
    await until(() => expect(waits(other).list.map((w) => w.id)).toEqual(['c1']));
});

it('a note written later in what the page left is all that is written: the panel went on meanwhile', async () => {
    const { panel, other, elsewhere, id, waits } = await twice();
    const left = chatStoreNear(other.el)!;
    void waits(panel).answer('c1', { action: 'accept' });
    const second = await nth(panel, 3);
    await second.text('Paid.');
    await second.end();
    await until(() => expect(panel.saved(id).at(-1)).toBe('a:I pay. |<pay:resolved>|Paid.'));
    await other.open(elsewhere);
    // An app that holds what it left: a summary asked for while it was open, a mark of its own.
    left.update(left.getMessages()[0]!.id, { metadata: { starred: true } });
    await tick(40);
    expect(panel.saved(id)).toEqual(['u:buy', 'a:I pay. |<pay:resolved>|Paid.']);
    expect((panel.disk.get(id) as { messages: { metadata?: object }[] }).messages[0]!.metadata).toEqual({ starred: true });
    expect(panel.manager.conversations.find((c) => c.id === id)!.messages.map(brief)).toEqual(panel.saved(id));
});
