// @vitest-environment jsdom
/**
 * A reply being written survives the page closing.
 *
 * The controller saved a reply when it ended, and on a switch mid-stream. A reload while the
 * model wrote lost everything but the person's message; and the switch's save kept the live
 * message's `isStreaming: true`, so a conversation saved that way came back as a turn still
 * running: busy, its Retry and Edit disabled, and the next reply's segments refused.
 *
 * Now a streaming reply is saved every few seconds, when the page is hidden and when it
 * closes, marked `interrupted: 'page'` — and never as streaming. A paused reply is not
 * interrupted: its pause comes back. A tool call still running is closed in the saved copy
 * with words that say it may have run.
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { AparteConversationManager } from '../conversation-manager.js';
import { AparteConversationController, type AparteChatBinding } from '../conversation-controller.js';
import type { AparteConversation } from '../types.js';
import type { AparteMessage, AparteToolCallSegment } from '../../types/index.js';
import { INTERRUPTED_TOOL_TEXT, STOPPED_TOOL_TEXT, wireTurns, segmentsToWireText } from '../../client/wire-history.js';
import '../../components/viewport/aparte-chat-viewport.js';

type Viewport = HTMLElement & {
    appendMessage(m: AparteMessage): void;
    updateMessage(id: string, u: Partial<AparteMessage>): void;
    setMessages(m: AparteMessage[]): void;
    getMessages(): AparteMessage[];
    exportTree(): NonNullable<ReturnType<NonNullable<AparteChatBinding['exportTree']>>>;
    importTree(t: NonNullable<ReturnType<NonNullable<AparteChatBinding['exportTree']>>>): void;
};

const conv = (messages: AparteMessage[] = []): AparteConversation => ({ id: 'c', title: 'c', createdAt: 1, updatedAt: 1, messages });
const u1: AparteMessage = { id: 'u1', role: 'user', content: 'Tell me a story', timestamp: 1 };

async function viewport(): Promise<Viewport> {
    const vp = document.createElement('aparte-chat-viewport') as Viewport;
    document.body.appendChild(vp);
    await vi.waitFor(() => expect(typeof vp.appendMessage).toBe('function'));
    return vp;
}

/** `cut`: whether the browser cuts the script as it hands the store this write, which is lost. */
async function setup(stored: AparteMessage[] = [], { cut, ...options }: { saveWhileStreaming?: number | false; cut?: () => boolean } = {}) {
    const saved: AparteConversation[] = [];
    const manager = new AparteConversationManager({
        loadAll: async () => [conv(stored)],
        save: async (c) => { if (!cut?.()) saved.push(structuredClone(c)); },
        delete: async () => {},
    }, options);
    await manager.init();
    const vp = await viewport();
    vp.id = 'host';
    const binding: AparteChatBinding = {
        hostId: 'host', host: vp,
        setMessages: (m) => vp.setMessages(m),
        appendMessage: (m) => vp.appendMessage(m),
        getMessages: () => vp.getMessages(),
        exportTree: () => vp.exportTree(),
        importTree: (t) => vp.importTree(t),
        clearMessages: () => vp.setMessages([]),
        setLoading: () => {},
    };
    const controller = new AparteConversationController(binding, { manager });
    controller.bind();
    await controller.setConversationId('c');
    /**
     * A turn as the client writes it: the person's message (saved by the viewport's
     * `aparte-transcript-change`, awaited so that save is not mistaken for the turn's), an
     * empty reply, then text.
     */
    const startTurn = async (text: string) => {
        vp.appendMessage(u1);
        await vi.waitFor(() => expect(saved.some((c) => c.id === 'c' && c.messages.some((m) => m.id === 'u1'))).toBe(true));
        vp.appendMessage({ id: 'r1', role: 'assistant', content: '', timestamp: 2 });
        vp.updateMessage('r1', { status: 'streaming' });
        vp.dispatchEvent(new CustomEvent('aparte-message-start', { detail: { messageId: 'r1' } }));
        vp.updateMessage('r1', { content: text });
    };
    const last = () => saved.filter((c) => c.id === 'c').at(-1);
    const reply = () => last()?.messages.find((m) => m.id === 'r1');
    const replyInTree = () => last()?.tree?.messages.find((n) => n.message.id === 'r1')?.message;
    return { saved, manager, vp, controller, startTurn, reply, replyInTree };
}

afterEach(() => {
    vi.useRealTimers();
    document.body.innerHTML = '';
});

describe('a reply saved while it streams', () => {
    it('is saved when the page closes, marked interrupted and not streaming, and reloads as a finished turn', async () => {
        const { vp, controller, startTurn, reply, replyInTree, saved } = await setup();
        await startTurn('Once upon a time');

        window.dispatchEvent(new Event('pagehide'));

        await vi.waitFor(() => expect(reply()?.interrupted).toBe('page'));
        expect(reply()).toMatchObject({ status: 'completed', interrupted: 'page' });
        expect(reply()!.isStreaming).toBeFalsy();
        expect(replyInTree()).toMatchObject({ status: 'completed', interrupted: 'page' });
        expect(replyInTree()!.isStreaming).toBeFalsy();
        // The live reply is still being written.
        expect(vp.getMessages().find((m) => m.id === 'r1')!.isStreaming).toBe(true);

        // Reloaded into a fresh chat, the conversation is not busy.
        controller.unbind();
        const fresh = await viewport();
        fresh.importTree(saved.filter((c) => c.id === 'c').at(-1)!.tree!);
        expect(fresh.hasAttribute('data-busy')).toBe(false);
    });

    it('is not saved as streaming by a switch mid-stream either, and is marked interrupted: its end is not saved there', async () => {
        const { controller, startTurn, reply, replyInTree, manager } = await setup();
        await manager.createNew('Other');
        await startTurn('Half a reply');

        const other = manager.activeConversations.find((c) => c.id !== 'c')!;
        await controller.setConversationId(other.id);

        await vi.waitFor(() => expect(reply()?.content).toBe('Half a reply'));
        expect(reply()!.isStreaming).toBeFalsy();
        expect(replyInTree()!.isStreaming).toBeFalsy();
        expect(reply()!.interrupted).toBe('page');
        expect(replyInTree()!.interrupted).toBe('page');
        controller.unbind();
    });

    it('is saved when the page is hidden, and nothing is saved without a turn', async () => {
        const { saved, controller, startTurn, reply } = await setup();
        Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'hidden' });
        try {
            document.dispatchEvent(new Event('visibilitychange'));
            window.dispatchEvent(new Event('pagehide'));
            await new Promise((r) => setTimeout(r, 0));
            expect(saved).toHaveLength(0);

            await startTurn('Hidden');
            document.dispatchEvent(new Event('visibilitychange'));
            await vi.waitFor(() => expect(reply()?.interrupted).toBe('page'));
        } finally {
            Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'visible' });
            controller.unbind();
        }
    });

    /**
     * Firefox stops the script of a page that is going wherever it stands, and goes on with the next
     * event. Stopped with the store's write begun (4 reloads in 48 with a store that takes 25 ms), the reply was
     * lost: the manager already held it as saved, so the save asked by the next event found nothing new.
     */
    it('is saved by the next event when the browser cuts the script of the first', async () => {
        let leaving = false;
        const cut = (): boolean => {
            if (!leaving) return false;
            leaving = false;
            document.dispatchEvent(new Event('visibilitychange'));
            return true;
        };
        const { controller, startTurn, reply, replyInTree } = await setup([], { cut });
        await startTurn('Once upon a time');
        Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'hidden' });
        try {
            leaving = true;
            window.dispatchEvent(new Event('pagehide'));
            expect(reply()).toMatchObject({ content: 'Once upon a time', interrupted: 'page' });
            expect(replyInTree()).toMatchObject({ content: 'Once upon a time', interrupted: 'page' });
        } finally {
            Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'visible' });
            controller.unbind();
        }
    });

    it('is saved every few seconds while it streams, and not when nothing changed', async () => {
        vi.useFakeTimers();
        const { saved, controller, vp, startTurn } = await setup([], { saveWhileStreaming: 2000 });
        await startTurn('a');
        // New text every second for three seconds, then nothing new.
        for (let s = 1; s <= 3; s++) {
            await vi.advanceTimersByTimeAsync(1000);
            vp.updateMessage('r1', { content: 'a'.repeat(s + 1) });
        }
        await vi.advanceTimersByTimeAsync(4000);
        // Ticks at 2 s ('aa'), 4 s ('aaaa') and 6 s, which finds the 4 s text and writes nothing.
        expect(saved.map((c) => c.messages.find((m) => m.id === 'r1')?.content).filter(Boolean)).toEqual(['aa', 'aaaa']);
        controller.unbind();
    });

    it('waits for its first text', async () => {
        vi.useFakeTimers();
        const { saved, controller, vp } = await setup([], { saveWhileStreaming: 1000 });
        vp.appendMessage(u1);
        await vi.advanceTimersByTimeAsync(0);
        vp.appendMessage({ id: 'r1', role: 'assistant', content: '', timestamp: 2 });
        vp.updateMessage('r1', { status: 'streaming' });
        vp.dispatchEvent(new CustomEvent('aparte-message-start', { detail: { messageId: 'r1' } }));
        await vi.advanceTimersByTimeAsync(3000);
        window.dispatchEvent(new Event('pagehide'));
        await vi.advanceTimersByTimeAsync(0);
        expect(saved.some((c) => c.messages.some((m) => m.id === 'r1' && m.interrupted))).toBe(false);
        controller.unbind();
    });
});

describe('a paused reply', () => {
    it('keeps its pause when the page closes, and is not marked interrupted', async () => {
        const { vp, controller, startTurn, reply } = await setup();
        await startTurn('Let me delete it.');
        const row: AparteToolCallSegment = {
            id: 'tool-c1', type: 'tool_call', status: 'awaiting-approval',
            toolCall: { id: 'c1', name: 'delete_file', input: { path: 'a' } }, deferred: { reason: 'approval', ticket: 'T' },
        } as AparteToolCallSegment;
        vp.updateMessage('r1', { segments: [{ id: 's1', type: 'text', content: 'Let me delete it.' }, row], status: 'completed' });
        vp.dispatchEvent(new CustomEvent('aparte-message-paused', { detail: { messageId: 'r1' } }));
        await vi.waitFor(() => expect(reply()?.segments?.length).toBe(2));

        window.dispatchEvent(new Event('pagehide'));
        await new Promise((r) => setTimeout(r, 0));

        expect(reply()!.interrupted).toBeUndefined();
        expect(reply()!.segments!.find((s) => s.id === 'tool-c1')).toMatchObject({ status: 'awaiting-approval', deferred: { ticket: 'T' } });
        controller.unbind();
    });
});

describe('a tool call running when the page closes', () => {
    it('is closed in the saved copy as cut by the page, and tells the model it may have run; the live row is untouched', async () => {
        const { vp, controller, startTurn, reply } = await setup();
        await startTurn('Searching.');
        const row = {
            id: 'tool-c2', type: 'tool_call', status: 'pending',
            toolCall: { id: 'c2', name: 'search', input: { q: 'x' } },
        } as AparteToolCallSegment;
        vp.updateMessage('r1', { segments: [{ id: 's1', type: 'text', content: 'Searching.' }, row] });

        window.dispatchEvent(new Event('pagehide'));

        await vi.waitFor(() => expect(reply()?.interrupted).toBe('page'));
        const closed = reply()!.segments!.find((s) => s.id === 'tool-c2') as AparteToolCallSegment;
        // Why, on the segment: the row says it in the reader's language, and `result` is not
        // the model's English sentence shown as the tool's Output.
        expect(closed).toMatchObject({ status: 'aborted', abortCause: 'page' });
        expect(closed.result).toBeUndefined();
        expect((vp.getMessages().find((m) => m.id === 'r1')!.segments!.find((s) => s.id === 'tool-c2') as AparteToolCallSegment).status).toBe('pending');
        // And the next turn tells the model what happened, not that it never ran.
        const turns = wireTurns(reply()!, segmentsToWireText);
        expect(JSON.stringify(turns)).toContain(INTERRUPTED_TOOL_TEXT);
        controller.unbind();
    });

    it('but a call still waiting for the person\'s approval is not said to have run', async () => {
        const { vp, controller, startTurn, reply } = await setup();
        await startTurn('May I delete it?');
        const row = {
            id: 'tool-c3', type: 'tool_call', status: 'awaiting-approval',
            toolCall: { id: 'c3', name: 'delete_file', input: { path: 'a.txt' } },
        } as AparteToolCallSegment;
        vp.updateMessage('r1', { segments: [{ id: 's1', type: 'text', content: 'May I delete it?' }, row] });

        window.dispatchEvent(new Event('pagehide'));

        await vi.waitFor(() => expect(reply()?.interrupted).toBe('page'));
        const turns = JSON.stringify(wireTurns(reply()!, segmentsToWireText));
        expect(turns).not.toContain(INTERRUPTED_TOOL_TEXT);
        expect(turns).toContain(STOPPED_TOOL_TEXT);
        controller.unbind();
    });

    it('nor a call still waiting its turn behind another', async () => {
        const { vp, controller, startTurn, reply } = await setup();
        await startTurn('Two searches.');
        const running = {
            id: 'tool-c4', type: 'tool_call', status: 'pending',
            toolCall: { id: 'c4', name: 'search', input: { q: 'a' } },
        } as AparteToolCallSegment;
        const queued = {
            id: 'tool-c5', type: 'tool_call', status: 'pending', queued: true,
            toolCall: { id: 'c5', name: 'search', input: { q: 'b' } },
        } as AparteToolCallSegment;
        vp.updateMessage('r1', { segments: [{ id: 's1', type: 'text', content: 'Two searches.' }, running, queued] });

        window.dispatchEvent(new Event('pagehide'));

        await vi.waitFor(() => expect(reply()?.interrupted).toBe('page'));
        const saved = reply()!.segments!;
        expect(saved.find((s) => s.id === 'tool-c4')).toMatchObject({ status: 'aborted', abortCause: 'page' });
        expect((saved.find((s) => s.id === 'tool-c5') as AparteToolCallSegment).abortCause).toBeUndefined();
        controller.unbind();
    });
});

describe('the interrupted mark', () => {
    it('leaves the turn\'s reply when it ends, and only that reply', async () => {
        const old: AparteMessage = { id: 'old', role: 'assistant', content: 'Cut before.', status: 'completed', interrupted: 'page', timestamp: 0 };
        const { vp, controller, startTurn, reply, saved } = await setup([old]);
        await startTurn('Now');
        window.dispatchEvent(new Event('pagehide'));
        await vi.waitFor(() => expect(reply()?.interrupted).toBe('page'));

        vp.updateMessage('r1', { content: 'Now it is done.', status: 'completed' });
        vp.dispatchEvent(new CustomEvent('aparte-message-done', { detail: { messageId: 'r1' } }));

        await vi.waitFor(() => expect(reply()?.content).toBe('Now it is done.'));
        expect(reply()!.interrupted).toBeUndefined();
        expect(saved.filter((c) => c.id === 'c').at(-1)!.messages.find((m) => m.id === 'old')!.interrupted).toBe('page');
        controller.unbind();
    });
});

describe('saveWhileStreaming: false', () => {
    it('saves nothing while a reply streams, not even when the page closes', async () => {
        vi.useFakeTimers();
        const { saved, controller, startTurn } = await setup([], { saveWhileStreaming: false });
        await startTurn('Nothing kept');
        await vi.advanceTimersByTimeAsync(20000);
        window.dispatchEvent(new Event('pagehide'));
        await vi.advanceTimersByTimeAsync(0);
        expect(saved.some((c) => c.messages.some((m) => m.id === 'r1' && (m.interrupted || m.content === 'Nothing kept')))).toBe(false);
        controller.unbind();
    });

    it('and an unbound controller hears nothing', async () => {
        const { saved, controller, startTurn } = await setup();
        await startTurn('Gone');
        controller.unbind();
        await new Promise((r) => setTimeout(r, 0));
        const before = saved.length;
        window.dispatchEvent(new Event('pagehide'));
        await new Promise((r) => setTimeout(r, 0));
        expect(saved).toHaveLength(before);
    });
});
