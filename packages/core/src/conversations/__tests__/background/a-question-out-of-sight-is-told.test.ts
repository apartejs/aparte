// @vitest-environment jsdom
/**
 * A reply goes on when the person opens another conversation, and may ask for an approval there. Nobody on the page
 * shows it: an app that gathers what waits (an inbox, a notification) is told of it, and may answer it.
 */
import { afterEach, expect, it, vi } from 'vitest';
import { requestUserInput } from '../../../index.js';
import type { AparteElicitationPending } from '../../../elicitation/types.js';
import { defineViews, type AparteViews } from '../../../components/views/aparte-views.js';
import { Disk, asked, conversation, openPage, settle } from '../pages-on-one-disk.js';

let page: Awaited<ReturnType<typeof openPage>>;
afterEach(() => { page.close(); document.body.innerHTML = ''; vi.restoreAllMocks(); });

const ran: string[] = [];
/** Two conversations; the reply of `a` asks for an approval once `ask` is called. */
async function world() {
    ran.length = 0;
    let ask!: () => void, turns = 0;
    page = await openPage(new Disk(conversation('a', asked('a0')), conversation('b', asked('b0'))), { configure: (config) => {
        config.registerTool({ name: 'run', description: 'd', inputSchema: { type: 'object' }, needsApproval: true } as never,
            (async (call: { id: string; input: { command: string } }) => { ran.push(call.input.command); return { toolCallId: call.id, content: 'ok' }; }) as never);
        config.setTransport({ chat: async () => new ReadableStream({ start(out) {
            if (turns++ > 0) { out.enqueue({ type: 'text', delta: 'Done.' }); out.enqueue({ type: 'done' }); out.close(); return; }
            ask = () => { out.enqueue({ type: 'tool_use', id: 'c1', name: 'run', input: { command: 'pnpm test' } }); out.enqueue({ type: 'done' }); out.close(); };
        } }) } as never);
    } });
    const inbox: AparteElicitationPending[] = [];
    page.chat.config.observeElicitations((pending) => {
        inbox.push(pending);
        void pending.settled.then(() => { inbox.splice(inbox.indexOf(pending), 1); });
    });
    await page.chat.open('a');
    page.chat.type('go');
    await settle(40);
    return { inbox, ask: async () => { ask(); await settle(40); } };
}
const panel = (): HTMLElement | null => page.chat.el.querySelector('.aparte-approval-panel');

it('asked after the person left: the app is told, with its conversation, and a yes from there runs the call', async () => {
    const w = await world();
    await page.chat.open('b');
    await settle(20);
    await w.ask();
    expect(panel()).toBeNull();
    expect(w.inbox).toHaveLength(1);
    expect(w.inbox[0]!.request).toMatchObject({ kind: 'approval', conversationId: 'a', details: expect.stringContaining('pnpm test') });
    w.inbox[0]!.respond({ action: 'accept', content: { option: 'allow' } });
    await settle(60);
    expect(ran).toEqual(['pnpm test']);
    expect(w.inbox).toEqual([]);
});

it('on screen, then left, then opened again: told each time, once, and the panel is back', async () => {
    const w = await world();
    await w.ask();
    expect([Boolean(panel()), w.inbox.length]).toEqual([true, 1]);
    await page.chat.open('b');
    await settle(40);
    expect([Boolean(panel()), w.inbox.length, w.inbox[0]!.request.conversationId]).toEqual([false, 1, 'a']);
    await page.chat.open('a');
    await settle(60);
    expect([Boolean(panel()), w.inbox.length]).toEqual([true, 1]);
    expect(ran).toEqual([]);
    panel()!.querySelector<HTMLElement>('.aparte-approval-option--affirm')!.click();
    await settle(60);
    expect(ran).toEqual(['pnpm test']);
    expect(w.inbox).toEqual([]);
});

it('a no from there is the person\'s, and nothing runs', async () => {
    const w = await world();
    await page.chat.open('b');
    await w.ask();
    w.inbox[0]!.respond({ action: 'decline' });
    await settle(60);
    expect(ran).toEqual([]);
    expect(w.inbox).toEqual([]);
});

it('a question a tool asks of itself is told too, and takes its answer from there', async () => {
    const got: unknown[] = [];
    let begin!: () => void;
    page = await openPage(new Disk(conversation('a', asked('a0')), conversation('b', asked('b0'))), { configure: (config) => {
        config.registerTool({ name: 'pick', description: 'd', inputSchema: { type: 'object' } } as never, (async (call: { id: string }, signal: AbortSignal, context: { target?: HTMLElement }) => {
            await new Promise<void>((go) => { begin = go; });
            const answer = await requestUserInput({ message: 'Which colour?', schema: { type: 'string' }, signal, ...(context.target ? { target: context.target } : {}) } as never);
            got.push(answer);
            return { toolCallId: call.id, content: 'ok' };
        }) as never);
        let turns = 0;
        config.setTransport({ chat: async () => new ReadableStream({ start(out) {
            out.enqueue(turns++ > 0 ? { type: 'text', delta: 'Done.' } : { type: 'tool_use', id: 'c1', name: 'pick', input: {} });
            out.enqueue({ type: 'done' });
            out.close();
        } }) } as never);
    } });
    const inbox: AparteElicitationPending[] = [];
    page.chat.config.observeElicitations((pending) => { inbox.push(pending); });
    await page.chat.open('a');
    page.chat.type('go');
    await settle(40);
    await page.chat.open('b');
    await settle(20);
    begin();
    await settle(40);
    expect(inbox.at(-1)!.request).toMatchObject({ message: 'Which colour?', conversationId: 'a' });
    inbox.at(-1)!.respond({ action: 'accept', content: 'blue' });
    await settle(40);
    expect(got).toEqual([{ action: 'accept', content: 'blue' }]);
});

it('the pane beside the chat says that somebody waits for the person in the conversation on screen only', async () => {
    const w = await world();
    defineViews();
    const pane = document.createElement('aparte-views') as AparteViews;
    pane.setAttribute('for', page.chat.el.id);
    document.body.append(pane);
    await settle(10);
    /** What its « Waiting for you » button goes by. */
    const waits = (): number => (pane as unknown as { _asking: number })._asking;
    await page.chat.open('b');
    await w.ask();
    expect([w.inbox.length, waits()]).toEqual([1, 0]);
    await page.chat.open('a');
    await settle(60);
    expect(waits()).toBe(1);
    await page.chat.open('b');
    await settle(40);
    expect(waits()).toBe(0);
});
