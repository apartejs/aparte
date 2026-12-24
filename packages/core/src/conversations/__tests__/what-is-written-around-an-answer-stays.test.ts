// @vitest-environment node
/**
 * An answer to a question goes through the disk, where another page may have answered, or written, in
 * the meantime (R11, R16, R20). The words written after the call stay; a Stop given right after the yes is a
 * Stop; a message sent before the conversation was read again keeps its reply; and a question another page answered, then took away, is not answered twice.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AparteStreamEvent } from '../../types/chat.js';
import { AparteConversationManager } from '../conversation-manager.js';
import { Disk, openPage, says, settle, tool, words } from './saved-pages.js';

beforeEach(() => { vi.spyOn(console, 'warn').mockImplementation(() => {}); });
afterEach(() => { vi.restoreAllMocks(); });

type Opened = Awaited<ReturnType<typeof openPage>>;
const waits = (page: Opened): Promise<void> => page.until((now) => now.waiting.length === 1);
const idle = (page: Opened): Promise<void> => page.until((now) => now.status === 'idle');
const idOf = (page: Opened): string => page.session.getSnapshot().conversationId!;
const said = (page: Opened): unknown[] => page.session.getMessages().map((m) => (m.role === 'user' ? m.content : words(m)));
/** A reply the test writes, its calls too. */
function hand() {
    let out!: ReadableStreamDefaultController;
    return {
        turn: () => new ReadableStream({ start(c) { out = c; } }),
        put: (...events: AparteStreamEvent[]) => { for (const e of events) out.enqueue(e); },
        end: () => { out.enqueue({ type: 'done' }); out.close(); },
    };
}

describe('the words written after the call', () => {
    it.each([['none of them saved yet', false], ['the first of them saved, and read there', true]])('answered in another page, stopped in this one, %s: they stay, after the call and before what came there', async (_when, begun) => {
        const disk = new Disk(), reply = hand();
        const here = await openPage(disk, [reply.turn]);
        void here.session.send('buy it');
        await settle();
        reply.put(says('I pay. '), tool('c1'));
        await waits(here);
        if (begun) reply.put(says('I will '));
        await settle();
        await here.link.save();
        const there = await openPage(disk, [[says('Paid.')]], { link: { id: idOf(here) } });
        await waits(there);
        reply.put(says(begun ? 'tell you.' : 'I will tell you.'));
        await settle();
        await there.session.answer('c1', { action: 'accept' });
        await idle(there);
        await there.link.save();
        here.session.stop();
        await idle(here);
        await settle(20);
        await here.link.save();
        expect(there.ran).toEqual(['c1']);
        expect(here.ran).toEqual([]);
        expect(disk.said(idOf(here))).toEqual(['buy it', 'I pay. I will tell you.Paid.']);
        expect(disk.call(idOf(here), 'c1')).toMatchObject({ status: 'resolved', result: 'paid' });
    });
});

describe('a Stop given right after the yes, before the store has answered', () => {
    it.each([0, 10, 60])('%i ms after: the tool has not run, the words stay, and a page opened later asks nothing', async (after) => {
        const disk = new Disk();
        const page = await openPage(disk, [[says('I pay. '), tool('c1'), says('I will tell you.')]]);
        void page.session.send('buy it');
        await waits(page);
        await settle(20);
        await page.link.save();
        const id = idOf(page);
        disk.slow = 40;
        const answered = page.session.answer('c1', { action: 'accept' });
        await settle(after);
        page.session.stop();
        await answered;
        await idle(page);
        await settle(250);
        await page.link.save();
        const ran = [...page.ran];
        page.close();
        disk.slow = 0;
        expect(ran).toEqual([]);
        expect(disk.said(id)).toEqual(['buy it', 'I pay. I will tell you.']);
        expect(disk.call(id, 'c1')).toMatchObject({ status: 'aborted' });
        expect(disk.call(id, 'c1')!.approved).toBeUndefined();
        const again = await openPage(disk, [], { link: { id } });
        await again.link.ready;
        await settle(20);
        expect(again.session.getSnapshot().waiting).toEqual([]);
    });
});

describe('a yes given too late: another page had answered', () => {
    /** Two pages on one question. The second says yes, and its reply ends. */
    async function late(disk: Disk, next: (() => ReadableStream) | AparteStreamEvent[], whenBusy: 'queue' | 'replace') {
        const here = await openPage(disk, [[says('I pay. '), tool('c1')], next], { whenBusy });
        void here.session.send('buy it');
        await waits(here);
        await here.link.save();
        const there = await openPage(disk, [[says('Paid.')]], { link: { id: idOf(here) } });
        await waits(there);
        await there.session.answer('c1', { action: 'accept' });
        await idle(there);
        await there.link.save();
        return { here, there };
    }

    it.each([0, 5, 30])('and a message sent at once, the store taking %i ms: its reply is not lost, nor what came there', async (slow) => {
        const disk = new Disk(), reply = hand();
        // As a chat of a page does: a message sent goes at once.
        const { here } = await late(disk, reply.turn, 'replace');
        disk.slow = slow;
        const answered = here.session.answer('c1', { action: 'accept' });
        void here.session.send('thanks, and next?');
        expect(await answered).toBe(false);
        await vi.waitFor(() => expect(here.requests).toHaveLength(2));
        reply.put(says('Next, '));
        await settle(slow * 4 + 20);
        reply.put(says('do this.'));
        reply.end();
        await idle(here);
        await settle(slow * 6 + 20);
        await here.link.save();
        expect(here.ran).toEqual([]);
        const all = ['buy it', 'I pay. Paid.', 'thanks, and next?', 'Next, do this.'];
        expect(disk.said(idOf(here))).toEqual(all);
        expect(said(here)).toEqual(all);
    });

    it('and one that waited in the queue leaves on its own: the same', async () => {
        const disk = new Disk();
        const { here } = await late(disk, [says('You are welcome.')], 'queue');
        void here.session.send('thanks');
        disk.slow = 10;
        await here.session.answer('c1', { action: 'accept' });
        await vi.waitFor(() => expect(here.requests).toHaveLength(2));
        await idle(here);
        await settle(80);
        await here.link.save();
        const all = ['buy it', 'I pay. Paid.', 'thanks', 'You are welcome.'];
        expect(said(here)).toEqual(all);
        expect(disk.said(idOf(here))).toEqual(all);
    });
});

describe('what is said after a Stop given right after the yes', () => {
    /** The store takes its time, and is asked again and again: every place a read may fall in. */
    it.each([280, 320, 340, 380, 420, 460, 500])('the reply to the next message, ending %i ms after, is whole, in the page and on the disk', async (ends) => {
        const disk = new Disk(), reply = hand();
        const page = await openPage(disk, [[says('I pay. '), tool('c1')], reply.turn, [says('Sure.')]], { link: { saveWhileStreaming: 15 } });
        void page.session.send('buy it');
        await waits(page);
        await page.link.save();
        disk.slow = 40;
        void page.session.answer('c1', { action: 'accept' });
        await settle(5);
        page.session.stop();
        await settle(5);
        void page.session.send('rather not');
        await vi.waitFor(() => expect(page.requests).toHaveLength(2), { interval: 1 });
        reply.put(says('Fine, '));
        await settle(ends);
        reply.put(says('as you like.'));
        reply.end();
        await settle(400);
        await page.link.save();
        const all = ['buy it', 'I pay. ', 'rather not', 'Fine, as you like.'];
        expect(disk.said(idOf(page))).toEqual(all);
        expect(page.session.getMessages().map((m) => (m.role === 'user' ? m.content : words(m)))).toEqual(all);
        // And what the model reads next is what was said.
        await page.session.send('and then?');
        expect(page.requests.at(-1)!.messages.map((m) => m.content)).toContain('Fine, as you like.');
    });

    it('a payment of a later reply, allowed and made, is not asked about again', async () => {
        const disk = new Disk();
        const page = await openPage(disk, [[says('One. '), tool('c1'), tool('c2')], [says('Two. '), tool('c1')], [says('Done.')]]);
        void page.session.send('one');
        await waits(page);
        await page.link.save();
        disk.slow = 30;
        void page.session.answer('c1', { action: 'accept' });
        await settle(5);
        page.session.stop();
        await settle(5);
        void page.session.send('two');
        await waits(page);
        await page.session.answer(page.session.getSnapshot().waiting[0]!.id, { action: 'accept' });
        await idle(page);
        await settle(300);
        await page.link.save();
        expect(page.ran).toHaveLength(1);
        expect(page.session.getSnapshot().waiting).toEqual([]);
        expect(disk.said(idOf(page))).toEqual(['one', 'One. ', 'two', 'Two. Done.']);
    });
});

describe('a question still shown here, whose message another page took away since', () => {
    /** Paid in the first page. The second still shows the question. */
    async function paid(disk: Disk, retention?: number) {
        const open = async (turns: ConstructorParameters<typeof Array>[0], id?: string) => {
            let dead = false;
            const manager = new AparteConversationManager(disk.adapter(() => dead) as never, retention ? { retention: { maxMessages: retention } } : {});
            await manager.init();
            const page = await openPage(disk, turns as never, { manager, ...(id ? { link: { id } } : {}) });
            return { ...page, close: () => { dead = true; page.close(); } };
        };
        const first = await open([[says('I pay. '), tool('c1')], [says('Paid.')]] as never);
        void first.session.send('buy it');
        await waits(first);
        await first.link.save();
        const second = await open([] as never, idOf(first));
        await waits(second);
        await first.session.answer('c1', { action: 'accept' });
        await idle(first);
        await first.link.save();
        expect(first.ran).toEqual(['c1']);
        return { first, second };
    }
    const refuses = async (second: Opened): Promise<void> => {
        expect(await second.session.answer('c1', { action: 'accept' })).toBe(false);
        await settle(30);
        expect(second.ran).toEqual([]);
    };

    it('its question was reworded in place', async () => {
        const { first, second } = await paid(new Disk());
        await first.session.edit(first.session.getMessages()[0]!.id, 'rather not', { mode: 'replace' });
        await first.link.save();
        await refuses(second);
    });
    it('it was removed by code', async () => {
        const { first, second } = await paid(new Disk());
        first.session.removeFrom(first.session.getMessages()[0]!.id);
        await first.link.save();
        await refuses(second);
    });
    it('the store keeps the latest messages only, and it is no longer one of them', async () => {
        const { first, second } = await paid(new Disk(), 4);
        for (const more of ['one', 'two', 'three']) await first.session.send(more);
        await first.link.save();
        await refuses(second);
    });
    it('a store that could not write it: the person answered, and the tool runs', async () => {
        const disk = new Disk();
        const page = await openPage(disk, [[says('ok')], [tool('c1')], [says('Paid.')]]);
        await page.session.send('hello');
        await page.link.save();
        disk.broken = true;
        void page.session.send('buy it');
        await waits(page);
        await settle(20);
        await page.session.answer('c1', { action: 'accept' });
        await idle(page);
        expect(page.ran).toEqual(['c1']);
    });
    it('nor could it, and the chat is made again in the page: a yes runs it, and nothing of it goes', async () => {
        const disk = new Disk();
        const manager = new AparteConversationManager(disk.adapter() as never);
        await manager.init();
        const page = await openPage(disk, [[says('ok')], [says('I pay. '), tool('c1')]], { manager });
        await page.session.send('hello');
        await page.link.save();
        disk.broken = true;
        void page.session.send('buy it');
        await waits(page);
        await settle(20);
        const id = idOf(page);
        page.link.dispose();
        page.close();
        const again = await openPage(disk, [[says('Paid.')]], { manager, link: { id } });
        await waits(again);
        await again.session.answer('c1', { action: 'accept' });
        await idle(again);
        expect(again.ran).toEqual(['c1']);
        expect(again.session.getMessages().map((m) => (m.role === 'user' ? m.content : words(m)))).toEqual(['hello', 'ok', 'buy it', 'I pay. Paid.']);
    });
});
