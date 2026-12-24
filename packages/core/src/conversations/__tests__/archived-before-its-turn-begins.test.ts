// @vitest-environment jsdom
/**
 * A turn first reads a key and files, then writes. The open conversation archived or deleted in that time takes the turn with it:
 * no question comes up in the emptied chat, no request leaves, no tool runs.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { chatPage, closePages } from '../../client/__tests__/chat-page.js';
import { sessionOf } from '../../index.js';
import { Disk, settle } from './saved-pages.js';

beforeEach(() => { vi.spyOn(console, 'warn').mockImplementation(() => {}); });
afterEach(() => { closePages(); vi.restoreAllMocks(); });

const slowKey = async (): Promise<string> => { await settle(80); return 'k'; };

describe.each(['archive', 'delete'] as const)('%s, while the key is read', (gesture) => {
    it('a question left open is not asked in the chat that was emptied', async () => {
        const disk = new Disk();
        disk.rows.set('c', JSON.stringify({
            id: 'c', title: 'c', createdAt: 1, updatedAt: 1, schemaVersion: 2,
            messages: [{ id: 'u', role: 'user', content: 'pay', timestamp: 1 }, { id: 'r', role: 'assistant', content: '', timestamp: 2, status: 'completed', model: { providerId: 'p', modelId: 'm' }, segments: [
                { id: 'tool-c1', type: 'tool_call', toolCall: { id: 'c1', name: 'pay', input: {} }, messageId: 'r', index: 0, status: 'awaiting-approval' }] }],
        }));
        const p = await chatPage({ disk, client: { keyResolver: slowKey } });
        await p.controller.setConversationId('c');
        await settle(10);
        await p.manager[gesture]('c');
        await settle(200);
        expect({ shown: p.shown(), asks: sessionOf(p.chat)!.getSnapshot().waiting.map((w) => w.id) }).toEqual({ shown: [], asks: [] });
    });

    it('a message just sent asks the model nothing, and runs no tool', async () => {
        const disk = new Disk();
        const p = await chatPage({ disk, client: { keyResolver: slowKey } });
        p.config.registerTool({ name: 'mail', description: 'Mail', inputSchema: { type: 'object', properties: {} } }, async (call) => { p.ran.push(call.name); return { toolCallId: call.id, content: 'sent' }; });
        const first = p.send('hello');
        await vi.waitFor(() => expect(p.replies).toHaveLength(1));
        p.replies[0]!.say('hi'); p.replies[0]!.end();
        await first;
        await settle(20);
        const id = p.controller.activeId!;
        p.chat.dispatchEvent(new CustomEvent('aparte-send', { bubbles: true, composed: true, detail: { content: 'mail them all', targetId: 'a' } }));
        await settle(10);
        await p.manager[gesture](id);
        await settle(150);
        const asked = p.requests.length;
        if (p.replies[1]) { p.replies[1].tool('c9', {}, 'mail'); p.replies[1].end(); }
        await settle(50);
        expect({ asked, ran: p.ran }).toEqual({ asked: 1, ran: [] });
    });
});
