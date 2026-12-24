// @vitest-environment node
/**
 * One step: a payment that waits for a yes, then a call that needs none and waits behind it. The page is
 * closed, or killed, somewhere on the way, and opened again. What may have run is never said not to have,
 * and is never run again without a word (R12, R13, R15).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CUT_TOOL_TEXT, INTERRUPTED_TOOL_TEXT } from '../../client/wire-history.js';
import type { AparteLogicConfig } from '../../config/logic-config.js';
import type { AparteStreamEvent } from '../../types/chat.js';
import type { AparteToolCallSegment } from '../../types/segments.js';
import { Disk, openPage, payment, says, settle, type Page } from './saved-pages.js';

beforeEach(() => { vi.spyOn(console, 'warn').mockImplementation(() => {}); });
afterEach(() => { vi.restoreAllMocks(); });

const use = (id: string, name: string): AparteStreamEvent => ({ type: 'tool_use', id, name, input: { to: 'x' } }) as AparteStreamEvent;
const step = [use('c1', 'pay'), use('c2', 'send_mail')];
const never = new Promise<never>(() => {});
type Work = Partial<Record<'pay' | 'send_mail', Promise<unknown>>>;
/** What each tool waits for before it answers. */
const tools = (work: Work = {}, parallel = false) => (config: AparteLogicConfig, page: Page): void => {
    config.registerTool({ ...payment, parallel }, async (call) => { page.ran.push(call.name); await work.pay; return { toolCallId: call.id, content: 'paid' }; });
    config.registerTool({ name: 'send_mail', description: 'Mail', inputSchema: { type: 'object', properties: {} }, parallel }, async (call) => { page.ran.push(call.name); await work.send_mail; return { toolCallId: call.id, content: 'sent' }; });
};
type Opened = Awaited<ReturnType<typeof openPage>>;
const waits = (page: Opened): Promise<void> => page.until((now) => now.waiting.length === 1);
const idle = (page: Opened): Promise<void> => page.until((now) => now.status === 'idle');
const read = (page: Opened, id: string): unknown => page.requests.at(-1)?.messages.find((m) => m.role === 'tool' && m.toolCallId === id)?.content;
const row = (page: Opened, id: string): AparteToolCallSegment => page.session.getMessages().flatMap((m) => m.segments ?? []).find((s): s is AparteToolCallSegment => s.type === 'tool_call' && s.toolCall.id === id)!;

describe('a reload, then a yes: the call behind it goes on', () => {
    it('its row says it runs, and a page closed there leaves a call that may have run', async () => {
        const disk = new Disk();
        const first = await openPage(disk, [step], { tools: tools() });
        void first.session.send('pay, then mail them');
        await waits(first);
        await first.link.save();
        const id = first.session.getSnapshot().conversationId!;
        first.close();

        const second = await openPage(disk, [], { link: { id }, tools: tools({ send_mail: never }) });
        await waits(second);
        await second.session.answer('c1', { action: 'accept' });
        await vi.waitFor(() => expect(second.ran).toEqual(['pay', 'send_mail']));
        expect(row(second, 'c2')).toMatchObject({ status: 'pending' });
        expect(row(second, 'c2').queued).toBeUndefined();
        second.session.dispose();
        await settle(20);
        second.close();

        const third = await openPage(disk, [[says('ok')]], { link: { id }, tools: tools() });
        await third.link.ready;
        await third.session.send('did it go?');
        expect(third.ran).toEqual([]);
        expect([INTERRUPTED_TOOL_TEXT, CUT_TOOL_TEXT]).toContain(read(third, 'c2'));
    });
});

describe('the page is killed once the mail has left', () => {
    it.each([['one after the other', false], ['side by side', true]])('%s: it is not sent again, and the model reads that it may have been', async (_how, parallel) => {
        const disk = new Disk();
        // Killed with the payment made, or, side by side, with both still at work.
        const first = await openPage(disk, [step], { tools: tools(parallel ? { pay: never, send_mail: never } : { send_mail: never }, parallel) });
        void first.session.send('pay, and mail them');
        await waits(first);
        await first.session.answer('c1', { action: 'accept' });
        await vi.waitFor(() => expect([...first.ran].sort()).toEqual(['pay', 'send_mail']));
        const id = first.session.getSnapshot().conversationId!;
        first.close();

        const second = await openPage(disk, [[says('Done.')], [says('Done.')]], { link: { id }, tools: tools({}, parallel) });
        await second.link.ready;
        if (parallel) {
            // The payment was allowed, so it is asked about again; the mail was not, and is not run again.
            await waits(second);
            expect(second.session.getSnapshot().waiting[0]).toMatchObject({ name: 'pay', mayHaveRun: true });
            await second.session.answer('c1', { action: 'accept' });
            await idle(second);
        } else {
            await second.session.send('and then?');
        }
        expect(second.ran).not.toContain('send_mail');
        expect(read(second, 'c2')).toBe(INTERRUPTED_TOOL_TEXT);
    });

    it('a store that never answers holds no call back for good', async () => {
        vi.useFakeTimers();
        try {
            const disk = new Disk();
            const opening = openPage(disk, [step, [says('Done.')]], { tools: tools() });
            await vi.runAllTimersAsync();
            const page = await opening;
            void page.session.send('pay, then mail them');
            await vi.advanceTimersByTimeAsync(50);
            disk.mute = true;
            void page.session.answer('c1', { action: 'accept' });
            await vi.advanceTimersByTimeAsync(60_000);
            expect(page.ran).toEqual(['pay', 'send_mail']);
            expect(page.session.getSnapshot().status).toBe('idle');
        } finally { vi.useRealTimers(); }
    });
});

describe('a call allowed before the page closed, which the person will not have run again', () => {
    it.each([['no more', undefined], ['why', 'I paid by hand']])('it may have run all the same, and the model reads it (%s)', async (_what, reason) => {
        const disk = new Disk();
        const first = await openPage(disk, [[use('c1', 'pay')]], { tools: tools({ pay: never }) });
        void first.session.send('pay');
        await waits(first);
        await first.session.answer('c1', { action: 'accept' });
        await vi.waitFor(() => expect(first.ran).toEqual(['pay']));
        const id = first.session.getSnapshot().conversationId!;
        first.close();

        const second = await openPage(disk, [[says('ok')]], { link: { id }, tools: tools() });
        await waits(second);
        expect(second.session.getSnapshot().waiting[0]).toMatchObject({ mayHaveRun: true });
        await second.session.answer('c1', { action: 'decline', ...(reason ? { reason } : {}) });
        await idle(second);
        expect(second.ran).toEqual([]);
        expect(read(second, 'c1')).toMatch(/may have run/);
        if (reason) expect(read(second, 'c1')).toContain(reason);
        // Refused by the person, on its row as on any other.
        expect(row(second, 'c1')).toMatchObject({ status: 'rejected', refusal: { by: 'person', ...(reason ? { instruction: reason } : {}) } });
    });
});
