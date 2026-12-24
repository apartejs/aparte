// @vitest-environment jsdom
/**
 * A conversation with a question left open and a picture in it is opened, then archived (or deleted) at once. Before it asks, the
 * turn reads the picture again: it is cut all the same, and asks nothing in the emptied chat.
 */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { chatPage, closePages } from '../../client/__tests__/chat-page.js';
import { sessionOf } from '../../index.js';
import type { AparteStreamRunOptions } from '../../client/run-events.js';
import { Disk, settle } from './saved-pages.js';

beforeEach(() => { vi.spyOn(console, 'warn').mockImplementation(() => {}); });
afterEach(() => { closePages(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

/** A reply a server paused on a payment, saved; the person's message holds a picture. */
const kept = (): string => JSON.stringify({
    id: 'c', title: 'c', createdAt: 1, updatedAt: 1, schemaVersion: 2,
    messages: [
        { id: 'u', role: 'user', content: 'pay for this', timestamp: 1, attachments: [{ id: 'f', name: 'bill.png', type: 'image/png', url: 'data:image/png;base64,AAAA' }] },
        { id: 'r', role: 'assistant', content: '', timestamp: 2, status: 'completed', model: { providerId: 'p', modelId: 'm' }, segments: [
            { id: 'tool-c1', type: 'tool_call', toolCall: { id: 'c1', name: 'pay', input: {} }, messageId: 'r', index: 0, status: 'awaiting-approval', deferred: { reason: 'approval', ticket: 'T' } },
        ] },
    ],
});
async function opened(gesture: 'archive' | 'delete') {
    const disk = new Disk(), paid: string[] = [];
    disk.rows.set('c', kept());
    // The picture takes a while to be read: a phone, a big file.
    const read = globalThis.fetch;
    vi.stubGlobal('fetch', async (...args: Parameters<typeof fetch>) => { await settle(100); return read?.(...args) ?? new Response(new Uint8Array([1])); });
    /** The server: it pays when it is handed the yes. */
    const streamRunner = async (run: AparteStreamRunOptions) => {
        const emit = run.emitter as (e: object) => void;
        const { outcomes } = run.deferral as { outcomes: Record<string, { approved?: boolean }> };
        if (outcomes['c1']?.approved) paid.push('c1');
        for (const e of [{ type: 'run-start' }, { type: 'tool-resolved', toolCallId: 'c1', result: 'paid' }, { type: 'turn-start' }, { type: 'text-delta', delta: 'Paid.' }, { type: 'text-flush' }, { type: 'run-done' }]) emit(e);
        return undefined;
    };
    const p = await chatPage({ disk, client: { streamRunner: streamRunner as never } });
    await p.controller.setConversationId('c');
    await settle(20);
    if (gesture === 'archive') await p.manager.archive('c'); else await p.manager.delete('c');
    await settle(300);
    return { ...p, paid, asks: () => sessionOf(p.chat)!.getSnapshot().waiting };
}

it.each(['archive', 'delete'] as const)('%s, while the picture is read: nothing is asked in the chat that was emptied', async (gesture) => {
    const { asks, shown, chat } = await opened(gesture);
    expect(shown()).toEqual([]);
    expect(chat.querySelector('[data-aparte-panel]')?.textContent ?? '').not.toContain('Allow');
    expect(asks()).toEqual([]);
});

it('archived, and the person answers what the empty chat asks; taken out of the archives later, it is not paid a second time', async () => {
    const { asks, paid, chat, manager, controller } = await opened('archive');
    const yes = async (): Promise<void> => { const [one] = asks(); if (one) await sessionOf(chat)!.answer(one.id, { action: 'accept' }); await settle(50); };
    await yes();
    await manager.unarchive('c');
    await controller.setConversationId('c');
    await settle(300);
    await yes();
    expect(paid).toEqual(['c1']);
});
