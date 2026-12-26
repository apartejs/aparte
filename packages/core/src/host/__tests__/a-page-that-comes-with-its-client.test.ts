// @vitest-environment jsdom
/**
 * A page that starts its own client, a panel then a full page on the same conversation, one in the place of the other: the
 * client that had the turn goes with the panel, and another one answers in the page. A store that is slow to answer included.
 */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { settle } from '../../conversations/__tests__/saved-pages.js';
import { closeSpaces, several } from './several-chats.js';

beforeEach(() => { vi.spyOn(console, 'warn').mockImplementation(() => {}); });
afterEach(() => { closeSpaces(); vi.restoreAllMocks(); });

it.each([['a question', 'pay', 0], ['a question', 'pay', 40], ['a payment at work', 'slow', 0], ['a payment at work', 'slow', 40]] as const)('%s (%s), on a store that takes %i ms: it is asked in the page', async (_what, tool, slow) => {
    const w = await several({ own: true });
    const panel = w.mount('panel');
    await settle(20);
    await w.buy(panel, tool);
    if (tool === 'slow') {
        void panel.answer('c1');
        await vi.waitFor(() => expect(w.ran).toEqual(['c1']));
        await settle(20);
    }
    const id = panel.id();
    w.disk.slow = slow;
    panel.unmount();
    const page = w.mount('page', id);
    await vi.waitFor(() => expect(page.asks()).toEqual(['c1']), { timeout: 2000 });
});

it('a yes on its way to a slow store when the page takes the place of the panel: asked again, the yes given there counts', async () => {
    const w = await several({ own: true });
    const panel = w.mount('panel');
    await settle(20);
    await w.buy(panel);
    const id = panel.id();
    w.disk.slow = 300;
    void panel.answer('c1');
    await settle(20);
    panel.unmount();
    const page = w.mount('page', id);
    await vi.waitFor(() => expect(page.asks()).toEqual(['c1']));
    void page.answer('c1');
    await vi.waitFor(() => expect(w.ran).toEqual(['c1']), { timeout: 4000 });
    await vi.waitFor(() => expect(w.disk.call(id, 'c1')?.status).toBe('resolved'), { timeout: 4000 });
});

/** A server's loop that asks the page to run a tool of its own. */
const asksThePage = (told: unknown[]) => (run: { deferral?: { outcomes: Record<string, unknown> } }, emit: (event: object) => void): void => {
    emit({ type: 'run-start' });
    if (run.deferral) {
        told.push(run.deferral.outcomes['c1']);
        for (const event of [{ type: 'tool-resolved', toolCallId: 'c1', result: 'x' }, { type: 'text-delta', delta: 'Done.' }, { type: 'run-done' }]) emit(event);
        return;
    }
    emit({ type: 'tool-start', toolCallId: 'c1', name: 'export', input: {} });
    emit({ type: 'run-suspended', ticket: 'T', pending: [{ toolCallId: 'c1', name: 'export', input: {}, reason: 'external' }] });
};
it.each([10, 50, 90, 110])('a tool of the page, %i ms after a server asked for it, on a slow store: it runs once, and the server hears of it', async (after) => {
    const told: unknown[] = [];
    const w = await several({ own: true, server: asksThePage(told) as never });
    w.config.registerTool({ name: 'export', description: 'Export', inputSchema: { type: 'object', properties: {} } }, async (call) => { w.ran.push(call.id); return { toolCallId: call.id, content: 'exported' }; });
    const panel = w.mount('panel');
    await settle(20);
    w.disk.slow = 40;
    panel.send('export');
    await vi.waitFor(() => expect((panel.row('c1') as { deferred?: unknown } | undefined)?.deferred).toBeTruthy(), { interval: 1 });
    await settle(after);
    const id = panel.id();
    panel.unmount();
    const page = w.mount('page', id);
    await vi.waitFor(() => expect(page.row('c1')?.status).toBe('resolved'), { timeout: 3000 });
    const now = () => ({ ran: w.ran, told: told.length, kept: w.disk.call(id, 'c1')?.status });
    // The store takes its time, and the machine too; then a moment more, for a second run that would come.
    await vi.waitFor(() => expect(now()).toEqual({ ran: ['c1'], told: 1, kept: 'resolved' }), { timeout: 3000 });
    await settle(100);
    expect(now()).toEqual({ ran: ['c1'], told: 1, kept: 'resolved' });
});

it('the client alone goes, and another comes, under a chat that stays: what waited is still a question, and is asked again', async () => {
    const w = await several({ own: true });
    const chat = w.mount('chat');
    await settle(20);
    await w.buy(chat);
    const id = chat.id();
    chat.client!.stop();
    await settle(20);
    expect(w.disk.call(id, 'c1')?.status).toBe('awaiting-approval');
    const next = w.start();
    await vi.waitFor(() => expect(chat.asks()).toEqual(['c1']));
    await chat.answer('c1');
    await vi.waitFor(() => expect(w.ran).toEqual(['c1']));
    next.stop();
});
