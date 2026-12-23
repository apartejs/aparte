/**
 * A question that waits in two pages, and what the one that comes second does: Stop, another message, a
 * yes, a store that fails or says nothing. What the first page did stays, on the disk and on the screen.
 *
 * @vitest-environment node
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Locks, Disk, openPage, payment, says, settle, tool, words, type PageOptions, type Turn } from './saved-pages.js';
import { AparteConversationManager } from '../conversation-manager.js';

const ASK: Turn = [says('I will pay. '), tool('c1')], DONE: Turn = [says('Paid.')];
const at = (id: string): PageOptions => ({ link: { id } });
/** A tool that never ends: the page can be closed on it. */
const stuck: Partial<PageOptions> = { tools: (config, page) => config.registerTool({ ...payment }, (call) => { page.ran.push(call.id); return new Promise(() => {}); }) };
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); });
const quiet = (): void => { vi.spyOn(console, 'warn').mockImplementation(() => undefined); };

/** The question waits in A. B opened the conversation, and said yes; its reply ended, unless its tool is `stuck`. */
async function answeredInB(inA: Partial<PageOptions> = {}, inB: Partial<PageOptions> = {}) {
    const disk = new Disk();
    const a = await openPage(disk, [ASK, [says('ok')], [says('more')]], inA);
    void a.session.send('pay');
    await a.until((s) => s.waiting.length > 0);
    await a.link.save();
    const id = a.session.getSnapshot().conversationId!;
    const b = await openPage(disk, [DONE], { ...at(id), ...inB });
    await b.until((s) => s.waiting.length > 0);
    await b.session.answer('c1', { action: 'accept' });
    if (inB.tools) await vi.waitFor(() => expect(b.ran).toEqual(['c1']));
    else { await b.until((s) => s.status === 'idle'); await b.link.save(); }
    return { disk, a, b, id };
}
const idle = (page: Awaited<ReturnType<typeof openPage>>) => page.until((s) => s.status === 'idle');

describe('the page that comes second', () => {
    it('Stop there leaves the reply the other page finished, and shows it', async () => {
        const { disk, a, id } = await answeredInB();
        a.session.stop();
        await idle(a);
        await a.link.save();
        expect(disk.call(id, 'c1')).toMatchObject({ status: 'resolved', approved: true });
        expect(disk.said(id)).toEqual(['pay', 'I will pay. Paid.']);
        await vi.waitFor(() => expect(words(a.session.getMessages()[1])).toBe('I will pay. Paid.'));
    });

    it('so does another message, which goes after it', async () => {
        const { disk, a, id } = await answeredInB({ whenBusy: 'replace' });
        await a.session.send('never mind');
        await a.link.save();
        expect(disk.call(id, 'c1')).toMatchObject({ status: 'resolved' });
        expect(disk.said(id)).toEqual(['pay', 'I will pay. Paid.', 'never mind', 'ok']);
    });

    it('Stop there while the tool runs in the other page, which is then closed: it may have run', async () => {
        const { disk, a, b, id } = await answeredInB({}, stuck);
        a.session.stop();
        await idle(a);
        await a.link.save();
        b.close();
        const c = await openPage(disk, [DONE], at(id));
        await c.until((s) => s.waiting.length > 0);
        expect(c.session.getSnapshot().waiting[0]).toMatchObject({ mayHaveRun: true });
    });

    it('a yes there, and the conversation cannot be read again: what is said next is kept', async () => {
        quiet();
        const { disk, a, id } = await answeredInB();
        const read = vi.spyOn(AparteConversationManager.prototype, 'reload').mockRejectedValueOnce(new Error('the disk'));
        expect(await a.session.answer('c1', { action: 'accept' })).toBe(false);
        await idle(a);
        expect(read).toHaveBeenCalled();
        await a.session.send('second');
        await a.link.save();
        expect(a.ran).toEqual([]);
        expect(disk.said(id)).toEqual(['pay', 'I will pay. Paid.', 'second', 'ok']);
    });

    it('a store that says nothing any more does not hold it for ever, and Stop frees it at once', async () => {
        const { disk, a } = await answeredInB();
        vi.useFakeTimers();
        const answer = a.session.answer('c1', { action: 'accept' });
        await vi.advanceTimersByTimeAsync(20);
        expect(await answer).toBe(false);
        disk.mute = true;
        a.session.stop();
        await vi.advanceTimersByTimeAsync(50);
        expect(a.session.getSnapshot().status).toBe('idle');
    });
});

describe('one run, whatever the store does', () => {
    it('the disk refuses every write: a second yes, in another tab, does not run the tool while it runs', async () => {
        quiet();
        const disk = new Disk();
        const p = await openPage(disk, [ASK]);
        void p.session.send('pay');
        await p.until((s) => s.waiting.length > 0);
        await p.link.save();
        const id = p.session.getSnapshot().conversationId!;
        p.close();
        const pages = [await openPage(disk, [DONE], { ...at(id), ...stuck }), await openPage(disk, [DONE], { ...at(id), ...stuck })];
        for (const page of pages) await page.until((s) => s.waiting.length > 0);
        disk.broken = true;
        expect(await pages[0]!.session.answer('c1', { action: 'accept' })).toBe(true);
        await vi.waitFor(() => expect(pages[0]!.ran).toEqual(['c1']));
        expect(await pages[1]!.session.answer('c1', { action: 'accept' })).toBe(false);
        expect(pages[1]!.ran).toEqual([]);
    });

    it('a resolver of the app’s own, which says yes to all, does not run again a call that may have run', async () => {
        const disk = new Disk();
        const approvalResolver = vi.fn(async () => ({ approved: true }));
        const p = await openPage(disk, [ASK], { ...stuck, approvalResolver });
        void p.session.send('pay');
        await vi.waitFor(() => expect(p.ran).toEqual(['c1']));
        await p.link.save();
        p.close();
        const id = p.session.getSnapshot().conversationId!;
        // Nobody to ask: it stays as the page left it.
        const alone = await openPage(disk, [DONE], { ...at(id), approvalResolver, quiet: true });
        await settle(20);
        expect(alone.ran).toEqual([]);
        expect(disk.call(id, 'c1')).toMatchObject({ status: 'aborted', abortCause: 'page', approved: true });
        alone.close();
        // Somebody: the person is asked, not the resolver.
        const back = await openPage(disk, [DONE], { ...at(id), approvalResolver });
        await back.until((s) => s.waiting.length > 0);
        expect(back.session.getSnapshot().waiting[0]).toMatchObject({ mayHaveRun: true });
        expect(approvalResolver).toHaveBeenCalledTimes(1);
        await back.session.answer('c1', { action: 'accept' });
        await idle(back);
        expect(back.ran).toEqual(['c1']);
    });

    it('the first yes of a new conversation does not wait for its title', async () => {
        const disk = new Disk();
        const manager = new AparteConversationManager(disk.adapter() as never, { titleProvider: () => new Promise(() => {}) } as never);
        await manager.init();
        const p = await openPage(disk, [ASK, DONE], { manager, locks: new Locks() });
        void p.session.send('pay');
        await p.until((s) => s.waiting.length > 0);
        await p.session.answer('c1', { action: 'accept' });
        await vi.waitFor(() => expect(p.ran).toEqual(['c1']));
    });
});

describe('a session linked to a conversation', () => {
    it('knows its conversation from the first reply on: a tool is told', async () => {
        const seen: unknown[] = [];
        const p = await openPage(new Disk(), [[tool('a')], [says('x')], [tool('b')], [says('y')]], {
            tools: (config) => config.registerTool({ ...payment, needsApproval: false }, async (call, _signal, context) => { seen.push(context!.conversationId); return { toolCallId: call.id, content: 'ok' }; }),
        });
        await p.session.send('one');
        await p.session.send('two');
        const id = p.session.getSnapshot().conversationId;
        expect(seen).toEqual([id, id]);
    });

    it('reads the list itself when the app did not: a conversation deleted elsewhere is left, and the next message starts another', async () => {
        const disk = new Disk();
        const manager = new AparteConversationManager(disk.adapter() as never);
        const p = await openPage(disk, [[says('one')], [says('two')]], { manager });
        await p.link.ready;
        expect(manager.initialized).toBe(true);
        await p.session.send('first');
        await p.link.save();
        await manager.delete(p.session.getSnapshot().conversationId!);
        expect(p.session.getSnapshot().conversationId).toBeNull();
        await p.session.send('second');
        await p.link.save();
        expect([...disk.rows.keys()].map((id) => disk.said(id))).toEqual([['second', 'two']]);
    });

    it('a reply the app writes itself, word by word, is not a write to the store for each', async () => {
        const disk = new Disk();
        const p = await openPage(disk, [[says('ok')]]);
        await p.session.send('hi');
        await p.link.save();
        const id = p.session.getSnapshot().conversationId!;
        const put = vi.spyOn(disk.rows, 'set');
        p.session.append({ id: 'mine', role: 'assistant', content: '', status: 'streaming', timestamp: 2 } as never);
        p.session.addSegment('mine', { id: 's', type: 'text', content: '' } as never);
        for (let i = 1; i <= 50; i++) { p.session.updateSegment('mine', 's', { content: 'x'.repeat(i) } as never); await Promise.resolve(); }
        expect(put.mock.calls.length).toBeLessThanOrEqual(1);
        p.session.update('mine', { status: 'completed' });
        await vi.waitFor(() => expect(disk.said(id).at(-1)).toBe('x'.repeat(50)));
        expect(put.mock.calls.length).toBeLessThanOrEqual(3);
    });
});
