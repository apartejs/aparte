// @vitest-environment node
/**
 * A tab dies while a tool the person allowed is at work, and another tab shows the conversation: it was opened
 * before, or so soon after that the browser had not let go of what the dead one held. It asked for the call once,
 * was told that somebody had it, and never looked again: the reply stood there with nothing to answer.
 */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { webcrypto } from 'node:crypto';
import { createAgentStreamRunner } from '../../client/agent-runner.js';
import type { AparteLogicConfig } from '../../config/logic-config.js';
import { createAparteAgentHandler } from '../../transport/agent-handler.js';
import type { AparteAIProvider } from '../../types/model-provider.js';
import type { AparteToolCallSegment } from '../../types/segments.js';
import { Disk, openPage, payment, says, settle, tool, words } from './saved-pages.js';

beforeEach(() => { vi.spyOn(console, 'warn').mockImplementation(() => {}); });
afterEach(() => { vi.restoreAllMocks(); });

/** A first tab with a payment at work, and a second one on the same conversation, which asks nothing meanwhile. */
async function atWork() {
    const disk = new Disk();
    let end!: () => void;
    const paid = new Promise<void>((resolve) => { end = resolve; });
    const tools = (config: AparteLogicConfig, page: { ran: string[] }): void => {
        config.registerTool({ ...payment }, async (call) => { page.ran.push(call.id); await paid; return { toolCallId: call.id, content: 'paid' }; });
    };
    const first = await openPage(disk, [[tool('c1')], [says('Done.')]], { tools });
    void first.session.send('pay');
    await first.until((now) => now.waiting.length === 1);
    await first.session.answer(first.session.getSnapshot().waiting[0]!.id, { action: 'accept' });
    await settle(30);
    const id = first.session.getSnapshot().conversationId!;
    const second = await openPage(disk, [[says('Asked again.')]], { link: { id } });
    await second.link.ready;
    await settle(30);
    expect(first.ran).toEqual(['c1']);
    expect(second.session.getSnapshot().waiting, 'the first tab is at it').toEqual([]);
    return { disk, first, second, id, end };
}
const call = (page: { session: { getMessages(): readonly { segments?: readonly unknown[] }[] } }): AparteToolCallSegment | undefined =>
    page.session.getMessages().flatMap((m) => m.segments ?? []).find((s) => (s as AparteToolCallSegment).toolCall?.id === 'c1') as AparteToolCallSegment | undefined;

it('is asked about in the tab that stayed, which says that it may have run', async () => {
    const { first, second } = await atWork();
    first.close();
    await second.until((now) => now.waiting.length === 1);
    expect(second.session.getSnapshot().waiting[0]).toMatchObject({ kind: 'approval', mayHaveRun: true });
    expect(second.ran, 'nothing runs by itself').toEqual([]);
});

it('is asked about nowhere when the first tab saw it end: the other one reads how', async () => {
    const { second, first, end } = await atWork();
    end();
    await first.until((now) => now.status === 'idle');
    await first.link.save();
    await settle(50);
    expect(second.session.getSnapshot().waiting).toEqual([]);
    expect(call(second)?.status).toBe('resolved');
    expect(second.ran).toEqual([]);
});

it('is asked about in no tab that shows something else by then', async () => {
    const { first, second } = await atWork();
    second.link.dispose();
    second.session.setMessages([]);
    await settle(20);
    first.close();
    await settle(80);
    expect(second.session.getSnapshot().waiting).toEqual([]);
    expect(second.session.getMessages()).toEqual([]);
});

it('goes on in the tab that stayed when an agent on a server had asked for the tool, which is told that it may have run', async () => {
    const scripts = [[{ type: 'tool_use', id: 'c1', name: 'print', input: {} }], [{ type: 'text', delta: 'Thanks.' }]];
    const provider = {
        id: 'p', getMetadata: () => ({ id: 'p', name: 'P' }), getModels: () => [],
        chat: async () => { const events = scripts.shift() ?? []; return new ReadableStream({ start(c) { for (const e of [...events, { type: 'done' }]) c.enqueue(e); c.close(); } }); },
    } as unknown as AparteAIProvider;
    const handler = createAparteAgentHandler({ providers: { p: provider }, authorize: () => true, secret: 'a-secret-that-is-at-least-32-characters', crypto: webcrypto.subtle as unknown as SubtleCrypto, clientTools: ['print'], tools: [] });
    const fetch = (async (url: string, init: RequestInit) => handler(new Request(`http://server${url}`, { method: init.method!, headers: init.headers!, body: init.body! }))) as unknown as typeof globalThis.fetch;
    const printer = (works: () => Promise<unknown>) => ({
        streamRunner: createAgentStreamRunner({ endpoint: '/api/agent', fetch }),
        tools: (config: AparteLogicConfig, page: { ran: string[] }): void => {
            config.registerTool({ name: 'print', description: 'Print', inputSchema: { type: 'object', properties: {} } }, async (call) => { page.ran.push(call.id); await works(); return { toolCallId: call.id, content: 'printed' }; });
        },
    });
    const disk = new Disk();
    const first = await openPage(disk, [], printer(() => new Promise(() => {})));
    void first.session.send('print it');
    await vi.waitFor(() => expect(first.ran).toEqual(['c1']));
    await settle(40);
    const id = first.session.getSnapshot().conversationId!;
    const second = await openPage(disk, [], { ...printer(async () => {}), link: { id } });
    await second.link.ready;
    await settle(60);
    expect(second.session.getSnapshot(), 'the first tab is at it').toMatchObject({ waiting: [], status: 'idle' });
    first.close();
    await vi.waitFor(() => expect(words(second.session.getMessages()[1] as never)).toBe('Thanks.'));
    expect(call(second)).toMatchObject({ status: 'failed', result: expect.stringContaining('it may have run') });
    expect(second.ran, 'nothing runs by itself').toEqual([]);
});
