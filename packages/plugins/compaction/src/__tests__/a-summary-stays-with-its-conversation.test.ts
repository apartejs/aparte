// @vitest-environment jsdom
/**
 * A chat opens another conversation while a summary of the first is being written: the summary goes on
 * the conversation it was asked for, and what is done in the chat meanwhile is not about it.
 */
import { afterEach, expect, it, vi } from 'vitest';
import {
    AparteClient, AparteConversationController, AparteConversationManager, attachConfig, sessionOf,
    type AparteChat, type AparteConversation, type AparteMessage,
} from '@aparte/core';
import { disposeAll, makeConfig, setup } from './helpers.js';

const undo: (() => void)[] = [];
afterEach(() => { for (const u of undo.splice(0).reverse()) u(); disposeAll(); document.body.innerHTML = ''; vi.restoreAllMocks(); });

const long = Array.from({ length: 12 }, (_, i) =>
    ({ id: `m${i}`, role: i % 2 ? 'assistant' : 'user', content: `m${i} ${'word '.repeat(300)}`, timestamp: i, status: 'completed' }) as AparteMessage);

/** A chat on a long conversation, `summarize` in the test's hands. */
async function page() {
    const { cfg, calls } = makeConfig('ok', 4_000);
    const rows = new Map<string, AparteConversation>([['long', { id: 'long', title: 'Long', createdAt: 1, updatedAt: 1, messages: long }]]);
    const manager = new AparteConversationManager({
        loadAll: async () => structuredClone([...rows.values()]),
        save: async (c) => { rows.set(c.id, structuredClone(c)); },
        delete: async (id) => { rows.delete(id); },
    });
    await manager.init();
    cfg.setConversationManager(manager);
    let write!: (summary: string) => void;
    const signals: AbortSignal[] = [];
    const compaction = setup({
        auto: true,
        summarize: (_request, signal) => new Promise<string>((resolve) => { signals.push(signal); write = resolve; }),
    }, cfg);
    const chat = document.createElement('aparte-chat') as AparteChat;
    chat.id = 'a';
    document.body.append(chat);
    attachConfig(chat, cfg);
    const viewport = chat.viewport!;
    const controller = new AparteConversationController({
        hostId: 'a', host: chat,
        getMessages: () => viewport.getMessages(), setMessages: (m) => viewport.setMessages(m), appendMessage: (m) => viewport.appendMessage(m),
        clearMessages: (o) => viewport.clearAll(o), exportTree: () => viewport.exportTree(), importTree: (t) => viewport.importTree(t),
    });
    undo.push(controller.bind());
    const client = new AparteClient({ config: cfg });
    client.start();
    undo.push(() => client.stop());
    await controller.setConversationId('long');
    return { chat, calls, rows, controller, compaction, signals, write: (summary: string) => write(summary) };
}
const summed = (messages: readonly AparteMessage[] | undefined): number => (messages ?? []).filter((m) => m.contextSummary).length;

it('a summary before a send, and the person gone meanwhile: written in its conversation, and the request goes out short', async () => {
    const p = await page();
    const held = sessionOf(p.chat)!;
    void held.send('and then?');
    await vi.waitFor(() => expect(p.signals).toHaveLength(1));
    await p.controller.setConversationId(null);
    // Stop, in the chat that shows a new conversation, is not about the one that was left.
    window.dispatchEvent(new CustomEvent('aparte-abort', { detail: { targetId: 'a' } }));
    expect(p.signals[0]!.aborted).toBe(false);
    p.write('SUMMARY');
    await vi.waitFor(() => expect(p.calls).toHaveLength(1));
    expect(summed(held.getMessages())).toBe(1);
    expect(JSON.stringify(p.calls[0]!.request.messages)).toContain('SUMMARY');
    expect(summed(sessionOf(p.chat)!.getMessages())).toBe(0);
    await vi.waitFor(() => expect(summed(p.rows.get('long')?.messages)).toBe(1));
});

it('asked by the person, who then opens another conversation: it is written where it was asked', async () => {
    const p = await page();
    const held = sessionOf(p.chat)!;
    const asked = p.compaction.compact({ target: p.chat, targetId: 'a', reason: 'manual' });
    await vi.waitFor(() => expect(p.signals).toHaveLength(1));
    await p.controller.setConversationId(null);
    p.write('SUMMARY');
    expect(await asked).toMatchObject({ ok: true, skipped: false });
    expect(summed(held.getMessages())).toBe(1);
    expect(p.chat.viewport!.getMessages()).toEqual([]);
});

it('a stop that names the conversation stops its summary, wherever it is; one on screen does as before', async () => {
    const p = await page();
    const first = p.compaction.compact({ target: p.chat, targetId: 'a', reason: 'manual' });
    await vi.waitFor(() => expect(p.signals).toHaveLength(1));
    await p.controller.setConversationId(null);
    window.dispatchEvent(new CustomEvent('aparte-abort', { detail: { conversationId: 'long' } }));
    expect(await first).toMatchObject({ ok: false });
    await p.controller.setConversationId('long');
    const second = p.compaction.compact({ target: p.chat, targetId: 'a', reason: 'manual' });
    await vi.waitFor(() => expect(p.signals).toHaveLength(2));
    window.dispatchEvent(new CustomEvent('aparte-abort', { detail: { targetId: 'a' } }));
    expect(await second).toMatchObject({ ok: false });
});

it.each(['stays away', 'is back before it ends'] as const)('asked with no reply under way, and the person %s: it is on the disk, and there when they open the conversation', async (how) => {
    const p = await page();
    const asked = p.compaction.compact({ target: p.chat, targetId: 'a', reason: 'manual' });
    await vi.waitFor(() => expect(p.signals).toHaveLength(1));
    await p.controller.setConversationId(null);
    if (how !== 'stays away') await p.controller.setConversationId('long');
    p.write('SUMMARY');
    expect(await asked).toMatchObject({ ok: true });
    await vi.waitFor(() => expect(summed(p.rows.get('long')?.messages)).toBe(1));
    await p.controller.setConversationId('long');
    await vi.waitFor(() => expect(summed(p.chat.viewport!.getMessages())).toBe(1));
    expect(p.chat.viewport!.getMessages()).toHaveLength(long.length);
});

it('a message sent in the conversation opened meanwhile does not wait for it, and Stop is the chat’s own', async () => {
    const p = await page();
    void p.compaction.compact({ target: p.chat, targetId: 'a', reason: 'manual' });
    await vi.waitFor(() => expect(p.signals).toHaveLength(1));
    await p.controller.setConversationId(null);
    await sessionOf(p.chat)!.send('something else');
    expect(p.calls).toHaveLength(1);
    expect(p.signals[0]!.aborted).toBe(false);
});

it('one that waits for its own conversation’s summary is stopped at once', async () => {
    const p = await page();
    void p.compaction.compact({ target: p.chat, targetId: 'a', reason: 'manual' });
    await vi.waitFor(() => expect(p.signals).toHaveLength(1));
    const session = sessionOf(p.chat)!;
    const turn = session.send('and then?');
    await vi.waitFor(() => expect(session.getSnapshot().status).toBe('running'));
    session.stop();
    await turn;
    expect(session.getSnapshot().status).toBe('idle');
    expect(p.calls).toHaveLength(0);
});
