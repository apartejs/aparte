// @vitest-environment jsdom
/**
 * Two tabs show one question. The other one answered, and its reply is written. Here the person says yes
 * too, too late, and writes at once: what they wrote and what answers it stay, and what the other tab wrote
 * is shown once nothing is being written (R20).
 */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { sessionOf } from '../../index.js';
import type { AparteStreamEvent } from '../../types/chat.js';
import { Disk, openPage, settle } from './pages-on-one-disk.js';

beforeEach(() => { vi.spyOn(console, 'warn').mockImplementation(() => {}); });
afterEach(() => { document.body.innerHTML = ''; vi.restoreAllMocks(); });

type Script = AparteStreamEvent[] | ((out: ReadableStreamDefaultController) => void);
const text = (delta: string): AparteStreamEvent => ({ type: 'text', delta }) as AparteStreamEvent;
const pay = { type: 'tool_use', id: 'c1', name: 'pay', input: {} } as AparteStreamEvent;
const ran: string[] = [];
async function tab(disk: Disk, ...scripts: Script[]) {
    const page = await openPage(disk, { client: { maxRetries: 0 }, configure: (config) => {
        config.registerTool({ name: 'pay', description: 'Pay', inputSchema: { type: 'object', properties: {} }, needsApproval: true }, async (call) => { ran.push(call.id); return { toolCallId: call.id, content: 'paid' }; });
        config.setTransport({ chat: async () => {
            const script = scripts.shift() ?? [];
            return new ReadableStream({ start(out) {
                if (typeof script === 'function') { script(out); return; }
                for (const event of [...script, { type: 'done' }]) out.enqueue(event);
                out.close();
            } });
        } } as never);
    } });
    const { chat } = page;
    return { ...page, chat, asks: () => sessionOf(chat.el)?.getSnapshot().waiting ?? [], idle: () => vi.waitFor(() => expect(sessionOf(chat.el)?.getSnapshot().status).toBe('idle')) };
}
/** The question is on the disk and in both tabs; the other one said yes, and its reply is written. */
async function answeredElsewhere(disk: Disk, ...after: Script[]) {
    ran.length = 0;
    const here = await tab(disk, [text('I pay. '), pay], ...after);
    here.chat.type('buy it');
    await vi.waitFor(() => expect(here.asks()).toHaveLength(1));
    const id = here.chat.controller.activeId!;
    await vi.waitFor(() => expect(JSON.stringify(disk.read(id))).toContain('awaiting-approval'));
    const there = await tab(disk, [text('Paid.')]);
    await there.chat.open(id);
    await vi.waitFor(() => expect(there.asks()).toHaveLength(1));
    void sessionOf(there.chat.el)!.answer('c1', { action: 'accept' });
    await vi.waitFor(() => expect(disk.kept(id)).toContain('I pay. Paid.'));
    await there.idle();
    there.close();
    return { here, id };
}

it.each([0, 5, 30, 80])('the reply being written then is whole, on the screen and on the disk, the store taking %i ms', async (slow) => {
    const disk = new Disk();
    let out!: ReadableStreamDefaultController;
    const { here, id } = await answeredElsewhere(disk, (c) => { out = c; });
    disk.slow = slow;
    void sessionOf(here.chat.el)!.answer('c1', { action: 'accept' });
    here.chat.fire('aparte-send', { content: 'thanks' });
    await vi.waitFor(() => expect(out).toBeDefined());
    out.enqueue(text('You are '));
    await settle(slow * 3 + 30);
    // Not drawn again under it: it is still the reply being written.
    expect(here.chat.viewport.getMessages().at(-1)).toMatchObject({ role: 'assistant', status: 'streaming', isStreaming: true });
    out.enqueue(text('welcome.'));
    out.enqueue({ type: 'done' });
    out.close();
    await here.idle();
    const all = ['buy it', 'I pay. Paid.', 'thanks', 'You are welcome.'];
    await vi.waitFor(() => expect(here.chat.shown()).toEqual(all));
    await vi.waitFor(() => expect(disk.kept(id)).toEqual(all));
    expect(ran).toEqual(['c1']);
    here.close();
});

it.each([['ends at once', [text('You are welcome.')], 'You are welcome.'], ['fails at once', [{ type: 'error', message: 'no' } as AparteStreamEvent], '']] as [string, AparteStreamEvent[], string][])('a reply that %s, while the conversation is read, is kept too', async (_how, script, said) => {
    const disk = new Disk();
    const { here, id } = await answeredElsewhere(disk, script);
    disk.slow = 60;
    const reads = disk.reads;
    void sessionOf(here.chat.el)!.answer('c1', { action: 'accept' });
    // The store said no, and is being read again.
    await vi.waitFor(() => expect(disk.reads).toBeGreaterThan(reads), { interval: 1 });
    here.chat.fire('aparte-send', { content: 'thanks' });
    await settle(20);
    await here.idle();
    const all = ['buy it', 'I pay. Paid.', 'thanks', said];
    await vi.waitFor(() => expect(here.chat.shown()).toEqual(all));
    await vi.waitFor(() => expect(disk.kept(id)).toEqual(all));
    here.close();
});
