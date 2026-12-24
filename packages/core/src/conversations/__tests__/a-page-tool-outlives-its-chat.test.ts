// @vitest-environment jsdom
/**
 * A loop on a server has a tool of the page at work (a long export, a file being prepared). The person leaves the chat and comes
 * back before it ends, or presses Stop. Most tools do not hear their signal and go on to their end: nobody waits for them.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { chatPage, closePages } from '../../client/__tests__/chat-page.js';
import { sessionOf } from '../../index.js';
import type { AparteStreamRunOptions } from '../../client/run-events.js';
import type { AparteToolCallSegment } from '../../types/segments.js';
import { AparteConversationController } from '../conversation-controller.js';
import { Disk, settle } from './saved-pages.js';

beforeEach(() => { vi.spyOn(console, 'warn').mockImplementation(() => {}); });
afterEach(() => { closePages(); vi.restoreAllMocks(); });

async function atWork(hears: boolean) {
    const answers: unknown[] = [], ran: string[] = [];
    const streamRunner = async (run: AparteStreamRunOptions) => {
        const emit = run.emitter as (e: object) => void;
        emit({ type: 'run-start' });
        if (!run.deferral) {
            // The first reply works in the page; the next ones only speak.
            if (answers.length === 0 && ran.length === 0) {
                emit({ type: 'tool-start', toolCallId: 'c1', name: 'export', input: {} });
                emit({ type: 'run-suspended', ticket: 'T', pending: [{ toolCallId: 'c1', name: 'export', input: {}, reason: 'external' }] });
                return undefined;
            }
        } else {
            answers.push(run.deferral.outcomes);
            emit({ type: 'tool-resolved', toolCallId: 'c1', result: 'done' });
        }
        for (const e of [{ type: 'turn-start' }, { type: 'text-delta', delta: 'Done.' }, { type: 'text-flush' }, { type: 'run-done' }]) emit(e);
        return undefined;
    };
    const p = await chatPage({ disk: new Disk(), client: { streamRunner: streamRunner as never } });
    let end!: () => void;
    const work = new Promise<void>((done) => { end = done; });
    p.config.registerTool({ name: 'export', description: 'Export', inputSchema: { type: 'object', properties: {} } }, async (call, signal) => {
        ran.push(call.id);
        await (hears ? new Promise<void>((done, stop) => { signal!.addEventListener('abort', () => stop(Object.assign(new Error('stopped'), { name: 'AbortError' }))); void work.then(done); }) : work);
        return { toolCallId: call.id, content: 'exported' };
    });
    p.chat.dispatchEvent(new CustomEvent('aparte-send', { bubbles: true, composed: true, detail: { content: 'export it', targetId: 'a' } }));
    await vi.waitFor(() => expect(ran).toEqual(['c1']));
    await settle(30);
    return { ...p, ran, answers, end };
}
const row = (p: Pick<Awaited<ReturnType<typeof atWork>>, 'viewport'>): AparteToolCallSegment => p.viewport.getMessages().at(-1)!.segments!.find((s) => s.type === 'tool_call') as AparteToolCallSegment;

describe('the chat is left while the tool works, and opened again before it ends', () => {
    it.each([['hears its signal', true], ['does not hear its signal, and ends a moment later', false]])('a tool that %s: the reply goes on', async (_how, hears) => {
        const p = await atWork(hears);
        const id = p.controller.activeId!, v = p.viewport;
        p.controller.unbind();
        await settle(50);
        const again = new AparteConversationController({
            hostId: 'a', host: p.chat,
            getMessages: () => v.getMessages(), setMessages: (m) => v.setMessages(m), appendMessage: (m) => v.appendMessage(m),
            clearMessages: (o) => v.clearAll(o), exportTree: () => v.exportTree(), importTree: (t) => v.importTree(t),
        });
        const off = again.bind();
        await again.setConversationId(id);
        await settle(50);
        p.end();
        await settle(200);
        // It ran once, and the server is told how it went: what it gave, or that it may have run.
        expect(p.ran).toEqual(['c1']);
        expect(p.answers).toHaveLength(1);
        expect(row(p).status).not.toBe('pending');
        off();
    });
});

it('Stop, on a tool that does not hear its signal: the chat is free, and the next message leaves', async () => {
    const p = await atWork(false);
    sessionOf(p.chat)!.stop();
    await settle(100);
    expect(sessionOf(p.chat)!.getSnapshot().status).toBe('idle');
    p.end();
    await settle(50);
});
