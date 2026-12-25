// @vitest-environment jsdom
/** One conversation in a panel and in a page, both on screen. The panel has the turn, and goes: the page takes it up from what it left. */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { settle } from '../../conversations/__tests__/saved-pages.js';
import { closeSpaces, several } from './several-chats.js';

beforeEach(() => { vi.spyOn(console, 'warn').mockImplementation(() => {}); });
afterEach(() => { closeSpaces(); vi.restoreAllMocks(); });

it.each(['accept', 'decline'] as const)('closed on a second question: the page asks the second and not the first, which ran; the person says %s, and nothing said is lost', async (action) => {
    const w = await several();
    const panel = w.mount('panel');
    await settle(20);
    await w.buy(panel);
    const page = w.mount('page', panel.id());
    await settle(60);
    void panel.answer('c1');
    await vi.waitFor(() => expect(w.replies).toHaveLength(2));
    w.replies[1]!.say('Paid. And now the tip. ');
    w.replies[1]!.tool('c2');
    w.replies[1]!.end();
    await vi.waitFor(() => expect(panel.asks()).toEqual(['c2']));
    await settle(60);
    const id = panel.id();
    panel.unmount();
    await vi.waitFor(() => expect(page.asks()).toEqual(['c2']));
    await page.answer('c2', action);
    await settle(200);
    expect(w.ran).toEqual(action === 'accept' ? ['c1', 'c2'] : ['c1']);
    const kept = w.disk.call(id, 'c1');
    expect([kept?.status, kept?.result]).toEqual(['resolved', 'paid']);
    expect(page.words()).toBe('I pay. Paid. And now the tip. ');
});

it('closed in the middle of a sentence: the page has the words received until then', async () => {
    const w = await several();
    const panel = w.mount('panel');
    await settle(20);
    panel.send('tell me');
    await vi.waitFor(() => expect(w.replies).toHaveLength(1));
    w.replies[0]!.say('one ');
    await settle(40);
    panel.host.conversationController!.saveAsItStands();
    const page = w.mount('page', panel.id());
    await settle(40);
    w.replies[0]!.say('two ');
    await settle(20);
    panel.unmount();
    await vi.waitFor(() => expect(page.words()).toBe('one two '));
});

it('closed while a server goes on after a yes: the page does not ask for it again, and the server pays once', async () => {
    const paid: unknown[] = [];
    const w = await several({
        async server(run, emit) {
            emit({ type: 'run-start' });
            if (run.deferral) {
                // The server runs what it is allowed to, whoever listens.
                paid.push(run.deferral.token);
                for (const event of [{ type: 'tool-resolved', toolCallId: 'x1', result: 'paid' }, { type: 'turn-start' }, { type: 'text-delta', delta: 'Paid. ' }]) emit(event);
                await new Promise<void>((over) => { run.signal.addEventListener('abort', () => over(), { once: true }); });
                return;
            }
            for (const event of [{ type: 'tool-start', toolCallId: 'x1', name: 'pay', input: {} }, { type: 'tool-awaiting-approval', toolCallId: 'x1', name: 'pay', input: {} },
                { type: 'run-suspended', ticket: 'T', pending: [{ toolCallId: 'x1', name: 'pay', input: {}, reason: 'approval' }] }]) emit(event);
        },
    });
    const panel = w.mount('panel');
    await settle(20);
    panel.send('buy');
    await vi.waitFor(() => expect(panel.asks()).toEqual(['x1']));
    await settle(40);
    const page = w.mount('page', panel.id());
    await settle(60);
    void panel.answer('x1');
    await vi.waitFor(() => expect(paid).toEqual(['T']));
    await settle(60);
    panel.unmount();
    await settle(150);
    expect({ asked: page.asks(), paid }).toEqual({ asked: [], paid: ['T'] });
});

it('the panel opens a new chat instead: the reply goes on in the page, which asks what it asks', async () => {
    const w = await several();
    const panel = w.mount('panel');
    await settle(20);
    await w.buy(panel);
    const page = w.mount('page', panel.id());
    await settle(60);
    await panel.host.setConversationId(null);
    await vi.waitFor(() => expect(page.asks()).toEqual(['c1']));
    expect(page.el.querySelector('[data-aparte-panel]')?.textContent).toContain('Allow');
    await page.answer('c1');
    await vi.waitFor(() => expect(w.replies).toHaveLength(2));
    w.replies[1]!.say('Paid.');
    w.replies[1]!.end();
    await vi.waitFor(() => expect(page.words()).toBe('I pay. Paid.'));
    expect({ ran: w.ran, panel: panel.host.getMessages() }).toEqual({ ran: ['c1'], panel: [] });
});
