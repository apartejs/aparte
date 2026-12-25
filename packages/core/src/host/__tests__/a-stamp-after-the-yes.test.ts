// @vitest-environment jsdom
/**
 * An app notes who approved on the message, once its own log has answered, on the list it held when the person said yes. The note
 * stays, and so does what came since, after a server's pause too, whose reply reads `completed`.
 */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import '../../index.js';
import { sessionOf } from '../../index.js';
import { AparteChatHost } from '../aparte-chat-host.js';
import { AparteClient } from '../../client/aparte-client.js';
import type { AparteStreamRunOptions } from '../../client/run-events.js';
import { configFor, type Reply } from '../../client/__tests__/chat-page.js';
import { AparteConversationManager } from '../../conversations/conversation-manager.js';
import { Disk, settle, words } from '../../conversations/__tests__/saved-pages.js';
import type { AparteChatViewport } from '../../components/viewport/aparte-chat-viewport.js';
import type { AparteMessage } from '../../types/models.js';

const undo: (() => void)[] = [];
beforeEach(() => { vi.spyOn(console, 'warn').mockImplementation(() => {}); });
afterEach(() => { for (const u of undo.splice(0).reverse()) u(); document.body.innerHTML = ''; vi.restoreAllMocks(); });

const WORDS = ['Paid, ', 'sir. ', 'The ', 'receipt ', 'is ', 'on ', 'its ', 'way.'];
it.each([['a server’s loop', true, 60], ['the page’s own loop', false, 60], ['a server’s loop, its log quicker than the first word', true, 5]] as const)('%s: the note stays, and so do the words', async (_who, server, log) => {
    const disk = new Disk(), replies: Reply[] = [], config = configFor([], replies);
    const manager = new AparteConversationManager(disk.adapter() as never);
    await manager.init();
    config.setConversationManager(manager);
    let runs = 0;
    const streamRunner = async (run: AparteStreamRunOptions) => {
        const emit = run.emitter as (e: object) => void;
        emit({ type: 'run-start' });
        if (++runs === 1) {
            for (const e of [{ type: 'tool-start', toolCallId: 'c1', name: 'pay', input: {} }, { type: 'tool-awaiting-approval', toolCallId: 'c1', name: 'pay', input: {} },
                { type: 'run-suspended', ticket: 'T', pending: [{ toolCallId: 'c1', name: 'pay', input: {}, reason: 'approval' }] }]) emit(e);
            return undefined;
        }
        await settle(20);
        for (const e of [{ type: 'tool-resolved', toolCallId: 'c1', result: 'paid' }, { type: 'turn-start' }]) emit(e);
        for (const delta of WORDS) { emit({ type: 'text-delta', delta }); await settle(10); }
        for (const e of [{ type: 'text-flush' }, { type: 'run-done' }]) emit(e);
        return undefined;
    };
    const client = new AparteClient({ config, ...(server ? { streamRunner: streamRunner as never } : {}) });
    client.start();
    undo.push(() => client.stop());
    const el = document.createElement('div');
    el.id = 'w';
    el.setAttribute('data-aparte-chat', '');
    const viewport = document.createElement('aparte-chat-viewport') as AparteChatViewport;
    (el as unknown as { viewport: unknown }).viewport = viewport;
    const composer = document.createElement('aparte-composer');
    composer.setAttribute('target', 'w');
    el.append(viewport, composer, document.createElement('aparte-elicitation'));
    document.body.append(el);
    // The app's state, as `useState` holds it: what it was told last, or what it set itself.
    const state = { list: [] as AparteMessage[] };
    const host: AparteChatHost = new AparteChatHost({
        hostId: 'w', host: el, viewport, setMessages: (l: AparteMessage[]) => { state.list = l; }, getMessages: () => state.list,
        afterRender: (run: () => void) => { queueMicrotask(run); }, onMessagesChange: () => { /* state.list says it */ }, resetComposer: () => { /* nothing typed */ },
    } as never, { config });
    undo.push(host.bind());
    await settle(20);
    el.dispatchEvent(new CustomEvent('aparte-send', { bubbles: true, composed: true, detail: { content: 'pay', targetId: 'w' } }));
    if (!server) {
        await vi.waitFor(() => expect(replies).toHaveLength(1));
        replies[0]!.tool('c1');
        replies[0]!.end();
    }
    await vi.waitFor(() => expect(sessionOf(el)!.getSnapshot().waiting).toHaveLength(1));
    await settle(200);
    const held = state.list;
    void sessionOf(el)!.answer('c1', { action: 'accept' });
    if (!server) {
        void vi.waitFor(() => expect(replies).toHaveLength(2)).then(async () => { await settle(20); for (const word of WORDS) { replies[1]!.say(word); await settle(10); } replies[1]!.end(); });
    }
    await settle(log);
    state.list = held.map((m) => (m.role === 'assistant' ? { ...m, metadata: { approvedBy: 'Paul' } } : m));
    host.syncBubbles();
    // The reply is whole, and on the disk: a loaded machine takes longer than the words do.
    await vi.waitFor(() => expect(words(disk.messages(host.getConversationId()!).at(-1))).toBe(WORDS.join('')), { timeout: 5_000 });
    await settle(50);
    const id = host.getConversationId()!, last = host.getMessages().at(-1)!, all = WORDS.join('');
    expect({ note: last.metadata, screen: words(last), disk: words(disk.messages(id).at(-1)) }).toEqual({ note: { approvedBy: 'Paul' }, screen: all, disk: all });
});
