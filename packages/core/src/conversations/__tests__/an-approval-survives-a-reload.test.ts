/**
 * An approval survives a reload, for a loop that runs in the page: the question comes back, a yes runs
 * the tool once, and no two pages ever run it for one yes.
 *
 * @vitest-environment node
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Disk, Locks, openPage, payment, says, settle, tool, words, type PageOptions, type Turn } from './saved-pages.js';

const ASK: Turn = [says('I will pay. '), tool('c1')];
const DONE: Turn = [says('Paid.')];
const at = (id: string): PageOptions => ({ link: { id } });

/** A page that asked, then was closed. */
async function closedOnTheQuestion(disk: Disk, turn: Turn = ASK): Promise<string> {
    const page = await openPage(disk, [turn]);
    void page.session.send('pay 3 €');
    await page.until((s) => s.waiting.length > 0);
    await page.link.save();
    page.close();
    return page.session.getSnapshot().conversationId!;
}
/** A page whose tool never ends. */
const stuck: Partial<PageOptions> = { tools: (config, page) => config.registerTool({ ...payment }, (call) => { page.ran.push(call.id); return new Promise(() => {}); }) };

afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); });

describe('a page closed on a question', () => {
    it('the question comes back as `saved`; a yes runs the tool once, and the same reply goes on', async () => {
        const disk = new Disk();
        const id = await closedOnTheQuestion(disk);
        expect(disk.call(id, 'c1')!.status).toBe('awaiting-approval');

        const two = await openPage(disk, [DONE], at(id));
        await two.until((s) => s.waiting.length > 0);
        expect(two.session.getSnapshot()).toMatchObject({ status: 'waiting', waiting: [{ kind: 'approval', id: 'c1', name: 'pay', input: { euros: 3 }, origin: 'saved' }] });
        expect(two.requests, 'the model is asked nothing before the answer').toHaveLength(0);
        expect(await two.session.answer('c1', { action: 'accept' })).toBe(true);
        await two.until((s) => s.status === 'idle');
        expect(two.ran).toEqual(['c1']);
        expect(two.session.getMessages()).toHaveLength(2);
        expect(words(two.session.getMessages()[1])).toBe('I will pay. Paid.');
        // The model reads the call and its result, once.
        expect(two.requests).toHaveLength(1);
        expect(two.requests[0]!.messages.map((m) => [m.role, m.toolCallId ?? ''])).toEqual([['user', ''], ['assistant', ''], ['tool', 'c1']]);
        await two.link.save();
        expect(disk.call(id, 'c1')).toMatchObject({ status: 'resolved', result: 'paid' });
        expect(disk.messages(id)[1]!.interrupted).toBeUndefined();
        expect(await two.session.answer('c1', { action: 'accept' })).toBe(false);
    });

    it('a no is written, the tool does not run, and the model reads the person’s words', async () => {
        const disk = new Disk();
        const id = await closedOnTheQuestion(disk);
        const two = await openPage(disk, [[says('Fine.')]], at(id));
        await two.until((s) => s.waiting.length > 0);
        expect(await two.session.answer('c1', { action: 'decline', reason: 'not this month' })).toBe(true);
        await two.until((s) => s.status === 'idle');
        await two.link.save();
        expect(two.ran).toEqual([]);
        expect(disk.call(id, 'c1')).toMatchObject({ status: 'rejected', refusal: { by: 'person', instruction: 'not this month' } });
        expect(String(two.requests[0]!.messages.at(-1)!.content)).toContain('not this month');
    });

    it('opened, and closed with no answer: the disk has not moved by a byte, and the question comes back again', async () => {
        const disk = new Disk();
        const id = await closedOnTheQuestion(disk);
        const before = disk.rows.get(id);
        const two = await openPage(disk, [], at(id));
        await two.until((s) => s.waiting.length > 0);
        await two.link.save();
        two.close();
        expect(disk.rows.get(id)).toBe(before);
        const three = await openPage(disk, [DONE], at(id));
        await three.until((s) => s.waiting.length > 0);
        await three.session.answer('c1', { action: 'accept' });
        await three.until((s) => s.status === 'idle');
        expect(three.ran).toEqual(['c1']);
    });

    it('a call behind the question waits its turn, and is asked about in its turn', async () => {
        const disk = new Disk();
        const id = await closedOnTheQuestion(disk, [tool('c1'), tool('c2', { euros: 4 })]);
        const two = await openPage(disk, [DONE], at(id));
        await two.until((s) => s.waiting.length > 0);
        expect(two.session.getSnapshot().waiting.map((w) => w.id)).toEqual(['c1']);
        await two.session.answer('c1', { action: 'accept' });
        await two.until((s) => s.waiting[0]?.id === 'c2');
        expect(two.ran).toEqual(['c1']);
        await two.session.answer('c2', { action: 'accept' });
        await two.until((s) => s.status === 'idle');
        expect(two.ran).toEqual(['c1', 'c2']);
        expect(two.requests[0]!.messages.filter((m) => m.role === 'tool').map((m) => m.toolCallId)).toEqual(['c1', 'c2']);
    });

    it('a no to the first: the second does not run, and nobody is asked about it', async () => {
        const disk = new Disk();
        const id = await closedOnTheQuestion(disk, [tool('c1'), tool('c2')]);
        const two = await openPage(disk, [DONE], at(id));
        await two.until((s) => s.waiting.length > 0);
        await two.session.answer('c1', { action: 'decline' });
        await two.until((s) => s.status === 'idle');
        await two.link.save();
        expect(two.ran).toEqual([]);
        expect(disk.call(id, 'c2')).toMatchObject({ status: 'rejected', refusal: { by: 'earlier-refusal' } });
    });

    it('Stop is written: it comes back no more', async () => {
        const disk = new Disk();
        const id = await closedOnTheQuestion(disk);
        const two = await openPage(disk, [], at(id));
        await two.until((s) => s.waiting.length > 0);
        two.session.stop();
        await two.until((s) => s.status === 'idle');
        await two.link.save();
        two.close();
        expect(disk.call(id, 'c1')).toMatchObject({ status: 'aborted', abortCause: 'stopped' });
        const three = await openPage(disk, [], at(id));
        await three.link.ready;
        await settle();
        expect(three.session.getSnapshot().waiting).toEqual([]);
    });

    it('a message sent instead of an answer ends the question', async () => {
        const disk = new Disk();
        const id = await closedOnTheQuestion(disk);
        const two = await openPage(disk, [[says('All right.')]], { ...at(id), whenBusy: 'replace' });
        await two.until((s) => s.waiting.length > 0);
        await two.session.send('never mind');
        await two.link.save();
        expect(two.session.getSnapshot().waiting).toEqual([]);
        expect(two.ran).toEqual([]);
        expect(disk.call(id, 'c1')!.status).toBe('aborted');
        const three = await openPage(disk, [], at(id));
        await three.link.ready;
        await settle();
        expect(three.session.getSnapshot().waiting).toEqual([]);
    });
});

describe('a page closed after the yes, before the end of the tool', () => {
    async function closedWhileItRuns(disk: Disk): Promise<string> {
        const page = await openPage(disk, [ASK], stuck);
        void page.session.send('pay 3 €');
        await page.until((s) => s.waiting.length > 0);
        await page.session.answer('c1', { action: 'accept' });
        await vi.waitFor(() => expect(page.ran).toEqual(['c1']));
        page.close();
        return page.session.getSnapshot().conversationId!;
    }

    it('the yes is on the disk BEFORE the tool runs', async () => {
        const disk = new Disk();
        disk.slow = 15;
        let seen: unknown;
        const page = await openPage(disk, [ASK, DONE], {
            tools: (config) => config.registerTool({ ...payment }, async (call) => {
                seen = disk.call(page.session.getSnapshot().conversationId!, 'c1');
                return { toolCallId: call.id, content: 'paid' };
            }),
        });
        const turn = page.session.send('pay');
        await page.until((s) => s.waiting.length > 0);
        await page.session.answer('c1', { action: 'accept' });
        await turn;
        expect(seen).toMatchObject({ approved: true, status: 'aborted', abortCause: 'page' });
    });

    it('opened again, it is asked about again, and says it may have run; nothing runs without a yes', async () => {
        const disk = new Disk();
        const id = await closedWhileItRuns(disk);
        const two = await openPage(disk, [DONE], at(id));
        await two.until((s) => s.waiting.length > 0);
        expect(two.session.getSnapshot().waiting).toMatchObject([{ id: 'c1', origin: 'saved', mayHaveRun: true }]);
        await settle(20);
        expect(two.ran).toEqual([]);
        expect(two.requests).toHaveLength(0);
        await two.session.answer('c1', { action: 'accept' });
        await two.until((s) => s.status === 'idle');
        expect(two.ran).toEqual(['c1']);
    });

    it('stopped while it asks again: the model is told it may have run, not that it did not', async () => {
        const disk = new Disk();
        const two = await openPage(disk, [DONE], at(await closedWhileItRuns(disk)));
        await two.until((s) => s.waiting.length > 0);
        two.session.stop();
        await settle(20);
        await two.session.send('and?');
        const read = two.requests[0]!.messages.find((m) => m.role === 'tool')!.content;
        expect(read).toContain('it may have changed something');
    });

    it('a tool that never needed a yes is not run again, nor asked about', async () => {
        const disk = new Disk();
        const free: Partial<PageOptions> = { tools: (config, page) => config.registerTool({ ...payment, needsApproval: false }, (call) => { page.ran.push(call.id); return new Promise(() => {}); }) };
        const page = await openPage(disk, [ASK], { ...free, link: { saveWhileStreaming: 5 } });
        void page.session.send('x');
        await vi.waitFor(() => expect(page.ran).toEqual(['c1']));
        await settle(30);
        page.close();
        const id = page.session.getSnapshot().conversationId!;
        expect(disk.call(id, 'c1')).toMatchObject({ status: 'aborted', abortCause: 'page' });
        const two = await openPage(disk, [], { ...at(id), ...free });
        await two.link.ready;
        await settle();
        expect(two.session.getSnapshot().waiting).toEqual([]);
        expect(two.ran).toEqual([]);
    });

    it('the end of the tool is written at once: a page closed right after asks nothing again', async () => {
        const disk = new Disk();
        const page = await openPage(disk, [ASK, () => new ReadableStream({ /* the model says no more */ })]);
        void page.session.send('pay');
        await page.until((s) => s.waiting.length > 0);
        await page.session.answer('c1', { action: 'accept' });
        await vi.waitFor(() => expect(page.requests).toHaveLength(2));
        await settle();
        page.close();
        const id = page.session.getSnapshot().conversationId!;
        expect(disk.call(id, 'c1')).toMatchObject({ status: 'resolved' });
        const two = await openPage(disk, [], at(id));
        await two.link.ready;
        await settle();
        expect(two.session.getSnapshot().waiting).toEqual([]);
    });
});

describe('two pages at once', () => {
    it('two yeses at the same moment, twenty times: the tool runs once', async () => {
        for (let round = 0; round < 20; round++) {
            const disk = new Disk();
            const id = await closedOnTheQuestion(disk);
            disk.slow = 1;
            const pages = await Promise.all([openPage(disk, [DONE], at(id)), openPage(disk, [DONE], at(id))]);
            for (const page of pages) await page.until((s) => s.waiting.length > 0);
            const got = await Promise.all(pages.map((page) => page.session.answer('c1', { action: 'accept' })));
            expect(got.filter(Boolean)).toHaveLength(1);
            for (const page of pages) await page.until((s) => s.status === 'idle');
            for (const page of pages) await page.link.save();
            expect(pages.flatMap((page) => page.ran)).toEqual(['c1']);
            expect(disk.call(id, 'c1')).toMatchObject({ status: 'resolved' });
            expect(words(disk.messages(id)[1])).toBe('I will pay. Paid.');
        }
    });

    it('the first still waits, alive, and the second answers: the first can no more, and shows what the other did', async () => {
        const disk = new Disk();
        const a = await openPage(disk, [ASK]);
        void a.session.send('pay');
        await a.until((s) => s.waiting.length > 0);
        await a.link.save();
        const id = a.session.getSnapshot().conversationId!;
        const b = await openPage(disk, [DONE], at(id));
        await b.until((s) => s.waiting.length > 0);
        await b.session.answer('c1', { action: 'accept' });
        await b.until((s) => s.status === 'idle');
        await b.link.save();
        expect(await a.session.answer('c1', { action: 'accept' })).toBe(false);
        await a.until((s) => s.status === 'idle');
        await vi.waitFor(() => expect(words(a.session.getMessages()[1])).toBe('I will pay. Paid.'));
        expect([...a.ran, ...b.ran]).toEqual(['c1']);
        expect(disk.call(id, 'c1')).toMatchObject({ status: 'resolved' });
    });

    it('a page opened WHILE the tool runs elsewhere asks nothing; it asks once the other is dead', async () => {
        const disk = new Disk();
        const a = await openPage(disk, [ASK], stuck);
        void a.session.send('pay');
        await a.until((s) => s.waiting.length > 0);
        await a.session.answer('c1', { action: 'accept' });
        await vi.waitFor(() => expect(a.ran).toEqual(['c1']));
        const b = await openPage(disk, [DONE], at(a.session.getSnapshot().conversationId!));
        await b.link.ready;
        await settle(20);
        expect(b.session.getSnapshot().waiting).toEqual([]);
        a.close();
        void b.session.resume();
        await b.until((s) => s.waiting.length > 0);
        expect(b.session.getSnapshot().waiting[0]).toMatchObject({ mayHaveRun: true });
    });

    it.each([0, 5])('with no lock the pages share, on a store that takes %d ms: its own one step lets one yes through', async (slow) => {
        const disk = new Disk();
        const id = await closedOnTheQuestion(disk);
        disk.slow = slow;
        const pages = [await openPage(disk, [DONE], { ...at(id), locks: new Locks() }), await openPage(disk, [DONE], { ...at(id), locks: new Locks() })];
        for (const page of pages) await page.until((s) => s.waiting.length > 0);
        await Promise.all(pages.map((page) => page.session.answer('c1', { action: 'accept' })));
        await settle(60);
        expect(pages.flatMap((page) => page.ran)).toEqual(['c1']);
    });
});

describe('a store that does not answer', () => {
    it('fails at the yes: the tool runs all the same, and the console says so', async () => {
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
        const disk = new Disk();
        const page = await openPage(disk, [ASK, DONE]);
        const turn = page.session.send('pay');
        await page.until((s) => s.waiting.length > 0);
        await page.link.save();
        disk.adapter = () => { throw new Error('gone'); };
        disk.broken = true;
        expect(await page.session.answer('c1', { action: 'accept' })).toBe(true);
        await turn;
        expect(page.ran).toEqual(['c1']);
        expect(warn.mock.calls.flat().join(' ')).toContain('could not be written');
    });

    it('says nothing at all: the tool runs once, after ten seconds; a Stop before that ends it at once', async () => {
        vi.spyOn(console, 'warn').mockImplementation(() => undefined);
        for (const stop of [false, true]) {
            const disk = new Disk();
            const page = await openPage(disk, [ASK, DONE]);
            const turn = page.session.send('pay');
            await page.until((s) => s.waiting.length > 0);
            await page.link.save();
            disk.mute = true;
            vi.useFakeTimers();
            void page.session.answer('c1', { action: 'accept' });
            await vi.advanceTimersByTimeAsync(9_000);
            expect(page.ran).toEqual([]);
            if (stop) page.session.stop();
            await vi.advanceTimersByTimeAsync(2_000);
            vi.useRealTimers();
            await turn;
            expect(page.ran).toEqual(stop ? [] : ['c1']);
            expect(page.session.getSnapshot().status).toBe('idle');
            expect((page.session.getMessages()[1]!.segments!.at(stop ? -1 : 1) as { status: string }).status).toBe(stop ? 'aborted' : 'resolved');
        }
    });
});

describe('opening a conversation runs nothing', () => {
    const today: Record<string, (config: Parameters<NonNullable<PageOptions['tools']>>[0], page: { ran: string[] }) => void> = {
        'a rule that says yes to everything since': (config, page) => {
            config.registerTool({ ...payment }, async (call) => { page.ran.push(call.id); return { toolCallId: call.id, content: 'paid' }; });
            config.setApprovalPolicy(() => ({ verdict: 'allow' }));
        },
        'a tool that needs no yes any more': (config, page) =>
            config.registerTool({ ...payment, needsApproval: false }, async (call) => { page.ran.push(call.id); return { toolCallId: call.id, content: 'paid' }; }),
    };
    it.each(Object.keys(today))('%s: the question is put all the same', async (name) => {
        const disk = new Disk();
        const id = await closedOnTheQuestion(disk);
        const two = await openPage(disk, [DONE], { ...at(id), tools: today[name]! });
        await two.until((s) => s.waiting.length > 0);
        await settle(20);
        expect(two.ran).toEqual([]);
        expect(two.session.getSnapshot().waiting).toMatchObject([{ id: 'c1', origin: 'saved' }]);
        await two.session.answer('c1', { action: 'accept' });
        await two.until((s) => s.status === 'idle');
        expect(two.ran).toEqual(['c1']);
    });

    it('a rule that refuses it now: refused, and nobody is asked', async () => {
        const disk = new Disk();
        const id = await closedOnTheQuestion(disk);
        const two = await openPage(disk, [[says('Fine.')]], {
            ...at(id),
            tools: (config, page) => {
                config.registerTool({ ...payment }, async (call) => { page.ran.push(call.id); return { toolCallId: call.id, content: 'paid' }; });
                config.setApprovalPolicy(() => ({ verdict: 'deny', reason: 'Closed for the year.' }));
            },
        });
        await vi.waitFor(() => expect(two.requests).toHaveLength(1));
        await two.until((s) => s.status === 'idle');
        expect(two.ran).toEqual([]);
        expect(two.session.getMessages()[1]!.segments!.find((s) => s.type === 'tool_call')).toMatchObject({ status: 'rejected' });
    });
});

describe('where nobody can answer yet', () => {
    it('the question is neither put nor lost; the first reader brings it back', async () => {
        const disk = new Disk();
        const id = await closedOnTheQuestion(disk);
        const before = disk.rows.get(id);
        const two = await openPage(disk, [DONE], { ...at(id), quiet: true });
        await two.link.ready;
        await settle(20);
        await two.link.save();
        expect(two.session.getSnapshot().waiting).toEqual([]);
        expect(disk.rows.get(id)).toBe(before);
        two.session.subscribe(() => {});
        await vi.waitFor(() => expect(two.session.getSnapshot().waiting).toMatchObject([{ id: 'c1', origin: 'saved' }]));
        expect(await two.session.answer('c1', { action: 'accept' })).toBe(true);
        await vi.waitFor(() => expect(two.session.getSnapshot().status).toBe('idle'));
        expect(two.ran).toEqual(['c1']);
    });
});
