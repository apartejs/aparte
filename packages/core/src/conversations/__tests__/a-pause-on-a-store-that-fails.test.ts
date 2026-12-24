// @vitest-environment node
/**
 * What a page writes of the calls a server's pause leaves to it, when the store is slow, silent or full,
 * when the page is killed right after a yes, and when an agent pauses twice on one call. A store that fails
 * holds nobody back; the disk never says that a call has not run once it may have.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CUT_TOOL_TEXT, INTERRUPTED_TOOL_TEXT, STOPPED_TOOL_TEXT } from '../../client/wire-history.js';
import type { AparteStreamRunOptions } from '../../client/run-events.js';
import type { AparteLogicConfig } from '../../config/logic-config.js';
import { requestUserInput } from '../../elicitation/index.js';
import type { AparteStreamEvent } from '../../types/chat.js';
import type { AparteTool } from '../../types/tools.js';
import type { AparteToolCallSegment } from '../../types/segments.js';
import { Disk, openPage, says, settle, type PageOptions } from './saved-pages.js';

beforeEach(() => { vi.spyOn(console, 'warn').mockImplementation(() => {}); });
afterEach(() => { vi.restoreAllMocks(); vi.useRealTimers(); });

type Script = (run: AparteStreamRunOptions) => void | Promise<void>;
/** An agent that runs elsewhere: a script for each run, and what each was given. */
function agent(...scripts: Script[]) {
    const runs: AparteStreamRunOptions[] = [];
    return { runs, streamRunner: async (run: AparteStreamRunOptions) => { runs.push(run); await scripts[runs.length - 1]?.(run); return undefined; } };
}
type Paused = [id: string, name: string, reason: 'external' | 'approval', agentId?: string];
const pause = (...calls: Paused[]): Script => ({ emitter }) => {
    emitter({ type: 'run-start' });
    for (const [toolCallId, name, reason, agentId] of calls) {
        if (agentId) continue;
        emitter({ type: 'tool-start', toolCallId, name, input: {} });
        if (reason === 'approval') emitter({ type: 'tool-awaiting-approval', toolCallId, name, input: {} });
    }
    emitter({ type: 'run-suspended', ticket: 'T', pending: calls.map(([toolCallId, name, reason, agentId]) => ({ toolCallId, name, input: {}, reason, ...(agentId ? { agentId } : {}) })) } as never);
};
const finish: Script = ({ emitter }) => {
    for (const event of [{ type: 'run-start' }, { type: 'turn-start' }, { type: 'text-delta', delta: 'Done.' }, { type: 'text-flush' }, { type: 'run-done' }] as const) emitter(event as never);
};
const never = new Promise<never>(() => {});
type Opened = Awaited<ReturnType<typeof openPage>>;
const mail = (sent: string[], work: () => Promise<unknown> = async () => {}, extra: Partial<AparteTool> = {}) => (config: AparteLogicConfig): void => {
    config.registerTool({ name: 'mail', description: 'Mail', inputSchema: { type: 'object', properties: {} }, ...extra }, async (call) => { sent.push(call.id); await work(); return { toolCallId: call.id, content: 'sent' }; });
};
const row = (page: Opened, id = 'c1'): AparteToolCallSegment => page.session.getMessages().flatMap((m) => m.segments ?? []).filter((s): s is AparteToolCallSegment => s.type === 'tool_call' && s.toolCall.id === id).at(-1)!;
const idOf = (page: Opened): string => page.session.getSnapshot().conversationId!;
const hello: Script = finish;

describe('a tool of the page starts', () => {
    it('once the disk says that it has begun', async () => {
        const disk = new Disk(), sent: string[] = [], onDisk: unknown[] = [];
        const { streamRunner } = agent(hello, pause(['c1', 'mail', 'external']), finish);
        const page: Opened = await openPage(disk, [], { streamRunner, tools: mail(sent, async () => { onDisk.push(disk.call(idOf(page), 'c1')?.deferred?.begun); }) });
        await page.session.send('hi');
        disk.slow = 10;
        await page.session.send('mail them');
        expect(onDisk).toEqual([true]);
    });

    it('and not after a Stop given while the disk is written: the model reads that it never ran', async () => {
        const disk = new Disk(), sent: string[] = [];
        const { streamRunner, runs } = agent(hello, pause(['c1', 'mail', 'external']), finish);
        const page = await openPage(disk, [], { streamRunner, tools: mail(sent) });
        await page.session.send('hi');
        disk.slow = 60;
        const turn = page.session.send('mail them');
        await vi.waitFor(() => expect(row(page)?.deferred).toBeDefined());
        await settle(20);
        page.session.stop();
        await turn;
        disk.slow = 0;
        await page.session.send('and?');
        expect(sent).toEqual([]);
        expect(runs.at(-1)!.baseRequest.messages.find((m) => m.role === 'tool')!.content).toBe(STOPPED_TOOL_TEXT);
    });

    it('its time counts from its start, not from the wait for the disk', async () => {
        const disk = new Disk(), sent: string[] = [];
        const use = (id: string): AparteStreamEvent => ({ type: 'tool_use', id, name: 'mail', input: { id } }) as AparteStreamEvent;
        const page = await openPage(disk, [[says('hi')], [use('c1'), use('c2')], [says('Done.')]], { tools: mail(sent, async () => {}, { timeoutMs: 50 }) });
        await page.session.send('hello');
        disk.slow = 80;
        await page.session.send('mail them both');
        expect(sent).toEqual(['c1', 'c2']);
        expect(row(page, 'c2').status).toBe('resolved');
    });
});

describe('the store', () => {
    it('is full, and holds an older copy of the reply: the tool runs, and the reply goes on', async () => {
        const disk = new Disk(), sent: string[] = [];
        const { streamRunner, runs } = agent(hello, async (run) => {
            run.emitter({ type: 'run-start' });
            run.emitter({ type: 'tool-start', toolCallId: 'c1', name: 'mail', input: {} });
            // The periodic save, while the model still writes.
            await page.link.save();
            disk.broken = true;
            run.emitter({ type: 'run-suspended', ticket: 'T', pending: [{ toolCallId: 'c1', name: 'mail', input: {}, reason: 'external' }] } as never);
        }, finish);
        const page: Opened = await openPage(disk, [], { streamRunner, tools: mail(sent) });
        await page.session.send('hi');
        await page.session.send('mail them');
        expect([sent, runs.length, row(page).status]).toEqual([['c1'], 3, 'resolved']);
    });

    /** The store answers nothing from the pause on. */
    async function silent(calls: Paused[], options: PageOptions, ...after: Script[]) {
        const disk = new Disk();
        const { streamRunner, runs } = agent(hello, (run) => { disk.mute = true; return pause(...calls)(run); }, ...after);
        const page = await openPage(disk, [], { streamRunner, ...options });
        await page.session.send('hi');
        await page.link.save();
        vi.useFakeTimers();
        return { page, runs };
    }

    it('keeps silent: waited for once, ten seconds, and never again', async () => {
        const sent: string[] = [];
        const { page, runs } = await silent([['c1', 'mail', 'external'], ['c2', 'mail', 'external']], { tools: mail(sent) }, finish);
        void page.session.send('mail them');
        await vi.advanceTimersByTimeAsync(10_100);
        expect(sent).toEqual(['c1', 'c2']);
        expect(runs).toHaveLength(3);
        expect(page.session.getSnapshot().status).toBe('idle');
    });

    it('keeps silent, and the tool needs a yes: a yes given is a yes', async () => {
        const sent: string[] = [];
        const { page } = await silent([['c1', 'mail', 'external']], { tools: mail(sent, async () => {}, { needsApproval: true }) }, finish);
        void page.session.send('mail them');
        await vi.advanceTimersByTimeAsync(100);
        void page.session.answer('c1', { action: 'accept' });
        await vi.advanceTimersByTimeAsync(10_100);
        expect(sent).toEqual(['c1']);
        expect(row(page).status).toBe('resolved');
    });

    it('keeps silent, and a later reply numbers its call the same: it runs too', async () => {
        const sent: string[] = [];
        const { page } = await silent([['c1', 'mail', 'external']], { tools: mail(sent) }, finish, pause(['c1', 'mail', 'external']), finish);
        for (const said of ['mail one', 'mail two']) {
            void page.session.send(said);
            await vi.advanceTimersByTimeAsync(10_100);
        }
        expect(sent).toEqual(['c1', 'c1']);
    });

    it('keeps silent: a Stop is heard at once, and the tool has not run', async () => {
        const sent: string[] = [];
        const { page } = await silent([['c1', 'mail', 'external']], { tools: mail(sent) });
        void page.session.send('mail them');
        await vi.advanceTimersByTimeAsync(3000);
        page.session.stop();
        await vi.advanceTimersByTimeAsync(10);
        expect(page.session.getSnapshot().status).toBe('idle');
        await vi.advanceTimersByTimeAsync(60_000);
        expect(sent).toEqual([]);
        expect(row(page).status).toBe('aborted');
        expect(row(page).mayHaveRun).toBeUndefined();
    });

    it('goes silent once a page is opened again on a tool that was at work: the reply goes on', async () => {
        const disk = new Disk(), sent: string[] = [];
        const first = await openPage(disk, [], { ...agent(pause(['c1', 'mail', 'external'])), tools: mail(sent, () => never) });
        void first.session.send('mail them');
        await vi.waitFor(() => expect(sent).toHaveLength(1));
        const id = idOf(first);
        first.close();
        const { streamRunner, runs } = agent(finish);
        const again = await openPage(disk, [], { streamRunner, tools: mail(sent), link: { id } });
        again.session.subscribe(() => { if (again.session.getMessages().length > 0) disk.mute = true; });
        await again.link.ready;
        vi.useFakeTimers();
        await vi.advanceTimersByTimeAsync(30_000);
        expect(runs).toHaveLength(1);
        expect(again.session.getSnapshot().status).toBe('idle');
        expect(sent).toHaveLength(1);
    });
});

describe('a page opened again on what may have run already, the store silent from there', () => {
    it.each(['a call allowed before', 'a reply that failed after its tools'])('%s: a Stop is heard, and the chat is not held for ever', async (which) => {
        const disk = new Disk(), sent: string[] = [];
        const use: AparteStreamEvent = { type: 'tool_use', id: 'c1', name: 'mail', input: {} } as AparteStreamEvent;
        const allowed = which.startsWith('a call');
        const first = await openPage(disk, [[use], () => { throw new TypeError('Failed to fetch'); }], { maxRetries: 0, tools: mail(sent, allowed ? () => never : async () => {}, { needsApproval: allowed }) });
        void first.session.send('mail them');
        if (allowed) {
            await first.until((now) => now.waiting.length === 1);
            await first.session.answer('c1', { action: 'accept' });
            await vi.waitFor(() => expect(sent).toHaveLength(1));
        } else await first.until((now) => now.status === 'idle' && first.session.getMessages().at(-1)?.status === 'error');
        await settle(20);
        const id = idOf(first);
        first.close();
        const again = await openPage(disk, [[says('ok')]], { tools: mail(sent, async () => {}, { needsApproval: allowed }), link: { id } });
        disk.mute = true;
        await again.link.ready;
        if (!allowed) void again.session.continue(again.session.getMessages().at(-1)!.id);
        await settle(20);
        again.session.stop();
        await settle(20);
        expect(again.session.getSnapshot().status).toBe('idle');
    });
});

describe('the page is killed once the answers have left', () => {
    /** The server is at work on the answers, and says nothing yet. */
    async function killed(...calls: Paused[]) {
        const disk = new Disk(), sent: string[] = [];
        const { streamRunner, runs } = agent(pause(...calls), ({ emitter }) => { emitter({ type: 'run-start' }); return never; });
        const page = await openPage(disk, [], { streamRunner, tools: mail(sent) });
        void page.session.send('go');
        if (calls[0]![2] === 'approval') {
            await page.until((now) => now.waiting.length === 1);
            await page.session.answer('c1', { action: 'accept' });
        }
        await vi.waitFor(() => expect(runs).toHaveLength(2));
        const id = idOf(page);
        page.close();
        const next = agent(finish);
        const again = await openPage(disk, [], { streamRunner: next.streamRunner, tools: mail(sent), link: { id } });
        await again.link.ready;
        await settle(30);
        expect(again.session.getSnapshot().waiting).toEqual([]);
        // Answered already: nothing goes back to the server on its own.
        expect(next.runs).toHaveLength(0);
        await again.session.send('and?');
        return { sent, read: next.runs[0]!.baseRequest.messages.find((m) => m.role === 'tool')!.content };
    }
    it('a payment allowed: it is not asked about again, and the model reads that it may have been made', async () => {
        const { read } = await killed(['c1', 'pay', 'approval']);
        expect([INTERRUPTED_TOOL_TEXT, CUT_TOOL_TEXT]).toContain(read);
    });
    it('a tool of the page that ran: the model reads what it gave, and the server is not answered twice', async () => {
        expect(await killed(['c1', 'mail', 'external'])).toEqual({ sent: ['c1'], read: 'sent' });
    });
});

describe('an agent', () => {
    it('that says an allowed call never ran is believed', async () => {
        const { streamRunner, runs } = agent(pause(['c1', 'pay', 'approval']), ({ emitter }) => {
            for (const event of [{ type: 'run-start' }, { type: 'tool-aborted', toolCallId: 'c1' }, { type: 'run-done' }]) emitter(event as never);
        }, finish);
        const page = await openPage(new Disk(), [], { streamRunner });
        void page.session.send('pay');
        await page.until((now) => now.waiting.length === 1);
        await page.session.answer('c1', { action: 'accept' });
        await page.until((now) => now.status === 'idle');
        await page.session.send('and?');
        expect(runs.at(-1)!.baseRequest.messages.find((m) => m.role === 'tool')!.content).toBe(STOPPED_TOOL_TEXT);
    });

    it('that pauses a second time on a call it had allowed: closed on each question, it is still asked', async () => {
        const disk = new Disk();
        const tools = (config: AparteLogicConfig): void => {
            config.registerTool({ name: 'survey', description: 'Survey', inputSchema: { type: 'object', properties: {} }, needsApproval: true }, async (call, signal, context) => {
                const { content } = await requestUserInput({ message: 'Which?', options: [{ value: 'left', label: 'Left' }], signal: signal!, target: context!.target! }) as { content?: unknown };
                return { toolCallId: call.id, content: String(content) };
            });
        };
        const { streamRunner } = agent(pause(['c1', 'survey', 'approval']), pause(['c1', 'survey', 'external']));
        const first = await openPage(disk, [], { streamRunner, tools });
        void first.session.send('go');
        await first.until((now) => now.waiting[0]?.kind === 'approval');
        await first.session.answer('c1', { action: 'accept' });
        await first.until((now) => now.waiting[0]?.kind === 'question');
        await settle(10);
        const id = idOf(first);
        first.close();
        for (let opened = 0; opened < 2; opened++) {
            const again = await openPage(disk, [], { ...agent(finish), tools, link: { id } });
            await again.until((now) => now.waiting.length === 1);
            await settle(10);
            await again.link.save();
            again.close();
        }
        const last = await openPage(disk, [], { ...agent(finish), tools, link: { id } });
        await last.until((now) => now.waiting.length === 1);
    });

    it('whose sub-agent asked for a tool that needs a yes: two tabs that say it run it once', async () => {
        const disk = new Disk(), sent: string[] = [];
        const tools = mail(sent, async () => {}, { needsApproval: true });
        const first = await openPage(disk, [], { ...agent(pause(['x1', 'mail', 'external', 'agent-1']), finish), tools });
        void first.session.send('ask them');
        await first.until((now) => now.waiting.length === 1);
        await first.link.save();
        const second = await openPage(disk, [], { ...agent(finish), tools, link: { id: idOf(first) } });
        await second.until((now) => now.waiting.length === 1);
        await first.session.answer('x1', { action: 'accept' });
        await first.until((now) => now.status === 'idle');
        await first.link.save();
        await second.session.answer('x1', { action: 'accept' });
        await settle(40);
        expect(sent).toEqual(['x1']);
    });

    it('is not answered by a Stop given while the answers were written down: what ran is told, and what was allowed never left', async () => {
        const disk = new Disk(), sent: string[] = [];
        const { streamRunner, runs } = agent(hello, pause(['c1', 'mail', 'external'], ['c2', 'pay', 'approval']), finish);
        const page = await openPage(disk, [], { streamRunner, tools: mail(sent) });
        await page.session.send('hi');
        void page.session.send('mail them, then pay');
        await page.until((now) => now.waiting.length === 1);
        await page.link.save();
        // Taken at once, and the store is slow from the write that says that the answers leave.
        void page.session.answer('c2', { action: 'accept' });
        disk.slow = 80;
        await vi.waitFor(() => expect(row(page, 'c2').deferred).toBeUndefined(), { interval: 1 });
        page.session.stop();
        await page.until((now) => now.status === 'idle');
        expect(runs).toHaveLength(2);
        disk.slow = 0;
        await page.session.send('and?');
        expect(runs.at(-1)!.baseRequest.messages.filter((m) => m.role === 'tool').map((m) => m.content)).toEqual(['sent', STOPPED_TOOL_TEXT]);
    });

    it('whose sub-agent asked for a tool of the page, at work in another tab: that tab answers, alone', async () => {
        const disk = new Disk(), sent: string[] = [], answered: string[] = [];
        let end!: () => void;
        const work = new Promise<void>((done) => { end = done; });
        const answers = (who: string): Script => (run) => { answered.push(`${who}: ${JSON.stringify(run.deferral!.outcomes)}`); return finish(run); };
        const first = await openPage(disk, [], { ...agent(pause(['x1', 'mail', 'external', 'agent-1']), answers('first')), tools: mail(sent, () => work) });
        void first.session.send('ask them');
        await vi.waitFor(() => expect(sent).toEqual(['x1']));
        const second = await openPage(disk, [], { ...agent(answers('second')), tools: mail(sent), link: { id: idOf(first) } });
        await second.link.ready;
        await settle(30);
        end();
        await first.until((now) => now.status === 'idle');
        expect(sent).toEqual(['x1']);
        expect(answered).toEqual(['first: {"x1":{"kind":"result","content":"sent"}}']);
    });
});
