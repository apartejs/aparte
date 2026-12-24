// @vitest-environment jsdom
/**
 * The answer to a server's pause is being written when the person archives the conversation, or opens another one in an app that
 * keeps no reply going (`backgroundReplies: false`). Opened again, the server is told.
 */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { chatPage, closePages } from '../../client/__tests__/chat-page.js';
import { sessionOf } from '../../index.js';
import type { AparteStreamRunOptions } from '../../client/run-events.js';
import type { AparteToolCallSegment } from '../../types/segments.js';
import { Disk, saved, settle } from './saved-pages.js';

beforeEach(() => { vi.spyOn(console, 'warn').mockImplementation(() => {}); });
afterEach(() => { closePages(); vi.restoreAllMocks(); });

it.each(['archived', 'another conversation is opened'] as const)('%s while it is written that the answer leaves: the server is told, now or on return', async (how) => {
    const answers: unknown[] = [];
    const streamRunner = async (run: AparteStreamRunOptions) => {
        const emit = run.emitter as (e: object) => void;
        emit({ type: 'run-start' });
        if (!run.deferral) {
            for (const e of [{ type: 'tool-start', toolCallId: 'c1', name: 'mail', input: {} }, { type: 'tool-awaiting-approval', toolCallId: 'c1', name: 'mail', input: {} },
                { type: 'run-suspended', ticket: 'T', pending: [{ toolCallId: 'c1', name: 'mail', input: {}, reason: 'approval' }] }]) emit(e);
            return undefined;
        }
        answers.push(run.deferral.outcomes);
        for (const e of [{ type: 'tool-resolved', toolCallId: 'c1', result: 'done' }, { type: 'turn-start' }, { type: 'text-delta', delta: 'Done.' }, { type: 'text-flush' }, { type: 'run-done' }]) emit(e);
        return undefined;
    };
    const disk = new Disk();
    disk.rows.set('other', saved('other', 'hello'));
    const p = await chatPage({ disk, backgroundReplies: false, client: { streamRunner: streamRunner as never } });
    const waiting = (): string[] => sessionOf(p.chat)!.getSnapshot().waiting.map((w) => w.id);
    const row = (): AparteToolCallSegment => p.viewport.getMessages().at(-1)!.segments!.find((s) => s.type === 'tool_call') as AparteToolCallSegment;
    p.chat.dispatchEvent(new CustomEvent('aparte-send', { bubbles: true, composed: true, detail: { content: 'mail them', targetId: 'a' } }));
    await vi.waitFor(() => expect(waiting()).toEqual(['c1']));
    await settle(30);
    const id = p.controller.activeId!;
    disk.slow = 60;
    void sessionOf(p.chat)!.answer('c1', { action: 'accept' });
    await vi.waitFor(() => expect(row().deferred).toBeUndefined(), { interval: 1 });
    if (how === 'archived') await p.manager.archive(id);
    else await p.controller.setConversationId('other');
    await settle(500);
    disk.slow = 0;
    if (how === 'archived') await p.manager.unarchive(id);
    await p.controller.setConversationId(id);
    await settle(80);
    for (const one of waiting()) await sessionOf(p.chat)!.answer(one, { action: 'accept' });
    await settle(80);
    expect(answers).toHaveLength(1);
});
