// @vitest-environment node
/** What a tool writes while it runs is on its row, for the person. The model reads its result, or the end of it when it was cut. */
import { webcrypto } from 'node:crypto';
import { afterEach, expect, it, vi } from 'vitest';
import { createAgentStreamRunner } from '../../client/agent-runner.js';
import { AparteLogicConfig } from '../../config/logic-config.js';
import { Disk, openPage } from '../../conversations/__tests__/saved-pages.js';
import { createAparteAgentHandler } from '../../transport/agent-handler.js';
import type { AparteStreamEvent } from '../../types/chat.js';
import type { AparteMessage } from '../../types/models.js';
import type { AparteToolCallSegment } from '../../types/segments.js';
import type { AparteChatSession } from '../../types/session.js';
import type { AparteToolContext } from '../../types/tools.js';
import { chat, says, settle } from './a-chat-in-node.js';

afterEach(() => { vi.restoreAllMocks(); });
const use: AparteStreamEvent = { type: 'tool_use', id: 'c1', name: 'build', input: {} } as AparteStreamEvent;
const row = (session: AparteChatSession): AparteToolCallSegment => session.getMessages().at(-1)!.segments!.find((s) => s.type === 'tool_call') as AparteToolCallSegment;

/** A `build` tool that writes when the test says so. */
function builds(config: AparteLogicConfig) {
    const it = { write: (_text: string): void => { throw new Error('not running'); }, end: (_content: string): void => { /* not running */ } };
    config.registerTool({ name: 'build', description: 'Build', inputSchema: { type: 'object', properties: {} } }, (call, _signal, context?: AparteToolContext) => new Promise((resolve) => {
        it.write = (text) => context!.run!.output(text);
        it.end = (content) => resolve({ toolCallId: call.id, content });
    }));
    return it;
}

it('the row holds what was written so far, then the result in its place; the model reads the result', async () => {
    const config = new AparteLogicConfig();
    const build = builds(config);
    const { session, requests } = chat([[use], [says('Built.')]], {}, config);
    const turn = session.send('build');
    await settle(20);
    build.write('one\n');
    await settle(80);
    expect(row(session)).toMatchObject({ status: 'pending', result: 'one\n' });
    build.write('two\n');
    await settle(80);
    expect(row(session).result).toBe('one\ntwo\n');
    build.end('exit 0');
    await turn;
    expect(row(session)).toMatchObject({ status: 'resolved', result: 'exit 0' });
    expect(JSON.stringify(requests)).not.toContain('two');
});

it('stopped: the row keeps what it wrote, and the model reads the end of it', async () => {
    const config = new AparteLogicConfig();
    const build = builds(config);
    const { session, requests } = chat([[use], [says('ok')]], {}, config);
    const turn = session.send('build');
    await settle(20);
    build.write(`${'x'.repeat(3000)}\nlinking`);
    session.stop();
    await turn;
    expect(row(session).status).toBe('aborted');
    expect(row(session).result).toContain('linking');
    await session.send('and?');
    const read = String(requests[1]!.messages.find((m) => m.role === 'tool')!.content);
    expect(read).toMatch(/may have changed something\. It had written:\n[^]*linking$/);
    expect(read.length).toBeLessThan(2200);
});

it('the page reloads while it writes: it may have run, and the model reads the end of what it wrote', async () => {
    const disk = new Disk();
    let build!: ReturnType<typeof builds>;
    const one = await openPage(disk, [[use]], { tools: (config) => { build = builds(config); } });
    void one.session.send('build');
    await settle(20);
    build.write('half of it');
    await settle(80);
    await one.link.save();
    one.close();
    const two = await openPage(disk, [[says('ok')]], { link: { id: one.session.getSnapshot().conversationId! } });
    await settle(20);
    expect(row(two.session)).toMatchObject({ status: 'aborted', abortCause: 'page', result: 'half of it' });
    await two.session.send('and?');
    const read = String(two.requests[0]!.messages.find((m) => m.role === 'tool')!.content);
    expect(read).toBe('The page closed while this tool call was running; it may have run. It had written:\nhalf of it');
});

it('an app that keeps the messages itself, and gives them back: what was written is not read as the result', async () => {
    const config = new AparteLogicConfig();
    const build = builds(config);
    const one = chat([[use]], {}, config);
    void one.session.send('build');
    await settle(20);
    build.write(`${'😀'.repeat(1500)}x`);
    await settle(80);
    const kept = (JSON.parse(JSON.stringify(one.session.getMessages())) as AparteMessage[]).map((m) => ({ ...m, status: 'completed' as const }));
    one.session.stop();
    const two = chat([[says('ok')]]);
    two.session.setMessages(kept);
    await two.session.send('and?');
    const read = String(two.requests[0]!.messages.find((m) => m.role === 'tool')!.content);
    expect(read).toMatch(/^The tool call was stopped while it was running; it may have changed something\. It had written:/);
    // Never opening on half a character.
    expect(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/.test(read)).toBe(false);
});

it('a tool of the server: across the network, a line at a time; a page that does not know the event draws nothing of it', async () => {
    let write!: (text: string) => void, end!: () => void;
    const handle = createAparteAgentHandler({
        providers: { p: { id: 'p', chat: async () => '' } as never }, crypto: webcrypto.subtle as never, authorize: () => true, secret: 'x'.repeat(32),
        tools: [{ tool: { name: 'build', description: 'b', inputSchema: { type: 'object' } }, handler: (call, _signal, context) => new Promise((resolve) => { write = (t) => context!.run!.output(t); end = () => resolve({ toolCallId: call.id, content: 'exit 0' }); }) }],
        transport: { chat: async (_p: unknown, request: { messages: { role: string }[] }) => new ReadableStream({ start(c) { for (const e of [request.messages.at(-1)!.role === 'tool' ? says('Built.') : use, { type: 'done' }]) c.enqueue(e); c.close(); } }) } as never,
    });
    const fetch = ((_url: string, init: RequestInit) => handle(new Request('http://x/api', { method: 'POST', headers: init.headers!, body: init.body as string }))) as never;
    const { session } = chat([], { streamRunner: createAgentStreamRunner({ endpoint: '/api', fetch }) as never });
    const turn = session.send('build');
    await settle(30);
    write('compiling');
    await settle(90);
    expect(row(session)).toMatchObject({ status: 'pending', result: 'compiling' });
    end();
    await turn;
    expect(row(session)).toMatchObject({ status: 'resolved', result: 'exit 0' });

    const older = chat([], { streamRunner: (async ({ emitter }: { emitter(e: object): void }) => { for (const e of [{ type: 'run-start' }, { type: 'an-event-of-tomorrow', delta: 'x' }, { type: 'text-delta', delta: 'Hi.' }, { type: 'text-flush' }, { type: 'run-done' }]) emitter(e); }) as never });
    await older.session.send('hi');
    expect(older.session.getMessages().at(-1)!.segments).toHaveLength(1);
});
