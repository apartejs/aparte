// @vitest-environment jsdom
/**
 * A chat left while something else is under way: a config that waits, a first message still creating its
 * conversation, a question, a tool at work, another chat in the same conversation. Nothing is lost, and
 * nothing is written, asked or resumed in the wrong place.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AparteChatHost, AparteClient, AparteConfig, AparteConversationManager, attachConfig, requestUserInput } from '../../../index.js';
import type { AparteChatViewport } from '../../../components/viewport/aparte-chat-viewport.js';
import type { AparteMessage } from '../../../types/models.js';
import { configFor, said, type Reply } from '../../../client/__tests__/chat-page.js';
import { Disk, settle } from '../saved-pages.js';
import { closePages, page, tick, until } from './bench.js';
import { choose, itemsOf, openMenu } from '../../../__tests__/role-hooks.js';

const undo: (() => void)[] = [];
afterEach(() => { for (const u of undo.splice(0).reverse()) u(); closePages(); vi.restoreAllMocks(); });
type Page = Awaited<ReturnType<typeof page>>;
/** A page with a conversation answered and closed, on a new chat. */
async function answered(p: Page): Promise<string> {
    p.send('zero');
    await until(() => expect(p.replies).toHaveLength(1));
    await p.replies[0]!.text('a0');
    await p.replies[0]!.end();
    await tick(20);
    const id = p.controller.activeId!;
    await p.open(null);
    return id;
}
const pay = (run: (call: { id: string }, signal: AbortSignal) => Promise<unknown> = async () => undefined, needsApproval = true) => (config: AparteConfig): void =>
    config.registerTool({ name: 'pay', description: 'Pay', inputSchema: { type: 'object', properties: {} }, needsApproval }, async (call, signal) => {
        await run(call, signal);
        return { toolCallId: call.id, content: 'paid' };
    });
/** A server's loop that pauses on its first run, and ends when it is resumed. */
const pausing = (reason: 'approval' | 'external', runs: string[], who = '') => async (o: any): Promise<void> => {
    runs.push(who + (o.deferral ? 'resume' : 'run'));
    o.emitter({ type: 'run-start' });
    if (!o.deferral) {
        o.emitter({ type: 'tool-start', toolCallId: 'c1', name: 'pay', input: {} });
        if (reason === 'approval') o.emitter({ type: 'tool-awaiting-approval', toolCallId: 'c1', name: 'pay', input: {} });
        o.emitter({ type: 'run-suspended', pending: [{ toolCallId: 'c1', name: 'pay', input: {}, reason }], ticket: 'T' });
        return;
    }
    for (const event of [{ type: 'tool-resolved', toolCallId: 'c1', result: 'ok' }, { type: 'turn-start' }, { type: 'text-delta', delta: 'Done.' }, { type: 'text-flush' }, { type: 'run-done' }]) o.emitter(event);
};

it('a config given during the reply never empties the conversation that is left', async () => {
    const requests: never[] = [], replies: Reply[] = [];
    const config = configFor(requests, replies), disk = new Disk();
    const manager = new AparteConversationManager(disk.adapter() as never);
    await manager.init();
    config.setConversationManager(manager);
    const client = new AparteClient({ config });
    client.start();
    undo.push(() => client.stop());
    const el = document.createElement('div');
    el.setAttribute('data-aparte-chat', '');
    const viewport = document.createElement('aparte-chat-viewport') as AparteChatViewport;
    (el as unknown as { viewport: unknown }).viewport = viewport;
    el.append(viewport);
    document.body.append(el);
    let list: AparteMessage[] = [];
    const host = new AparteChatHost({
        hostId: 'w', host: el, viewport, setMessages: (next: AparteMessage[]) => { list = next; }, getMessages: () => list, afterRender: (run: () => void) => { queueMicrotask(run); },
    } as never, { config });
    undo.push(host.bind());
    const send = async (content: string): Promise<Reply> => {
        const before = replies.length;
        el.dispatchEvent(new CustomEvent('aparte-send', { bubbles: true, detail: { content, targetId: 'w' } }));
        await vi.waitFor(() => expect(replies).toHaveLength(before + 1));
        await settle();
        return replies.at(-1)!;
    };
    const first = await send('zero');
    first.say('a0');
    first.end();
    await settle(30);
    const chats = host.conversationController!, zero = chats.activeId!;
    await chats.setConversationId(null);
    const reply = await send('one');
    reply.say('half');
    await settle();
    const one = chats.activeId!;
    // Another manager, on the same store, given mid-reply: it waits for the end of the turn.
    const next = configFor(requests, replies), other = new AparteConversationManager(disk.adapter() as never);
    await other.init();
    next.setConversationManager(other);
    host.setConfig(next);
    await chats.setConversationId(zero);
    await settle(20);
    expect(said(list)).toEqual(['zero', 'a0']);
    reply.say(' and the rest');
    reply.end();
    await settle(40);
    expect(disk.said(one)).toEqual(['one', 'half and the rest']);
    expect(disk.said(zero)).toEqual(['zero', 'a0']);
});

describe('a chat unmounted, or a conversation archived, with something open out of sight', () => {
    const row = (p: Page, id: string) => p.disk.get(id).messages.at(-1).segments[0];

    it.each(['unmounted', 'archived'] as const)('%s: the question is asked again on the next page', async (how) => {
        const p = await page({ tools: pay() });
        p.send('buy');
        await until(() => expect(p.replies).toHaveLength(1));
        const id = p.controller.activeId ?? p.controller.pendingId!;
        await p.replies[0]!.call('c1', 'pay');
        void p.replies[0]!.end();
        await until(() => expect(p.panel()).toContain('pay'));
        await p.open(null);
        if (how === 'unmounted') p.unbind();
        else await p.manager.archive(id);
        await tick(50);
        expect(row(p, id).status).toBe('awaiting-approval');
        const { disk } = p;
        if (how === 'archived') return;
        closePages();
        const next = await page({ tools: pay(), disk });
        await next.open(id);
        await until(() => expect(next.panel()).toContain('pay'));
    });

    it('unmounted while an allowed tool runs: the next page says that it may have run', async () => {
        let free!: () => void;
        const p = await page({ tools: pay(() => new Promise<void>((done) => { free = done; })) });
        p.send('buy');
        await until(() => expect(p.replies).toHaveLength(1));
        await p.replies[0]!.call('c1', 'pay');
        void p.replies[0]!.end();
        await until(() => expect(p.panel()).toContain('pay'));
        const id = p.controller.activeId!;
        p.press('Approve');
        await tick(30);
        await p.open(null);
        p.unbind();
        await tick(50);
        free();
        expect(row(p, id)).toMatchObject({ approved: true, abortCause: 'page' });
    });

    it('unmounted on a server’s pause: its ticket is still there', async () => {
        const p = await page({ client: { streamRunner: pausing('approval', []) } });
        p.send('buy');
        await until(() => expect(p.panel()).toContain('pay'));
        const id = p.controller.activeId!;
        await p.open(null);
        p.unbind();
        await tick(50);
        expect(row(p, id)).toMatchObject({ status: 'awaiting-approval', deferred: { ticket: 'T' } });
    });
});

describe('a tool begun on screen, and the person gone to another conversation', () => {
    it('writes in the conversation it runs for', async () => {
        let go!: () => void;
        const gate = new Promise<void>((done) => { go = done; });
        const p = await page({ tools: (c) => c.registerTool({ name: 'note', description: 'Note', inputSchema: { type: 'object', properties: {} } }, async (call, _signal, context) => {
            await gate;
            (context!.target as unknown as AparteChatViewport).appendMessage({ id: 'n', role: 'assistant', content: 'a note', timestamp: 1, status: 'completed' });
            return { toolCallId: call.id, content: 'ok' };
        }) });
        const zero = await answered(p);
        p.send('one');
        await until(() => expect(p.replies).toHaveLength(2));
        const id = p.controller.activeId ?? p.controller.pendingId!;
        await p.replies[1]!.call('c1', 'note');
        void p.replies[1]!.end();
        await tick(20);
        await p.open(zero);
        go();
        await until(() => expect(p.replies).toHaveLength(3));
        await p.replies[2]!.end();
        await until(() => expect(p.saved(id).join()).toContain('a note'));
        expect(p.seen()).toEqual(['u:zero', 'a:a0']);
        expect(p.saved(zero)).toEqual(['u:zero', 'a:a0']);
    });

    it('asks there, even when it names the chat and no signal', async () => {
        let go!: () => void;
        const gate = new Promise<void>((done) => { go = done; });
        const p = await page({ tools: (c) => c.registerTool({ name: 'ask', description: 'Ask', inputSchema: { type: 'object', properties: {} } }, async (call, _signal, context) => {
            await gate;
            const answer = await requestUserInput({ message: 'Which colour?', schema: { type: 'string' }, target: context!.target } as never);
            return { toolCallId: call.id, content: answer.action };
        }) });
        p.send('one');
        await until(() => expect(p.replies).toHaveLength(1));
        const id = p.controller.activeId ?? p.controller.pendingId!;
        await p.replies[0]!.call('c1', 'ask');
        void p.replies[0]!.end();
        await tick(20);
        await p.open(null);
        go();
        await until(() => expect(p.status(id)).toBe('waiting'));
        expect(p.panel()).toBe('');
        await p.open(id);
        await until(() => expect(p.panel()).toContain('Which colour?'));
    });
});

it.each([['approval', 0], ['external', 1]] as const)('a server’s pause (%s) held by one client is not resumed by the client of the chat that opens it', async (reason, tools) => {
    const runs: string[] = [], ran: string[] = [], free: (() => void)[] = [];
    const tool = pay(async (call) => { ran.push(call.id); await new Promise<void>((done) => { free.push(done); }); }, false);
    const p = await page({ client: { streamRunner: pausing(reason, runs, 'a:') }, tools: tool });
    p.send('buy');
    await until(() => expect(runs).toHaveLength(1));
    await tick(20);
    const id = p.controller.activeId!;
    await p.open(null);
    const b = await p.chat('b');
    undo.push(b.unbind);
    const own = new AparteConfig();
    own.setConversationManager(p.manager);
    own.setModelConfig({ defaultProvider: 'p', defaultModel: 'm' });
    tool(own);
    attachConfig(b.el, own);
    const second = new AparteClient({ config: own, streamRunner: pausing(reason, runs, 'b:') } as never);
    second.start();
    undo.push(() => second.stop());
    await b.open(id);
    await tick(30);
    if (reason === 'approval') b.press('Approve');
    for (const done of free) done();
    await until(() => expect(b.seen().at(-1)).toContain('Done.'));
    await tick(20);
    expect(runs).toEqual(['a:run', 'a:resume']);
    expect(ran).toHaveLength(tools);
});

describe('a first message whose conversation is still being created', () => {
    /** The store's writes wait until the function returned is called: a busy machine finds one that takes 80 ms already over. */
    const holdWrites = (p: Awaited<ReturnType<typeof page>>): (() => void) => {
        const { adapter } = p.manager;
        const save = adapter.save.bind(adapter);
        let landed!: () => void;
        const held = new Promise<void>((resolve) => { landed = resolve; });
        adapter.save = async (c) => { await held; return save(c); };
        return landed;
    };

    it.each(['another conversation', 'a new chat'] as const)('left, opened again, and left for %s: it is kept, with its reply', async (where) => {
        const p = await page();
        const zero = await answered(p);
        const landed = holdWrites(p);
        p.send('one');
        await until(() => expect(p.replies).toHaveLength(2));
        const id = p.controller.pendingId!;
        await p.replies[1]!.text('begun');
        await p.open(where === 'a new chat' ? null : zero);
        await p.open(id);
        expect(p.seen()).toEqual(['u:one', 'a:begun~']);
        await p.open(where === 'a new chat' ? null : zero);
        expect(p.seen()).toEqual(where === 'a new chat' ? [] : ['u:zero', 'a:a0']);
        landed();
        await tick(150);
        expect(p.replies[1]!.cut).toBe(false);
        await p.replies[1]!.text(', ended');
        await p.replies[1]!.end();
        await until(() => expect(p.saved(id)).toEqual(['u:one', 'a:begun, ended']));
        expect(p.saved(zero)).toEqual(['u:zero', 'a:a0']);
        await p.open(id);
        expect(p.seen()).toEqual(['u:one', 'a:begun, ended']);
    });

    it('opened by another chat meanwhile: that chat has it, and the first keeps what it shows', async () => {
        const p = await page();
        const landed = holdWrites(p);
        p.send('one');
        await until(() => expect(p.replies).toHaveLength(1));
        const id = p.controller.pendingId!;
        await p.open(null);
        const b = await p.chat('b');
        undo.push(b.unbind);
        await b.open(id);
        landed();
        await tick(150);
        expect([p.controller.activeId, b.controller.activeId]).toEqual([null, id]);
        await p.replies[0]!.text('whole');
        await p.replies[0]!.end();
        await until(() => expect(p.saved(id)).toEqual(['u:one', 'a:whole']));
        expect(b.seen()).toEqual(['u:one', 'a:whole']);
    });

    it('a second one sent at once is in the same conversation, whatever is opened then', async () => {
        const p = await page();
        const zero = await answered(p);
        const landed = holdWrites(p);
        p.send('one');
        p.send('two');
        await tick(20);
        await p.open(zero);
        landed();
        await tick(200);
        expect(p.saved(zero)).toEqual(['u:zero', 'a:a0']);
        expect(p.manager.conversations.find((c) => c.id !== zero)!.messages.filter((m) => m.role === 'user').map((m) => m.content)).toEqual(['one', 'two']);
    });
});

it('two chats answering in one conversation, both left: each reply is written to its end, and the last one is found', async () => {
    const p = await page();
    const id = await answered(p);
    const b = await p.chat('b');
    undo.push(b.unbind);
    await p.open(id);
    await b.open(id);
    p.send('from a');
    await until(() => expect(p.replies).toHaveLength(2));
    b.send('from b');
    await until(() => expect(p.replies).toHaveLength(3));
    await p.replies[1]!.text('A');
    await p.replies[2]!.text('B');
    await p.open(null);
    await b.open(null);
    await p.replies[1]!.end();
    await tick(30);
    expect(p.status(id)).toBe('running');
    await p.open(id);
    expect(p.stopShown()).toBe(true);
    await p.replies[2]!.text(' whole');
    await p.replies[2]!.end();
    await until(() => expect(p.saved(id).join()).toContain('a:B whole'));
    expect(p.saved(id).join()).toContain('a:A');
});

describe('Stop, from the row of a conversation', () => {
    const menuOf = async (p: Page, id: string) => {
        const list = document.createElement('aparte-conversation-list') as HTMLElement & { conversations: unknown };
        document.body.append(list);
        list.conversations = p.manager.conversations;
        await tick();
        return openMenu(list.querySelector(`[data-conv-id="${id}"]`)!);
    };

    it('is not offered on one that only waits for the person', async () => {
        const p = await page({ client: { streamRunner: pausing('approval', []) }, manager: { backgroundReplies: false } });
        p.send('buy');
        await until(() => expect(p.panel()).toContain('pay'));
        const id = p.controller.activeId!;
        await p.open(null);
        expect(p.status(id)).toBe('waiting');
        expect(itemsOf(await menuOf(p, id)).map((el) => el.textContent)).not.toContain('Stop');
    });

    it('leaves alone an app’s own loop, whose listener knows chats and no conversation', async () => {
        const p = await page();
        p.send('one');
        await until(() => expect(p.replies).toHaveLength(1));
        const id = p.controller.activeId ?? p.controller.pendingId!;
        await p.open(null);
        // As the guide on a loop of your own writes it.
        let stopped = false;
        const own = (event: Event): void => {
            const { detail } = event as CustomEvent<{ targetId?: string } | null>;
            if (!detail?.targetId || detail.targetId === p.el.id) stopped = true;
        };
        window.addEventListener('aparte-abort', own);
        undo.push(() => window.removeEventListener('aparte-abort', own));
        choose(await menuOf(p, id), 'Stop');
        await until(() => expect(p.replies[0]!.cut).toBe(true));
        expect(stopped).toBe(false);
    });
});
