// @vitest-environment jsdom
/**
 * A conversation is opened, and its chat let go of (React's `<Activity>` hides it, a route goes) before the store has answered;
 * then the chat is taken back. What was read for nobody starts nothing: the turn it holds starts once, where it is seen.
 */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { chatPage, closePages } from '../../client/__tests__/chat-page.js';
import { sessionOf } from '../../index.js';
import type { AparteStreamRunOptions } from '../../client/run-events.js';
import { AparteConversationController } from '../conversation-controller.js';
import { Disk, settle } from './saved-pages.js';

beforeEach(() => { vi.spyOn(console, 'warn').mockImplementation(() => {}); });
afterEach(() => { closePages(); vi.restoreAllMocks(); });

/** A conversation saved on a call. */
const kept = (call: object): string => JSON.stringify({
    id: 'c', title: 'c', createdAt: 1, updatedAt: 1, schemaVersion: 2,
    messages: [{ id: 'u', role: 'user', content: 'go', timestamp: 1 }, { id: 'r', role: 'assistant', content: '', timestamp: 2, status: 'completed', model: { providerId: 'p', modelId: 'm' }, segments: [{ id: 'tool-c1', type: 'tool_call', messageId: 'r', index: 0, ...call }] }],
});
async function opened(call: object, server: boolean) {
    const disk = new Disk();
    disk.rows.set('c', kept(call));
    const streamRunner = async (run: AparteStreamRunOptions) => {
        await settle(5);
        for (const e of [{ type: 'run-start' }, { type: 'tool-resolved', toolCallId: 'c1', result: 'sent' }, { type: 'turn-start' }, { type: 'text-delta', delta: 'Done.' }, { type: 'text-flush' }, { type: 'run-done' }]) (run.emitter as (e: object) => void)(e);
        return undefined;
    };
    const p = await chatPage({ disk, ...(server ? { client: { streamRunner: streamRunner as never } } : {}) });
    p.config.registerTool({ name: 'mail', description: 'Mail', inputSchema: { type: 'object', properties: {} } }, async (one) => { p.ran.push(one.name); return { toolCallId: one.id, content: 'sent' }; });
    disk.slow = 60;
    void p.controller.setConversationId('c');
    await settle(15);
    p.controller.unbind();
    await settle(150);
    const ranWhileGone = [...p.ran], askedWhileGone = sessionOf(p.chat)!.getSnapshot().waiting.map((w) => w.id);
    disk.slow = 0;
    const v = p.viewport;
    const again = new AparteConversationController({
        hostId: 'a', host: p.chat,
        getMessages: () => v.getMessages(), setMessages: (m) => v.setMessages(m), appendMessage: (m) => v.appendMessage(m),
        clearMessages: (o) => v.clearAll(o), exportTree: () => v.exportTree(), importTree: (t) => v.importTree(t),
    });
    const off = again.bind();
    await again.setConversationId('c');
    await settle(200);
    const asked = sessionOf(p.chat)!.getSnapshot().waiting.map((w) => w.id);
    off();
    return { ran: p.ran, ranWhileGone, askedWhileGone, asked };
}

it('a tool of the page a server waits for runs once, and not in a chat that is gone', async () => {
    const { ran, ranWhileGone } = await opened({ status: 'pending', toolCall: { id: 'c1', name: 'mail', input: {} }, deferred: { reason: 'external', ticket: 'T' } }, true);
    expect({ ranWhileGone, ran }).toEqual({ ranWhileGone: [], ran: ['mail'] });
});
it('the question left open in it is asked once the chat is back, and not before', async () => {
    const { askedWhileGone, asked } = await opened({ status: 'awaiting-approval', toolCall: { id: 'c1', name: 'pay', input: {} } }, false);
    expect({ askedWhileGone, asked }).toEqual({ askedWhileGone: [], asked: ['c1'] });
});
