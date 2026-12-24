// @vitest-environment node
/**
 * A loop on a server pauses on several calls of one step: some a tool of the page answers, some a person.
 * What a tool of the page did is kept while the others wait: a page closed there and opened again does
 * not run it a second time, and a reply stopped there tells the model what was done (R4, R14).
 *
 * The real handler, runner, session, keeper and manager; only the network is a function call.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { webcrypto } from 'node:crypto';
import { createAgentStreamRunner } from '../../client/agent-runner.js';
import { CUT_TOOL_TEXT, INTERRUPTED_TOOL_TEXT, STOPPED_TOOL_TEXT } from '../../client/wire-history.js';
import type { AparteLogicConfig } from '../../config/logic-config.js';
import { requestUserInput } from '../../elicitation/index.js';
import { createAparteAgentHandler } from '../../transport/agent-handler.js';
import type { AparteAIProvider } from '../../types/model-provider.js';
import type { AparteToolResult } from '../../types/tools.js';
import { Disk, openPage, settle, type PageOptions } from './saved-pages.js';

beforeEach(() => { vi.spyOn(console, 'warn').mockImplementation(() => {}); });
afterEach(() => { vi.restoreAllMocks(); });

type Message = { role: string; content: unknown; toolCallId?: string };
const step = (...calls: [id: string, name: string][]): object[] => calls.map(([id, name]) => ({ type: 'tool_use', id, name, input: { n: id } }));
const says = (delta: string): object[] => [{ type: 'text', delta }];

/** A server that runs `pay` once a person allows it. `asked`: what its model read each time. `ran`: what paid. */
function server(...scripts: object[][]) {
    const asked: Message[][] = [], ran: string[] = [];
    let losing = 0;
    const provider = {
        id: 'p', getMetadata: () => ({ id: 'p', name: 'P' }), getModels: () => [],
        chat: async (request: { messages: Message[] }) => {
            asked.push(structuredClone(request.messages));
            const events = scripts.shift() ?? says('end');
            return new ReadableStream({ start(c) { for (const e of [...events, { type: 'done' }]) c.enqueue(e); c.close(); } });
        },
    } as unknown as AparteAIProvider;
    const handler = createAparteAgentHandler({
        providers: { p: provider }, authorize: () => true,
        secret: 'a-secret-that-is-at-least-32-characters', crypto: webcrypto.subtle as unknown as SubtleCrypto,
        tools: [{ tool: { name: 'pay', description: 'Pay', inputSchema: { type: 'object' }, needsApproval: true }, handler: async (call) => { ran.push(call.id); return { toolCallId: call.id, content: 'paid' }; } }],
    });
    const fetch = (async (url: string, init: RequestInit) => {
        const response = await handler(new Request(`http://server${url}`, { method: init.method!, headers: init.headers!, body: init.body! }));
        if (losing === 0 || --losing > 0) return response;
        // The server goes on, and the page hears nothing of it.
        await response.text();
        return new Response(new ReadableStream({ start(c) { c.error(new TypeError('network error')); } }), { status: 200 });
    }) as unknown as typeof globalThis.fetch;
    return {
        asked, ran,
        /** The answer to the n-th request from now is lost on its way. */
        lose: (n: number) => { losing = n; },
        runner: createAgentStreamRunner({ endpoint: '/api/agent', fetch }),
        /** What its model read last of a call. */
        read: (id: string) => asked.at(-1)!.find((m) => m.role === 'tool' && m.toolCallId === id)?.content,
    };
}
type Tool = (id: string, signal: AbortSignal, chat: HTMLElement) => Promise<Partial<AparteToolResult>>;
const inThePage = (tools: Record<string, Tool>) => (config: AparteLogicConfig): void => {
    for (const [name, run] of Object.entries(tools)) {
        config.registerTool({ name, description: name, inputSchema: { type: 'object', properties: {} } }, async (call, signal, context) => ({ toolCallId: call.id, content: '', ...await run(call.id, signal!, context!.target!) }));
    }
};
const conversationOf = (page: Awaited<ReturnType<typeof openPage>>): string => page.session.getSnapshot().conversationId!;
const never = new Promise<never>(() => {});

describe('a tool of the page that ran, beside a payment that waits for a yes', () => {
    /** A page on it: the mail has left, the payment waits. */
    async function paused(disk: Disk, s: ReturnType<typeof server>, mails: string[], page: PageOptions = {}) {
        const tools = inThePage({ send_mail: async (id) => { mails.push(id); return { content: 'mail sent', structuredContent: { to: 'x' } }; } });
        const opened = await openPage(disk, [], { streamRunner: s.runner, tools, ...page });
        return opened;
    }
    const oneStep = (): object[] => step(['a1', 'send_mail'], ['a2', 'pay']);

    it('the page is opened three times on the question: the mail goes once, and the server is handed what it gave', async () => {
        const disk = new Disk(), mails: string[] = [], s = server(oneStep(), says('done'));
        const first = await paused(disk, s, mails);
        void first.session.send('mail them, then pay');
        await first.until((now) => now.waiting.length === 1);
        const id = conversationOf(first);
        await first.link.save();
        first.close();
        for (let opened = 0; opened < 2; opened++) {
            const again = await paused(disk, s, mails, { link: { id } });
            await again.until((now) => now.waiting.length === 1);
            await again.link.save();
            again.close();
        }
        const last = await paused(disk, s, mails, { link: { id } });
        await last.until((now) => now.waiting.length === 1);
        await last.session.answer('a2', { action: 'accept' });
        await last.until((now) => now.status === 'idle');
        expect(mails).toEqual(['a1']);
        expect(s.ran).toEqual(['a2']);
        expect([s.read('a1'), s.read('a2')]).toEqual(['mail sent', 'paid']);
        // Its row ends with it, facts included, and nothing of the pause stays on it.
        await last.link.save();
        expect(disk.call(id, 'a1')).toMatchObject({ status: 'resolved', result: 'mail sent', structuredResult: { to: 'x' } });
        expect(disk.call(id, 'a1')!.deferred).toBeUndefined();
    });

    it('stopped on the question: the model reads what the mail gave, and that the payment never ran', async () => {
        const disk = new Disk(), mails: string[] = [], s = server(oneStep());
        const { session, until } = await paused(disk, s, mails);
        void session.send('mail them, then pay');
        await until((now) => now.waiting.length === 1);
        session.stop();
        await until((now) => now.status === 'idle');
        await session.send('go on');
        expect([s.read('a1'), s.read('a2')]).toEqual(['mail sent', STOPPED_TOOL_TEXT]);
        expect(mails).toEqual(['a1']);
    });

    it('the page is opened again where nobody can be asked: the same', async () => {
        const disk = new Disk(), mails: string[] = [], s = server(oneStep());
        const first = await paused(disk, s, mails);
        void first.session.send('mail them, then pay');
        await first.until((now) => now.waiting.length === 1);
        const id = conversationOf(first);
        await first.link.save();
        first.close();
        const again = await paused(disk, s, mails, { link: { id }, quiet: true });
        await again.link.ready;
        void again.session.send('leave it');
        await vi.waitFor(() => expect(s.asked).toHaveLength(2));
        expect([s.read('a1'), s.read('a2')]).toEqual(['mail sent', STOPPED_TOOL_TEXT]);
        expect(mails).toEqual(['a1']);
    });

    it('a tool of the page that needs a yes itself: asked once, run once, and handed to the server', async () => {
        const disk = new Disk(), mails: string[] = [], s = server(step(['a1', 'send_mail'], ['a2', 'pay']), says('done'));
        const tools = (config: AparteLogicConfig): void => {
            config.registerTool({ name: 'send_mail', description: 'Mail', inputSchema: { type: 'object', properties: {} }, needsApproval: true }, async (call) => { mails.push(call.id); return { toolCallId: call.id, content: 'mail sent' }; });
        };
        const first = await openPage(disk, [], { streamRunner: s.runner, tools });
        void first.session.send('mail them, then pay');
        await first.until((now) => now.waiting[0]?.id === 'a1');
        await first.session.answer('a1', { action: 'accept' });
        await first.until((now) => now.waiting[0]?.id === 'a2');
        expect(mails).toEqual(['a1']);
        const id = conversationOf(first);
        await first.link.save();
        first.close();
        const again = await openPage(disk, [], { streamRunner: s.runner, tools, link: { id } });
        await again.until((now) => now.waiting.length === 1);
        // Its yes was given, and it is done.
        expect(again.session.getSnapshot().waiting[0]!.id).toBe('a2');
        await again.session.answer('a2', { action: 'accept' });
        await again.until((now) => now.status === 'idle');
        expect(mails).toEqual(['a1']);
        expect([s.read('a1'), s.read('a2')]).toEqual(['mail sent', 'paid']);
    });

    it('a failure is kept as one', async () => {
        const disk = new Disk(), s = server(step(['a1', 'send_mail']), says('sorry'));
        const tools = inThePage({ send_mail: async () => ({ content: 'no such address', isError: true }) });
        s.lose(2);
        const { session } = await openPage(disk, [], { streamRunner: s.runner, tools });
        await session.send('mail them');
        const row = session.getMessages().at(-1)!.segments!.find((x) => x.type === 'tool_call');
        expect(row).toMatchObject({ status: 'failed', result: 'no such address' });
    });
});

describe('the page goes while a tool of the page is at work', () => {
    it('killed there: opened again, it is not run a second time, and the model reads that it may have run', async () => {
        const disk = new Disk(), mails: string[] = [], s = server(step(['a1', 'send_mail']), says('I will look.'));
        const tools = (end: Promise<unknown>) => inThePage({ send_mail: async (id) => { mails.push(id); await end; return { content: 'mail sent' }; } });
        const first = await openPage(disk, [], { streamRunner: s.runner, tools: tools(never) });
        void first.session.send('mail them');
        await vi.waitFor(() => expect(mails).toEqual(['a1']));
        const id = conversationOf(first);
        first.close();
        const again = await openPage(disk, [], { streamRunner: s.runner, tools: tools(Promise.resolve()), link: { id } });
        await again.link.ready;
        await vi.waitFor(() => expect(s.asked).toHaveLength(2));
        await again.until((now) => now.status === 'idle');
        expect(mails).toEqual(['a1']);
        expect(s.read('a1')).toBe(INTERRUPTED_TOOL_TEXT);
    });

    it('opened in a second tab while the first is at it: that tab ends it, and the other leaves it alone', async () => {
        const disk = new Disk(), mails: string[] = [], s = server(step(['a1', 'send_mail']), says('done'));
        let end!: () => void;
        const work = new Promise<void>((done) => { end = done; });
        const tools = inThePage({ send_mail: async (id) => { mails.push(id); await work; return { content: 'mail sent' }; } });
        const first = await openPage(disk, [], { streamRunner: s.runner, tools });
        void first.session.send('mail them');
        await vi.waitFor(() => expect(mails).toEqual(['a1']));
        const second = await openPage(disk, [], { streamRunner: s.runner, tools, link: { id: conversationOf(first) } });
        await second.link.ready;
        await settle(30);
        expect(mails).toEqual(['a1']);
        expect(s.asked).toHaveLength(1);
        end();
        await first.until((now) => now.status === 'idle');
        expect(s.asked).toHaveLength(2);
        expect(s.read('a1')).toBe('mail sent');
    });

    it('opened in two tabs at once, before it began: one of them runs it', async () => {
        const disk = new Disk(), mails: string[] = [], s = server(step(['a1', 'send_mail']), says('done'), says('done'));
        let work: Promise<unknown> = never;
        const page = { streamRunner: s.runner, tools: inThePage({ send_mail: async (id) => { mails.push(id); await work; return { content: 'mail sent' }; } }) };
        // Paused, and nothing of it had begun when the page died.
        const first = await openPage(disk, [], page);
        void first.session.send('mail them');
        await vi.waitFor(() => expect(mails).toEqual(['a1']));
        const id = conversationOf(first);
        await first.link.save();
        first.close();
        const kept = JSON.parse(disk.rows.get(id)!, (key, value: unknown) => (key === 'begun' || key === 'outcome' ? undefined : value)) as object;
        disk.rows.set(id, JSON.stringify(kept));
        mails.length = 0;
        work = settle(10);
        const [one, two] = await Promise.all([openPage(disk, [], { ...page, link: { id } }), openPage(disk, [], { ...page, link: { id } })]);
        await Promise.all([one!.link.ready, two!.link.ready]);
        await settle(80);
        expect(mails).toEqual(['a1']);
    });

    it('the tool was asking the person: opened again, the question is asked again', async () => {
        const disk = new Disk(), given: unknown[] = [], s = server(step(['a1', 'survey'], ['a2', 'pay']), says('thanks'));
        const tools = inThePage({ survey: async (_id, signal, chat) => {
            const { content } = await requestUserInput({ message: 'Which one?', options: [{ value: 'left', label: 'Left' }, { value: 'right', label: 'Right' }], signal, target: chat }) as { content: unknown };
            given.push(content);
            return { content: String(content) };
        } });
        const first = await openPage(disk, [], { streamRunner: s.runner, tools });
        void first.session.send('ask me');
        await first.until((now) => now.waiting[0]?.kind === 'question');
        await settle();
        const id = conversationOf(first);
        first.close();
        const again = await openPage(disk, [], { streamRunner: s.runner, tools, link: { id } });
        await again.until((now) => now.waiting[0]?.kind === 'question');
        await again.session.answer(again.session.getSnapshot().waiting[0]!.id, { action: 'accept', content: 'left' });
        await again.until((now) => now.waiting[0]?.kind === 'approval');
        // Answered, it is not asked a third time.
        await again.link.save();
        again.close();
        const last = await openPage(disk, [], { streamRunner: s.runner, tools, link: { id } });
        await last.until((now) => now.waiting.length === 1);
        expect(last.session.getSnapshot().waiting[0]!.kind).toBe('approval');
        await last.session.answer('a2', { action: 'accept' });
        await last.until((now) => now.status === 'idle');
        expect(given).toEqual(['left']);
        expect(s.read('a1')).toBe('left');
    });
});

it('a payment the person allowed, and the answer of the server lost: the model reads that it may have been made', async () => {
    const disk = new Disk(), s = server(step(['a2', 'pay']), says('paid, sir'));
    const { session, until } = await openPage(disk, [], { streamRunner: s.runner, tools: inThePage({}) });
    s.lose(2);
    void session.send('pay');
    await until((now) => now.waiting.length === 1);
    await session.answer('a2', { action: 'accept' });
    await until((now) => now.status === 'idle');
    expect(s.ran).toEqual(['a2']);
    await session.send('go on');
    expect(s.read('a2')).toBe(CUT_TOOL_TEXT);
});
