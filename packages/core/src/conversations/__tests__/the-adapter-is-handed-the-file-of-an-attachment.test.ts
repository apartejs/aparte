// @vitest-environment jsdom
/**
 * A storage adapter is handed the file of an attachment.
 *
 * The person's message carries each attachment's file on `attachment.blob` (the `File` the
 * composer gave), and that is what reaches the adapter's `save`: its `blob:` URL dies with the
 * page, so the file is what an adapter keeps, and `loadFull` gives the attachment a URL again.
 * Nothing else hands an adapter the bytes — core never calls `loadAttachments` — so this is the
 * contract an adapter is written against, and it is pinned here.
 */
import { afterEach, describe, it, expect } from 'vitest';
import { AparteConversationManager } from '../conversation-manager.js';
import { AparteConversationController, type AparteChatBinding } from '../conversation-controller.js';
import type { AparteConversation } from '../types.js';
import type { AparteMessage } from '../../types/index.js';

const urlApi = URL as unknown as { createObjectURL?: (blob: Blob) => string };
const realCreate = urlApi.createObjectURL;
afterEach(() => { urlApi.createObjectURL = realCreate; document.body.innerHTML = ''; });

describe('an attachment on its way to the storage adapter', () => {
    it('reaches save with its file on blob, beside the URL that dies with the page', async () => {
        // jsdom has no object URLs; the composer's path mints one per file.
        urlApi.createObjectURL = () => 'blob:page-only';
        const host = document.createElement('div');
        document.body.appendChild(host);
        let messages: AparteMessage[] = [];
        const binding: AparteChatBinding = {
            hostId: 'host', host,
            setMessages: (m) => { messages = m; },
            appendMessage: (m) => { messages.push(m); },
            getMessages: () => messages,
            clearMessages: () => { messages = []; },
            setLoading: () => {},
        };
        const saved: AparteConversation[] = [];
        const manager = new AparteConversationManager({ loadAll: async () => [], save: async (c) => { saved.push(c); }, delete: async () => {} });
        await manager.init();
        const controller = new AparteConversationController(binding, { manager });
        controller.bind();

        const file = new File(['png bytes'], 'cat.png', { type: 'image/png' });
        host.dispatchEvent(new CustomEvent('aparte-send', {
            detail: { content: 'look', files: [file], timestamp: 1, targetId: 'host' }, bubbles: true,
        }));
        // The conversation is created first, empty.
        await expect.poll(() => saved.at(-1)?.messages.length).toBeGreaterThan(0);

        const attachment = saved.at(-1)!.messages.find((m) => m.role === 'user')?.attachments?.[0];
        expect(attachment?.blob).toBe(file);
        expect(attachment).toMatchObject({ name: 'cat.png', type: 'image/png', url: 'blob:page-only' });
        controller.unbind?.();
    });
});
