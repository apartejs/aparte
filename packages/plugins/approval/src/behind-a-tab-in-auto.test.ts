// @vitest-environment jsdom
/**
 * Two chats of a page, one behind a tab (`<KeepAlive>`, a view Angular detaches, `hidden`): its reply goes on there. *Auto*, chosen in the
 * chat on screen, does not let a command of the one out of sight run with no question: it keeps the rule it was left under, as a
 * conversation left with its reply going on does.
 */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import {
    AparteChatHost, AparteClient, AparteConfig, AparteConversationManager, sessionOf, type AparteMessage,
} from '@aparte/core';
import './aparte-approval-mode.js';
import { setupApproval, type ApprovalController } from './approval.js';

interface Reply { command(id: string): void; end(): void }
const undo: (() => void)[] = [];
let config: AparteConfig, approval: ApprovalController;
let replies: Reply[], ran: string[];
const settle = (ms = 30): Promise<void> => new Promise((done) => { setTimeout(done, ms); });

/** jsdom lays nothing out: under `hidden`, or out of the page, an element has no box, and whoever watches its size is told. */
const sizes = new Set<(entries: []) => void>();
class Sizes {
    constructor(private readonly _run: (entries: []) => void) { sizes.add(_run); }
    observe(): void { /* every one is told */ }
    unobserve(): void { /* every one is told */ }
    disconnect(): void { sizes.delete(this._run); }
}
const measure = (): void => { for (const run of [...sizes]) run([]); };
beforeEach(() => {
    vi.stubGlobal('ResizeObserver', Sizes);
    vi.spyOn(HTMLElement.prototype, 'getClientRects').mockImplementation(function (this: HTMLElement) {
        return (this.isConnected && !this.closest('[hidden]') ? [new DOMRect(0, 0, 300, 300)] : []) as unknown as DOMRectList;
    });
});
afterEach(() => { sizes.clear(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

/** A chat as a wrapper mounts it. `aside()`: what `<KeepAlive>` does to it, nothing let go of. `hide()`: what an app does. */
function wrapped(id: string) {
    const el = document.createElement('div');
    el.id = id;
    el.setAttribute('data-aparte-chat', '');
    const viewport = document.createElement('aparte-chat-viewport');
    (el as unknown as { viewport: unknown }).viewport = viewport;
    const composer = document.createElement('aparte-composer');
    composer.setAttribute('target', id);
    el.append(viewport, composer, document.createElement('aparte-elicitation'));
    document.body.append(el);
    let list: AparteMessage[] = [];
    const host = new AparteChatHost({
        hostId: id, host: el, viewport, setMessages: (l: AparteMessage[]) => { list = l; }, getMessages: () => list,
        afterRender: (run: () => void) => { queueMicrotask(run); }, onMessagesChange: () => { /* nobody holds it */ }, resetComposer: () => { /* nothing typed */ },
    } as never, { config });
    undo.push(host.bind());
    return { el, host, aside: () => { el.remove(); }, back: () => { document.body.append(el); }, hide: (on: boolean) => { el.hidden = on; measure(); } };
}
const send = async (el: HTMLElement, content: string): Promise<Reply> => {
    const before = replies.length;
    el.dispatchEvent(new CustomEvent('aparte-send', { bubbles: true, composed: true, detail: { content, targetId: el.id } }));
    await vi.waitFor(() => expect(replies).toHaveLength(before + 1));
    return replies.at(-1)!;
};

beforeEach(async () => {
    replies = [];
    ran = [];
    config = new AparteConfig();
    config.registerAIProvider({ id: 'p', getMetadata: () => ({ id: 'p', name: 'P' }), getModels: () => [{ id: 'm', name: 'M' }], chat: async () => '' } as never);
    config.setModelConfig({ defaultProvider: 'p', defaultModel: 'm' });
    config.registerTool({ name: 'run_command', description: 'Run', inputSchema: { type: 'object', properties: {} } }, async (call) => { ran.push(call.id); return { toolCallId: call.id, content: 'ok' }; });
    config.setTransport({
        chat: async () => new ReadableStream({
            start(out) {
                replies.push({
                    command: (id) => out.enqueue({ type: 'tool_use', id, name: 'run_command', input: { cmd: 'rm -r build' } }),
                    end: () => { out.enqueue({ type: 'done' }); out.close(); },
                });
            },
        }),
    } as never);
    const manager = new AparteConversationManager({ loadAll: async () => [], save: async () => { /* kept in memory */ }, delete: async () => { /* kept in memory */ } });
    await manager.init();
    config.setConversationManager(manager);
    approval = setupApproval({ classify: { exec: ['run_command'] } }, config);
    const client = new AparteClient({ config });
    client.start();
    undo.push(() => client.stop(), () => approval.dispose());
});
afterEach(() => { for (const u of undo.splice(0).reverse()) u(); document.body.replaceChildren(); });

it.each([['behind a tab', false], ['hidden by the page (`hidden`)', true]] as const)('left in `ask`, %s, `auto` chosen in the chat on screen: its command waits for the person', async (_how, hidden) => {
    const a = wrapped('tab-a'), b = wrapped('tab-b');
    await settle();
    measure();
    const work = await send(a.el, 'clean the project');
    // The person goes to the other tab, and chooses Auto there, for the work of that one.
    if (hidden) a.hide(true); else a.aside();
    await settle();
    approval.setMode('auto');
    const beside = await send(b.el, 'a harmless thing');
    await settle();
    work.command('c1');
    work.end();
    await settle();
    expect(ran).toEqual([]);
    expect(sessionOf(a.el)!.getSnapshot().waiting).toHaveLength(1);
    beside.end();
});

it('hidden and shown again, its reply still going: the switch goes back to the mode it was left in', async () => {
    const a = wrapped('tab-a');
    await settle();
    measure();
    const work = await send(a.el, 'clean the project');
    a.hide(true);
    approval.setMode('auto');
    a.hide(false);
    expect(approval.getMode()).toBe('ask');
    work.end();
});

it('one that was never shown is driven by its app: the mode of the page is its own', async () => {
    const a = wrapped('tab-a');
    a.hide(true);
    await settle();
    const work = await send(a.el, 'clean the project');
    approval.setMode('auto');
    work.command('c1');
    work.end();
    await vi.waitFor(() => expect(ran).toEqual(['c1']));
});
