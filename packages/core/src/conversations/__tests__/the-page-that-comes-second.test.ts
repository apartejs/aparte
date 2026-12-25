// @vitest-environment jsdom
/**
 * Real chats of a page: a question another tab answered, a session beside a chat on one manager, and a
 * binding of the app's own that says what is kept.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createChatSession } from '../../session/create-chat-session.js';
import type { AparteToolCallSegment } from '../../types/segments.js';
import { AparteConversationController } from '../conversation-controller.js';
import { linkConversation } from '../link-conversation.js';
import { Disk, openPage, settle, type PageOptions } from './pages-on-one-disk.js';
import { configOf, says } from './saved-pages.js';
import { nameOf, reachable } from '../../__tests__/role-hooks.js';

const pages: { close(): void }[] = [];
afterEach(() => { for (const p of pages.splice(0)) p.close(); document.body.innerHTML = ''; vi.restoreAllMocks(); });

const ASK = [{ type: 'text', delta: 'I will pay. ' }, { type: 'tool_use', id: 'c1', name: 'pay', input: {} }], DONE = [{ type: 'text', delta: 'Paid.' }];
const statusOf = (disk: Disk, id: string): string | undefined =>
    (disk.read(id).tree?.messages.map((n) => n.message) ?? disk.read(id).messages).flatMap((m) => m.segments ?? []).filter((s): s is AparteToolCallSegment => s.type === 'tool_call')[0]?.status;
const approve = (el: Element): HTMLElement | undefined => reachable(el, 'button').find((b) => nameOf(b) === 'Approve');
/** A page whose model says `turns`, with a tool that needs a yes. */
async function payPage(disk: Disk, ran: string[], turns: unknown[][], more: Partial<PageOptions> = {}, ends = true) {
    const page = await openPage(disk, {
        ...more,
        configure: (config) => {
            config.registerTool({ name: 'pay', description: 'Pay', inputSchema: { type: 'object', properties: {} }, needsApproval: true }, async (call) => { ran.push(call.id); if (!ends) await new Promise(() => {}); return { toolCallId: call.id, content: 'paid' }; });
            config.setTransport({ chat: async () => new ReadableStream({ start(c) { for (const e of [...turns.shift() ?? [], { type: 'done' }]) c.enqueue(e); c.close(); } }) } as never);
        },
    });
    pages.push(page);
    return page;
}
/** The question is up in A; B answered it, and its reply ended. */
async function answeredInB() {
    const disk = new Disk(), ran: string[] = [];
    const a = await payPage(disk, ran, [ASK, [{ type: 'text', delta: 'ok' }]]);
    a.chat.type('pay');
    await vi.waitFor(() => expect(approve(a.chat.el)).toBeTruthy());
    await settle(20);
    const id = a.chat.controller.activeId!;
    const b = await payPage(disk, ran, [DONE]);
    await b.chat.open(id);
    await vi.waitFor(() => expect(approve(b.chat.el)).toBeTruthy());
    approve(b.chat.el)!.click();
    await vi.waitFor(() => expect(disk.kept(id)).toEqual(['pay', 'I will pay. Paid.']));
    return { disk, a, id, ran };
}

describe('a chat whose question another tab answered', () => {
    it('Stop there leaves the end the other tab wrote', async () => {
        const { disk, a, id, ran } = await answeredInB();
        window.dispatchEvent(new CustomEvent('aparte-abort', { detail: { targetId: a.chat.el.id } }));
        await vi.waitFor(() => expect(a.chat.shown()).toEqual(['pay', 'I will pay. Paid.']));
        expect([statusOf(disk, id), disk.kept(id), ran]).toEqual(['resolved', ['pay', 'I will pay. Paid.'], ['c1']]);
    });

    it('so does a message the app sends from there', async () => {
        const { disk, a, id } = await answeredInB();
        a.chat.fire('aparte-send', { content: 'never mind' });
        await vi.waitFor(() => expect(disk.kept(id)).toEqual(['pay', 'I will pay. Paid.', 'never mind', 'ok']));
        expect(statusOf(disk, id)).toBe('resolved');
    });
});

it('a resolver of the app’s own does not run again, on opening, a call that may have run', async () => {
    const disk = new Disk(), ran: string[] = [];
    const client = { approvalResolver: async () => ({ approved: true }) };
    const a = await payPage(disk, ran, [ASK], { client }, false);
    a.chat.type('pay');
    await vi.waitFor(() => expect(ran).toEqual(['c1']));
    await settle(20);
    const id = a.chat.controller.activeId!;
    a.close();
    const b = await payPage(disk, ran, [DONE], { client });
    await b.chat.open(id);
    await vi.waitFor(() => expect(approve(b.chat.el)).toBeTruthy());
    expect(ran).toEqual(['c1']);
    expect(b.chat.el.textContent).toContain('may have run already');
});

it('a session and a chat on one manager: each first message is in a conversation of its own', async () => {
    const disk = new Disk();
    disk.slow = 10;
    const page = await openPage(disk);
    pages.push(page);
    const session = createChatSession({ config: configOf([[says('to the session')]]) });
    linkConversation(session, page.manager);
    void session.send('from the session');
    await settle(5);
    page.chat.type('from the page');
    await vi.waitFor(() => expect(page.chat.replies).toHaveLength(1));
    page.chat.replies[0]!.say('to the page');
    page.chat.replies[0]!.end();
    await vi.waitFor(() => expect([...disk.rows.keys()].map((id) => disk.kept(id)).sort()).toEqual([['from the page', 'to the page'], ['from the session', 'to the session']]));
});

it('an app that hands over something else than what is drawn: that is what is kept', async () => {
    const disk = new Disk();
    const page = await openPage(disk);
    pages.push(page);
    page.chat.controller.unbind();
    const { viewport } = page.chat;
    const masked = <T,>(value: T): T => JSON.parse(JSON.stringify(value).replaceAll('4242', '****')) as T;
    const controller = new AparteConversationController({
        hostId: page.chat.el.id, host: page.chat.el,
        getMessages: () => masked(viewport.getMessages()), setMessages: (m) => viewport.setMessages(m), appendMessage: (m) => viewport.appendMessage(m),
        clearMessages: (o) => viewport.clearAll(o), exportTree: () => masked(viewport.exportTree()), importTree: (t) => viewport.importTree(t),
    }, { manager: page.manager });
    controller.bind();
    page.chat.type('hello');
    await vi.waitFor(() => expect(page.chat.replies).toHaveLength(1));
    page.chat.replies[0]!.say('your card 4242 is ok');
    page.chat.replies[0]!.end();
    await vi.waitFor(() => expect([...disk.rows.keys()].map((id) => disk.kept(id))).toEqual([['hello', 'your card **** is ok']]));
    controller.unbind();
});
