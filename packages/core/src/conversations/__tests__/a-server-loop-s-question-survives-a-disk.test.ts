// @vitest-environment jsdom
/**
 * A loop on a server pauses on an approval, over a store.
 *
 * The real handler, runner, client, panel, manager and controller; only the network is a function
 * call. What a paused reply is saved as is what the answer goes back with: the server's ticket. Each
 * piece had its tests, and nothing in core ran them together with a disk: a save that closed the
 * paused call, or an answer that never reached the server, showed in the browser suites alone.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { webcrypto } from 'node:crypto';
import { createAgentStreamRunner } from '../../client/agent-runner.js';
import { createAparteAgentHandler } from '../../transport/agent-handler.js';
import type { AparteAIProvider } from '../../types/model-provider.js';
import type { AparteToolCallSegment } from '../../types/index.js';
import { Disk, conversation, openPage, reopened } from './pages-on-one-disk.js';

afterEach(() => { document.body.innerHTML = ''; vi.restoreAllMocks(); });

/** A server whose model answers each call with the next script; `ran`: what its tool did, `asked`: what its model read. */
function server(...scripts: object[][]) {
    const ran: string[] = [], asked: { role: string; content: unknown }[][] = [], tickets: unknown[] = [];
    const provider = {
        id: 'p', name: 'P',
        chat: async (request: { messages: { role: string; content: unknown }[] }) => {
            asked.push(structuredClone(request.messages));
            const events = scripts.shift() ?? [{ type: 'text', delta: 'end' }];
            return new ReadableStream({ start(c) { for (const e of [...events, { type: 'done' }]) c.enqueue(e); c.close(); } });
        },
    } as unknown as AparteAIProvider;
    const handler = createAparteAgentHandler({
        providers: { p: provider }, authorize: () => true,
        secret: 'a-secret-that-is-at-least-32-characters',
        crypto: webcrypto.subtle as unknown as SubtleCrypto,
        tools: [{
            tool: { name: 'delete_file', description: 'Delete a file.', inputSchema: { type: 'object' }, needsApproval: true },
            handler: async (call) => { ran.push(String(call.input['path'])); return { toolCallId: call.id, content: 'deleted' }; },
        }],
    });
    const fetch = (async (url: string, init: RequestInit) => {
        const { resume } = JSON.parse(String(init.body)) as { resume?: { ticket?: unknown } };
        if (resume) tickets.push(resume.ticket);
        return handler(new Request(`http://server${url}`, { method: init.method, headers: init.headers, body: init.body }));
    }) as unknown as typeof globalThis.fetch;
    return { ran, asked, tickets, client: { streamRunner: createAgentStreamRunner({ endpoint: '/api/agent', fetch }) } };
}
const deleting = [{ type: 'text', delta: 'Deleting it.' }, { type: 'tool_use', id: 'c1', name: 'delete_file', input: { path: 'a' } }];
const said = (delta: string) => [{ type: 'text', delta }];

const callOf = (disk: Disk) => disk.read('X').messages.flatMap((m) => m.segments ?? []).find((s) => s.type === 'tool_call') as AparteToolCallSegment | undefined;
type Page = Awaited<ReturnType<typeof openPage>>;
const panel = (page: Page) => page.chat.el.querySelector<HTMLElement>('[data-aparte-panel]');
async function choose(page: Page, label: string): Promise<void> {
    await vi.waitFor(() => expect(panel(page)).not.toBeNull());
    [...panel(page)!.querySelectorAll<HTMLElement>('button, [role=radio]')].find((b) => b.textContent!.trim().startsWith(label))!.click();
}
/** The question is on screen, and the disk has the paused call with the server's ticket. */
async function paused(disk: Disk, page: Page): Promise<void> {
    await vi.waitFor(() => expect(panel(page)).not.toBeNull());
    await vi.waitFor(() => expect(callOf(disk)).toMatchObject({ status: 'awaiting-approval', deferred: { ticket: expect.any(String) } }));
}

describe.each([['a store that reads and writes in one step', true], ['a store that only saves', false]])('a server loop over %s', (_label, update) => {
    it('allowed in the page: the ticket goes back once, the server runs its tool, the end is saved', async () => {
        const disk = new Disk(conversation('X')), { ran, tickets, client } = server(deleting, said('Gone.'));
        const page = await openPage(disk, { update, client });
        await page.chat.open('X');
        page.chat.type('delete a');
        await paused(disk, page);
        const { ticket } = callOf(disk)!.deferred as { ticket: string };
        await choose(page, 'Approve');
        await vi.waitFor(() => expect(disk.kept('X').at(-1)).toContain('Gone.'));
        expect(ran).toEqual(['a']);
        expect(tickets).toEqual([ticket]);
        expect(callOf(disk)).toMatchObject({ status: 'resolved' });
        expect(callOf(disk)!.deferred).toBeUndefined();
        page.close();
    });

    it('the tab closed on the question: opened again, it is asked again, and the same ticket goes back', async () => {
        const disk = new Disk(conversation('X')), { ran, tickets, client } = server(deleting, said('Gone.'));
        const first = await openPage(disk, { update, client });
        await first.chat.open('X');
        first.chat.type('delete a');
        await paused(disk, first);
        const { ticket } = callOf(disk)!.deferred as { ticket: string };
        first.close();

        const second = await openPage(disk, { update, client });
        await second.chat.open('X');
        await choose(second, 'Approve');
        await vi.waitFor(() => expect(disk.kept('X').at(-1)).toContain('Gone.'));
        expect(tickets).toEqual([ticket]);
        expect(ran).toEqual(['a']);
        second.close();
        expect((await reopened(disk, 'X')).at(-1)).toContain('Gone.');
    });

    it('refused after a reload: the tool never runs, and the conversation goes on', async () => {
        const disk = new Disk(conversation('X')), { ran, asked, client } = server(deleting, said('Left alone.'), said('Hello again.'));
        const first = await openPage(disk, { update, client });
        await first.chat.open('X');
        first.chat.type('delete a');
        await paused(disk, first);
        first.close();
        const second = await openPage(disk, { update, client });
        await second.chat.open('X');
        await choose(second, 'Reject');
        await vi.waitFor(() => expect(disk.kept('X').at(-1)).toContain('Left alone.'));
        expect(ran).toEqual([]);
        second.chat.type('hello');
        await vi.waitFor(() => expect(disk.kept('X').at(-1)).toBe('Hello again.'));
        expect(asked.at(-1)!.filter((m) => m.role === 'tool')).toHaveLength(1);
        second.close();
    });
});

/** A tool that runs in the page, asked for by the server's loop: `ran` holds what it was given. */
describe('a tool of the page over a disk, opened again under a rule that allows everything', () => {
    /** `ungated`: the rule says so of this tool, which is itself a question to the person. */
    async function left(rule: 'ask' | 'allow', ungated = false) {
        const disk = new Disk(conversation('X')), ran: string[] = [];
        const { client } = server([{ type: 'text', delta: 'One moment.' }, { type: 'tool_use', id: 'c1', name: 'write_note', input: { path: 'a' } }], said('Done.'));
        const open = async (verdict: 'ask' | 'allow') => {
            const page = await openPage(disk, { client, configure: (config) => {
                config.registerTool({ name: 'write_note', description: 'Write.', inputSchema: { type: 'object' } }, async (call, signal) => {
                    ran.push(String(call.input['path']));
                    // The first page closes while it is at it.
                    if (rule === 'allow' && ran.length === 1) await new Promise((_, no) => { signal!.addEventListener('abort', no); });
                    return { toolCallId: call.id, content: 'written' };
                });
                config.setApprovalPolicy(() => ({ verdict, ...(ungated ? { ungated: true as const } : {}) }));
            } });
            await page.chat.open('X');
            return page;
        };
        const first = await open(rule);
        first.chat.type('go');
        if (rule === 'ask') await vi.waitFor(() => expect(panel(first)).not.toBeNull());
        else await vi.waitFor(() => expect(ran).toEqual(['a']));
        await vi.waitFor(() => expect(callOf(disk)?.deferred).toBeDefined());
        first.close();
        return { disk, ran, open };
    }

    it.each([['one the person was being asked about', 'ask'], ['one cut while it ran, which the rule had allowed', 'allow']] as const)('%s is put to them', async (_what, rule) => {
        const { disk, ran, open } = await left(rule);
        const before = ran.length, second = await open('allow');
        await vi.waitFor(() => expect(panel(second)).not.toBeNull());
        expect(ran).toHaveLength(before);
        await choose(second, 'Approve');
        await vi.waitFor(() => expect(disk.kept('X').at(-1)).toContain('Done.'));
        expect(ran).toHaveLength(before + 1);
        second.close();
    });

    it('one that is itself a question goes on, with no other before it', async () => {
        const { disk, ran, open } = await left('allow', true);
        const second = await open('allow');
        await vi.waitFor(() => expect(disk.kept('X').at(-1)).toContain('Done.'));
        expect(ran).toEqual(['a', 'a']);
        second.close();
    });
});
