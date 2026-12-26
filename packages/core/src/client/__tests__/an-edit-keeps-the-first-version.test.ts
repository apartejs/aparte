/**
 * Editing a sent message keeps it, with its answers, as another version: the picker is on the question.
 *
 * @vitest-environment jsdom
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { sessionOf } from '../session-of.js';
import { settle } from '../../conversations/__tests__/saved-pages.js';
import { chatPage, closePages, said } from './chat-page.js';

afterEach(() => { closePages(); vi.restoreAllMocks(); });

async function edited(options: Parameters<typeof chatPage>[0] = {}) {
    const page = await chatPage(options);
    const { send, viewport, replies } = page;
    const first = await send('one');
    first.say('answer one');
    first.end();
    await settle(20);
    const edit = async (messageId: string, content: string): Promise<void> => {
        const before = replies.length;
        viewport.dispatchEvent(new CustomEvent('aparte-edit', { bubbles: true, composed: true, detail: { messageId, content, targetId: 'a' } }));
        await vi.waitFor(() => expect(replies).toHaveLength(before + 1));
        await settle();
    };
    await edit(viewport.getMessages()[0]!.id, 'two');
    replies.at(-1)!.say('answer two');
    replies.at(-1)!.end();
    await settle(20);
    const picker = (at: number): HTMLElement => page.chat.querySelectorAll('aparte-chat-bubble')[at]!.querySelector<HTMLElement>('.aparte-branch-picker')!;
    return { ...page, edit, picker };
}

describe('an edit', () => {
    it('leaves the first question a version away, with its answer', async () => {
        const { shown, picker, requests } = await edited();
        expect(shown()).toEqual(['two', 'answer two']);
        // The model reads the new one alone.
        expect(requests[1]!.messages.map((m) => m.content)).toEqual(['two']);
        expect(picker(0).hidden).toBe(false);
        expect(picker(0).textContent).toContain('2 / 2');
        picker(0).querySelector<HTMLButtonElement>('.aparte-branch-prev button')!.click();
        await vi.waitFor(() => expect(shown()).toEqual(['one', 'answer one']));
        expect(picker(0).textContent).toContain('1 / 2');
        picker(0).querySelector<HTMLButtonElement>('.aparte-branch-next button')!.click();
        await vi.waitFor(() => expect(shown()).toEqual(['two', 'answer two']));
    });

    it('is on the disk with both versions, and opens again on the last', async () => {
        const { disk, controller } = await edited();
        expect(disk.said(controller.activeId!).sort()).toEqual(['answer one', 'answer two', 'one', 'two']);
        const id = controller.activeId!;
        await controller.setConversationId(null);
        await controller.setConversationId(id);
        expect(disk.read(id).messages.map((m) => m.content)).toContain('two');
    });

    it('`replace` drops the first one, as the 1.x did', async () => {
        const { chat, replies, shown } = await edited({ kept: false });
        const session = sessionOf(chat)!;
        const turn = session.edit(session.getMessages()[0]!.id, 'three', { mode: 'replace' });
        await vi.waitFor(() => expect(replies).toHaveLength(3));
        replies[2]!.say('answer three');
        replies[2]!.end();
        await turn;
        expect(shown()).toEqual(['three', 'answer three']);
        expect(said(session.exportTree().messages.map((n) => n.message)).sort()).toEqual(['answer one', 'answer three', 'one', 'three']);
    });

    it('made in the chat replaces the message and keeps its id, for an app that says so on the way (Upgrading)', async () => {
        const { chat, viewport, replies, shown } = await edited({ kept: false });
        const question = viewport.getMessages()[0]!.id;
        const heard = vi.fn();
        chat.addEventListener('aparte-edit', heard);
        document.addEventListener('aparte-edit', (event) => {
            const session = sessionOf(event.target as HTMLElement);
            if (!session) return;
            event.stopPropagation();
            void session.edit(event.detail.messageId, event.detail.content, { mode: 'replace' });
        }, { once: true });
        viewport.dispatchEvent(new CustomEvent('aparte-edit', { bubbles: true, composed: true, detail: { messageId: question, content: 'three', targetId: 'a' } }));
        await vi.waitFor(() => expect(replies).toHaveLength(3));
        replies[2]!.say('answer three');
        replies[2]!.end();
        await settle(20);
        expect(replies).toHaveLength(3);
        expect(shown()).toEqual(['three', 'answer three']);
        expect(viewport.getMessages()[0]!.id).toBe(question);
        // An app that hears the edit on its chat, `onEdit` in React, still does.
        expect(heard).toHaveBeenCalledTimes(1);
    });

    it('is refused once an advisor wrote after the question, as before', async () => {
        const { viewport, chat, replies } = await edited({ kept: false });
        viewport.appendMessage({ id: 'marie', role: 'assistant', content: 'I take over.', timestamp: 9, author: { name: 'Marie', type: 'human' } } as never);
        const question = viewport.getMessages()[0]!.id;
        expect(sessionOf(chat)!.can(question).edit).toBe(false);
        viewport.dispatchEvent(new CustomEvent('aparte-edit', { bubbles: true, composed: true, detail: { messageId: question, content: 'no', targetId: 'a' } }));
        await settle(20);
        expect(replies).toHaveLength(2);
        expect(viewport.getMessages()[0]!.content).toBe('two');
    });
});
